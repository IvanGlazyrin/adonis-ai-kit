---
description: "Optional @adonisjs/auth integration: per-request scoped AI manager, owner resolution, org-aware tenancy, and BYOK user providers."
---

# Auth & Multi-tenancy (optional `@adonisjs/auth`)

Scope AI calls to the signed-in user (and optionally their organization) and let each user bring their own provider
keys - without the kit importing `@adonisjs/auth`.

`@adonisjs/auth` is an **optional peer** (`^10`): `ctx.auth` and `'auth.manager'` are read structurally, so an app
without auth keeps working, and an app with auth gets per-request AI scoping for free. Verified against
`@adonisjs/auth@10.1.0`.

> `@adonisjs/session`, `@adonisjs/shield`, `@adonisjs/cors`, `@adonisjs/inertia` and frontend auth are **not** part of
> this integration. A session guard needs `@adonisjs/session` installed and configured in the app itself.

## Setup

```bash
npm i @adonisjs/auth
node ace configure @adonisjs/auth
```

`config/auth.ts` (the guard you pick is app-owned):

```ts
import { defineConfig } from '@adonisjs/auth'
import { sessionGuard, sessionUserProvider } from '@adonisjs/auth/session'

const authConfig = defineConfig({
  default: 'web',
  guards: {
    web: sessionGuard({
      useRememberMeTokens: false,
      provider: sessionUserProvider({
        model: () => import('#models/user'),
      }),
    }),
  },
})

export default authConfig
```

Add the password helpers to the user model with `withAuthFinder` from `@adonisjs/auth/mixins/lucid`:

```ts
import { withAuthFinder } from '@adonisjs/auth/mixins/lucid'
import hash from '@adonisjs/core/services/hash'
import { compose } from '@adonisjs/core/helpers'
import { BaseModel, column } from '@adonisjs/lucid/orm'

const AuthFinder = withAuthFinder(() => hash.use('scrypt'), {
  uids: ['email'],
  passwordColumnName: 'password',
})

export default class User extends compose(BaseModel, AuthFinder) {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare email: string

  @column()
  declare password: string
}
```

### The `ctx.auth` middleware

`@adonisjs/auth` v10 has **no root `middleware` export**. The middleware is
`@adonisjs/auth/initialize_auth_middleware`; it resolves `'auth.manager'` from `ctx.containerResolver` and assigns
`ctx.auth = auth.createAuthenticator(ctx)`:

```ts
// start/kernel.ts
server.use([
  () => import('@adonisjs/auth/initialize_auth_middleware'),
])
```

`ctx.auth` is an `Authenticator<KnownGuards>`: `auth.user`, `auth.authenticate()`, `auth.check()`, `auth.use(guard?)`,
`auth.isAuthenticated`, `auth.getUserOrFail()`, `auth.defaultGuard`, `auth.authenticatedViaGuard`. The auth manager
singleton is also available as `'auth.manager'` (or `@adonisjs/auth/services/main`):

```ts
const manager = await app.container.make('auth.manager')
```

For typed auth events, augment `EventsList` with the package's `InferAuthEvents` (type-only):

```ts
import type { Authenticators, InferAuthEvents } from '@adonisjs/auth/types'

declare module '@adonisjs/core/types' {
  interface EventsList extends InferAuthEvents<Authenticators> {}
}
```

The kit also exports a structural `InferAuthEvents` (from `adonis-ai-kit/adonis`) for code that must not import the
optional package.

## The task: scope AI calls to the user

`ScopedAiMiddleware` derives the owner from `ctx.auth` and binds a `ScopedAiManager` on `ctx.containerResolver` - never
on the root container, and never with `container.swap('ai')`. The root `'ai'` binding is untouched.

```ts
// app/middleware/ai_scope_middleware.ts
import type { HttpContext } from '@adonisjs/core/http'
import { ScopedAiMiddleware } from 'adonis-ai-kit/adonis'

const scoped = new ScopedAiMiddleware({
  // owner: (ctx, user) => `org:${user.orgId}`,
  ownerOptions: { preferOrg: false }, // true -> org:<orgId>
  defaults: { maxSteps: 8 },
})

export default class AiScopeMiddleware {
  handle(ctx: HttpContext, next: () => Promise<void>) {
    return scoped.handle(ctx, next)
  }
}
```

Register it **after** the auth middleware (order matters: `ctx.auth` must exist):

```ts
server.use([
  () => import('@adonisjs/auth/initialize_auth_middleware'),
  () => import('#middleware/ai_scope_middleware'),
])
```

In a controller, resolve the per-request manager:

```ts
const ai = await ctx.containerResolver.make('ai') // ScopedAiManager
```

Calls made through it inherit the owner: `ai.generateText({ prompt, conversation: { id } })` is checked against
`user:<id>` (or `org:<orgId>`) without repeating the owner at every call site.

## The task: per-user API keys (BYOK)

BYOK (bring your own key) stores each user's provider credentials and model selection in the database. `@adonisjs/lucid`
stays optional: the tables are read through `lucid.db` only when a resolver runs.

### Tables

Use `userLlmTablesMigrationStub` (`stubs/migrations/create_user_llm_tables.stub`) or create them yourself:

`user_llm_providers`: `id`, `user_id`, `provider_catalog_id`, `api_key`, `is_enabled`, `is_default`, `priority`,
timestamps. `user_llm_models`: `id`, `user_llm_provider_id`, `model_catalog_id`, `is_default`, `is_favorite`,
`favorite_order`, timestamps.

In the Lucid model, hide the key from serialization:

```ts
@column({ serializeAs: null })
declare apiKey: string
```

