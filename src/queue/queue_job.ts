import type { Locator as AdonisQueueLocator } from '@adonisjs/queue'
import { AiException } from '../errors.js'

/** Optional `@adonisjs/queue` package name. Loaded lazily inside each feature; never a hard dependency. */
export const QUEUE_PACKAGE = '@adonisjs/queue'

/** `@adonisjs/queue` `JobOptions` (structural; the optional peer is not required at runtime). */
export interface QueueJobOptions {
  /** Unique name for this job class. Defaults to the constructor name. */
  name?: string
  /** Queue name. Default `'default'`. */
  queue?: string
  /** Adapter name or factory. */
  adapter?: unknown
  /** Retries after the first failed execution; `N` permits `1 + N` total attempts, for any error `execute()` throws. */
  maxRetries?: number
  /** Job priority; lower numbers run first. */
  priority?: number
  /** Retry configuration. */
  retry?: unknown
  /** Maximum execution time (`Duration`, e.g. `'30s'` or milliseconds). */
  timeout?: string | number
  /** Whether a timeout marks the job failed instead of retrying. */
  failOnTimeout?: boolean
  /** Retention policy for completed jobs. */
  removeOnComplete?: unknown
  /** Retention policy for failed jobs. */
  removeOnFail?: unknown
  /** Kit and `@adonisjs/queue` keep additive options. */
  [key: string]: unknown
}

/** `@adonisjs/queue` `JobContext`. */
export interface QueueJobContext {
  jobId?: string
  name?: string
  attempt?: number
  queue?: string
  priority?: number
  acquiredAt?: Date
  stalledCount?: number
  [key: string]: unknown
}

/** `@adonisjs/queue` `Job` instance contract (implemented without a top-level `@adonisjs/queue` import). */
export interface QueueJob {
  payload: unknown
  context: QueueJobContext
  signal?: AbortSignal
  $hydrate(payload: unknown, context?: QueueJobContext, signal?: AbortSignal): void
  execute(): Promise<void>
  failed?(error: Error): Promise<void>
}

/** `@adonisjs/queue` `JobClass`. */
export type QueueJobClass = (new (...args: any[]) => QueueJob) & { options?: QueueJobOptions }

