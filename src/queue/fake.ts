import { AiException } from '../errors.js'
import { QUEUE_PACKAGE, importQueueModule, type QueueManagerLike } from './queue_job.js'

/** Pushed job recorded by `@adonisjs/queue` `FakeAdapter`. */
export interface QueueFakeJobRecord {
  queue: string
  job: {
    id: string
    name: string
    payload: unknown
    attempts: number
    priority?: number
    [key: string]: unknown
  }
  delay?: number
  pushedAt: number
  [key: string]: unknown
}

/** `@adonisjs/queue` `FakeAdapter`; verified `@boringnode/queue` `FakeAdapter` shape (not a package-root re-export in v0.7). */
export interface QueueFakeAdapter {
  getPushedJobs(): QueueFakeJobRecord[]
  getPushedJobsOn(queue: string): QueueFakeJobRecord[]
  findPushed(matcher: unknown, query?: unknown): QueueFakeJobRecord | undefined
  clearPushedJobs(): void
  clear(): void
  assertPushed(matcher: unknown, query?: unknown): void
  assertNotPushed(matcher: unknown, query?: unknown): void
  assertPushedCount(count: number, options?: { queue?: string }): void
  assertNothingPushed(): void
  size(): Promise<number>
  sizeOf(queue: string): Promise<number>
  [key: string]: unknown
}

/** `FakeAdapter` shape returned by `createQueueFakeAdapter`. */
export type QueueFakeAdapterType = QueueFakeAdapter

/**
 * Construct `@adonisjs/queue` `FakeAdapter`. Lazily imports optional `@adonisjs/queue`; throws clearly when missing.
 * Verified v0.7 construction/factory: `@boringnode/queue/drivers/fake_adapter` `FakeAdapter`, `fake`; `QueueManager.fake`.
 * `@adonisjs/queue` itself does not re-export `FakeAdapter` at package root in installed `@adonisjs/queue@0.7`.
 */
export async function createQueueFakeAdapter(): Promise<QueueFakeAdapter> {
  const mod = await importQueueModule()
  if (!mod) throw queueUnavailable('createQueueFakeAdapter')

  const directFakeAdapter = mod.FakeAdapter
  if (typeof directFakeAdapter === 'function') return new (directFakeAdapter as new () => QueueFakeAdapter)()

  const fakeFactory = mod.fake
  if (typeof fakeFactory === 'function') {
    const created = (fakeFactory as () => unknown)()
    if (isFakeAdapter(created)) return created
    if (typeof created === 'function') {
      const fromFactory = (created as () => unknown)()
      if (isFakeAdapter(fromFactory)) return fromFactory
    }
  }

  // Verified `@adonisjs/queue@0.7` / `@boringnode/queue`: `FakeAdapter` lives at `drivers/fake_adapter`, not package root.
  try {
    const driverPackage = '@boringnode/queue/drivers/fake_adapter'
    const driver = (await import(driverPackage)) as { FakeAdapter?: new () => QueueFakeAdapter; fake?: () => () => QueueFakeAdapter }
    if (typeof driver.FakeAdapter === 'function') return new driver.FakeAdapter()
    if (typeof driver.fake === 'function') {
      const adapterFactory = driver.fake()
      return adapterFactory() as QueueFakeAdapter
    }
  } catch {
    // fall through to QueueManager.fake if available
  }

  // Last resort: `QueueManager.fake()`, which returns `FakeAdapter` (requires `QueueManager.init(...)`).
  try {
    const queueManager = mod.QueueManager as QueueManagerLike | undefined
    if (queueManager && typeof queueManager.fake === 'function') return queueManager.fake() as QueueFakeAdapter
  } catch {
    // no initialized QueueManager
  }

  throw queueUnavailable('createQueueFakeAdapter')
}

/** `@adonisjs/queue` `FakeAdapter` + `QueueManager.fake()` + `QueueManager.restore()`. */
export type WithQueueFakeFn<T> = (fake: QueueFakeAdapter) => T | Promise<T>

/**
 * Temporarily replace every queue adapter with `@adonisjs/queue` `FakeAdapter`, run `fn`, restore in `finally`.
 * Requires `@adonisjs/queue`; requires `QueueManager` to have been initialized (as normal for `@adonisjs/queue` apps).
 * No app queue provider is registered by this helper.
 */
export async function withQueueFake<T>(fn: WithQueueFakeFn<T>, queueManager?: QueueManagerLike): Promise<T> {
  const mod = queueManager ? null : await importQueueModule()
  if (!queueManager && !mod) throw queueUnavailable('withQueueFake')

  const manager = queueManager ?? ((mod?.QueueManager as QueueManagerLike | undefined) ?? undefined)
  if (!manager || typeof manager.fake !== 'function' || typeof manager.restore !== 'function') {
    throw queueUnavailable('withQueueFake')
  }

  let primaryError: unknown
  let primaryFailed = false
  let result: T | undefined
  try {
    const fakeAdapter = (await manager.fake()) as QueueFakeAdapter
    result = await fn(fakeAdapter)
  } catch (err) {
    primaryFailed = true
    primaryError = err
  }

  // `@adonisjs/queue` `QueueManager.restore()` is safe/no-op when `fake()` did not replace adapters.
  // Restore always runs; its failure never replaces the original `fake()` / `fn` error.
  let restoreError: unknown
  let restoreFailed = false
  try {
    await manager.restore()
  } catch (err) {
    restoreFailed = true
    restoreError = err
  }

  if (primaryFailed) throw primaryError
  if (restoreFailed) throw restoreError
  return result as T
}

function isFakeAdapter(value: unknown): value is QueueFakeAdapter {
  return Boolean(value && typeof value === 'object' && typeof (value as QueueFakeAdapter).getPushedJobs === 'function')
}

function queueUnavailable(operation: string): AiException {
  return new AiException(`${QUEUE_PACKAGE} FakeAdapter is required for ${operation}`, 'E_AI_MISSING_DEPENDENCY')
}
