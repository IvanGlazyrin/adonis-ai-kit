---
description: "Test AI code without network calls: the testing module, AdonisJS integration, faking models and tools, and simulating failover outages."
---

# Testing & Test Doubles

The `adonis-ai-kit/testing` module replaces the model, not the manager, so fallback, the circuit breaker, guards and cost tracking run for real, without live network requests or API costs.

---

## AdonisJS Testing Integration

`adonis-ai-kit/testing` is additive on `@adonisjs/core` `^7.0.0`. It resets **your** `'ai'` container binding; it never
mutates your app state destructively.

### Reset / bind / restore the `'ai'` binding

```ts
import {
  resetAi,
  restoreAi,
  bindAi,
  bindFakeAi,
  withFakeAi,
  withFakeConversationStore,
  resetAiForTest,
} from 'adonis-ai-kit/testing'
```

- `resetAi(app)` / `restoreAi(app)` (**async**): restore `'ai'`. Calls `container.restore('ai')` (with
  `container.restoreAll()` only as a fallback when `restore` is unavailable), then re-binds the original `'ai'`
  captured by `bindAi`. Nested `bindAi` calls restore their own snapshot, in order. `container.swap` is class-only in
  `@adonisjs/fold` and is never called on `'ai'`; the `'ai'` key is overridden with `container.bindValue('ai', …)`.
- `bindAi(app, ai)` (**async**): snapshots the original `'ai'` (only when it resolves to a value), then
  `container.bindValue('ai', ai)`.
- `bindFakeAi(app, fake)`: `bindAi` alias; `container.bindValue('ai', fake)`.
- `withFakeAi(app, fake, fn)`: `await bindFakeAi`, `try { await fn(fake) } finally { await resetAi(app) }`.
- `withFakeConversationStore(app, store, fn)`: temporarily set `config.ai.conversations.store`, `try/finally`
  restore. Call it **before** the `'ai'` manager is first resolved: the container caches the singleton and cannot
  rebuild it, so an already-resolved manager keeps its original store. It does not reset `'ai'` (that would drop an
  enclosing `withFakeAi` snapshot). `conversationStoreContract` still applies to `store`.
- `resetAiForTest(app, options?)`: `await resetAi` + optional lazy `@adonisjs/core/test_utils`, `@japa/plugin-adonisjs`,
  `@adonisjs/lucid` / `@adonisjs/queue` hooks.

`@adonisjs/fold` limitation: `bindValue` adds an entry to the container's binding values, and
`restore`/`restoreAll` only clear swaps; there is no public unbind. Re-binding the snapshotted original makes
`make('ai')` return it again, but a binding added where none existed cannot be removed programmatically. Prefer
`withFakeAi` / `withFakeConversationStore`, which restore in `finally`.

```ts
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { resetAi, resetAiForTest, withFakeAi } from 'adonis-ai-kit/testing'

test.group('agent', (group) => {
  group.each.setup(() => resetAiForTest(app))
  group.each.teardown(() => resetAi(app)) // returns the promise; Japa awaits it

  test('answers from a fake model', async ({ assert }) => {
    await withFakeAi(app, { generateText: async () => ({ text: 'ok' }) }, async () => {
      /* ... */
    })
  })
})
```

### Test-mode app state

Works with `app.inTest`, `app.getMode() === 'test'`, `app.getEnvironment() === 'test'`, `app.usingVineJS`. There is **no**
`app.env`, no `app.metaFiles`, no `app.errorHandler`; meta files live under `app.rcFile.metaFiles`. `AiProvider.start()`
registers additive testing hooks in test mode. `isAiTestApp(app)`, `usingVineJS(app)`.

### AdonisJS test utils & Japa

`@adonisjs/core/test_utils` (`TestUtils`, `adonisTestUtils(app)`, the `'testUtils'` container binding) and
`@japa/plugin-adonisjs` (`pluginAdonisJS(app)`, `japaAdonisJsPlugin(app)`) are supported; `resetAiForTest` works inside
Japa `setup`/`teardown`. `@adonisjs/core` `services/test_utils` / `@adonisjs/core/services/app`.

### Lucid & Queue (optional, lazy)

- `lucidDatabaseTestUtils(app, connectionName?)`: `@adonisjs/lucid` `DatabaseTestUtils`
  (`migrate`/`truncate`/`seed`/`wrapInGlobalTransaction`). One implementation, in `adonis-ai-kit/lucid`
  (`src/lucid/lucid_resolving.ts`); `adonis-ai-kit/testing` re-exports it. Lucid registers `testUtils.db(...)` via
  **`@adonisjs/lucid` `container.resolving('testUtils', …)`**; **`@adonisjs/lucid` `unique`/`exists`** VineJS rules and
  `app.usingVineJS` are preserved. Optional `@adonisjs/lucid` `^22.0.0`. `@adonisjs/lucid` `plugins/db`.
- `queueFakeAdapter(app)`: `@adonisjs/queue` `FakeAdapter` (`QueueFakeAdapter` is the single type from
  `adonis-ai-kit/queue`). Optional `@adonisjs/queue`. Delegates to
  `adonis-ai-kit/queue` `createQueueFakeAdapter`. Verified `@adonisjs/queue@0.7` does not re-export `FakeAdapter` at
  package root; use `@boringnode/queue/drivers/fake_adapter` (`FakeAdapter`, `fake`) or `@adonisjs/queue`
  `QueueManager.fake()`, which returns `FakeAdapter`. In installed v0.7 the constructor/factory comes from
  `@boringnode/queue`, while `@adonisjs/queue` exposes `QueueManager.fake`.
