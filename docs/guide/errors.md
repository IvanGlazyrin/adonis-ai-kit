---
description: "AI error handling: AiException and E_AI_* codes, AdonisJS HTTP exception mapping, and secret-safe rendering in exception handlers."
---

# Error handling & AdonisJS HTTP mapping

The kit throws one base error, `AiException` (`E_AI_*`), for the AI failures that reach the caller. This page shows
how to turn it into an AdonisJS HTTP response without leaking a credential. It is additive: the
kit never owns your exception handler, and it never reads `app.errorHandler`.

## `AiException`

```ts
import { AiException, ProviderUnavailableError } from 'adonis-ai-kit/core'

const err = new AiException('model call failed', 'E_AI_PROVIDER_UNAVAILABLE', cause)
err.code    // 'E_AI_PROVIDER_UNAVAILABLE'
err.cause   // the original error, when there is one
```

Most kit errors are `AiException`s with an `E_AI_*` code. Two are plain `Error`s: `CostSinkError` (`E_AI_COST_SINK_ERROR`, thrown by `LucidCostSink.record()` and swallowed when it runs as a `CostTracker` sink) and `PolicyViolationError` (`E_POLICY_VIOLATION`, a tool call refused by policy):

| Code | HTTP | When it happens / what to do |
| ---- | ---- | ---- |
| `E_AI_CONFIG_ERROR` | 500 (503 when the provider is unavailable) | Invalid provider entry or missing key in `config/ai.ts`. Fix the config. |
| `E_AI_PROVIDER_UNAVAILABLE` | 503 | The provider cannot be reached or has no healthy model. Retry later or fix its credentials. |
| `E_AI_BUDGET_EXCEEDED` | 429 | Token/cost budget exhausted. Raise the budget or shorten the run. |
| `E_AI_TOOL_EXECUTION_ERROR` | 500 | A tool threw during execution. Inspect the tool's own error. |
| `E_AI_INVALID_ARGUMENT` | 400 | Bad call options (for example a conversation without `id`, or an empty model list). Fix the call. |
| `E_AI_MISSING_DEPENDENCY` | 500 | An optional package is missing (Lucid, queue, transmit...). Install it. |
| `E_AI_FALLBACK_FAILED` | 503 | Every provider in the chain failed. Check the upstream errors. |
| `E_AI_CONVERSATION_CONFLICT` | 409 | Optimistic-concurrency conflict. Re-read the conversation and retry. |
| `E_AI_CONVERSATION_NOT_FOUND` | 404 | Unknown conversation id, or it belongs to another owner. |
| `E_AI_CONVERSATION_CORRUPT` | 500 | Stored conversation data cannot be read. Audit the store. |
| `E_AI_APPROVAL_NOT_FOUND` | 409 | The approval id is unknown. |
| `E_AI_APPROVAL_INCOMPLETE` | 409 | Not every pending approval was decided. |
| `E_AI_APPROVAL_INVALID` | 400 | Bad signature, or a wrong/rotated approval secret. |
| `E_AI_APPROVAL_REPLAY` | 409 | The call's own `messages` contained approval request/response parts (a replay attempt). |
| `E_AI_SUBAGENT_APPROVAL_REQUIRED` | 409 | An `ask` tool was reached inside a sub-agent. |
| `E_AI_SUBAGENT_DEPTH` | 400 | Sub-agent nesting exceeds `maxDepth`. |
| `E_AI_SUBAGENT_FAILED` | 500 | The sub-agent failed; the parent receives a tool error and goes on. |
| `E_AI_NO_ENABLED_KEYS` | 400 | No enabled BYOK key/model for this user. |
| `E_AI_LUCID_UNAVAILABLE` | 500 | Lucid is not installed or `lucid.db` is not bound. |
| `E_AI_COST_SINK_ERROR` | 500 | The cost sink failed to record. The AI call itself is not broken. |
| `E_AI_ACP_UNSAFE` | 400 | An ACP command or environment entry was rejected as unsafe. |
| `E_AI_ACP_CALL_FAILED` | 502 | The ACP agent call failed. |