### Resolving the chain

```ts
import { DbLlmConfigService, selectLlmChainForUser } from 'adonis-ai-kit/lucid'

const service = new DbLlmConfigService({ db }) // or dbLlmConfigService(app)

const chain = await selectLlmChainForUser(user.id, { service })
// ResolvedModel[] - ordered: default provider first, then priority; default/favorite models first.
```

`resolveUserModelChain(userId, options)` / `userModelResolver(service)` / `selectLlmChainForUser(userId, options)`
return `ResolvedModel[] | null`:

- `null` - the user has **no** BYOK rows: keep the env/config fallback (`resolver`, `languageModels`, `defaultModels`,
  provider keys).
- `[]` - the user has rows but no usable enabled key/model: `selectLlmChainForUser` throws `AiException`
  `E_AI_NO_ENABLED_KEYS` instead of silently falling back.
- non-empty - the ordered chain.

Every entry gets `credentialKey: key:<provider id>` (`credentialKey(id)`), so `breakerKeyFor` keys the circuit breaker
per credential, not just per `provider/model`. Disabled providers, blank keys and providers without models are skipped;
`is_enabled` / `is_default` / `is_favorite` accept `true`/`false`, `0`/`1` and `'0'`/`'1'` (MySQL/SQLite); an invalid
`priority` is `0`, never `NaN`; `api_key` is only copied to `ResolvedModel.apiKey`.

Wire it into the middleware:

```ts
new ScopedAiMiddleware({
  resolveModels: async (ctx, user) => {
    if (!user) return null
    const service = await ctx.containerResolver.make('ai.userModels')
    return selectLlmChainForUser(user.id, { service })
  },
})
```

`AiProvider` registers `'ai.userModels'` as a **conditional singleton** (`container.if(...)`) that only resolves when
`lucid.db` is bound - no Lucid, no error, no side effect. `[]` from `resolveModels` is rejected by the middleware
(`failOnEmptyModels: false` disables that).

### Config interplay

BYOK models are scoped `models`:

- `models` (BYOK) take precedence over `defaults.models`, `defaultModels` and `provider` / `model`; an explicit call
  `models` still wins.
- `languageModels` (`LanguageModelFactory` or a fake) builds the SDK model for each entry.
- `resolver: 'catalog'` (or a `ModelResolver`) resolves string references for entries without a BYOK model.
- `CredentialKey` is never forwarded to the AI SDK.

### Secret hygiene

- `providerSecret(value)` returns `'[redacted]'` for a set key (kit `redactSecret`) and `''` when unset.
- `serializeUserLlmProvider(row)` masks `api_key` with kit `serializeAs` (`undefined` when the provider has no key);
  never log a raw provider row.
- `sanitizeModelTestError(message, extraSecrets)` redacts keys from `ai.testModel` errors.
- `approvals`, `approvals.mode` and `approvals.secret` (`ApprovalSecret`) are unchanged.
- `app.usingVineJS` and the `@adonisjs/lucid` `unique` / `exists` VineJS rules are left intact.

## Reference

### Owner resolution

`ownerFor(ctx, user)` defaults to `user:<id>`. With `ownerOptions.preferOrg` (or when the user has no id) it is
`org:<orgId>`. A custom `owner: (ctx, user) => ...` resolver wins; it may be async. Supported user id fields: `id`,
`userId`, `$primaryKeyValue`, `getUserId()`; organization fields: `orgId`, `organizationId`, `tenantId`, `org.id`.

### Per-request semantics

- **No auth** - when the auth middleware did not run, `ctx.auth` is absent: `ScopedAiMiddleware` is a no-op and calls
  `next()`. On a guest request `ctx.auth` exists but has no user: defaults are still bound, but BYOK `resolveModels`
  is skipped.
- **Defaults only** - the middleware calls `ScopedAiManager.withDefaults({ conversation: { owner }, ... })`. Explicit
  call `provider` / `model` / `models` always win (`mergeAiDefaults` precedence). An `owner` default is kept when the
  call supplies only `conversation.id`, and an explicit call owner wins. An owner-only default is never forwarded as a
  conversation: a plain call stays plain, and the owner is attached once the call supplies `conversation.id`.
- **Per request** - the binding lives on `ctx.containerResolver` (isolated from the root container) under the key
  `'ai'`, changeable with `key`. Running the middleware twice in one request is a no-op: the already scoped binding
  is kept.

### Conditional container bindings

The kit wraps the real `@adonisjs/fold` APIs (`container.if`, `container.when(...).asksFor`,
`container.conditionalBinding`, `container.createResolver`) in no-op-safe helpers:

```ts
import { containerIf, containerWhen, containerConditionalBinding, containerCreateResolver } from 'adonis-ai-kit/adonis'

containerIf(app, (resolver) => resolver.hasBinding('lucid.db'))
  ?.singleton('ai.userModels', async (resolver) => {
    const db = await resolver.make('lucid.db')
    return new DbLlmConfigService({ db })
  })

containerWhen(app, UsersController)
  ?.asksFor(DbLlmConfigService)
  .provide(async (resolver) => resolver.make('ai.userModels'))

containerConditionalBinding(app, () => process.env.FEATURE_AI === '1', 'feature.ai', () => true, true)

const requestResolver = containerCreateResolver(app) // real @adonisjs/fold ContainerResolver
requestResolver?.bindValue('requestId', id)
```

Conditions run on every resolution; a false condition falls back to the regular binding. `ctx.containerResolver` is
the per-request resolver AdonisJS already creates for every HTTP request - bind request values there, not on the root
container.
