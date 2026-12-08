/** Directory that holds the `.stub` files at runtime (`dist/stubs` once built). */
export const stubsRoot = import.meta.dirname

/** `config/ai.ts` stub, rendered by `configure` via `codemods.makeUsingStub(stubsRoot, aiConfigStub, {})`. */
export const aiConfigStub = 'config/ai.stub'

/** Conversations migration stub. */
export const conversationsMigrationStub = 'migrations/create_ai_conversations_tables.stub'

/** `llm_cost_records` migration stub (`LucidCostSink`, `CostTracker.sink`; `@adonisjs/lucid` `migration:run`). */
export const llmCostRecordsMigrationStub = 'migrations/create_llm_cost_records_table.stub'

/** Fake AI test scaffold (`stubs/make/fake_ai.stub`), rendered via `codemods.makeUsingStub(stubsRoot, fakeAiStub, {})`. */
export const fakeAiStub = 'make/fake_ai.stub'

/** `make:ai-event` appended snippet stub. */
export const aiEventStub = 'make/ai_event.stub'

/** `start/events.ts` stub used by `make:ai-event`. */
export const startEventsStub = 'start/events.stub'

/** `make:ai-agent` scaffold stub. */
export const agentStub = 'make/agent.stub'

/** `make:ai-job` scaffold stub (`@adonisjs/queue` `Job`; optional peer). */
export const aiJobStub = 'make/ai_job.stub'

/** `make:conversation-store` scaffold stub (`ConversationStore` implementation). */
export const conversationStoreStub = 'make/conversation_store.stub'

/** `app/exceptions/handler.ts` with AI error mapping (`server.errorHandler`); copy it into the app. */
export const aiHandlerStub = 'app/exceptions/ai_handler.stub'

/** `ScopedAiMiddleware` scaffold stub (`@adonisjs/auth` optional; per-request `ctx.containerResolver`). */
export const scopedAiMiddlewareStub = 'make/scoped_ai_middleware.stub'

/** BYOK `user_llm_providers` + `user_llm_models` migration stub (`@adonisjs/lucid`; optional). */
export const userLlmTablesMigrationStub = 'migrations/create_user_llm_tables.stub'

/** `@adonisjs/queue` scheduler stub (`start/scheduler`; `RunAgentJob.schedule`, `Job.schedule`, `ScheduleBuilder`). */
export const schedulerStub = 'start/scheduler.stub'

/** `@adonisjs/queue` `queue_jobs` + `queue_schedules` migration stub (`KnexQueueSchemaService`, `BaseSchema`). */
export const queueJobsSchedulesMigrationStub = 'migrations/queue_jobs_schedules.stub'

/** `@adonisjs/transmit` `start/transmit` stub; app adds it to `start/transmit` preloads. */
export const stubsStartTransmit = 'start/transmit.stub'

/** `@adonisjs/transmit` `start/routes` `transmit.registerRoutes` snippet stub. */
export const makeTransmitRoutesStub = 'make/transmit_routes.stub'

/** `make:ai-job` scaffold stub is `aiJobStub`; `commands/make_ai_job` remains registered; alias retained. */
export const makeAiJobStub = aiJobStub
