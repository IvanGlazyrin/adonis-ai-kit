---
description: "Track spend live: USD cost from models.dev pricing, the CostTracker ring buffer, and atomic pre-flight token budget enforcement."
---

# Token Budget & Live Cost

Financial visibility and token budget enforcement prevent runaway costs in AI microservices.

---

## Live USD Cost Calculations

Every invocation computes its cost when pricing for the model is known:

```ts
const response = await ai.generateText({ prompt: 'Draft press release' })

console.log(response.costUsd) // e.g. 0.00342 (undefined when no pricing is known)
```

Prices (USD per 1M tokens) come from the `models.dev` catalog (`catalog.autoPricing`, default on) or `config.budget.pricing`:

```ts
// config/ai.ts
budget: {
  pricing: {
    'my-model': { input: 3, output: 15, cacheReadCostPer1M: 0.3, cacheWriteCostPer1M: 3.75 },
  },
}
```

The calculation accounts for:
- Input tokens (cached tokens excluded).
- Output tokens.
- Cache reads and writes (at `cacheReadCostPer1M` / `cacheWriteCostPer1M`, else at the input rate).
- Reasoning tokens (at `reasoningCostPer1M` when set, else at the output rate).

---

## CostTracker (Ring Buffer)

The manager's `CostTracker` records every call inside a fixed-size ring buffer:

```ts
import ai from 'adonis-ai-kit/services/main'

const tracker = ai.getCostTracker()

console.log(tracker.getTotalCost())   // USD
console.log(tracker.getTotalTokens())
console.log(tracker.getByAgent()['support-bot']) // { tokens, cost, calls, avgDurationMs, totalDurationMs }
console.log(tracker.getByModel())
```

A standalone tracker is created with `new CostTracker({ maxRecords: 10_000, pricing, sink })` from `adonis-ai-kit/budget`. Memory stays bounded by `maxRecords` (default 10,000) under sustained load, while the running aggregates stay exact.

`config.budget` (`BudgetConfig`) accepts `maxTokensPerRequest`, `maxCostPerRequestUsd`, `defaultAgentName`, `pricing`, `enforce`, `sink` and `maxRecords`. `maxRecords: 0` keeps aggregates only; aggregates are never evicted. `budget.enforce` stops a tool loop after the step that crosses `maxTokensPerRequest` / `maxCostPerRequestUsd`.

### Persisting cost records

The manager builds its own tracker from `config.budget`, so `sink` and `maxRecords` work without constructing anything by hand:

```ts
// config/ai.ts
import db from '@adonisjs/lucid/services/db'
import { defineConfig } from 'adonis-ai-kit'

export default defineConfig({
  // ...
  budget: {
    maxRecords: 1_000, // records kept in memory; 0 keeps aggregates only
    sink: async (record) => {
      await db.table('ai_cost_records').insert({
        agent_name: record.agentName,
        provider: record.metadata?.provider,
        model: record.model,
        input_tokens: record.inputTokens,
        output_tokens: record.outputTokens,
        cache_read_tokens: record.cacheReadTokens,
        cache_write_tokens: record.cacheWriteTokens,
        reasoning_tokens: record.reasoningTokens,
        total_tokens: record.totalTokens,
        cost_usd: record.costUsd,
        duration_ms: record.durationMs,
        created_at: new Date(record.timestamp),
      })
    },
  },
})
```

The sink gets one record per call, with the provider in `metadata.provider`. It is not awaited, so a slow database never slows a model call. A thrown error or a rejected promise is logged with `logger.warn` and does not fail the call, which also means a failed insert is lost; retry inside the sink if you need that. `sink` and `maxRecords` are read only when the manager creates its own `CostTracker`; a tracker you pass to `new AiManager(...)` is used as given.

### Cost sinks (`CostSink`)

```ts
export type CostSinkFn = (record: AgentCostRecord) => void | Promise<void>
export type CostSink = CostSinkFn | { record(record: AgentCostRecord): void | Promise<void> }
```

`CostTracker.sink` (`config.budget.sink`, read when the manager creates its own tracker) is called for every recorded
entry. It may be async but is **not awaited**; a thrown error / rejection is logged and **never breaks the caller**;
`CostSinkError` (`E_AI_COST_SINK_ERROR`) is used to wrap sink failures. **No sink failure breaks `AiManager`.**

### `LucidCostSink` - `llm_cost_records`

