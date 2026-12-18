---
description: "Approval modes and secrets: approvals.mode, a 32-byte-or-longer ApprovalSecret, scaffolding, and how ask tools are confirmed."
---

# Approvals & secrets

Human approval of `ask` tools (see `approvals.mode`, `approvals.secret`; the types are exported from `adonis-ai-kit`).

## `approvals.mode`

- `blocking` (default): an `ask` tool waits in memory for a decision.
- `resumable`: an `ask` tool stops the run; `status: 'awaiting-approval'`; resolve with `ai.conversations.resolveApprovals`.
  Requires `approvals.secret` and a durable conversation store (`approvals.allowVolatileStore` for tests/dev).

The generated `config/ai.ts` stub ships `approvals: { secret: env.get('AI_APPROVAL_SECRET'), mode: 'blocking' }`.

## `approvals.secret` — `ApprovalSecret`, >= 32 bytes

`approvals.secret` signs approval requests (HMAC, AI SDK `experimental_toolApprovalSecret`). It must be at least
**`APPROVAL_SECRET_MIN_BYTES = 32` bytes**. Read it from an environment variable; **never hardcode it; never log it**.
Wrap it with `approvalSecret(...)` / `requireApprovalSecret(...)` so a logged config shows `[redacted]`, not the value.
`approvalsSecretFromEnv(env, 'AI_APPROVAL_SECRET', 'APP_KEY')` (`adonis-ai-kit/adonis`) returns an `ApprovalSecret`,
reading `AI_APPROVAL_SECRET` and falling back to `APP_KEY`, and **never** accepts <32 bytes.

```ts
import { approvalSecret, approvalsSecretFromEnv, requireApprovalSecret } from 'adonis-ai-kit'
import env from '#start/env' // @adonisjs/env; NO app.env; NO @adonisjs/core/services/env

approvals: {
  secret: approvalsSecretFromEnv(env, 'AI_APPROVAL_SECRET', 'APP_KEY'), // ApprovalSecret
  // or: requireApprovalSecret(env.get('AI_APPROVAL_SECRET')),
  // or: approvalSecret(env.get('AI_APPROVAL_SECRET')!),
  mode: 'blocking',
}
```

`ApprovalSecret` keeps its value in a private field and redacts itself: `JSON.stringify(secret) === '"[redacted]"'`,
`String(secret) === '[redacted]'`, `util.inspect(secret) === '[redacted]'`. `redactSecret(value) === '[redacted]'`.
`serializeAs(value)` produces JSON-safe output with secret-looking keys redacted. Secret masking is never regressed.

## Scaffolding

`node ace configure adonis-ai-kit` (`node ace add adonis-ai-kit`) registers
`adonis-ai-kit/providers/ai_provider` + `adonis-ai-kit/commands`, and uses `@adonisjs/env`:

- `defineEnvVariables` adds `OPENAI_API_KEY=''`, `ANTHROPIC_API_KEY=''`, `AI_APPROVAL_SECRET=<randomBytes(32).toString('base64')>`
  to `.env`; `omitFromExample: ['AI_APPROVAL_SECRET']` keeps the generated `AI_APPROVAL_SECRET` value **out of `.env.example`**.
- `defineEnvValidations` adds `Env.schema.string.optional()` for `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_APPROVAL_SECRET`
  in `start/env.ts` (leading comment `adonis-ai-kit`).
- `AI_APPROVAL_SECRET` is generated randomly per app; nothing secret is hardcoded in `stubs/config/ai.stub`; no `app.env`.
- `conversations` is scaffolded; `approvals.secret` reads `env.get('AI_APPROVAL_SECRET')`. The kit enforces >=32 bytes at
  `ApprovalSecret` construction (and for `approvals: 'resumable'`).

## Durable approvals

`approvals: 'resumable'` needs `conversation` + `approvals.secret` + a durable `ConversationStore`
(`LucidConversationStore`, `adonis-ai-kit/lucid`); `approvals.allowVolatileStore` only for tests/development.
See `docs/guide/resumable-approvals.md`.
