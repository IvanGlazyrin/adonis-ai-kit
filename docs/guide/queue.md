---
description: "Run agents in the background with @adonisjs/queue: RunAgentJob, ResumeApprovalsJob, registration, scheduler, and fake adapters."
---

# Queue & Scheduler (`@adonisjs/queue`)

Run agents in the background: a job outlives the HTTP request, retries on failure and can be scheduled with cron.

`adonis-ai-kit/queue` adds **optional** `@adonisjs/queue@^0.7.0` helpers. Nothing from the package is loaded at module
load - every reference is a lazy `await import('@adonisjs/queue')` - and it is an optional peer
(`peerDependenciesMeta.optional`), not a hard runtime dependency.

## Setup

```bash
npm install @adonisjs/queue @adonisjs/lucid
node ace configure @adonisjs/queue        # app-owned provider + commands
node ace configure adonis-ai-kit          # kit provider/commands; adds @adonisjs/queue/commands if installed
```

Register the `@adonisjs/queue` provider and commands **in your app**: the kit never registers
`@adonisjs/queue/queue_provider` or an app scheduler, and adds no `@adonisjs/redis` wiring. Secrets (provider keys,
`approvals.secret`, `AI_APPROVAL_SECRET`, `APP_KEY`) are read in your `config/ai.ts` and must never be logged.

## The task: run an agent in the background

```ts
import { RunAgentJob } from 'adonis-ai-kit/queue'

await RunAgentJob.dispatch({
  prompt: 'Summarize this report',
  agentName: 'summarizer',
  conversation: { id: 'report-42', owner: 'user:42' },
}).toQueue('ai').priority(1).in('5m').run()
```

The kit registers its jobs when the provider starts:

```ts
// what RegisterAiJobs does (Locator from @adonisjs/queue)
Locator.register('RunAgentJob', RunAgentJob)
Locator.register('ResumeApprovalsJob', ResumeApprovalsJob)
```

`RegisterAiJobs(app?, options?)` is a no-op when `@adonisjs/queue` is missing and skips `app.getMode() === 'warmup'`
(`start()` returns in `warmup`; `ready` / `shutdown` are not called there). `checkMode`, `locator` and `importQueue` are
injectable for tests. It does not resolve `'queue.manager'`: queue adapter/provider configuration stays app-owned.

## `RunAgentJob`

```ts
import { RunAgentJob, type RunAgentJobPayload } from 'adonis-ai-kit/queue'

const payload: RunAgentJobPayload = {
  prompt: 'Summarize this report',
  agentName: 'summarizer',
  // provider: 'openai',          // explicit provider/model/models are passed through untouched
  // model: 'gpt-6-sol',
  // models: ['openai/gpt-6-sol', /* ResolvedModel */],
  conversation: { id: 'report-42', owner: 'user:42' }, // `ConversationCallOptions`; `conversation.owner`
  approvals: 'blocking', // or 'resumable'
  maxSteps: 5,
  metadata: { requestId: 'req-1' },
  system: 'Be concise',
  temperature: 0.2,
  maxOutputTokens: 1200,
}

await RunAgentJob.dispatch(payload).toQueue('ai').priority(1).in('5m').run()
```

`RunAgentJob` is a `@adonisjs/queue` `Job<RunAgentJobPayload>`. `payload.prompt` is required; all other fields are
optional. It resolves `app.container.make('ai')`, uses `AiManager`, wraps it with `ScopedAiManager.withDefaults({})`, and
calls `generateText`.

- **Provider/model precedence:** `provider`, `model`, `models`, `provider/model` and `provider/model/models` are
  forwarded only when explicitly supplied, and **explicit overrides are never re-overridden**. Omitted fields fall back
  to scope/agent/manifest defaults (`ScopedAiManager.withDefaults` rules: explicit call `models` wins, explicit
  `provider` / `model` win).
- **Conversations:** the conversation id must already exist in the `ConversationStore`
  (`MemoryConversationStore`, `LucidConversationStore`, custom store) and the owner is checked.
- **Approvals:** `approvals: 'resumable'` needs `approvals.mode` (or the per-call value), `approvals.secret`
  (at least 32 bytes), a durable `ConversationStore`, a `conversation`, and `approvals.allowVolatileStore` only for
  tests/dev.
