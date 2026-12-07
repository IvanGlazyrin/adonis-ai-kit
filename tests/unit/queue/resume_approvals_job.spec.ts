import { test } from '@japa/runner'
import type { ApprovalDecision } from '../../../src/approvals/types.js'
import type { ConversationStore } from '../../../src/conversations/types.js'
import { ConversationConflictError } from '../../../src/conversations/errors.js'
import type { ResumeCallOptions } from '../../../src/conversations/conversations.js'
import type { AiConfig, GenerateTextResult } from '../../../src/index.js'
import {
  ResumeApprovalsJob,
  type QueueSafeResumeCallOptions,
  type ResumeApprovalsJobPayload,
} from '../../../src/queue/index.js'

const result = { ok: true } as unknown as GenerateTextResult

function store(durable = true): ConversationStore {
  return {
    durable,
    create: async () => { throw new Error('not used') },
    load: async () => null,
    append: async () => { throw new Error('not used') },
    list: async () => ({ items: [] }),
    delete: async () => false,
  }
}

function makeAi(options: {
  mode?: 'blocking' | 'resumable'
  secret?: string | Uint8Array
  durable?: boolean
  allowVolatileStore?: boolean
  resolveApprovals?: (...args: unknown[]) => Promise<GenerateTextResult>
  resume?: (...args: unknown[]) => Promise<GenerateTextResult>
} = {}) {
  const calls: { resolveApprovals: unknown[][]; resume: unknown[][] } = { resolveApprovals: [], resume: [] }
  const conversations = {
    store: store(options.durable ?? true),
    async resolveApprovals(...args: unknown[]): Promise<GenerateTextResult> {
      calls.resolveApprovals.push(args)
      if (options.resolveApprovals) return options.resolveApprovals(...args)
      return result
    },
    async resume(...args: unknown[]): Promise<GenerateTextResult> {
      calls.resume.push(args)
      if (options.resume) return options.resume(...args)
      return result
    },
  }
  const config: AiConfig = {
    default: 'openai',
    providers: {},
    approvals: {
      mode: options.mode ?? 'resumable',
      secret: options.secret ?? 'x'.repeat(32),
      allowVolatileStore: options.allowVolatileStore ?? false,
    },
  }
  const ai = { conversations, getConfig: () => config }
  const app = { container: { make: async (key: string) => (key === 'ai' ? ai : undefined) } }
  return { ai, app, calls, config, conversations }
}

function hydratedJob(app: unknown, payload: ResumeApprovalsJobPayload): ResumeApprovalsJob {
  const job = new ResumeApprovalsJob(app)
  job.$hydrate(payload, { jobId: '1', name: 'ResumeApprovalsJob', attempt: 1, queue: 'default', priority: 5, acquiredAt: new Date(), stalledCount: 0 })
  return job
}