An unknown `AiException` is 500. A plain provider error (not a kit error) is classified with
`classifyErrorClass` and described with `getUserFriendlyMessage`; its raw message is not sent.

## AdonisJS exception contracts (actual API)

AdonisJS 7 has two separate pieces:

```ts
// @adonisjs/core/exceptions re-exports @poppinss/utils/exception
import { Exception, createError, RuntimeException, InvalidArgumentsException } from '@adonisjs/core/exceptions'

class PaymentRequired extends Exception {
  static status = 402
  static code = 'E_PAYMENT_REQUIRED'
}

const E_TENANT_MISSING = createError('Tenant missing', 'E_TENANT_MISSING', 400)
```

```ts
// @adonisjs/http-server (re-exported by @adonisjs/core/http)
import { errors } from '@adonisjs/core/http'

errors.E_HTTP_EXCEPTION                 // the class
errors.E_HTTP_EXCEPTION.invoke(body, status, code?)
errors.E_HTTP_REQUEST_ABORTED           // response.abort(...)
errors.E_ROUTE_NOT_FOUND
errors.E_CANNOT_LOOKUP_ROUTE
```

> [!IMPORTANT]
> There is **no named `HttpException` export**. `errors.E_HTTP_EXCEPTION` is the class; its
> instances are named `HttpException` and extend `@adonisjs/core/exceptions` `Exception`
> (`status`, `code`, `message`, `body`). Use `E_HTTP_EXCEPTION.invoke(...)`, not an invented
> `HttpException` import.

The kit wraps this in `adonis-ai-kit/adonis`:

```ts
import {
  E_HTTP_EXCEPTION, Exception, createError,
  httpException, isHttpException, errorStatus, errorCode,
  type HttpExceptionLike,
} from 'adonis-ai-kit/adonis'

const http = httpException({ code: 'E_TENANT_MISSING', message: 'Tenant missing' }, 400, 'E_TENANT_MISSING')
isHttpException(http) // true
errorStatus(http)     // 400
errorCode(http)       // 'E_TENANT_MISSING'
```

## Mapping and safe rendering

```ts
import {
  aiExceptionToHttp, renderAiError, aiErrorStatus, aiErrorCode, isAiException,
} from 'adonis-ai-kit/adonis'

try {
  await ai.generateText({ prompt })
} catch (error) {
  if (isAiException(error)) {
    const rendered = renderAiError(error, {
      providerSecret: config.providers.openai.apiKey, // masked by value
      extraSecrets: [process.env.SOME_TOKEN],          // masked by value
    })
    // { status, code, message, body: { code, message } }
    // If you throw this, your handler/status page must send `http.body`:
    // the stock AdonisJS renderers only send `message`.
    throw aiExceptionToHttp(error) // E_HTTP_EXCEPTION with status/code/body
  }
  throw error
}
```

- `renderAiError(error, options?)` returns `{ status, code, message, body }`. `message` is
  passed through `sanitizeModelTestError` (`sk-...`, `AIza...`, `Bearer ...`, `api_key=...`,
  query `key=`/`token=`, long credential-like strings) plus every string in `extraSecrets` /
  `providerSecret`. `body` is only `{ code, message }`: no stack, no cause, no provider payload.
- `AiErrorRenderOptions`: `extraSecrets?: Array<string | undefined | { toString(): string }>`,
  `providerSecret?: string`, `fallbackMessage?: string`, `fallbackStatus?: number`.
  `fallbackMessage` / `fallbackStatus` apply to non-kit errors only.
- `ApprovalSecret` (and `@poppinss/utils` `Secret`) are secret-like: `release()` / `reveal()` is
  never called by the renderer, and they redact themselves in `String()`, JSON and
  `util.inspect` (`[redacted]`). Pass them in `extraSecrets` without fear; they are never
  serialized.
