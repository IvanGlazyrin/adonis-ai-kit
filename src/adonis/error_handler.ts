import { isSecretLike } from '../approvals/secret.js'
import { classifyErrorClass, getUserFriendlyMessage, type ErrorClass } from '../error_classifier.js'
import { AiException, ProviderUnavailableError } from '../errors.js'
import { sanitizeModelTestError } from '../models/test_model.js'
import {
  errorCode,
  httpException,
  type HttpExceptionLike,
} from './http_exception.js'

/**
 * Maps kit `AiException`s (and plain provider errors) to AdonisJS HTTP errors and renders a
 * message that is safe to send to a client.
 *
 * The mapping is additive: it never changes an `AiException`, never reads `app.errorHandler`,
 * and does not require the kit to own the app's exception handler. Register the handler in
 * `start/kernel.ts` with `server.errorHandler(() => import('#exceptions/handler'))` and call
 * `aiExceptionToHttp` from the app's `app/exceptions/handler.ts`.
 */

/** A value that may carry a secret. Strings are masked by value; secret-like objects are never revealed. */
export type AiSecretInput = string | undefined | null | { toString(): string }

export interface AiErrorRenderOptions {
  /**
   * Extra secrets to mask by value (API keys, tokens, ...). `ApprovalSecret` and
   * `@poppinss/utils` `Secret` are secret-like: `release()` / `reveal()` is never called, and
   * they redact themselves in `String()` / JSON / `util.inspect`.
   */
  extraSecrets?: AiSecretInput[]
  /** Provider credential involved in the failure; masked like `extraSecrets`. */
  providerSecret?: string
  /** Message used for non-AI errors. Defaults to the classified friendly message. */
  fallbackMessage?: string
  /** Status used for non-AI errors. Defaults to the status derived from the error class. */
  fallbackStatus?: number
}

/** The JSON body of a rendered AI error. It never contains a cause, a stack or a credential. */
export interface AiErrorBody {
  code: string
  message: string
}

export interface RenderedAiError {
  status: number
  code: string
  message: string
  body: AiErrorBody
}

/**
 * HTTP status per kit error code. Codes not listed here are 500 for an `AiException`
 * (the request failed on our side) and derived from the provider error class otherwise.
 */
const STATUS_BY_AI_CODE: Record<string, number> = {
  E_AI_CONFIG_ERROR: 500,
  E_AI_PROVIDER_UNAVAILABLE: 503,
  E_AI_BUDGET_EXCEEDED: 429,
  E_AI_TOOL_EXECUTION_ERROR: 500,
  E_AI_INVALID_ARGUMENT: 400,
  E_AI_MISSING_DEPENDENCY: 500,
  E_AI_FALLBACK_FAILED: 503,
  E_AI_CONVERSATION_CONFLICT: 409,
  E_AI_CONVERSATION_NOT_FOUND: 404,
  E_AI_CONVERSATION_CORRUPT: 500,
  E_AI_APPROVAL_NOT_FOUND: 409,
  E_AI_APPROVAL_INCOMPLETE: 409,
  E_AI_APPROVAL_INVALID: 400,
  E_AI_APPROVAL_REPLAY: 409,
  E_AI_SUBAGENT_APPROVAL_REQUIRED: 409,
  E_AI_SUBAGENT_DEPTH: 400,
  E_AI_SUBAGENT_FAILED: 500,
  E_AI_NO_ENABLED_KEYS: 400,
  E_AI_LUCID_UNAVAILABLE: 500,
  E_AI_COST_SINK_ERROR: 500,
  E_AI_ACP_UNSAFE: 400,
  E_AI_ACP_CALL_FAILED: 502,
}

/** HTTP status for upstream provider errors, by classifier error class. */
const STATUS_BY_ERROR_CLASS: Record<ErrorClass, number> = {
  rate_limit: 429,
  overloaded: 503,
  timeout: 504,
  auth_error: 502,
  billing_error: 402,
  model_not_found: 502,
  prompt_too_long: 400,
  invalid_request: 400,
  server_error: 502,
  network_error: 503,
  no_output_generated: 503,
  unknown: 500,
}

