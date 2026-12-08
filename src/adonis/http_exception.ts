import { errors } from '@adonisjs/core/http'

/**
 * AdonisJS error interop for the kit.
 *
 * `@adonisjs/http-server` does **not** export a named `HttpException`. What it exports is the
 * `errors` namespace, whose `E_HTTP_EXCEPTION` member is a class whose instances are named
 * `HttpException` and extend `@adonisjs/core/exceptions` `Exception`. Use
 * `errors.E_HTTP_EXCEPTION` / `E_HTTP_EXCEPTION.invoke(body, status, code?)`.
 *
 * ```ts
 * import { E_HTTP_EXCEPTION } from 'adonis-ai-kit/adonis'
 * throw E_HTTP_EXCEPTION.invoke('Not found', 404, 'E_NOT_FOUND')
 * ```
 */

/**
 * The real `E_HTTP_EXCEPTION` class from `@adonisjs/http-server` (`@adonisjs/core/http`
 * re-exports it). Its instances are `Exception`s with `status`, `code?`, `message` and `body`.
 */
export const E_HTTP_EXCEPTION = errors.E_HTTP_EXCEPTION

/** Re-exported AdonisJS exception primitives so an app needs one import for error interop. */
export { Exception, createError } from '@adonisjs/core/exceptions'

/** The shape of an `E_HTTP_EXCEPTION` instance (AdonisJS calls it `HttpException` at runtime). */
export interface HttpExceptionLike {
  status: number
  code?: string
  message: string
  body: unknown
  name?: string
}

/**
 * Create an AdonisJS HTTP exception. Thin wrapper over
 * `errors.E_HTTP_EXCEPTION.invoke(body, status, code?)`.
 *
 * When `body` is an object with a `message`, that message becomes the exception message;
 * the object itself is kept in `body` for the response.
 */
export function httpException(body: unknown, status: number, code?: string): HttpExceptionLike {
  return E_HTTP_EXCEPTION.invoke(body, status, code)
}

/** Whether `error` is an `E_HTTP_EXCEPTION` instance (`HttpException`). */
export function isHttpException(error: unknown): error is HttpExceptionLike {
  if (!error || typeof error !== 'object') return false
  if (error instanceof E_HTTP_EXCEPTION) return true
  const candidate = error as HttpExceptionLike
  return (
    typeof candidate.status === 'number' &&
    typeof candidate.message === 'string' &&
    'body' in candidate
  )
}

/** HTTP status carried by an error (`status`, then `statusCode`), when it has one. */
export function errorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const candidate = error as { status?: unknown; statusCode?: unknown }
  if (typeof candidate.status === 'number') return candidate.status
  if (typeof candidate.statusCode === 'number') return candidate.statusCode
  return undefined
}

/** Machine-readable code carried by an error (`code`), when it has one. */
export function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}