- Credentials and `models[].apiKey` are secret-masked; nothing here prints them.

### Retry policy (verified `@adonisjs/queue@0.7`)

**`@adonisjs/queue` retries every error thrown by `execute()`, not only retryable ones.** With `JobOptions.maxRetries`
set to `N`, a failed execution can be retried `N` times; total attempts are `1 + N`, whether the error was a rate limit,
invalid request, `ConversationConflictError`, configuration error, or anything else. v0.7 has no per-error retry hook
and no permanent-failure wrapper contract for filtering; `failed(error)` runs after retries are exhausted. The kit does
**not** silently swallow errors or implement a retry wrapper around `execute()`.

`classifyAgentJobError` / `shouldRetryAgentJob` reuse kit `classifyError` / `isRetryableError`; they are **advisory**
for app-owned retry, re-dispatch, `failed()` or alerting policy and do not control `@adonisjs/queue` retrying. If fatal
errors must not retry, leave `maxRetries` unset/`0`, or re-dispatch only selected `shouldRetryAgentJob(error)` failures
yourself; do not swallow other errors.

```ts
import { classifyAgentJobError, shouldRetryAgentJob } from 'adonis-ai-kit/queue'

const classification = classifyAgentJobError(error)
if (shouldRetryAgentJob(error)) {
  // App-owned retry/re-dispatch only if you accept queue retries anyway; not a @adonisjs/queue filter.
}
```

## `ResumeApprovalsJob`

Resume a run that stopped at an `ask` tool, from another process or after a restart:

```ts
import { ResumeApprovalsJob, type ResumeApprovalsJobPayload } from 'adonis-ai-kit/queue'
import type { ApprovalDecision } from 'adonis-ai-kit'
import type { ResumeCallOptions } from 'adonis-ai-kit/conversations'

const decisions: ApprovalDecision[] = [{ approvalId: 'approval-1', approved: true, reason: 'ok' }]
const callOptions: ResumeCallOptions = {
  provider: 'openai',
  model: 'gpt-6-sol',
  // models: [...],          // explicit `provider` / `model` / `models` are not re-overridden
  maxSteps: 4,
  system: 'Continue',
  temperature: 0.1,
  maxOutputTokens: 800,
  metadata: { requestId: 'req-1' },
}

await ResumeApprovalsJob.dispatch({
  id: 'report-42', // `id` / `conversationId`
  conversationId: 'report-42',
  owner: 'user:42',
  decisions,
  callOptions,
} satisfies ResumeApprovalsJobPayload).run()

// Or continue approvals that were decided earlier (for example after a failed model call):
await ResumeApprovalsJob.dispatch({ id: 'report-42', owner: 'user:42', resume: true, callOptions }).run()
```

`ResumeApprovalsJobPayload` accepts `id` **or** `conversationId`, `owner`, `ApprovalDecision[]`, `ResumeCallOptions`
and `resume`. `decisions` are required unless `resume: true`. `ResumeCallOptions` can be inline or nested in
`callOptions`; `options` is an alias and `callOptions` wins. `approvals` / `approvalDecisions` are aliases for
`decisions`.

`Conversations.resolveApprovals(id, owner, decisions, callOptions)` runs when `resume` is not `true`;
`Conversations.resume(id, owner, callOptions)` runs when `resume: true`. Every pending approval needs a decision in one
`resolveApprovals` call; approved tools run at most once; `ConversationConflictError` propagates (compare-and-set
`expectedVersion` losers), and `ConversationNotFoundError`, owner-scoping and `ConversationCorruptError` apply as for
every conversation call. `ApprovalRun`, `ApprovalState`, `PendingApproval` and `StoredApproval` describe the stored
approval state that travels between the paused run and the job.

Required configuration (checked before `Conversations` runs; `AiManager` repeats the checks):

