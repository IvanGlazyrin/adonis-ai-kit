import { test } from '@japa/runner'
import { RunAgentJob, type RunAgentJobPayload, classifyAgentJobError, shouldRetryAgentJob } from '../../../src/queue/index.js'
import { ScopedAiManager, type RootAiManager } from '../../../src/index.js'
import type { GenerateTextResult } from '../../../src/index.js'
import { ConversationConflictError } from '../../../src/conversations/index.js'
import { fakeApiError } from '../../../src/testing/index.js'
import type { AiDefaults } from '../../../src/index.js'

const result: GenerateTextResult = {
  text: 'ok',
  usage: {
    inputTokens: 1,
    outputTokens: 1,
    totalTokens: 2,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    promptTokens: 1,
    completionTokens: 1,
  },
  finishReason: 'stop',
  provider: 'openai',
  model: 'm',
  responseMessages: [],
  status: 'completed',
  pendingApprovals: [],
  expiredApprovalIds: [],
  durationMs: 1,
}

function appWithAi(ai: unknown, keys: string[] = []) {
  const makeCalls: string[] = []
  const app = {
    container: {
      make: async (key: string) => {
        makeCalls.push(key)
        keys.push(key)
        if (key === 'ai') return ai
        throw new Error(`unexpected binding ${key}`)
      },
    },
  }
  return { app, makeCalls }
}

function hydratedJob(app: unknown, payload: RunAgentJobPayload): RunAgentJob {
  const job = new RunAgentJob(app)
  job.$hydrate(payload, {
    jobId: 'job1',
    name: 'RunAgentJob',
    attempt: 1,
    queue: 'default',
    priority: 5,
    acquiredAt: new Date(),
    stalledCount: 0,
  })
  return job
}

