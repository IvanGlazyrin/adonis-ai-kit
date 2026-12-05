import { buildAcpRuntimeConfig } from '../acp/acp_agents.js'
import type { AcpRuntimeOptions } from '../acp/types.js'
import type { ModelsDevCatalog } from '../catalog/models_dev.js'
import { parseModelRef } from './model_ref.js'
import { ACP_NPM, resolveProviderNpm } from './protocols.js'
import type { ResolvedModel } from './types.js'

export interface ModelResolver {
  resolve(ref?: string): Promise<ResolvedModel>
}

export interface CatalogModelResolverOptions {
  catalog: { load(): Promise<ModelsDevCatalog> }
  /** Model reference used when `resolve()` is called without one. */
  defaultModelRef?: () => string | undefined
  /** Provider to use for refs that are not provider-prefixed. */
  explicitProvider?: () => string | undefined
  /** Default: the first non-empty `process.env[name]`. */
  getApiKey?: (envNames: string[]) => string | undefined
  acp?: AcpRuntimeOptions
}

function firstEnvValue(envNames: string[]): string | undefined {
  for (const name of envNames) {
    const value = process.env[name]
    if (value) return value
  }
  return undefined
}

/** Registered resolver instances, so `CatalogModelResolver.invalidateCache()` can reach them. */
const cacheRegistry = new Set<CatalogModelResolver>()
/** Timestamp of the last `invalidateCache()` call; informational. */
let invalidatedAt = 0

/** Monotonic counter bumped by `CatalogModelResolver.invalidateCache()`. */
export function catalogCacheInvalidatedAt(): number {
  return invalidatedAt
}

export class CatalogModelResolver implements ModelResolver {
  /**
   * Invalidates any cached catalog data for resolvers created by this kit. `CatalogModelResolver` reads through to
   * `options.catalog.load()` on every `resolve`, but the underlying `ModelsDevSource` keeps its own in-memory/disk
   * cache; this clears the kit-level memo registry. Pair with `ModelsDevSource.resetCache()` / `refresh()`
   * (e.g. `ai:sync-catalog`). Never throws.
   */
  static invalidateCache(): void {
    invalidatedAt = Date.now()
    // Best-effort: reset any cacheable underlying catalog source (e.g. `ModelsDevSource.resetCache`).
    for (const resolver of cacheRegistry) {
      const catalog = (resolver as unknown as { options?: { catalog?: { resetCache?: () => void } } }).options?.catalog
      try {
        catalog?.resetCache?.()
      } catch {
        // never throw
      }
    }
    cacheRegistry.clear()
  }

  constructor(private readonly options: CatalogModelResolverOptions) {
    cacheRegistry.add(this)
  }

  async resolve(ref?: string): Promise<ResolvedModel> {
    const { options } = this
    const catalog = await options.catalog.load()
    const resolved = ref || options.defaultModelRef?.()
    const explicitProvider = options.explicitProvider?.()

    const picked = resolved
      ? providerModelFromRef(catalog, resolved, explicitProvider)
      : providerModelByDefault(catalog, explicitProvider)
    const { providerID } = picked
    const provider = catalog[providerID]
    const modelID = modelIdFor(provider, picked.modelID, resolved)

    const npm = resolveProviderNpm({ npmPackage: provider.npm, protocol: provider.protocol })
    const apiKey = (options.getApiKey ?? firstEnvValue)(provider.env ?? [])
    if (provider.protocol === 'acp') {
      const acp = this.acpModel(providerID, provider, modelID, npm)
      if (acp) return acp
    }

    const modelInfo = provider.models[modelID]
    return {
      providerID,
      modelID,
      apiUrl: provider.api,
      npm,
      apiKey,
      headers: modelInfo?.headers,
    }
  }

  /** An ACP model runs the built-in agent it names; `null` when no runtime can be built for it. */
  private acpModel(
    providerID: string,
    provider: ModelsDevCatalog[string],
    modelID: string,
    npm: string | undefined
  ): ResolvedModel | null {
    const agentId = modelID || Object.keys(provider.models)[0]
    const acpConfig = buildAcpRuntimeConfig(agentId, this.options.acp)
    if (!acpConfig) return null
    return { providerID, modelID: agentId, npm: npm || ACP_NPM, acpAgentId: agentId, acpConfig }
  }
}

/** A bare reference may name a model id exactly when the parsed id is not one of the provider's models. */
function modelIdFor(provider: ModelsDevCatalog[string], parsedModelId: string, resolved: string | undefined): string {
  if (!provider.models[parsedModelId] && resolved && provider.models[resolved]) return resolved
  return parsedModelId
}

/** The provider and model named by a reference (explicit provider or `provider/model`). */
function providerModelFromRef(
  catalog: ModelsDevCatalog,
  resolved: string,
  explicitProvider: string | undefined
): { providerID: string; modelID: string } {
  const parsed = parseModelRef({
    modelRef: resolved,
    explicitProvider,
    knownProviderIds: Object.keys(catalog),
  })
  if (!catalog[parsed.providerId]) throw new Error(`Unknown provider: ${parsed.providerId}`)
  return { providerID: parsed.providerId, modelID: parsed.modelId }
}

/** No reference: the explicit provider's first model. */
function providerModelByDefault(
  catalog: ModelsDevCatalog,
  explicitProvider: string | undefined
): { providerID: string; modelID: string } {
  const providerID = explicitProvider || ''
  if (!catalog[providerID]) throw new Error('A model or provider is required')
  return { providerID, modelID: Object.keys(catalog[providerID].models)[0] }
}
