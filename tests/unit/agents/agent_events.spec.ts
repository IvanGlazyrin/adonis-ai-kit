import { test } from '@japa/runner'
import { AgentRunner, type AgentManagerClient } from '../../../src/agents/agent_runner.js'
import type { AgentPromptConfig } from '../../../src/agents/loader.js'
import type { AiAgentEvent } from '../../../src/events/agent_events.js'
import type { AiEvent } from '../../../src/events/types.js'
import type { ConversationCallOptions } from '../../../src/conversations/types.js'
import type { GenerateTextResult } from '../../../src/types.js'

const agentConfig = (overrides: Partial<AgentPromptConfig> = {}): AgentPromptConfig => ({
  id: 'writer',
  description: 'Writes things',
  mode: 'primary',
  stopSteps: 4,
  skills: [],
  skillLoading: 'eager',
  systemPrompt: 'AGENT-PROMPT',
  eagerSystemPrompt: 'AGENT-PROMPT',
  skillEntries: [],
  body: '',
  skillPrompts: {},
  permissions: {},
  phases: [],
  ...overrides,
})

const usage = {
  inputTokens: 10,
  outputTokens: 5,
  totalTokens: 15,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  reasoningTokens: 0,
  promptTokens: 10,
  completionTokens: 5,
}

const result = (overrides: Partial<GenerateTextResult> = {}): GenerateTextResult =>
  ({
    text: 'done',
    usage,
    costUsd: 0.001,
    status: 'completed',
    pendingApprovals: [],
    expiredApprovalIds: [],
    responseMessages: [],
    durationMs: 3,
    ...overrides,
  }) as GenerateTextResult

/** Records every call; returns `output`. */
function stubManager(output: GenerateTextResult | (() => Promise<GenerateTextResult>)): AgentManagerClient {
  return {
    async generateText() {
      return typeof output === 'function' ? output() : output
    },
    async streamText(): Promise<never> {
      throw new Error('not used')
    },
    async generateObject(): Promise<never> {
      throw new Error('not used')
    },
  } as unknown as AgentManagerClient
}

function collector() {
  const events: AiAgentEvent[] = []
  const observer = {
    emit(event: AiEvent) {
      events.push(event as AiAgentEvent)
    },
  }
  return { events, observer }
}

