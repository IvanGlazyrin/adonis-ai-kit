---
description: "Cost tracking and budget: the pluggable CostSink interface, LucidCostSink writing llm_cost_records, and maxRecords memory bounds."
---

# Cost tracking & budget

`CostTracker` (`adonis-ai-kit/budget`) records every call: tokens, USD cost, duration, per-agent/per-model totals.
`AiManager.getCostTracker()`. `config.budget` (`BudgetConfig`): `maxTokensPerRequest`, `maxCostPerRequestUsd`,
`defaultAgentName`, `pricing`, `enforce`, `sink`, `maxRecords`. `budget.enforce` stops a tool loop after the step
that crosses `maxTokensPerRequest`/`maxCostPerRequestUsd`. `CostTracker` `maxRecords` bounds memory (default 10_000,
`0` aggregates only); aggregates are not evicted. `BudgetEnforcer`, `stopOnBudget`, `budget.reserve`/`settle`/`release`
per-call `budget`, `BudgetExceededError`, `CostSink`, `CostSinkError` are unchanged. See also
[Token Budget & Live Cost](/guide/budget-and-cost).

## Cost sinks (`CostSink`)

```ts
export type CostSinkFn = (record: AgentCostRecord) => void | Promise<void>
export type CostSink = CostSinkFn | { record(record: AgentCostRecord): void | Promise<void> }
```

`CostTracker.sink` (`config.budget.sink`, read when the manager creates its own tracker) is called for every recorded
entry. It may be async but is **not awaited**; a thrown error / rejection is logged and **never breaks the caller**;
`CostSinkError` (`E_AI_COST_SINK_ERROR`) is used to wrap sink failures. **No sink failure breaks `AiManager`.**
`sink`, `maxRecords`, `enforce`, `CostTracker`, `CostTracker.sink` are preserved.

## `LucidCostSink` — `llm_cost_records`

`@adonisjs/lucid` is an optional peer. `LucidCostSink` (`adonis-ai-kit/lucid`) is a `CostSink` inserting one
`llm_cost_records` row per call (`LlmCostRecord`): `agent_name`, `provider`, `model`, `input_tokens`,
`output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `reasoning_tokens`, `total_tokens`, `cost_usd`,
`duration_ms`, `conversation_id`, `owner`, `call_id`, `run_id`, `metadata` (JSON), `created_at`. `provider`/
`conversationId`/`owner`/`callId`/`runId` are read from `record.metadata`. `connection`, `table` options.
`.record(record)`, `.sink` (bound `CostSinkFn`); DB failures are wrapped in `CostSinkError`; `CostTracker` swallows
them. Lucid sink failure never breaks `AiManager`.

```ts
import { LucidCostSink } from 'adonis-ai-kit/lucid'

const db = await app.container.make('lucid.db')
const sink = new LucidCostSink(db, { connection: 'pg' })
// config/ai.ts
export default defineConfig({ /* ... */ budget: { sink, maxRecords: 1_000, enforce: true } })
```

Migration stub `stubs/migrations/create_llm_cost_records_table.stub` (`llm_cost_records`, `BaseSchema`,
`@adonisjs/lucid/schema`, `migration:run`, `@adonisjs/lucid` `migration`); `@adonisjs/lucid` `Database`. Run
`node ace migration:run` (register `@adonisjs/lucid/commands`).
