import { test } from '@japa/runner'
import { LucidCostSink, LLM_COST_RECORDS_TABLE, CostSinkError, llmCostRecordOf } from '../../../src/lucid/index.js'
import type { AgentCostRecord } from '../../../src/budget/types.js'
import { CostTracker } from '../../../src/budget/cost_tracker.js'
import { AiManager } from '../../../src/ai_manager.js'
import { defineConfig } from '../../../src/define_config.js'
import { fakeProvider, fakeModel } from '../../../src/testing/index.js'
import { createTestDatabase, type TestDatabaseHandle } from './helpers.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {} }

const record: AgentCostRecord = {
  agentName: 'support',
  model: 'gpt-x',
  inputTokens: 100,
  outputTokens: 20,
  cacheReadTokens: 5,
  cacheWriteTokens: 3,
  reasoningTokens: 2,
  totalTokens: 120,
  durationMs: 42,
  costUsd: 0.00123,
  timestamp: 1_700_000_000_000,
  metadata: { provider: 'openai', conversationId: 'conv1', owner: 'user:42', callId: 'c1', runId: 'r1', extra: true },
}

async function createCostTable(db: any) {
  await db.connection().schema.createTable(LLM_COST_RECORDS_TABLE, (table: any) => {
    table.increments('id').primary()
    table.string('agent_name').notNullable()
    table.string('provider').nullable()
    table.string('model').notNullable()
    table.integer('input_tokens').notNullable().defaultTo(0)
    table.integer('output_tokens').notNullable().defaultTo(0)
    table.integer('cache_read_tokens').notNullable().defaultTo(0)
    table.integer('cache_write_tokens').notNullable().defaultTo(0)
    table.integer('reasoning_tokens').notNullable().defaultTo(0)
    table.integer('total_tokens').notNullable().defaultTo(0)
    table.double('cost_usd').notNullable().defaultTo(0)
    table.integer('duration_ms').notNullable().defaultTo(0)
    table.string('conversation_id').nullable()
    table.string('owner').nullable()
    table.string('call_id').nullable()
    table.string('run_id').nullable()
    table.text('metadata').nullable()
    table.timestamp('created_at').notNullable()
  })
}

test.group('LucidCostSink', (group) => {
  let handle: TestDatabaseHandle
  group.each.setup(async () => {
    handle = await createTestDatabase()
    await createCostTable(handle.db)
    return () => handle.close()
  })

  test('writes an llm_cost_records row; LlmCostRecord; CostSink', async ({ assert }) => {
    const sink = new LucidCostSink(handle.db)
    assert.equal(sink.table, 'llm_cost_records')
    await sink.record(record)

    const rows = (await handle.db.connection().from(LLM_COST_RECORDS_TABLE).select('*')) as any[]
    assert.lengthOf(rows, 1)
    const row = rows[0]
    assert.equal(row.agent_name, 'support')
    assert.equal(row.provider, 'openai')
    assert.equal(row.model, 'gpt-x')
    assert.equal(Number(row.input_tokens), 100)
    assert.equal(Number(row.output_tokens), 20)
    assert.equal(Number(row.cache_read_tokens), 5)
    assert.equal(Number(row.cache_write_tokens), 3)
    assert.equal(Number(row.reasoning_tokens), 2)
    assert.equal(Number(row.total_tokens), 120)
    assert.closeTo(Number(row.cost_usd), 0.00123, 1e-9)
    assert.equal(Number(row.duration_ms), 42)
    assert.equal(row.conversation_id, 'conv1')
    assert.equal(row.owner, 'user:42')
    assert.equal(row.call_id, 'c1')
    assert.equal(row.run_id, 'r1')
    assert.include(JSON.parse(row.metadata), { provider: 'openai', extra: true })
  })

  test('usable as CostTracker.sink (CostSink); .sink bound', async ({ assert }) => {
    const sink = new LucidCostSink(handle.db)
    const tracker = new CostTracker({ sink, logger: quiet })
    tracker.record({ agentName: 'a', model: 'm', inputTokens: 1, outputTokens: 1, totalTokens: 2, durationMs: 1 })
    await new Promise<void>((r) => setImmediate(r))
    const rows = (await handle.db.connection().from(LLM_COST_RECORDS_TABLE).select('*')) as any[]
    assert.lengthOf(rows, 1)

    const tracker2 = new CostTracker({ sink: sink.sink, logger: quiet })
    tracker2.record({ agentName: 'a', model: 'm', inputTokens: 1, outputTokens: 1, totalTokens: 2, durationMs: 1 })
    await new Promise<void>((r) => setImmediate(r))
    const rows2 = (await handle.db.connection().from(LLM_COST_RECORDS_TABLE).select('*')) as any[]
    assert.lengthOf(rows2, 2)
  })

  test('a sink failure is wrapped in CostSinkError', async ({ assert }) => {
    const sink = new LucidCostSink(handle.db, { table: 'missing_table' })
    let err: any
    try {
      await sink.record(record)
    } catch (e) {
      err = e
    }
    assert.isDefined(err)
    assert.instanceOf(err, CostSinkError)
  })

  test('no sink failure breaks AiManager', async ({ assert }) => {
    const ai = new AiManager(
      defineConfig({
        default: 'main',
        providers: { main: fakeProvider(fakeModel([{ text: 'ok' }])) },
        catalog: { autoPricing: false },
        budget: { sink: new LucidCostSink(handle.db, { table: 'missing_table' }) },
      }),
      quiet
    )
    const result = await ai.generateText({ prompt: 'hi' })
    assert.equal(result.text, 'ok')
  })

  test('llmCostRecordOf maps metadata; created_at', ({ assert }) => {
    const row = llmCostRecordOf(record, new Date(0))
    assert.equal(row.agent_name, 'support')
    assert.equal(row.provider, 'openai')
    assert.equal(row.conversation_id, 'conv1')
    assert.equal(row.owner, 'user:42')
    assert.deepEqual(new Date(row.created_at).getTime(), 0)
  })
})