- `approvals.mode = 'resumable'` (not `'blocking'`); a per-call `approvals: 'resumable'` alone is not enough for this job;
- `approvals.secret` of at least `APPROVAL_SECRET_MIN_BYTES` (32) bytes (`ApprovalSecret`, HMAC);
- a durable `ConversationStore` (`ConversationStore.durable === true`, e.g. `LucidConversationStore` or a custom
  `conversationStoreContract` store); `approvals.allowVolatileStore` permits in-memory **only** for tests/dev;
- an existing conversation `id` and `owner`; `approvals.ttlMs` expiry applies.

## Scheduling recurring runs

Publish `stubs/start/scheduler.stub` as `start/scheduler.ts` (`schedulerStub`):

```ts
import type { Job, ScheduleBuilder } from '@adonisjs/queue'
import { RunAgentJob } from 'adonis-ai-kit/queue'

await RunAgentJob.schedule({ prompt: 'Daily digest', agentName: 'scheduled-agent' })
  .id('ai-daily-digest')
  .cron('0 9 * * *')
  .timezone('UTC')
  .run()

await RunAgentJob.schedule({ prompt: 'Check follow-ups' }).id('ai-hourly').every('1h').run()
```

The stub shows `RunAgentJob.schedule(...).id(...).cron(...).timezone(...).run()`,
`RunAgentJob.schedule(...).every(...).run()`, plus `@adonisjs/queue` `Job.schedule`, `ScheduleBuilder`, `JobOptions`
and `Job.dispatch`.

**Warmup + environment guards.** Never schedule in `warmup`: the stub itself checks `app.getMode() === 'warmup'` and
`app.getEnvironment() === 'web'`, and your app should load `start/scheduler` only when
`app.getMode() !== 'warmup' && app.getEnvironment() === 'web'`:

```ts
if (app.getMode() !== 'warmup' && app.getEnvironment() === 'web') {
  await import(app.startPath('scheduler.js'))
}
```

The kit's `RegisterAiJobs` opens no DB/queue/transmit/redis connections, routes, jobs or processes in `warmup`.

## Testing with the fake adapter

```ts
import { createQueueFakeAdapter, withQueueFake } from 'adonis-ai-kit/queue'

const adapter = await createQueueFakeAdapter() // `@adonisjs/queue` `FakeAdapter`; no package-root constructor in v0.7

await withQueueFake(async (queueFake) => {
  await RunAgentJob.dispatch(payload).run()
  queueFake.assertPushed('RunAgentJob')
  // `findPushed`, `getPushedJobs`, `clearPushedJobs`, `assertNotPushed`, `assertPushedCount`, `assertNothingPushed`
})
```

In verified `@adonisjs/queue@0.7`, construction uses `@boringnode/queue/drivers/fake_adapter` `FakeAdapter`, `fake`, or
`@adonisjs/queue` `QueueManager.fake`; the package root does not re-export `FakeAdapter`. `withQueueFake` calls `fake()`
and `restore()` in `try/finally`, restores when `fake()` or `fn` rejects, preserves `fn` errors, and needs an
initialized app-owned `QueueManager`.

## Migrations

`stubs/migrations/queue_jobs_schedules.stub` (`queueJobsSchedulesMigrationStub`) renders an `@adonisjs/lucid`
`BaseSchema` migration for `@adonisjs/queue`. It creates `queue_jobs` + `queue_schedules`; `down` drops schedules then
jobs. It uses `KnexQueueSchemaService` from `@adonisjs/queue/drivers/knex_adapter`: `createJobsTable('queue_jobs')`,
`createSchedulesTable('queue_schedules')`, `dropSchedulesTable('queue_schedules')`, `dropJobsTable('queue_jobs')`.

Scaffold the stub (or `@adonisjs/queue` `migration.stub`) and run `node ace migration:run` (`@adonisjs/lucid`).
`@adonisjs/queue` `queue:migrate` upgrades adapter storage where applicable. `@adonisjs/redis` is optional there and is
not added by this kit.

## Commands

`@adonisjs/queue` v0.7 ships `make:job`, `queue:work`, `queue:migrate` and `queue:scheduler:list|clear|remove`
(`queue-scheduler-*` in some releases). There is **no separate scheduler-run command**: `node ace queue:work` runs
scheduler + worker. The kit's `make:ai-job` is additive and does not shadow `make:job`.