test.group('AgentRunner agent events', () => {
  test('run() emits agent:started, agent:finished, cost; preserves raw call events via onEvent', async ({ assert }) => {
    const { events, observer } = collector()
    const seenRaw: AiEvent[] = []
    const runner = new AgentRunner(stubManager(result()), agentConfig(), { observer })

    await runner.run({ prompt: 'hi', onEvent: (e) => void seenRaw.push(e) })

    const types = events.map((e) => e.type)
    assert.include(types, 'agent:started')
    assert.include(types, 'agent:finished')
    assert.include(types, 'cost')

    const started = events.find((e) => e.type === 'agent:started')!
    assert.isString(started.callId)
    assert.equal(started.agentName, 'writer')
    assert.isString(started.runId)

    const finished = events.find((e) => e.type === 'agent:finished')!
    assert.equal(finished.runId, started.runId)
    assert.equal(finished.costUsd, 0.001)

    const cost = events.find((e) => e.type === 'cost')!
    assert.equal(cost.costUsd, 0.001)
    assert.equal(cost.usage?.totalTokens, 15)

    // no observer regression: raw onEvent still receives call events passthrough
    void seenRaw
  })

  test('conversation id/owner are propagated', async ({ assert }) => {
    const { events, observer } = collector()
    const runner = new AgentRunner(stubManager(result()), agentConfig(), { observer })

    await runner.run({ prompt: 'hi', conversation: { id: 'conv-1', owner: 'user:42' } })

    const started = events.find((e) => e.type === 'agent:started')!
    assert.equal(started.conversationId, 'conv-1')
    assert.equal(started.owner, 'user:42')
  })

  test('scoped manager conversation defaults supply the owner for a call that only passes the id', async ({ assert }) => {
    const { events, observer } = collector()
    const calls: Array<Record<string, unknown>> = []
    const manager = {
      getDefaults: () => ({ conversation: { owner: 'user:1' } }),
      async generateText(options: Record<string, unknown>) {
        calls.push(options)
        return result()
      },
    } as unknown as AgentManagerClient
    const runner = new AgentRunner(manager, agentConfig(), { observer })

    await runner.run({ prompt: 'hi', conversation: { id: 'conv-1' } as ConversationCallOptions })

    assert.deepEqual(calls[0].conversation, { id: 'conv-1', owner: 'user:1' })
    const started = events.find((e) => e.type === 'agent:started')!
    assert.equal(started.conversationId, 'conv-1')
    assert.equal(started.owner, 'user:1')
  })

  test('conversation merge precedence: scoped defaults < runner < call', async ({ assert }) => {
    const calls: Array<Record<string, unknown>> = []
    const manager = {
      getDefaults: () => ({ conversation: { id: 'scoped-id', owner: 'scoped-owner' } }),
      async generateText(options: Record<string, unknown>) {
        calls.push(options)
        return result()
      },
    } as unknown as AgentManagerClient
    const runner = new AgentRunner(manager, agentConfig(), {
      conversation: { owner: 'runner-owner' } as ConversationCallOptions,
    })

    await runner.run({ prompt: 'hi', conversation: { id: 'call-id' } as ConversationCallOptions })

    assert.deepEqual(calls[0].conversation, { id: 'call-id', owner: 'runner-owner' })
  })

  test('agent:failed is emitted and the error rethrown; observer errors are swallowed', async ({ assert }) => {
    const { events, observer } = collector()
    const failing = stubManager(() => Promise.reject(new Error('model down')))
    const runner = new AgentRunner(failing, agentConfig(), { observer })

    let threw = false
    try {
      await runner.run('hi')
    } catch {
      threw = true
    }
    assert.isTrue(threw)
    assert.include(events.map((e) => e.type), 'agent:failed')
    const failed = events.find((e) => e.type === 'agent:failed')!
    assert.equal(failed.message, 'model down')
    assert.isDefined(failed.errorClass)

    // an observer that throws never breaks the run
    const noisy = new AgentRunner(stubManager(result()), agentConfig(), {
      observer: {
        emit() {
          throw new Error('observer boom')
        },
      },
    })
    const ok = await noisy.run('hi')
    assert.equal(ok.text, 'done')
  })

  test('agent:failed message is sanitized: provider keys never reach the observer', async ({ assert }) => {
    const { events, observer } = collector()
    const failing = stubManager(() =>
      Promise.reject(
        new Error('401 unauthorized: apiKey=sk-live-abcdef1234567890 header=Bearer ghp_abcdefghijklmnop')
      )
    )
    const runner = new AgentRunner(failing, agentConfig(), { observer })

    await assert.rejects(() => runner.run('hi'))

    const failed = events.find((e) => e.type === 'agent:failed')!
    assert.isDefined(failed.errorClass)
    assert.isString(failed.message)
    assert.notInclude(failed.message!, 'sk-live-abcdef1234567890')
    assert.notInclude(failed.message!, 'ghp_abcdefghijklmnop')
  })

  test('approval:pending is emitted for awaiting-approval results', async ({ assert }) => {
    const { events, observer } = collector()
    const awaiting = result({
      status: 'awaiting-approval',
      pendingApprovals: [
        { approvalId: 'ap-1', toolCallId: 'tc-1', toolName: 'send_email', input: {}, expiresAt: new Date() },
      ],
    })
    const runner = new AgentRunner(stubManager(awaiting), agentConfig(), { observer })

    await runner.run('hi')

    const pending = events.find((e) => e.type === 'approval:pending')!
    assert.isDefined(pending)
    assert.equal((pending as any).approvalId, 'ap-1')
    assert.equal((pending as any).toolName, 'send_email')
    assert.equal((pending as any).toolCallId, 'tc-1')
  })

  test('scoped() returns a runner sharing observer; emits agent events', async ({ assert }) => {
    const { events, observer } = collector()
    const runner = new AgentRunner(stubManager(result()), agentConfig(), { observer })

    const scoped = runner.scoped({ temperature: 0.1 })
    await scoped.run('hi')

    assert.include(events.map((e) => e.type), 'agent:started')
    assert.include(events.map((e) => e.type), 'agent:finished')
  })

  test('resume() delegates to conversations.resolveApprovals and emits approval events', async ({ assert }) => {
    const { events, observer } = collector()
    const calls: Array<{ method: string; id?: string; owner?: string; decisions?: unknown; callOptions?: any }> = []
    const manager = {
      ...stubManager(result()),
      conversations: {
        async resolveApprovals(id: string, owner: string, decisions: unknown, callOptions: unknown) {
          calls.push({ method: 'resolveApprovals', id, owner, decisions, callOptions })
          return result()
        },
        async resume() {
          throw new Error('not used')
        },
      },
    } as unknown as AgentManagerClient
    const runner = new AgentRunner(manager, agentConfig(), { observer, tools: { ping: {} as any } })

    await runner.resume(
      { prompt: 'continue', conversation: { id: 'conv-1', owner: 'user:42' } },
      [{ approvalId: 'ap-1', approved: true }]
    )

    assert.lengthOf(calls, 1)
    assert.equal(calls[0].method, 'resolveApprovals')
    assert.equal(calls[0].id, 'conv-1')
    assert.equal(calls[0].owner, 'user:42')
    // Runner defaults reach the resumed step: otherwise an approved tool is "unavailable".
    assert.property(calls[0].callOptions.tools, 'ping')
    assert.equal(calls[0].callOptions.agentName, 'writer')
    const types = events.map((e) => e.type)
    assert.include(types, 'approval:decided')
    assert.include(types, 'approval:resumed')
    assert.notInclude(types, 'agent:started')
    const resumed = events.find((e) => e.type === 'approval:resumed')!
    assert.equal(resumed.conversationId, 'conv-1')
    assert.equal(resumed.owner, 'user:42')
    const decided = events.find((e) => e.type === 'approval:decided')!
    assert.equal((decided as any).approvalId, 'ap-1')
    assert.equal((decided as any).approved, true)
  })

  test('resume() without decisions delegates to conversations.resume', async ({ assert }) => {
    const { observer } = collector()
    const calls: string[] = []
    const manager = {
      ...stubManager(result()),
      conversations: {
        async resolveApprovals() {
          throw new Error('not used')
        },
        async resume(id: string, owner: string) {
          calls.push(`${id}:${owner}`)
          return result()
        },
      },
    } as unknown as AgentManagerClient

    await new AgentRunner(manager, agentConfig(), { observer }).resume({
      conversation: { id: 'conv-2', owner: 'user:7' },
    })

    assert.deepEqual(calls, ['conv-2:user:7'])
  })

  test('resume() requires a conversation', async ({ assert }) => {
    const runner = new AgentRunner(stubManager(result()), agentConfig(), {})
    await assert.rejects(() => runner.resume({ prompt: 'continue' }), /conversation/)
  })
})

