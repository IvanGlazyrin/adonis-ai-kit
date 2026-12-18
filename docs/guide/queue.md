---
description: "Run agents in the background with @adonisjs/queue: RunAgentJob, ResumeApprovalsJob, registration, scheduler, and fake adapters."
---

# Queue & scheduler (`@adonisjs/queue`)

`adonis-ai-kit/queue` adds **optional** `@adonisjs/queue@^0.7.0` helpers. Nothing in `@adonisjs/queue` is loaded at
module load; `RegisterAiJobs`, `RunAgentJob`, `ResumeApprovalsJob`, `FakeAdapter`, scheduler, and migration references
use lazy `await import('@adonisjs/queue')`. The package is an optional peer (`peerDependenciesMeta.optional`); it is not a
hard runtime dependency.

```bash
npm install @adonisjs/queue @adonisjs/lucid
node ace configure @adonisjs/queue        # app-owned provider + commands
node ace configure adonis-ai-kit          # kit provider/commands; adds @adonisjs/queue/commands if installed
```

Register `@adonisjs/queue` **provider + commands in your app**; this kit never registers `@adonisjs/queue/queue_provider`
or an app scheduler. No `@adonisjs/redis` wiring is added. `@adonisjs/core` is `^7`. There is no `app.env`, no
`app.metaFiles`, no `app.errorHandler`, no `container.swap('ai')`; `app.container.make('ai')`, `app.getMode()`,
`app.getEnvironment()`, `app.rcFile.metaFiles`, `app.terminating`, `@adonisjs/core/services/app` are the AdonisJS 7
primitives. Secrets are read in app `config/ai.ts` (for example `@adonisjs/env` `env.get(...)`); never log
`approvals.secret`, `ApprovalSecret`, provider `apiKey`, `models[].apiKey`, `APP_KEY`, or `AI_APPROVAL_SECRET`.

## Registration

`AiProvider.start()` calls `RegisterAiJobs(app)` when available; it is a no-op when `@adonisjs/queue` is missing.
`app.getMode() === 'warmup'` skips registration. `start()` returns in `warmup`; `ready`/`shutdown` are not called in
warmup. In `RegisterAiJobs`, `checkMode`, `locator`, and `importQueue` are injectable for tests.

```ts
import type { ApplicationService } from '@adonisjs/core/types'
import { RegisterAiJobs } from 'adonis-ai-kit/queue'

export async function registerAiJobs(app: ApplicationService): Promise<void> {
  if (app.getMode() === 'warmup') return
  await RegisterAiJobs(app) // no-op when @adonisjs/queue is not installed
}
```

`RegisterAiJobs(app?, options?)` registers the actual classes:

```ts
Locator.register('RunAgentJob', RunAgentJob)
Locator.register('ResumeApprovalsJob', ResumeApprovalsJob)
```

The optional `@adonisjs/queue` `Locator.register`, `Locator.registerFromGlob`, `Locator`, `jobFactory`, `Job`,
`JobOptions`, `Job.dispatch`, `Job.schedule`, `ScheduleBuilder`, `'queue.manager'`, `@adonisjs/queue/services/main`,
`make:job`, `queue:work`, `queue:scheduler:list`, `queue:scheduler:clear`, `queue:scheduler:remove`,
`queue-scheduler-list`, `queue-scheduler-clear`, `queue-scheduler-remove`, `queue:migrate`, `make:job`, and app
`@adonisjs/queue` commands are used by apps. `@adonisjs/queue` `jobFactory` normally resolves jobs with
`app.container.make(JobClass)`. Kit `make:ai-job` remains additive and does not shadow `@adonisjs/queue` `make:job`.
`RegisterAiJobs` does not call `app.container.make('queue.manager')`; apps own queue adapter/provider configuration.

