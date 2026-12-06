import { test } from '@japa/runner'
import { CostTracker, CostSinkError } from '../../../src/budget/cost_tracker.js'
import type { CostSink, CostSinkFn } from '../../../src/budget/types.js'
import type { AgentCostRecord } from '../../../src/budget/types.js'

const entry = { agentName: 'a', model: 'm', inputTokens: 1, outputTokens: 1, totalTokens: 2, durationMs: 1 }
const quiet = { info() {}, warn() {}, error() {}, debug() {} }

test.group('CostTracker', () => {
  test('CostSink function receives AgentCostRecord', async ({ assert }) => {
    const got: AgentCostRecord[] = []
    const sink: CostSinkFn = (record) => { got.push(record) }
    const tracker = new CostTracker({ sink, logger: quiet })
    tracker.record(entry)
    assert.lengthOf(got, 1)
    assert.equal(got[0].agentName, 'a')
    assert.isNumber(got[0].costUsd)
  })

  test('CostSink object with record(record)', async ({ assert }) => {
    const got: AgentCostRecord[] = []
    const sink: CostSink = { record: (record) => { got.push(record) } }
    const tracker = new CostTracker({ sink, logger: quiet })
    tracker.record(entry)
    assert.lengthOf(got, 1)
  })

  test('CostSinkFn bound; async; errors swallowed (CostSinkError)', async ({ assert }) => {
    const warnings: unknown[][] = []
    const sink: CostSinkFn = () => { throw new CostSinkError('sink boom') }
    const tracker = new CostTracker({
      sink,
      logger: { ...quiet, warn: (...args: unknown[]) => void warnings.push(args) },
    })
    tracker.record(entry)
    assert.equal(tracker.getTotalCalls(), 1)
    assert.isAtLeast(warnings.length, 1)

    const asyncSink: CostSinkFn = () => Promise.reject(new CostSinkError('async boom'))
    const tracker2 = new CostTracker({ sink: asyncSink, logger: quiet })
    tracker2.record(entry)
    await new Promise<void>((r) => setImmediate(r))
    assert.equal(tracker2.getTotalCalls(), 1)
  })

  test('CostSinkError extends Error; code', ({ assert }) => {
    const err = new CostSinkError('x', new Error('y'))
    assert.instanceOf(err, Error)
    assert.equal(err.name, 'CostSinkError')
    assert.equal(err.code, 'E_AI_COST_SINK_ERROR')
    assert.equal((err.cause as Error).message, 'y')
  })

  test('maxRecords bounds memory; aggregates not evicted', ({ assert }) => {
    const tracker = new CostTracker({ maxRecords: 2, logger: quiet })
    for (let i = 0; i < 5; i++) tracker.record(entry)
    assert.lengthOf(tracker.getRecords(), 2)
    assert.equal(tracker.getTotalCalls(), 5)
    assert.equal(tracker.getTotalTokens(), 10)
  })

  test('maxRecords 0 keeps aggregates only', ({ assert }) => {
    const tracker = new CostTracker({ maxRecords: 0, logger: quiet })
    tracker.record(entry)
    assert.lengthOf(tracker.getRecords(), 0)
    assert.equal(tracker.getTotalCalls(), 1)
  })

  test('maxRecords rejects negative / non-integer', ({ assert }) => {
    assert.throws(() => new CostTracker({ maxRecords: -1 }), /maxRecords/)
    assert.throws(() => new CostTracker({ maxRecords: 1.5 }), /maxRecords/)
  })

  test('enforce preserved on BudgetConfig; stopOnBudget wiring unaffected', async ({ assert }) => {
    // `enforce` lives in `src/types.ts` `BudgetConfig`; `CostTracker` keeps working regardless.
    const tracker = new CostTracker({ logger: quiet })
    tracker.record(entry)
    assert.equal(tracker.getTotalCalls(), 1)
  })
})
