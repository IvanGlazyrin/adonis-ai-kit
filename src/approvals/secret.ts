import { inspect } from 'node:util'
import { AiException } from '../errors.js'

/** Minimum length of the approval secret, in bytes. */
export const APPROVAL_SECRET_MIN_BYTES = 32

/** Marker substituted for redacted secrets in JSON/String/inspect output. */
export const REDACTED = '[redacted]'

const REDACTED_SECRET = REDACTED

/**
 * The HMAC secret that signs approval requests. It is kept in a private field and redacts itself in JSON, `String()`
 * and `util.inspect`, so a logged config or error does not show it.
 */
export class ApprovalSecret {
  readonly #value: string | Uint8Array

  constructor(value: string | Uint8Array) {
    const bytes = typeof value === 'string' ? Buffer.byteLength(value, 'utf8') : value.byteLength
    if (bytes < APPROVAL_SECRET_MIN_BYTES) {
      throw new AiException(
        `The approval secret must be at least ${APPROVAL_SECRET_MIN_BYTES} bytes long`,
        'E_AI_CONFIG_ERROR'
      )
    }
    this.#value = value
  }

  /** The secret itself, for the AI SDK. Only the approval code calls this. */
  reveal(): string | Uint8Array {
    return this.#value
  }

  toJSON(): string {
    return REDACTED
  }

  toString(): string {
    return REDACTED
  }

  [inspect.custom](): string {
    return REDACTED
  }
}

/** Wraps an approval secret for `approvals.secret`. Read it from an environment variable, not from source code. */
export function approvalSecret(value: string | Uint8Array): ApprovalSecret {
  return new ApprovalSecret(value)
}

/**
 * Validate `value` (string | Uint8Array | `ApprovalSecret`, or a `@poppinss/utils` `Secret`) has at least
 * `APPROVAL_SECRET_MIN_BYTES` bytes and return an `ApprovalSecret`.
 * Reuses `approvalSecret`. `@poppinss/utils` `Secret` extractor is `release()`; `ApprovalSecret` uses `reveal()`;
 * `release()` and `reveal()` are both accepted. `valueOf`/`toString` return `[redacted]`. Never logs the value.
 * No `secret()` kit usage; no `app.env`.
 */
export function requireApprovalSecret(value: unknown): ApprovalSecret {
  if (value instanceof ApprovalSecret) return value
  if (typeof value === 'string') return approvalSecret(value)
  if (value instanceof Uint8Array) return approvalSecret(value)
  const revealed = secretRelease(value)
  if (typeof revealed === 'string') return approvalSecret(revealed)
  if (revealed instanceof Uint8Array) return approvalSecret(revealed)
  throw new AiException(
    `The approval secret must be at least ${APPROVAL_SECRET_MIN_BYTES} bytes long`,
    'E_AI_CONFIG_ERROR'
  )
}

/**
 * Extract a secret value. `@poppinss/utils` `Secret` extractor is
 * `release()`; `ApprovalSecret` uses `reveal()`. Both are accepted. `valueOf`/`toString` return `[redacted]`, never raw.
 */
export function secretRelease(value: unknown): unknown {
  if (!value || typeof value !== 'object') return undefined
  const obj = value as { release?: () => unknown; reveal?: () => unknown }
  if (typeof obj.release === 'function') return obj.release()
  if (typeof obj.reveal === 'function') return obj.reveal()
  return undefined
}

/** Whether `value` is a secret-carrying object (`release()`/`reveal()`) — never serialize it in clear. */
export function isSecretLike(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const obj = value as { release?: () => unknown; reveal?: () => unknown }
  return typeof obj.release === 'function' || typeof obj.reveal === 'function'
}

/** Redact any secret value. Always `'[redacted]'`. Never reveals. Reuses `ApprovalSecret` redaction. */
export function redactSecret(_value: unknown): string {
  return REDACTED
}

/** Keys whose values are treated as secrets in `serializeAs`. */
const SECRET_KEY_RE = /(secret|password|passwd|token|api[-_]?key|authorization|credential|private[-_]?key|app[-_]?key)/i

/** JSON-safe serialization with secret redaction; `ApprovalSecret` -> `'[redacted]'`; secret-looking keys redacted. */
export function serializeAs(value: unknown): unknown {
  return serializeValue(value, new WeakSet())
}

function serializeValue(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null) return null
  if (value instanceof ApprovalSecret) return REDACTED_SECRET
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'bigint') return value.toString()
  if (value === undefined) return undefined
  if (value instanceof Uint8Array) return REDACTED_SECRET
  if (typeof value === 'function') return undefined
  if (typeof value === 'object') {
    // Cycle detection along the current branch only: the entry is removed on the way out, so a
    // shared object referenced twice is serialized twice instead of becoming `undefined`.
    if (seen.has(value as object)) return undefined
    seen.add(value as object)
    try {
      // `@poppinss/utils` `Secret`: `release()`; `ApprovalSecret`: `reveal()`.
      if (isSecretLike(value)) return REDACTED_SECRET
      const toJSON = (value as { toJSON?: () => unknown }).toJSON
      if (typeof toJSON === 'function') {
        try {
          const json = toJSON.call(value)
          if (json === value) return REDACTED_SECRET
          return serializeValue(json, seen)
        } catch {
          return REDACTED_SECRET
        }
      }
      if (value instanceof Date) return (value as Date).toISOString()
      if (Array.isArray(value)) return value.map((item) => serializeValue(item, seen))
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (SECRET_KEY_RE.test(k)) out[k] = v === undefined ? undefined : REDACTED_SECRET
        else out[k] = serializeValue(v, seen)
      }
      return out
    } finally {
      seen.delete(value as object)
    }
  }
  return value
}
