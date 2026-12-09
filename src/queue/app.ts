/**
 * The AdonisJS app service, loaded lazily so `@adonisjs/queue` integration stays optional.
 * Shared by the queue jobs instead of a copy in each.
 */
export async function loadAdonisApp(): Promise<unknown> {
  const mod = (await import('@adonisjs/core/services/app')) as { default: unknown }
  return mod.default
}