test.group('RunAgentJob', () => {
  test('conversation no longer accepts non-JSON `ConversationCallOptions.prepareHistory`; `ConversationCallOptions` remains in-process', ({ assert }) => {
    const conversation: NonNullable<RunAgentJobPayload['conversation']> = { id: 'c1', owner: 'user:1' }
    assert.deepEqual(conversation, { id: 'c1', owner: 'user:1' })
    // @ts-expect-error Queue JSON payload cannot carry `ConversationCallOptions.prepareHistory`; use in-process `AiManager`.
    conversation.prepareHistory = () => []
  })

  test('is a @adonisjs/queue-compatible Job named RunAgentJob with JobOptions + ScheduleBuilder + dispatch', ({ assert }) => {
    assert.equal(RunAgentJob.name, 'RunAgentJob')
    assert.isFunction(RunAgentJob.dispatch)
    assert.isFunction(RunAgentJob.schedule)
    assert.isFunction(RunAgentJob.dispatchMany)
    assert.isObject(RunAgentJob.options)
    assert.isFunction(RunAgentJob.prototype.$hydrate)
    assert.isFunction(RunAgentJob.prototype.execute)
    assert.isFunction(RunAgentJob.prototype.failed)
  })

  test('app.container.make("ai"); uses ScopedAiManager; forwards every payload field', async ({ assert }) => {
    const calls: Array<Record<string, unknown>> = []
    const scopeDefaults: AiDefaults[] = []
    const scoped = {
      generateText: async (options: Record<string, unknown>) => {
        calls.push(options)
        return result
      },
    }
    const ai = {
      withDefaults(defaults: AiDefaults) {
        scopeDefaults.push(defaults)
        return scoped
      },
      conversations: { store: { durable: true } },
      getConfig: () => ({ approvals: { mode: 'resumable' } }),
    }
    const { app, makeCalls } = appWithAi(ai)

    const payload: RunAgentJobPayload = {
      prompt: 'Summarize this',
      agentName: 'summarizer',
      provider: 'anthropic',
      model: 'claude-x',
      conversation: { id: 'c1', owner: 'user:42' },
      approvals: 'resumable',
      maxSteps: 5,
      metadata: { requestId: 'r1', nested: { ok: true } },
      system: 'Be concise',
      temperature: 0.25,
      maxOutputTokens: 1234,
    }

    await hydratedJob(app, payload).execute()

    assert.deepEqual(makeCalls, ['ai'])
    assert.lengthOf(calls, 1)
    const options = calls[0]
    assert.equal(options.prompt, 'Summarize this')
    assert.equal(options.agentName, 'summarizer')
    assert.equal(options.provider, 'anthropic')
    assert.equal(options.model, 'claude-x')
    assert.equal(options.approvals, 'resumable')
    assert.equal(options.maxSteps, 5)
    assert.deepEqual(options.metadata, { requestId: 'r1', nested: { ok: true } })
    assert.equal(options.system, 'Be concise')
    assert.equal(options.temperature, 0.25)
    assert.equal(options.maxOutputTokens, 1234)
    assert.equal((options.conversation as { id: string; owner: string }).id, 'c1')
    assert.equal((options.conversation as { id: string; owner: string }).owner, 'user:42')
    assert.lengthOf(scopeDefaults, 1)
    assert.deepEqual(scopeDefaults[0], {})
  })

  test('forwards the worker abort signal to the AI call', async ({ assert }) => {
    const calls: Record<string, unknown>[] = []
    const scoped = { generateText: async (options: Record<string, unknown>) => (calls.push(options), result) }
    const ai = { withDefaults: () => scoped }
    const { app } = appWithAi(ai)
    const controller = new AbortController()

    const job = new RunAgentJob(app)
    job.$hydrate(
      { prompt: 'x' },
      { jobId: 'job1', name: 'RunAgentJob', attempt: 1, queue: 'default', priority: 5, acquiredAt: new Date(), stalledCount: 0 },
      controller.signal
    )
    await job.execute()

    assert.strictEqual(calls[0].abortSignal, controller.signal)
  })

  test('accepts constructor app OR container injection; falls back to Adonis app service', async ({ assert }) => {
    const calls: string[] = []
    const scoped = { generateText: async () => result }
    const ai = { withDefaults: () => scoped }
    const container = { make: async (key: string) => (calls.push(key) === 1 && key === 'ai' ? ai : undefined) }

    const job = new RunAgentJob(container)
    job.$hydrate(
      { prompt: 'x' },
      { jobId: '1', name: 'RunAgentJob', attempt: 1, queue: 'default', priority: 5, acquiredAt: new Date(), stalledCount: 0 }
    )
    await job.execute()

    assert.deepEqual(calls, ['ai'])
  })

  test('omitted optional fields are not invented; conversation.owner is preserved', async ({ assert }) => {
    const calls: Record<string, unknown>[] = []
    const scoped = { generateText: async (options: Record<string, unknown>) => (calls.push(options), result) }
    const ai = { withDefaults: () => scoped }
    const { app } = appWithAi(ai)

    await hydratedJob(app, { prompt: 'hello' }).execute()
    await hydratedJob(app, { prompt: 'hello', conversation: { id: 'c', owner: 'user:1' } }).execute()

    for (const key of [
      'agentName',
      'provider',
      'model',
      'models',
      'approvals',
      'maxSteps',
      'metadata',
      'system',
      'temperature',
      'maxOutputTokens',
    ]) {
      assert.notProperty(calls[0], key, key)
    }
    assert.isUndefined(calls[0].conversation)
    assert.deepEqual(calls[1].conversation, { id: 'c', owner: 'user:1' })
  })

  test('explicit provider/model/models are never re-overridden', async ({ assert }) => {
    // Real ScopedAiManager merge path, with conflicting scoped defaults.
    let captured: Record<string, unknown> | undefined
    const root = {
      generateText: async (options: Record<string, unknown>) => {
        captured = options
        return result
      },
    } as unknown as RootAiManager
    const scopedAi = new ScopedAiManager(root, {
      provider: 'wrong-provider',
      model: 'wrong-model',
      models: ['wrong-chain'],
      agentName: 'wrong-agent',
      temperature: 0.99,
      maxOutputTokens: 1,
      maxSteps: 1,
      metadata: { base: true },
    })
    const { app } = appWithAi(scopedAi)

    await hydratedJob(app, {
      prompt: 'x',
      provider: 'openai',
      model: 'gpt-explicit',
      maxSteps: 4,
      metadata: { requestId: 'r' },
    }).execute()
    assert.equal(captured?.provider, 'openai')
    assert.equal(captured?.model, 'gpt-explicit')
    assert.isUndefined(captured?.models, 'explicit provider/model clears base models, no re-override')
    assert.equal(captured?.maxSteps, 4)
    assert.equal(captured?.agentName, 'wrong-agent', 'unrelated scoped defaults still apply')

    await hydratedJob(app, { prompt: 'x', models: ['openai/gpt-4o-mini'] }).execute()
    assert.deepEqual(captured?.models, ['openai/gpt-4o-mini'])
    assert.isUndefined(captured?.provider, 'explicit models clears scoped provider/model; none re-applied')
    assert.isUndefined(captured?.model, 'explicit models clears scoped provider/model; none re-applied')

    await hydratedJob(app, {
      prompt: 'x',
      provider: 'anthropic',
      model: 'claude',
      models: [{ providerID: 'anthropic', modelID: 'claude' }],
    }).execute()
    assert.equal(captured?.provider, 'anthropic')
    assert.equal(captured?.model, 'claude')
    assert.deepEqual(captured?.models, [{ providerID: 'anthropic', modelID: 'claude' }])
  })

  test('ConversationStore durability and approvals are exposed, not replaced', async ({ assert }) => {
    const conversationsStore = { durable: true }
    let seenApprovals: unknown
    const scoped = { generateText: async (options: { approvals?: unknown }) => (seenApprovals = options.approvals, result) }
    const ai = { withDefaults: () => scoped, conversations: { store: conversationsStore } }
    const { app } = appWithAi(ai)

    await hydratedJob(app, { prompt: 'x', approvals: 'resumable' }).execute()

    assert.equal(seenApprovals, 'resumable')
  })

  test('ConversationConflictError propagates unchanged', async ({ assert }) => {
    const conflict = new ConversationConflictError('c1', 3)
    const scoped = { generateText: async () => { throw conflict } }
    const ai = { withDefaults: () => scoped }
    const { app } = appWithAi(ai)

    try {
      await hydratedJob(app, { prompt: 'x' }).execute()
      assert.fail('expected ConversationConflictError')
    } catch (err) {
      assert.strictEqual(err, conflict)
      assert.instanceOf(err, ConversationConflictError)
    }
  })
})

