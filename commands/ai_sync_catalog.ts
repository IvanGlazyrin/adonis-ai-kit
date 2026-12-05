import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import type { ModelsDevCatalog } from '../src/catalog/models_dev.js'
import { CatalogModelResolver } from '../src/models/catalog_resolver.js'

/** A `ModelsDevSource`-like catalog source (the kit's `ModelsDevSource` or any compatible object). */
export interface CatalogSource {
  /** Load the catalog (cached). */
  load?: () => Promise<ModelsDevCatalog>
  /** Refresh the catalog. `@adonisjs/core` kit `ModelsDevSource.refresh`. */
  refresh?: (options?: { forceRemote?: boolean }) => Promise<ModelsDevCatalog>
  /** Reset in-memory cache. */
  resetCache?: () => void
}

/** Anything accepted as a no-network injection: a raw `ModelsDevCatalog` or a `CatalogSource`. */
export type CatalogInjection = ModelsDevCatalog | CatalogSource

/**
 * `ai:sync-catalog` — refresh the models.dev catalog used by `CatalogModelResolver`.
 *
 * `BaseCommand`, `startApp: true`. Resolves `ai` from `app.container.make('ai')`, invalidates
 * `CatalogModelResolver` caches and calls `ModelsDevSource.resetCache()` + `ModelsDevSource.refresh()`.
 * No model calls; no secrets logged.
 *
 * No network in tests: inject a `ModelsDevCatalog` (or a compatible source) via `command.modelsDevCatalog` /
 * `command.catalog` / `command.source`, or pass it to `run()`. When injected, nothing is fetched or read from disk.
 */
export default class AiSyncCatalogCommand extends BaseCommand {
  static commandName = 'ai:sync-catalog'
  static description = 'Refresh the models.dev catalog cache used for model resolution and pricing'

  static options: CommandOptions = {
    startApp: true,
  }

  /** Injected raw `ModelsDevCatalog`. When set, no network/disk cache is touched. */
  declare modelsDevCatalog?: ModelsDevCatalog
  /** Injected raw `ModelsDevCatalog` or `CatalogSource`. */
  declare catalog?: CatalogInjection
  /** Injected `CatalogSource`. */
  declare source?: CatalogSource

  async run(injected?: CatalogInjection): Promise<void> {
    // Invalidate kit-level catalog caches first so a re-resolve re-reads the refreshed source.
    CatalogModelResolver.invalidateCache()

    const rawInjected = pickRawCatalog(this.modelsDevCatalog ?? injected ?? this.catalog)
    const injectedSource = pickSource(injected ?? this.source ?? this.catalog)

    let catalogSource: CatalogSource | undefined = injectedSource
    if (!catalogSource && !rawInjected) {
      catalogSource = await this.resolveCatalogSource()
    }

    // Reset in-memory cache on the source (ModelsDevSource.resetCache).
    if (!rawInjected) catalogSource?.resetCache?.()

    let catalog: ModelsDevCatalog | undefined = rawInjected
    if (!catalog) {
      if (catalogSource?.refresh) {
        catalog = await catalogSource.refresh({ forceRemote: true })
      } else if (catalogSource?.load) {
        catalog = await catalogSource.load()
      }
    }

    // Re-apply after refreshing so a `resolve` triggered right after sees fresh data.
    CatalogModelResolver.invalidateCache()

    const providers = catalog ? Object.keys(catalog).length : 0
    const models = catalog ? countModels(catalog) : 0
    this.logger.info(`Catalog synced: ${providers} provider(s), ${models} model(s).`)
  }

  /** `ai.getCatalog()` (`ModelsDevSource`) from `app.container.make('ai')`, or `undefined`. Never throws. */
  protected async resolveCatalogSource(): Promise<CatalogSource | undefined> {
    try {
      const ai = (await this.app.container.make('ai')) as { getCatalog?: () => CatalogSource }
      return ai?.getCatalog?.()
    } catch {
      return undefined
    }
  }
}

function isCatalogSource(value: unknown): value is CatalogSource {
  if (!value || typeof value !== 'object') return false
  const v = value as CatalogSource
  return typeof v.load === 'function' || typeof v.refresh === 'function' || typeof v.resetCache === 'function'
}

function isRawCatalog(value: unknown): value is ModelsDevCatalog {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return !isCatalogSource(value)
}

function pickRawCatalog(value: unknown): ModelsDevCatalog | undefined {
  return isRawCatalog(value) ? value : undefined
}

function pickSource(value: unknown): CatalogSource | undefined {
  return isCatalogSource(value) ? value : undefined
}

function countModels(catalog: ModelsDevCatalog): number {
  let total = 0
  for (const provider of Object.values(catalog)) {
    total += provider && typeof provider === 'object' ? Object.keys(provider.models ?? {}).length : 0
  }
  return total
}