**Do not invent a separate scheduler-run command.** `@adonisjs/queue` v0.7 has `make:job`, `queue:work`,
`queue:migrate`, `queue:scheduler:*` (also documented by some releases as `queue-scheduler-*`). Start workers with
`node ace queue:work`. `queue:work` runs scheduler + worker. Scheduler-only administration is `queue:scheduler:list`,
`queue:scheduler:clear`, `queue:scheduler:remove` (or `queue-scheduler-*`).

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
calls `generateText`. It forwards `provider`, `model`, `models`, `provider/model`, `provider/model/models` only when
explicitly supplied. **Explicit `provider`, `model`, and `models` overrides are never re-overridden.** Scoped defaults
merge by kit `ScopedAiManager.withDefaults` rules: explicit call `models` takes precedence; explicit `provider` /
`model` take precedence; omitted fields fall back to scope/agent/manifest. `agentName`, `conversation`, `approvals`,
`maxSteps`, `metadata`, `system`, `temperature`, `maxOutputTokens`, `ConversationStore`, `approvals.mode`, and
`approvals.secret` are forwarded / checked by kit. Conversation ids must already exist in `ConversationStore`
(`ConversationStore.durable`, `MemoryConversationStore`, `LucidConversationStore`, `ConversationConflictError`); owner is
checked. `approvals: 'resumable'` needs `approvals.mode` or per-call `approvals: 'resumable'`, `approvals.secret`
(at least 32 bytes; `approvalSecret`, `ApprovalSecret`), durable `ConversationStore`, `conversation`, and
`approvals.allowVolatileStore` only for tests/dev. Provider credentials and `models[].apiKey` are secret-masked; nothing
here prints them.

### Retry policy (verified `@adonisjs/queue@0.7`)

**`@adonisjs/queue` retries every error thrown by `execute()`, not only retryable ones.** With `JobOptions.maxRetries`
set to `N`, a failed execution can be retried `N` times; total attempts are `1 + N`, whether the error was a rate limit,
invalid request, `ConversationConflictError`, configuration error, or anything else. `@adonisjs/queue` v0.7 has no
per-error retry hook, no permanent-failure wrapper contract for filtering, and `failed(error)` runs after retries are
exhausted. This kit does **not** silently swallow errors or implement a retry wrapper around `execute()`.

`classifyAgentJobError` / `shouldRetryAgentJob` reuse kit `classifyError` / `isRetryableError`; they are **advisory**
for app-owned retry, re-dispatch, `failed()`, or alerting policy. `shouldRetryAgentJob(error)` does not control
`@adonisjs/queue` retrying. If fatal errors must not retry, leave `maxRetries` unset/`0`, or re-dispatch only selected
`shouldRetryAgentJob(error)` failures yourself; do not swallow other errors. `ConversationConflictError`, fatal validation,
config, approval, aborted, unknown; retryable `rate_limit`, `overloaded`, `timeout`, `server_error`, `network_error`, etc.
Provider/model precedence, `approvals`, `ConversationConflictError`, `ConversationStore`, `ConversationConflictError`,
secret masking unchanged.

```ts
import { classifyAgentJobError, shouldRetryAgentJob } from 'adonis-ai-kit/queue'

const classification = classifyAgentJobError(error)
if (shouldRetryAgentJob(error)) {
  // App-owned retry/re-dispatch only if you accept queue retries anyway; not a @adonisjs/queue filter.
}
```

## `ResumeApprovalsJob`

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

`ResumeApprovalsJobPayload` accepts `id` **or** `conversationId`, `owner`, `ApprovalDecision[]`, `ResumeCallOptions`,
and `resume`. `decisions` are required unless `resume: true`. `ResumeCallOptions` can be inline or nested in
`callOptions`; `options` is an alias, `callOptions` wins. `approvals` / `approvalDecisions` aliases for `decisions` are
accepted. `Conversations.resolveApprovals(id, owner, decisions, callOptions)` runs when `resume` is not `true`;
`Conversations.resume(id, owner, callOptions)` runs when `resume: true`. Every pending approval needs a decision in one
`resolveApprovals` call; approved tools run at most once; `ConversationConflictError` propagates; `ConversationStore`
compare-and-set `expectedVersion`, `ConversationNotFoundError`, owner-scoping, `ConversationCorruptError`, `ApprovalRun`,
`ApprovalState`, `PendingApproval`, `StoredApproval`, `ApprovalIncompleteError`, `ApprovalNotFoundError`, and
`ConfirmationService` blocking mode are unchanged.