/** `@adonisjs/queue` `ScheduleBuilder`. */
export interface QueueScheduleBuilder<TPayload = unknown> {
  /** Custom schedule id; an existing schedule with the id is updated. */
  id(scheduleId: string): QueueScheduleBuilder<TPayload>
  /** Cron expression; mutually exclusive with `every`. */
  cron(expression: string): QueueScheduleBuilder<TPayload>
  /** Repeating interval (`Duration`, e.g. `'5m'`, `'1h'`, milliseconds). */
  every(interval: string | number): QueueScheduleBuilder<TPayload>
  /** Cron timezone. Default `'UTC'`. */
  timezone(tz: string): QueueScheduleBuilder<TPayload>
  /** No jobs before this date. */
  from(date: Date): QueueScheduleBuilder<TPayload>
  /** No jobs after this date. */
  to(date: Date): QueueScheduleBuilder<TPayload>
  /** `from` + `to`. */
  between(from: Date, to: Date): QueueScheduleBuilder<TPayload>
  /** Maximum number of runs. */
  limit(maxRuns: number): QueueScheduleBuilder<TPayload>
  /** Store the schedule on a specific adapter. */
  with(adapter: unknown): QueueScheduleBuilder<TPayload>
  /** Create the schedule. */
  run(): Promise<{ scheduleId: string }>
  /** PromiseLike, matching `@adonisjs/queue`. */
  then<TResult1 = { scheduleId: string }, TResult2 = never>(
    onfulfilled?: ((value: { scheduleId: string }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2>
}

/** `@adonisjs/queue` `JobDispatcher`. */
export interface QueueJobDispatcher<TPayload = unknown> {
  toQueue(queue: string): QueueJobDispatcher<TPayload>
  in(delay: string | number): QueueJobDispatcher<TPayload>
  priority(priority: number): QueueJobDispatcher<TPayload>
  group(groupId: string): QueueJobDispatcher<TPayload>
  dedup(options: { id: string; ttl?: string | number; extend?: boolean; replace?: boolean }): QueueJobDispatcher<TPayload>
  with(adapter: unknown): QueueJobDispatcher<TPayload>
  run(): Promise<{ jobId: string }>
  then<TResult1 = { jobId: string }, TResult2 = never>(
    onFulfilled?: ((value: { jobId: string }) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2>
}

/** `@adonisjs/queue` `Locator`. */
export type QueueLocator = typeof AdonisQueueLocator

/** `@adonisjs/queue` module shape used lazily. */
export interface QueueModule {
  Job?: unknown
  JobDispatcher?: new (name: string, payload: unknown, jobOptions?: () => QueueJobOptions) => QueueJobDispatcher
  ScheduleBuilder?: new (name: string, payload: unknown, jobOptions?: () => QueueJobOptions) => QueueScheduleBuilder
  Locator?: QueueLocator
  QueueManager?: QueueManagerLike
  FakeAdapter?: new () => unknown
  fake?: () => unknown
  [key: string]: unknown
}

/** `@adonisjs/queue` `QueueManager`. */
export interface QueueManagerLike {
  fake(): unknown
  restore(): void
  loadJobs?(locations?: string[]): Promise<number>
  [key: string]: unknown
}

/**
 * When real `@adonisjs/queue` `Job` is available, put it in the prototype chain *in place*. We cannot
 * `class RunAgentJob extends Job` at module load without hard-requiring an optional peer. `QueueJobBase` keeps its own
 * `dispatch`/`schedule` wrappers, which then sit in front of real `Job`; instance `$hydrate`/`execute` are ours.
 * Makes `RunAgentJob.prototype instanceof Job`, `FakeAdapter.assertPushed(RunAgentJob)`, and real `Locator` accept it.
 */
export function installRealQueueJobBase(RealJob: unknown): void {
  if (typeof RealJob !== 'function') return
  const realJob = RealJob as { prototype?: object } & object
  if (!realJob.prototype) return
  try {
    if (Object.getPrototypeOf(QueueJobBase.prototype) === realJob.prototype) return
    Object.setPrototypeOf(QueueJobBase.prototype, realJob.prototype)
  } catch {
    // exotic runtimes; string-name FakeAdapter matchers + real Locator registration still work
  }
  try {
    // Keep `QueueJobBase.dispatch` + `schedule`, but preserve real `Job` behind it for inherited extras.
    const current = Object.getPrototypeOf(QueueJobBase)
    if (current !== realJob) Object.setPrototypeOf(QueueJobBase, realJob)
  } catch {
    // no-op
  }
}

/** Lazily `await import('@adonisjs/queue')`. Returns `null` when the optional peer is missing or fails to load. */
export async function importQueueModule(): Promise<QueueModule | null> {
  try {
    // Non-literal specifier + lazy load: `@adonisjs/queue` stays an optional peer; nothing is imported at module load.
    const packageName = QUEUE_PACKAGE
    return (await import(packageName)) as QueueModule
  } catch {
    return null
  }
}

/** Missing optional `@adonisjs/queue`. */
export function queueMissing(operation: string): AiException {
  return new AiException(`@adonisjs/queue is required for ${operation}`, 'E_AI_MISSING_DEPENDENCY')
}

/** A `Job`-compatible base class. `@adonisjs/queue`, when installed, provides the real dispatch/schedule runtime. */
export class QueueJobBase implements QueueJob {
  static options: QueueJobOptions = {}

  payload: unknown
  context: QueueJobContext
  signal?: AbortSignal

  constructor(..._args: unknown[]) {
    this.payload = undefined
    this.context = { name: this.constructor.name, attempt: 1, queue: 'default', priority: 5 }
  }

  $hydrate(payload: unknown, context: QueueJobContext = {}, signal?: AbortSignal): void {
    this.payload = payload
    this.context = { ...this.context, ...context }
    this.signal = signal
  }

  async execute(): Promise<void> {}

  async failed(_error: Error): Promise<void> {}

  static dispatch<TPayload>(this: QueueJobClass, payload: TPayload): QueueJobDispatcher<TPayload> {
    return new LazyJobDispatcher(this.name, payload, () => (this.options ?? {}) as QueueJobOptions)
  }

  static dispatchMany<TPayload>(this: QueueJobClass, payloads: TPayload[]): LazyBatchDispatcher<TPayload> {
    return new LazyBatchDispatcher(this.name, payloads, () => (this.options ?? {}) as QueueJobOptions)
  }

  static schedule<TPayload>(this: QueueJobClass, payload: TPayload): QueueScheduleBuilder<TPayload> {
    return new LazyScheduleBuilder(this.name, payload, () => (this.options ?? {}) as QueueJobOptions)
  }
}

/** `@adonisjs/queue` `JobBatchDispatcher`-compatible lazy dispatcher. */
export class LazyBatchDispatcher<TPayload> {
  readonly #name: string
  readonly #payloads: TPayload[]
  readonly #jobOptions: () => QueueJobOptions
  #queue?: string
  #priority?: number
  #groupId?: string
  #adapter?: unknown

  constructor(name: string, payloads: TPayload[], jobOptions: () => QueueJobOptions = () => ({})) {
    this.#name = name
    this.#payloads = payloads
    this.#jobOptions = jobOptions
  }

  toQueue(queue: string): this {
    this.#queue = queue
    return this
  }
  priority(priority: number): this {
    this.#priority = priority
    return this
  }
  group(groupId: string): this {
    this.#groupId = groupId
    return this
  }
  with(adapter: unknown): this {
    this.#adapter = adapter
    return this
  }

  async run(): Promise<{ jobIds: string[] }> {
    // Single dispatch fallback when no batch dispatcher is exported; real `@adonisjs/queue` uses one batch call.
    const mod = await importQueueModule()
    installRealQueueJobBase(mod?.Job)
    const Batch = mod?.JobBatchDispatcher as
      | (new (name: string, payloads: TPayload[], jobOptions?: () => QueueJobOptions) => LazyBatchDispatcher<TPayload>)
      | undefined
    if (Batch) {
      const b = new Batch(this.#name, this.#payloads, this.#jobOptions)
      if (this.#queue !== undefined) b.toQueue(this.#queue)
      if (this.#priority !== undefined) b.priority(this.#priority)
      if (this.#groupId !== undefined) b.group(this.#groupId)
      if (this.#adapter !== undefined) b.with(this.#adapter)
      return b.run()
    }
    const ids: string[] = []
    for (const payload of this.#payloads) {
      const d = new LazyJobDispatcher(this.#name, payload, this.#jobOptions)
      if (this.#queue !== undefined) d.toQueue(this.#queue)
      if (this.#priority !== undefined) d.priority(this.#priority)
      if (this.#groupId !== undefined) d.group(this.#groupId)
      if (this.#adapter !== undefined) d.with(this.#adapter)
      const { jobId } = await d.run()
      ids.push(jobId)
    }
    return { jobIds: ids }
  }

  then<TResult1 = { jobIds: string[] }, TResult2 = never>(
    onFulfilled?: ((value: { jobIds: string[] }) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.run().then(onFulfilled, onRejected)
  }
}

/** Lazily constructed `@adonisjs/queue` `JobDispatcher`. */
export class LazyJobDispatcher<TPayload = unknown> implements QueueJobDispatcher<TPayload> {
  readonly #name: string
  readonly #payload: TPayload
  readonly #jobOptions: () => QueueJobOptions
  #queue?: string
  #delay?: string | number
  #priority?: number
  #groupId?: string
  #dedup?: { id: string; ttl?: string | number; extend?: boolean; replace?: boolean }
  #adapter?: unknown

  constructor(name: string, payload: TPayload, jobOptions: () => QueueJobOptions = () => ({})) {
    this.#name = name
    this.#payload = payload
    this.#jobOptions = jobOptions
  }

  toQueue(queue: string): this {
    this.#queue = queue
    return this
  }

  in(delay: string | number): this {
    this.#delay = delay
    return this
  }

  priority(priority: number): this {
    this.#priority = priority
    return this
  }

  group(groupId: string): this {
    this.#groupId = groupId
    return this
  }

  dedup(options: { id: string; ttl?: string | number; extend?: boolean; replace?: boolean }): this {
    this.#dedup = options
    return this
  }

  with(adapter: unknown): this {
    this.#adapter = adapter
    return this
  }

  async run(): Promise<{ jobId: string }> {
    const mod = await importQueueModule()
    installRealQueueJobBase(mod?.Job)
    const RealJobDispatcher = mod?.JobDispatcher
    if (!RealJobDispatcher) throw queueMissing(`${this.#name}.dispatch`)

    const dispatcher = new RealJobDispatcher(this.#name, this.#payload, this.#jobOptions)
    if (this.#queue !== undefined) dispatcher.toQueue(this.#queue)
    if (this.#delay !== undefined) dispatcher.in(this.#delay)
    if (this.#priority !== undefined) dispatcher.priority(this.#priority)
    if (this.#groupId !== undefined) dispatcher.group(this.#groupId)
    if (this.#dedup !== undefined) dispatcher.dedup(this.#dedup)
    if (this.#adapter !== undefined) dispatcher.with(this.#adapter)
    return dispatcher.run()
  }

  then<TResult1 = { jobId: string }, TResult2 = never>(
    onFulfilled?: ((value: { jobId: string }) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.run().then(onFulfilled, onRejected)
  }
}

/** Lazily constructed `@adonisjs/queue` `ScheduleBuilder`. */
export class LazyScheduleBuilder<TPayload = unknown> implements QueueScheduleBuilder<TPayload> {
  readonly #name: string
  readonly #payload: TPayload
  readonly #jobOptions: () => QueueJobOptions
  #id?: string
  #cronExpression?: string
  #everyInterval?: string | number
  #timezoneValue?: string
  #from?: Date
  #to?: Date
  #limitValue?: number
  #adapter?: unknown

  constructor(name: string, payload: TPayload, jobOptions: () => QueueJobOptions = () => ({})) {
    this.#name = name
    this.#payload = payload
    this.#jobOptions = jobOptions
  }

  id(scheduleId: string): this {
    this.#id = scheduleId
    return this
  }

  cron(expression: string): this {
    this.#cronExpression = expression
    return this
  }

  every(interval: string | number): this {
    this.#everyInterval = interval
    return this
  }

  timezone(tz: string): this {
    this.#timezoneValue = tz
    return this
  }

  from(date: Date): this {
    this.#from = date
    return this
  }

  to(date: Date): this {
    this.#to = date
    return this
  }

  between(from: Date, to: Date): this {
    this.#from = from
    this.#to = to
    return this
  }

  limit(maxRuns: number): this {
    this.#limitValue = maxRuns
    return this
  }

  with(adapter: unknown): this {
    this.#adapter = adapter
    return this
  }

  async run(): Promise<{ scheduleId: string }> {
    const mod = await importQueueModule()
    installRealQueueJobBase(mod?.Job)
    const RealScheduleBuilder = mod?.ScheduleBuilder
    if (!RealScheduleBuilder) throw queueMissing(`${this.#name}.schedule`)

    const builder = new RealScheduleBuilder(this.#name, this.#payload, this.#jobOptions)
    if (this.#id !== undefined) builder.id(this.#id)
    if (this.#cronExpression !== undefined) builder.cron(this.#cronExpression)
    if (this.#everyInterval !== undefined) builder.every(this.#everyInterval)
    if (this.#timezoneValue !== undefined) builder.timezone(this.#timezoneValue)
    if (this.#from !== undefined) builder.from(this.#from)
    if (this.#to !== undefined) builder.to(this.#to)
    if (this.#limitValue !== undefined) builder.limit(this.#limitValue)
    if (this.#adapter !== undefined) builder.with(this.#adapter)
    return builder.run()
  }

  then<TResult1 = { scheduleId: string }, TResult2 = never>(
    onfulfilled?: ((value: { scheduleId: string }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.run().then(onfulfilled, onrejected)
  }
}

/** Kit `AiException` for invalid job payloads. */
export function invalidArgument(message: string): AiException {
  return new AiException(message, 'E_AI_INVALID_ARGUMENT')
}
