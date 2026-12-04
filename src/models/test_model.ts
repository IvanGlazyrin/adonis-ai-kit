import { generateText, type LanguageModel } from 'ai'
import type { AcpAgentRuntimeConfig } from '../acp/types.js'
import { classifyErrorClass, type ErrorClass } from '../error_classifier.js'
import { AiException } from '../errors.js'
import type { ModelResolver } from './catalog_resolver.js'
import { LanguageModelFactory } from './language_model_factory.js'
import { resolveProviderNpm } from './protocols.js'
import type { LanguageModelSource, ResolvedModel } from './types.js'

const DEFAULT_TEST_PROMPT = 'Respond with "OK" to confirm you are working.'
const DEFAULT_TEST_TIMEOUT_MS = 30_000

/** Input accepted by `testLanguageModel` / `ai.testModel` when not passing a `ResolvedModel` or ref string. */
export interface ModelTestTarget {
  providerID?: string
  providerId?: string
  provider?: string
  modelID?: string
  modelId?: string
  model?: string
  apiUrl?: string
  baseURL?: string
  npm?: string
  protocol?: string
  apiKey?: string
  headers?: Record<string, string>
  acpConfig?: AcpAgentRuntimeConfig
}

export interface TestModelOptions {
  /** Reuse an existing `LanguageModelSource` (e.g. `ai`'s factory). When omitted, a temporary factory is created and shut down. */
  factory?: LanguageModelSource
  /** Required when `target` is a model reference string. */
  resolver?: ModelResolver
  /** Custom `fetch` transport used when creating a temporary `LanguageModelFactory`. */
  fetch?: typeof fetch
  /** Request timeout in ms. Default: 30_000. */
  timeoutMs?: number
  /** Prompt sent to the model. Default: `'Respond with "OK" to confirm you are working.'`. */
  prompt?: string
  /** Optional custom runner for unit tests. */
  generate?: (options: {
    model: LanguageModel
    prompt: string
    maxRetries: number
    abortSignal: AbortSignal
  }) => Promise<{ text?: string }>
}

export interface ModelTestResult {
  ok: boolean
  provider: string
  model: string
  latencyMs: number
  response?: string
  errorClass?: ErrorClass
  safeMessage?: string
}

/** Redacts API keys, bearer tokens and long credential-like strings from an error message before returning it to callers/UI. */
export function sanitizeModelTestError(message: string, extraSecrets: Array<string | undefined> = []): string {
  let sanitized = message
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 4) {
      sanitized = sanitized.split(secret).join('****')
    }
  }
  return sanitized
    .replace(/([?&](?:key|api_key|apiKey|token)=)[^&\s]+/gi, '$1****')
    .replace(/(sk-[a-zA-Z0-9_-]{4})[a-zA-Z0-9_-]+/g, '$1****')
    .replace(/(AIza[a-zA-Z0-9_-]{4})[a-zA-Z0-9_-]+/g, '$1****')
    .replace(/(Bearer\s+)[a-zA-Z0-9._+/=-]+/gi, '$1****')
    .replace(/(api[_-]?key[:=]\s*)[a-zA-Z0-9._+/=-]+/gi, '$1****')
    .replace(/(?<![a-zA-Z0-9_-])([a-zA-Z0-9_-]{4})[a-zA-Z0-9_-]{16,}(?![a-zA-Z0-9_-])/g, '$1****')
}

function toResolvedModel(target: ResolvedModel | ModelTestTarget): ResolvedModel {
  const rec = target as ModelTestTarget
  const providerID = rec.providerID ?? rec.providerId ?? rec.provider
  const modelID = rec.modelID ?? rec.modelId ?? rec.model
  if (!providerID || !modelID) {
    throw new AiException(
      'Model test target must include provider (providerID/providerId) and model (modelID/modelId).',
      'E_AI_INVALID_ARGUMENT'
    )
  }
  const npm = rec.npm || rec.protocol ? resolveProviderNpm({ npmPackage: rec.npm, protocol: rec.protocol }) : undefined
  return {
    providerID,
    modelID,
    apiUrl: rec.apiUrl ?? rec.baseURL,
    npm,
    apiKey: rec.apiKey,
    headers: rec.headers,
    acpConfig: rec.acpConfig,
  }
}

/**
 * Probes a model / credential without touching any `CircuitBreaker` or `CostTracker`.
 * Safe to expose behind a settings UI "Test connection" endpoint: errors are classified and
 * secrets are redacted from `safeMessage`.
 */
export async function testLanguageModel(
  target: ResolvedModel | ModelTestTarget | string,
  options: TestModelOptions = {}
): Promise<ModelTestResult> {
  const startedAt = Date.now()
  const timeoutMs = options.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS
  const prompt = options.prompt ?? DEFAULT_TEST_PROMPT
  const runGenerate =
    options.generate ??
    ((params) => generateText(params as Parameters<typeof generateText>[0]) as Promise<{ text?: string }>)

  let provider = typeof target === 'string' ? target : (target.providerID ?? (target as ModelTestTarget).providerId ?? (target as ModelTestTarget).provider ?? 'unknown')
  let model = typeof target === 'string' ? target : (target.modelID ?? (target as ModelTestTarget).modelId ?? (target as ModelTestTarget).model ?? 'unknown')
  let secret = typeof target === 'string' ? undefined : target.apiKey

  const ownFactory = options.factory ? undefined : new LanguageModelFactory({ timeoutMs, fetch: options.fetch })
  const factory = options.factory ?? ownFactory!

  try {
    let resolved: ResolvedModel
    if (typeof target === 'string') {
      if (!options.resolver) {
        throw new AiException(
          `A resolver is required to test model reference "${target}".`,
          'E_AI_CONFIG_ERROR'
        )
      }
      resolved = await options.resolver.resolve(target)
    } else {
      resolved = toResolvedModel(target)
    }

    provider = resolved.providerID
    model = resolved.modelID
    secret = resolved.apiKey ?? secret

    const languageModel = await factory.create(resolved)
    const result = await runGenerate({
      model: languageModel,
      prompt,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(timeoutMs),
    })

    return {
      ok: true,
      provider,
      model,
      latencyMs: Date.now() - startedAt,
      response: result.text,
    }
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      provider,
      model,
      latencyMs: Date.now() - startedAt,
      errorClass: classifyErrorClass(err),
      safeMessage: sanitizeModelTestError(rawMessage, [secret]),
    }
  } finally {
    await ownFactory?.shutdown().catch(() => undefined)
  }
}