**Required configuration** (checked before `Conversations` runs; `AiManager` repeats checks):

- `approvals.mode = 'resumable'` (not `'blocking'`); per-call `approvals: 'resumable'` alone is not enough for this job;
- `approvals.secret`, at least `APPROVAL_SECRET_MIN_BYTES` (32) bytes; `ApprovalSecret`, `approvalSecret`, HMAC;
- durable `ConversationStore` (`ConversationStore.durable === true`, e.g. `LucidConversationStore`, custom
  `conversationStoreContract` store); `approvals.allowVolatileStore` permits in-memory **only** for tests/dev;
- conversation `id`, `owner`, existing conversation; `approvals.ttlMs` expiry; `ConversationConflictError` on concurrent
  compare-and-set losers.

## Fake adapter tests

```ts
import { createQueueFakeAdapter, withQueueFake } from 'adonis-ai-kit/queue'

const adapter = await createQueueFakeAdapter() // `@adonisjs/queue` `FakeAdapter`; no package-root constructor in v0.7

await withQueueFake(async (queueFake) => {
  await RunAgentJob.dispatch(payload).run()
  queueFake.assertPushed('RunAgentJob')
  // `findPushed`, `getPushedJobs`, `clearPushedJobs`, `assertNotPushed`, `assertPushedCount`, `assertNothingPushed`
})
```

Construction in verified `@adonisjs/queue@0.7` uses `@boringnode/queue/drivers/fake_adapter` `FakeAdapter`, `fake`, or
`@adonisjs/queue` `QueueManager.fake`; `@adonisjs/queue` itself does not re-export `FakeAdapter` at package root.
`@adonisjs/queue` `fake`, `FakeAdapter`, `QueueManager.fake`, `QueueManager.restore`. `withQueueFake` calls `fake()`
and `restore()` in `try/finally`, restores when `fake()` or `fn` rejects, preserves `fn` errors, and needs an initialized
app-owned `QueueManager`. No scheduler-run command.

## Scheduler stubs

Publish `stubs/start/scheduler.stub` as `start/scheduler.ts` (`schedulerStub`, `start/scheduler`). It shows
`RunAgentJob.schedule(...).id(...).cron(...).timezone(...).run()`, `RunAgentJob.schedule(...).every(...).run()`, plus
`@adonisjs/queue` `Job.schedule`, `ScheduleBuilder`, `JobOptions`, `Job.dispatch`. Examples:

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

**Warmup + environment guards.** `if (app.getMode() === 'warmup') return`. Do not schedule in `warmup`. App registration
should load `start/scheduler` only when `app.getMode() !== 'warmup' && app.getEnvironment() === 'web'`. The stub itself
checks `app.getMode() === 'warmup'` and `app.getEnvironment() === 'web'`. No DB/queue/transmit/redis connections,
routes, jobs, or processes are opened by kit `RegisterAiJobs` in `warmup`.

**App-side registration** (not inserted by kit):

```ts
if (app.getMode() !== 'warmup' && app.getEnvironment() === 'web') {
  await import(app.startPath('scheduler.js'))
}
```

## Migrations

`stubs/migrations/queue_jobs_schedules.stub` (`queueJobsSchedulesMigrationStub`, `queue_*`) renders an
`@adonisjs/lucid` `BaseSchema` migration for `@adonisjs/queue`. It creates `queue_jobs` + `queue_schedules`; `down`
drops schedules then jobs. Uses `KnexQueueSchemaService` from `@adonisjs/queue/drivers/knex_adapter`:
`createJobsTable('queue_jobs')`, `createSchedulesTable('queue_schedules')`, `dropSchedulesTable('queue_schedules')`,
`dropJobsTable('queue_jobs')`. App runs `@adonisjs/lucid` `migration:run`. `@adonisjs/queue`
`queue:migrate` upgrades adapter storage where applicable. App can scaffold `@adonisjs/queue` `migration.stub` / this kit
stub, then `node ace migration:run`. `@adonisjs/queue` `@adonisjs/redis` is optional there, not added by this kit.