`@adonisjs/lucid` is an optional peer. `LucidCostSink` (`adonis-ai-kit/lucid`) is a `CostSink` inserting one
`llm_cost_records` row per call (`LlmCostRecord`): `agent_name`, `provider`, `model`, `input_tokens`,
`output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `reasoning_tokens`, `total_tokens`, `cost_usd`,
`duration_ms`, `conversation_id`, `owner`, `call_id`, `run_id`, `metadata` (JSON), `created_at`. `provider` /
`conversationId` / `owner` / `callId` / `runId` are read from `record.metadata`. `connection` and `table` options.
`.record(record)`, `.sink` (bound `CostSinkFn`); DB failures are wrapped in `CostSinkError`; `CostTracker` swallows
them. A Lucid sink failure never breaks `AiManager`.

```ts
import { LucidCostSink } from 'adonis-ai-kit/lucid'

const db = await app.container.make('lucid.db')
const sink = new LucidCostSink(db, { connection: 'pg' })
// config/ai.ts
export default defineConfig({ /* ... */ budget: { sink, maxRecords: 1_000, enforce: true } })
```

The migration stub is `stubs/migrations/create_llm_cost_records_table.stub` (`llm_cost_records`, `BaseSchema`,
`@adonisjs/lucid/schema`). Run `node ace migration:run` (register `@adonisjs/lucid/commands`).

### Usage helpers

`normalizeUsage(raw)`, `sumUsage(items)` and `EMPTY_USAGE` are exported from `adonis-ai-kit`. They turn AI SDK usage (v7 or legacy field names) into one `TokenUsage` shape, cache and reasoning tokens included, so your own code does not need to re-implement it.

---

## Atomic Token Budget Enforcement

In concurrent Node.js web applications, `canAgentContinue()` followed by an LLM call is racy. The `BudgetEnforcer` (one instance per session) provides pre-flight atomic reservations:

```ts
import { BudgetEnforcer } from 'adonis-ai-kit/budget'

const enforcer = new BudgetEnforcer({
  perSessionMaxCostUsd: 10.0,
  perSessionMaxTokens: 500_000,
  perAgentMaxTokens: 100_000,
})

// 1. Reserve tokens atomically for an agent before calling the LLM
const reservation = enforcer.reserve('support-bot', 5_000, 0.05)
if (!reservation) {
  throw new Error('Session budget exceeded')
}

try {
  const result = await ai.generateText({ prompt: '...', agentName: 'support-bot' })
  // 2. Settle with actual usage
  enforcer.settle(reservation, result.usage.totalTokens, result.costUsd ?? 0)
} catch (error) {
  // 3. Release capacity if call failed
  enforcer.release(reservation)
  throw error
}
```

A call may proceed while `used + reserved + projected` stays strictly below the limit. Defaults: 50,000 tokens per agent, 200,000 per session, no cost limit. `getSummary()` reports usage.

For tool loops, `stopOnBudget(limits, ai.getCostTracker())` stops the loop once a token or cost limit is exceeded (see [Step Control](/guide/step-control-and-cache#stopping-conditions-stopwhen)).

The `budget.maxTokensPerRequest` and `budget.maxCostPerRequestUsd` config keys log a warning when a call goes over them. Set `budget.enforce: true` to also stop a tool loop after the step that crosses either limit.

---

## Per-Call Budget (`options.budget`)

Instead of calling `reserve()`, `settle()` and `release()` around every model call, pass a `BudgetEnforcer` directly to `generateText`, `streamText` or `generateObject`:

```ts
import ai from 'adonis-ai-kit/services/main'
import { BudgetExceededError } from 'adonis-ai-kit'
import { BudgetEnforcer } from 'adonis-ai-kit/budget'

// One enforcer per user request or agent session
const enforcer = new BudgetEnforcer({
  perSessionMaxCostUsd: 2.0,
  perSessionMaxTokens: 200_000,
  perAgentMaxTokens: 50_000,
})

try {
  const result = await ai.generateText({
    prompt: 'Analyze the diff',
    agentName: 'reviewer',
    maxSteps: 8,
    tools,
    budget: {
      enforcer,
      // Optional: hold capacity while concurrent calls are in flight
      projectedTokens: 2_000,
    },
  })
} catch (error) {
  if (error instanceof BudgetExceededError) {
    // Refused before any model was called; model usage was 0
  }
}
```

When `budget` is passed:
1. **Pre-flight reserve:** `enforcer.reserve(agentName, projectedTokens ?? 0, projectedCostUsd ?? 0)` runs before the first attempt. If the agent or session budget is already exhausted, `BudgetExceededError` (`E_AI_BUDGET_EXCEEDED`, `fatal`) is thrown without calling any model.
2. **Tool loop cap:** a stop condition ends the tool loop after the step that exhausts the agent's or session's remaining budget.
3. **Automatic settle / release:** tokens and USD from every attempt (including failed attempts that reported usage, or consumed streams) are settled on exit. A call that fails without spending tokens releases its reservation.

Use `budget.agentName` when the budget bucket differs from the call's `agentName`.
