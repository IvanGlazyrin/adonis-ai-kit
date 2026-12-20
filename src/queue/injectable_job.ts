import { containerMake } from '../adonis/index.js'
import { loadAdonisApp } from './app.js'
import { QueueJobBase } from './queue_job.js'

/**
 * Queue job that resolves the bound `ai` service from the app/container injected by
 * `@adonisjs/queue` `jobFactory` (`app.container.make(JobClass)`), or from the running app.
 */
export abstract class InjectableQueueJob<TPayload> extends QueueJobBase {
  declare payload: TPayload

  readonly #injectedAppOrContainer?: unknown

  constructor(...args: unknown[]) {
    super()
    this.#injectedAppOrContainer = args[0]
  }

  /** The `ai` binding, from the injected container or the running AdonisJS app. */
  protected async resolveAi<T = unknown>(): Promise<T> {
    const appOrContainer = this.#injectedAppOrContainer ?? (await loadAdonisApp())
    return containerMake<T>(appOrContainer, 'ai')
  }
}