- `aiExceptionToHttp(error, options?)` = `httpException(rendered.body, rendered.status, rendered.code)`.
- `aiErrorStatus(error)` / `aiErrorCode(error)` expose the mapping alone; `isAiException(error)`
  recognizes both `instanceof AiException` and a cross-package `E_AI_*` code.

## App exception handler

`server.errorHandler` points at your app handler in `start/kernel.ts` (there is no
`app.errorHandler`):

```ts
// start/kernel.ts
import server from '@adonisjs/core/services/server'

server.errorHandler(() => import('#exceptions/handler'))
```

```ts
// app/exceptions/handler.ts (also shipped as stubs/app/exceptions/ai_handler.stub)
import { ExceptionHandler, type HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import { isAiException, renderAiError } from 'adonis-ai-kit/adonis'

/** API keys from config/ai.ts, so a provider error that echoes one is masked. */
function aiProviderSecrets(): string[] {
  const config = app.config.get<{ providers?: Record<string, { apiKey?: string }> }>('ai', {})
  return Object.values(config.providers ?? {})
    .map((provider) => provider?.apiKey)
    .filter((key): key is string => typeof key === 'string' && key.length > 0)
}

export default class HttpExceptionHandler extends ExceptionHandler {
  protected debug = !app.inProduction
  protected renderStatusPages = app.inProduction

  async handle(error: unknown, ctx: HttpContext) {
    if (isAiException(error)) {
      const rendered = renderAiError(error, { extraSecrets: aiProviderSecrets() })
      // Do NOT hand the mapped exception to super.handle: the default renderers send
      // only `error.message`, dropping `code` and `body`.
      ctx.response.status(rendered.status).send(rendered.body)
      return
    }
    return super.handle(error, ctx)
  }

  async report(error: unknown, ctx: HttpContext) {
    if (isAiException(error)) {
      const { code, message, status } = renderAiError(error, { extraSecrets: aiProviderSecrets() })
      ctx.logger.error({ code, status, message }, 'AI request failed')
      return
    }
    return super.report(error, ctx)
  }
}
```

This is the important part: `super.handle` uses AdonisJS's default renderers, and those send
only `error.message` (JSON is `{ message }`; HTML and JSON-API use the message/title). They
ignore an `E_HTTP_EXCEPTION`'s `body` and `code`, so the AI branch sends
`ctx.response.status(rendered.status).send(rendered.body)` itself. For HTML, render a view (or
escaped text) from `rendered.status`, `rendered.code` and `rendered.message`; never interpolate
the raw error. `aiExceptionToHttp` remains useful for your own renderer or status page: it
returns the real `E_HTTP_EXCEPTION` with `status`, `code` and `body`.

`extraSecrets` accepts every configured provider key (shown above). When only one provider is
involved, `providerSecret` is the narrower option (with `aiConfig` being the `config/ai.ts`
value):
`renderAiError(error, { providerSecret: aiConfig.providers?.openai?.apiKey })`.

Registering the kit handler automatically is **not** required. Copy the stub or call
`renderAiError` from your own handler.

> [!WARNING]
> Never log the raw `AiException` or its `cause` for a provider failure: SDK errors can carry
> request headers, the API key, or the provider response body. Log `renderAiError(error)` (code,
> status, sanitized message) instead. `cause` stays available on the error for local debugging.

## Classification helpers

`classifyError(error, abortSignal?)` decides fallback behavior (`retryable`, `skip`, `fatal`)
and the fine-grained `ErrorClass` (`rate_limit`, `overloaded`, `timeout`, `auth_error`, `billing_error`,
`model_not_found`, `prompt_too_long`, `invalid_request`, `server_error`, `network_error`,
`no_output_generated`, `unknown`). `getUserFriendlyMessage(errorClass)` gives the short
operator-facing text used by `renderAiError` for non-kit errors. Both are unchanged by the
HTTP mapping.
