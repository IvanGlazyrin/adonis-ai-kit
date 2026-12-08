import { test } from '@japa/runner'
import { Locator, QueueManager, Worker } from '@adonisjs/queue'
import { FakeAdapter } from '@boringnode/queue/drivers/fake_adapter'
import { RunAgentJob } from '../../../src/queue/index.js'
import type { GenerateTextResult } from '../../../src/types.js'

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

function queueConfig(adapter: FakeAdapter, app: unknown) {
  return {
    default: 'fake',
    adapters: { fake: () => adapter },
    autoLoadJobs: false,
    jobFactory: (JobClass: new (...args: any[]) => unknown) => new JobClass(app),
  } as any
}

/** Drive the real worker until the dispatched job is finalized (`completed` covers success and failed handling). */
async function drain(worker: Worker, cycles: string[] = []): Promise<string[]> {
  for (let i = 0; i < 5; i++) {
    const cycle = await worker.processCycle(['default'])
    if (!cycle) break
    cycles.push(cycle.type)
    if (cycle.type === 'completed') break
  }
  return cycles
}

test.group('RunAgentJob through the real queue worker', (group) => {
  group.each.teardown(async () => {
    Locator.clear()
    await QueueManager.destroy().catch(() => undefined)
  })

  test('dispatch -> worker processCycle -> execute', async ({ assert }) => {
    const adapter = new FakeAdapter()
    const calls: unknown[] = []
    const ai = {
      withDefaults: () => ({
        generateText: async (options: unknown) => {
          calls.push(options)
          return result
        },
      }),
    }
    const app = { container: { make: async (key: string) => (key === 'ai' ? ai : undefined) } }
    const config = queueConfig(adapter, app)

    await QueueManager.init(config)
    Locator.register('RunAgentJob', RunAgentJob as any)
    await RunAgentJob.dispatch({ prompt: 'worker' })
    assert.lengthOf(adapter.getPushedJobs(), 1)

    const worker = new Worker(config)
    let cycles: string[]
    try {
      cycles = await drain(worker)
    } finally {
      await worker.stop()
    }

    assert.include(cycles, 'completed')
    assert.lengthOf(calls, 1)
  })

  test('worker lifecycle calls failed() when execute() throws', async ({ assert }) => {
    const adapter = new FakeAdapter()
    const calls: unknown[] = []
    const ai = { withDefaults: () => ({ generateText: async (options: unknown) => (calls.push(options), result) }) }
    const app = { container: { make: async (key: string) => (key === 'ai' ? ai : undefined) } }
    const config = queueConfig(adapter, app)

    const originalFailed = RunAgentJob.prototype.failed
    const failures: Error[] = []
    RunAgentJob.prototype.failed = async function (error: Error) {
      failures.push(error)
      return originalFailed?.call(this, error)
    }

    try {
      await QueueManager.init(config)
      Locator.register('RunAgentJob', RunAgentJob as any)
      await RunAgentJob.dispatch({ prompt: '' }) // invalid payload: execute() throws before calling ai
      const worker = new Worker(config)
      try {
        await drain(worker)
      } finally {
        await worker.stop()
      }
    } finally {
      RunAgentJob.prototype.failed = originalFailed
    }

    assert.lengthOf(failures, 1)
    assert.equal((failures[0] as { code?: string }).code, 'E_AI_INVALID_ARGUMENT')
    assert.lengthOf(calls, 0)
  })
})