test.group('ResumeApprovalsJob', () => {
  test('`QueueSafeResumeCallOptions` is JSON-serializable `ResumeCallOptions` subset; non-serializable fields excluded', async ({ assert }) => {
    const safe: QueueSafeResumeCallOptions = {
      provider: 'openai',
      model: 'm',
      models: [{ providerID: 'openai', modelID: 'm' }],
      system: 's',
      metadata: { json: true },
      temperature: 0.1,
      maxOutputTokens: 100,
      maxSteps: 2,
      agentName: 'a',
      providerOptions: { openai: { reasoningEffort: 'low' } },
      activeTools: ['x'],
      toolPermissions: { x: 'allow' },
      promptCache: { instructions: '5m' },
      jsonRecovery: true,
    }

    // Type-level rejects + runtime filters any accidental non-JSON `ResumeCallOptions`.
    const withNonQueueFields = {
      ...safe,
      onEvent() {},
      onStepFinish() {},
      prepareStep() {},
      repairToolCall() {},
      schema: { parse() {} },
      tools: { x: { execute() {} } },
      abortSignal: new AbortController().signal,
      stopWhen() {},
      budget: {},
      toolGuard: {},
      conversation: { id: 'x', owner: 'o' },
      prompt: 'x',
      messages: [],
      approvals: 'resumable',
    } as QueueSafeResumeCallOptions
    const { app, calls } = makeAi()

    await hydratedJob(app, { id: 'c', owner: 'o', decisions: [], callOptions: withNonQueueFields }).execute()

    const received = calls.resolveApprovals[0][3] as Record<string, unknown>
    assert.deepEqual(received.provider, 'openai')
    assert.equal(received.provider, 'openai')
    for (const key of ['onEvent', 'onStepFinish', 'prepareStep', 'repairToolCall', 'schema', 'tools', 'abortSignal', 'stopWhen', 'budget', 'toolGuard', 'conversation', 'prompt', 'messages', 'approvals']) {
      assert.notProperty(received, key, key)
    }

    // @ts-expect-error `ResumeCallOptions.onEvent` is not queue-serializable.
    safe.onEvent = () => {}
    // @ts-expect-error `ResumeCallOptions.schema` is not queue-serializable.
    safe.schema = {}
    // @ts-expect-error `ResumeCallOptions.tools` is not queue-serializable.
    safe.tools = {}
    // @ts-expect-error `ResumeCallOptions.abortSignal` is not queue-serializable.
    safe.abortSignal = new AbortController().signal
  })

  test('payload id / conversationId, owner, ApprovalDecision[], ResumeCallOptions; calls Conversations.resolveApprovals', async ({ assert }) => {
    const { app, calls } = makeAi()
    const decisions: ApprovalDecision[] = [
      { approvalId: 'a1', approved: true },
      { approvalId: 'a2', approved: false, reason: 'not allowed' },
    ]
    const callOptions: ResumeCallOptions = {
      provider: 'openai',
      model: 'gpt-explicit',
      maxSteps: 3,
      system: 'Continue carefully',
      temperature: 0.1,
      maxOutputTokens: 200,
      metadata: { requestId: 'r1' },
    }

    await hydratedJob(app, { id: 'conv1', owner: 'user:1', decisions, callOptions }).execute()
    await hydratedJob(app, { conversationId: 'conv2', owner: 'user:2', decisions, callOptions }).execute()

    assert.deepEqual(calls.resolveApprovals[0], ['conv1', 'user:1', decisions, callOptions])
    assert.deepEqual(calls.resolveApprovals[1], ['conv2', 'user:2', decisions, callOptions])
    assert.lengthOf(calls.resume, 0)
  })

  test('ResumeCallOptions can be inline; explicit provider/model/models are forwarded untouched', async ({ assert }) => {
    const { app, calls } = makeAi()
    const models = [{ providerID: 'anthropic', modelID: 'claude' }, 'openai/gpt-4o-mini']

    await hydratedJob(app, {
      id: 'conv1',
      owner: 'user:1',
      decisions: [{ approvalId: 'a1', approved: true }],
      provider: 'anthropic',
      model: 'claude',
      models,
      maxSteps: 8,
      metadata: { m: 1 },
      system: 's',
      temperature: 0,
      maxOutputTokens: 50,
    }).execute()

    const received = calls.resolveApprovals[0][3] as Record<string, unknown>
    assert.equal(received.provider, 'anthropic')
    assert.equal(received.model, 'claude')
    assert.deepEqual(received.models, models)
    assert.notProperty(received, 'id')
    assert.notProperty(received, 'conversationId')
    assert.notProperty(received, 'owner')
    assert.notProperty(received, 'decisions')
    assert.notProperty(received, 'callOptions')
    assert.notProperty(received, 'resume')
  })

  test('`resume` calls Conversations.resume; ResumeCallOptions forwarded; decisions not required', async ({ assert }) => {
    const { app, calls } = makeAi()
    const callOptions: ResumeCallOptions = { provider: 'openai', model: 'm', models: undefined }
    const payload = { id: 'conv1', owner: 'user:1', resume: true, callOptions }
    // `models: undefined` is absent, not an override.
    delete (callOptions as { models?: unknown }).models

    await hydratedJob(app, payload).execute()

    assert.deepEqual(calls.resume, [['conv1', 'user:1', callOptions]])
    assert.lengthOf(calls.resolveApprovals, 0)
  })

  test('payload aliases `approvals` + `options` + inline `ResumeCallOptions`; nested callOptions wins', async ({ assert }) => {
    const { app, calls } = makeAi()
    const approvals = [{ approvalId: 'a1', approved: true }]

    await hydratedJob(app, {
      conversationId: 'conv1',
      owner: 'user:1',
      approvals,
      options: { provider: 'options-provider', model: 'options-model' },
      provider: 'inline-provider',
      model: 'inline-model',
      callOptions: { provider: 'nested-provider' },
    }).execute()

    assert.deepEqual(calls.resolveApprovals[0].slice(0, 3), ['conv1', 'user:1', approvals])
    assert.deepEqual(calls.resolveApprovals[0][3], {
      provider: 'nested-provider',
      model: 'options-model',
      // `callOptions` nested overrides are merged last; unrelated inline/options fields are preserved.
    })
  })

  test('id or conversationId required; owner + decisions validated by Conversations but checked by job', async ({ assert }) => {
    const { app } = makeAi()

    await assert.rejects(() => hydratedJob(app, { id: '', conversationId: '', owner: 'user:1', decisions: [] }).execute(), /id|conversationId/)
    await assert.rejects(() => hydratedJob(app, { id: 'c', owner: '', decisions: [] }).execute(), /owner/)
    await assert.rejects(() => hydratedJob(app, { id: 'c', owner: 'user:1' }).execute(), /decisions/)
  })

  test('requires approvals.mode=resumable', async ({ assert }) => {
    const { app } = makeAi({ mode: 'blocking' })
    await assert.rejects(
      () => hydratedJob(app, { id: 'c', owner: 'user:1', decisions: [] }).execute(),
      /approvals\.mode.*resumable|approvals\.mode='resumable'|approvals\.mode="resumable"/
    )
  })

  test('requires approvals.secret', async ({ assert }) => {
    const { app, config } = makeAi()
    delete config.approvals?.secret
    await assert.rejects(() => hydratedJob(app, { id: 'c', owner: 'user:1', decisions: [] }).execute(), /approvals\.secret/)
  })

  test('requires durable ConversationStore unless approvals.allowVolatileStore', async ({ assert }) => {
    const blocked = makeAi({ durable: false, allowVolatileStore: false })
    await assert.rejects(
      () => hydratedJob(blocked.app, { id: 'c', owner: 'user:1', decisions: [] }).execute(),
      /durable|ConversationStore\.durable|allowVolatileStore/
    )

    const allowed = makeAi({ durable: false, allowVolatileStore: true })
    await hydratedJob(allowed.app, { id: 'c', owner: 'user:1', decisions: [] }).execute()
    assert.lengthOf(allowed.calls.resolveApprovals, 1)
  })

  test('ConversationStore.durable=true accepted', async ({ assert }) => {
    const { app, calls, conversations } = makeAi({ durable: true })
    assert.isTrue(conversations.store.durable)
    await hydratedJob(app, { id: 'c', owner: 'user:1', decisions: [] }).execute()
    assert.lengthOf(calls.resolveApprovals, 1)
  })

  test('ConversationConflictError propagates unchanged; classification preserved', async ({ assert }) => {
    const conflict = new ConversationConflictError('c1', 9)
    const { app } = makeAi({
      resolveApprovals: async () => { throw conflict },
    })

    try {
      await hydratedJob(app, { id: 'c1', owner: 'user:1', decisions: [] }).execute()
      assert.fail('expected ConversationConflictError')
    } catch (err) {
      assert.strictEqual(err, conflict)
      assert.instanceOf(err, ConversationConflictError)
      assert.equal((err as ConversationConflictError).conversationId, 'c1')
      assert.equal((err as ConversationConflictError).expectedVersion, 9)
      assert.equal((err as ConversationConflictError).code, 'E_AI_CONVERSATION_CONFLICT')
    }
  })
})