- Optional packages are **lazy-imported**; each helper is a **no-op when the package is missing**; `resetAi` never
  clears `container.resolving('testUtils', …)` hooks, `unique`/`exists`, `app.usingVineJS`, `app.rcFile.metaFiles`, or
  other swaps when `container.restore('ai')` is available. `@adonisjs/lucid` `DatabaseTestUtils`, `@adonisjs/queue`
  `FakeAdapter`.

### `fake_ai.stub`

Scaffold a Japa test: `stubs/make/fake_ai.stub` (`fakeAiStub`) uses `withFakeAi(app, fake, fn)`. Renders
`tests/unit/<name>`; `app.makePath`. No `app.env`.

---

## Mocking Models & Tools

Test interactions deterministically using `fakeModel`, `fakeProvider`, and `fakeTools`:

```ts
// tests/unit/agent_test.spec.ts
import { test } from '@japa/runner'
import { fakeModel, fakeProvider, fakeTools } from 'adonis-ai-kit/testing'
import { AiManager, defineConfig } from 'adonis-ai-kit'

test.group('Order Agent', () => {
  test('invokes order tracking tool and formats response', async ({ assert }) => {
    // 1. Script the model's answers (one entry per model call)
    const model = fakeModel([
      { toolCalls: [{ name: 'trackOrder', input: { orderId: 'ORD-101' } }] },
      { text: 'Order ORD-101 is out for delivery.', usage: { input: 80, output: 25 } },
    ])

    const tools = fakeTools({
      trackOrder: () => ({ status: 'Out for delivery' }),
    })

    const manager = new AiManager(
      defineConfig({
        default: 'mock',
        providers: { mock: fakeProvider(model) },
      })
    )

    const response = await manager.generateText({
      prompt: 'Status of order ORD-101',
      tools: tools.tools,
      maxSteps: 2,
    })

    assert.equal(response.text, 'Order ORD-101 is out for delivery.')
    tools.assertToolCalled('trackOrder', { orderId: 'ORD-101' })
    model.assertCalledTimes(2)
  })
})
```

- A script entry is a `FakeStep` (`text`, `toolCalls`, `object`, `usage`, `finishReason`, `error`) or a function that receives the call. An exhausted script throws `FakeScriptExhaustedError`.
- Usage defaults to 10 input and 10 output tokens (`usage: { input, output, cacheRead, cacheWrite, reasoning }`).
- Model assertions: `calls`, `assertCalledTimes`, `assertPromptContains`, `assertToolOffered`, `assertToolNotOffered`, `assertProviderOption`. Tool assertions: `inputs`, `assertToolCalled(name, match?)`, `assertToolNotCalled`. A failed assertion throws `FakeAssertionError`.
- `fakeLanguageModels({ 'provider/model': model })` and `fakeResolver()` cover `models` chains.

---

## Testing Failover & Outages

Simulate API rate limits (`429`) or server downtime (`503`) with `fakeApiError(status)`, which is classified like a provider error:

```ts
import { fakeModel, fakeProvider, fakeApiError } from 'adonis-ai-kit/testing'

test('fails over to secondary provider on 429 rate limit', async ({ assert }) => {
  const primary = fakeModel([{ error: fakeApiError(429) }])
  const secondary = fakeModel([{ text: 'Response from secondary' }])

  const manager = new AiManager(
    defineConfig({
      default: 'primary',
      providers: {
        primary: fakeProvider(primary),
        secondary: fakeProvider(secondary),
      },
      fallbackCascade: ['secondary'],
    })
  )

  // maxRetries: 0 stops the AI SDK from retrying the 429 on the same model
  const response = await manager.generateText({ prompt: 'Hello', maxRetries: 0 })
  assert.equal(response.text, 'Response from secondary')
})
```

---

## Testing Custom Conversation Stores

If you implement a custom `ConversationStore` adapter, run the standard contract test suite against it:

```ts
import { test } from '@japa/runner'
import { conversationStoreContract } from 'adonis-ai-kit/testing'
import { CustomStore } from '#services/custom_store'

for (const check of conversationStoreContract(() => new CustomStore())) {
  test(`conversation store: ${check.name}`, () => check.run())
}
```

---

## Testing Live Connectivity (`ai.testModel`)

To verify a configured provider, model ref, or user-supplied API key at runtime (for example behind a "Test connection" button in settings), use `ai.testModel()` or `testLanguageModel()` from `adonis-ai-kit/models`. It probes the model with `maxRetries: 0`, leaves the `CircuitBreaker` and `CostTracker` untouched, classifies failures, and redacts secrets from `safeMessage`:

```ts
const result = await ai.testModel({
  providerId: 'openai',
  modelId: 'gpt-6-sol',
  protocol: 'openai',
  apiKey: userApiKey,
})
// { ok: true, provider: 'openai', model: 'gpt-6-sol', latencyMs: 280, response: 'OK' }
```
