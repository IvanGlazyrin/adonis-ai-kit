import type { Database } from '@adonisjs/lucid/database'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { AgentCostRecord } from '../budget/types.js'
import type { CostSink, CostSinkFn } from '../budget/types.js'
import { CostSinkError } from '../budget/cost_tracker.js'

/** Default table written by {@link LucidCostSink}. */
export const LLM_COST_RECORDS_TABLE = 'llm_cost_records'

/** One persisted cost row in `llm_cost_records`. */
export interface LlmCostRecord {
  id?: number
  agent_name: string
  provider: string | null
  model: string
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_write_tokens: number
  reasoning_tokens: number
  total_tokens: number
  cost_usd: number
  duration_ms: number
  conversation_id: string | null
  owner: string | null
  call_id: string | null
  run_id: string | null
  metadata: string | null
  created_at: Date | string | number
}

/** Options for {@link LucidCostSink}. */
export interface LucidCostSinkOptions {
  /** Lucid connection name. Default: the `Database` primary connection. */
  connection?: string
  /** Table to insert into. Default `'llm_cost_records'`. */
  table?: string
}

function metaString(record: AgentCostRecord, key: string): string | null {
  const value = record.metadata?.[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

/** Map an `AgentCostRecord` to a `llm_cost_records` row. */
export function llmCostRecordOf(record: AgentCostRecord, createdAt: Date = new Date()): LlmCostRecord {
  const provider = metaString(record, 'provider')
  const metadata =
    record.metadata !== undefined
      ? (() => {
          try {
            return JSON.stringify(record.metadata)
          } catch {
            return null
          }
        })()
      : null
  return {
    agent_name: record.agentName || 'unknown',
    provider,
    model: record.model,
    input_tokens: record.inputTokens,
    output_tokens: record.outputTokens,
    cache_read_tokens: record.cacheReadTokens ?? 0,
    cache_write_tokens: record.cacheWriteTokens ?? 0,
    reasoning_tokens: record.reasoningTokens ?? 0,
    total_tokens: record.totalTokens,
    cost_usd: record.costUsd,
    duration_ms: record.durationMs,
    conversation_id: metaString(record, 'conversationId'),
    owner: metaString(record, 'owner'),
    call_id: metaString(record, 'callId'),
    run_id: metaString(record, 'runId'),
    metadata,
    created_at: createdAt,
  }
}

/**
 * `CostSink` backed by `@adonisjs/lucid`, persisting every `AgentCostRecord` to `llm_cost_records`
 * ({@link LlmCostRecord}). `@adonisjs/lucid` is an optional peer.
 *
 * **No sink failure breaks `AiManager`.** A database error is wrapped in `CostSinkError` and re-thrown to the caller
 * of `record(...)`; `CostTracker` catches it (and any rejection of `sink`), logs it, and never fails the model call.
 * Pass `new LucidCostSink(db)` as `budget.sink` (or `new CostTracker({ sink: ... })`); `.sink` is a bound `CostSinkFn`.
 * Run `stubs/migrations/create_llm_cost_records_table.stub`.
 */
export class LucidCostSink implements CostSink {
  readonly table: string
  private readonly connection?: string

  constructor(
    private readonly db: Database,
    options: LucidCostSinkOptions = {}
  ) {
    this.table = options.table ?? LLM_COST_RECORDS_TABLE
    this.connection = options.connection
  }

  private client(): QueryClientContract | TransactionClientContract {
    return this.connection ? this.db.connection(this.connection) : this.db.connection()
  }

  /** Bound `CostSinkFn`; `(record) => Promise<void>`. */
  readonly sink: CostSinkFn = (record: AgentCostRecord) => this.record(record)

  /** `CostSink.record`. Insert one `llm_cost_records` row. Throws `CostSinkError` on failure. */
  async record(record: AgentCostRecord): Promise<void> {
    let row: LlmCostRecord
    try {
      row = llmCostRecordOf(record)
    } catch (err) {
      throw new CostSinkError('LucidCostSink could not serialize cost record', err)
    }
    try {
      await this.client().table(this.table).insert(row)
    } catch (err) {
      throw new CostSinkError(`LucidCostSink failed to insert into "${this.table}"`, err)
    }
  }
}

export type { CostSink, CostSinkFn }
export { CostSinkError } from '../budget/cost_tracker.js'