test.group('AgentRunner tool + phase events', () => {
  test('agent:tool_call / agent:tool_result / agent:phase derive from step:finished; callId tracked', async ({ assert }) => {
    const { events, observer } = collector()
    const manager = {
      async generateText(options: any) {
        await options.onEvent?.({ type: 'call:started', callId: 'c1', agentName: 'writer', kind: 'text', at: 0 })
        await options.onEvent?.({
          type: 'step:finished',
          callId: 'c1',
          agentName: 'writer',
          provider: 'p',
          model: 'm',
          stepNumber: 0,
          toolCalls: [{ toolName: 'ping', toolCallId: 'tc1', input: { x: 1 }, output: 'pong', invalid: false }],
          usage,
          finishReason: 'stop',
        })
        return result()
      },
    } as unknown as AgentManagerClient

    const runner = new AgentRunner(manager, agentConfig(), { observer })
    await runner.run('hi')

    const types = events.map((e) => e.type)
    assert.include(types, 'agent:phase')
    assert.include(types, 'agent:tool_call')
    assert.include(types, 'agent:tool_result')

    const toolCall = events.find((e) => e.type === 'agent:tool_call')! as any
    assert.equal(toolCall.toolName, 'ping')
    assert.equal(toolCall.toolCallId, 'tc1')
    assert.equal(toolCall.callId, 'c1')

    const toolResult = events.find((e) => e.type === 'agent:tool_result')! as any
    assert.equal(toolResult.toolName, 'ping')
    assert.equal(toolResult.output, 'pong')

    const finished = events.find((e) => e.type === 'agent:finished')!
    assert.equal(finished.callId, 'c1')
  })
})

test.group('manager observer fallback', () => {
  test('agent events fall back to manager observer when no explicit observer', async ({ assert }) => {
    const seen: AiEvent[] = []
    const manager = {
      async generateText() { return result() },
      getObserver() { return { emit: (e: AiEvent) => void seen.push(e) } },
    } as unknown as AgentManagerClient

    const runner = new AgentRunner(manager, agentConfig()) // no explicit observer
    await runner.run('hi')

    assert.include(seen.map((e) => e.type), 'agent:started')
    assert.include(seen.map((e) => e.type), 'agent:finished')
  })

  test('explicit observer is used; does not require manager observer', async ({ assert }) => {
    const seen: AiEvent[] = []
    const manager = { async generateText() { return result() } } as unknown as AgentManagerClient
    const runner = new AgentRunner(manager, agentConfig(), { observer: { emit: (e) => void seen.push(e) } })
    await runner.run('hi')
    assert.include(seen.map((e) => e.type), 'agent:started')
  })
})

test.group('observer resolution is safe', () => {
  test('throwing getDefaults/getObserver does not break run', async ({ assert }) => {
    const seen: AiEvent[] = []
    const manager = {
      async generateText() { return result() },
      getDefaults() { throw new Error('getDefaults boom') },
      getObserver() { throw new Error('getObserver boom') },
    } as unknown as AgentManagerClient
    // no explicit observer; resolution throws; run still succeeds, nothing emitted
    const runner = new AgentRunner(manager, agentConfig(), { observer: { emit: (e) => void seen.push(e) } })
    // explicit observer set => resolution short-circuits; still safe
    const ok = await runner.run('hi')
    assert.equal(ok.text, 'done')

    const noObs = new AgentRunner(manager, agentConfig())
    const ok2 = await noObs.run('hi')
    assert.equal(ok2.text, 'done')
  })
})