test.group('classifyAgentJobError + shouldRetryAgentJob', () => {
  test('retryable provider errors are retryable; fatal request errors are not', ({ assert }) => {
    const rateLimited = fakeApiError(429, 'rate limited')
    const invalid = fakeApiError(400, 'invalid request')

    const rateLimitedClassification = classifyAgentJobError(rateLimited)
    assert.equal(rateLimitedClassification.kind, 'retryable')
    assert.equal(rateLimitedClassification.errorClass, 'rate_limit')
    assert.isTrue(shouldRetryAgentJob(rateLimited))

    const invalidClassification = classifyAgentJobError(invalid)
    assert.equal(invalidClassification.kind, 'fatal')
    assert.isFalse(shouldRetryAgentJob(invalid))
  })

  test('ConversationConflictError is classified without losing its type; secrets are not echoed', ({ assert }) => {
    const err = new ConversationConflictError('conversation-secret-id', 4)
    const classification = classifyAgentJobError(err)
    assert.equal(classification.errorClass, 'unknown')
    assert.equal(classification.kind, 'fatal')
    assert.notInclude(classification.reason, 'conversation-secret-id')
    assert.isFalse(shouldRetryAgentJob(err))
  })

  test('aborted work is not retryable', ({ assert }) => {
    const controller = new AbortController()
    controller.abort()
    assert.isFalse(shouldRetryAgentJob(fakeApiError(429), controller.signal))
    assert.equal(classifyAgentJobError(fakeApiError(429), controller.signal).kind, 'fatal')
  })
})