/**
 * Whether `error` is a kit error. `code` is checked as well as `instanceof` so an
 * `E_AI_*` error from another copy of the kit still maps.
 */
export function isAiException(error: unknown): error is AiException {
  if (error instanceof AiException) return true
  if (!(error instanceof Error)) return false
  const code = errorCode(error)
  return typeof code === 'string' && code.startsWith('E_AI_')
}

/** Machine-readable code of an AI error; `E_AI_ERROR` when the error carries no `E_AI_*` code. */
export function aiErrorCode(error: unknown): string {
  if (error instanceof AiException) return error.code
  const code = errorCode(error)
  return typeof code === 'string' && code.startsWith('E_AI_') ? code : 'E_AI_ERROR'
}

function isProviderUnavailable(error: unknown): boolean {
  if (error instanceof ProviderUnavailableError) return true
  return errorCode(error) === 'E_AI_PROVIDER_UNAVAILABLE'
}

/**
 * HTTP status for an AI error.
 *
 * `E_AI_CONFIG_ERROR` is 500, or 503 when the provider itself is unavailable (the error or
 * its `cause` is a `ProviderUnavailableError`). Non-kit errors use the classifier.
 */
export function aiErrorStatus(error: unknown): number {
  const code = aiErrorCode(error)
  if (code === 'E_AI_CONFIG_ERROR') {
    const cause = error && typeof error === 'object' ? (error as { cause?: unknown }).cause : undefined
    if (isProviderUnavailable(error) || isProviderUnavailable(cause)) return 503
  }

  const mapped = STATUS_BY_AI_CODE[code]
  if (mapped !== undefined) return mapped
  if (isAiException(error)) return 500
  return STATUS_BY_ERROR_CLASS[classifyErrorClass(error)] ?? 500
}

function rawMessageOf(error: unknown, options: AiErrorRenderOptions): string {
  if (error instanceof AiException) {
    return error.message.trim() || options.fallbackMessage || error.code
  }
  if (options.fallbackMessage !== undefined) return options.fallbackMessage
  return getUserFriendlyMessage(classifyErrorClass(error))
}

/** Only string secrets can be masked by value. Secret-like objects are skipped, never revealed. */
function maskingSecrets(options: AiErrorRenderOptions): string[] {
  const secrets: string[] = []
  for (const value of options.extraSecrets ?? []) {
    if (typeof value === 'string') {
      secrets.push(value)
    } else if (value !== null && value !== undefined && !isSecretLike(value)) {
      secrets.push(String(value))
    }
  }
  if (typeof options.providerSecret === 'string') secrets.push(options.providerSecret)
  return secrets
}

/**
 * Render an AI error as `{ status, code, message, body }` without leaking a secret.
 *
 * The message goes through `sanitizeModelTestError` (API keys, bearer tokens, `sk-...`,
 * `AIza...`, `key=` query values and long credential-like strings), plus every string in
 * `extraSecrets` / `providerSecret`. `ApprovalSecret` values are never revealed. A non-kit
 * error is described by `getUserFriendlyMessage(classifyErrorClass(error))`, not by its raw
 * message, so an upstream response body cannot leak.
 */
export function renderAiError(error: unknown, options: AiErrorRenderOptions = {}): RenderedAiError {
  const code = aiErrorCode(error)
  const status =
    options.fallbackStatus !== undefined && !isAiException(error)
      ? options.fallbackStatus
      : aiErrorStatus(error)
  const message = sanitizeModelTestError(rawMessageOf(error, options), maskingSecrets(options))
  return { status, code, message, body: { code, message } }
}

/**
 * Convert any error to an AdonisJS `E_HTTP_EXCEPTION` (`HttpException`) carrying the mapped
 * status, the `E_AI_*` code, a safe message and a `{ code, message }` body.
 */
export function aiExceptionToHttp(
  error: unknown,
  options: AiErrorRenderOptions = {}
): HttpExceptionLike {
  const rendered = renderAiError(error, options)
  return httpException(rendered.body, rendered.status, rendered.code)
}
