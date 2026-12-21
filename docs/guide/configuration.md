---
description: "Configure config/ai.ts: providers, default model, model chains, environment variables, and creating the AiManager yourself."
---

# Configuration

Configuration for `adonis-ai-kit` lives in `config/ai.ts`.

---

## Configuration File

Create or update `config/ai.ts` using the `defineConfig` helper:

```ts
// config/ai.ts
import env from '#start/env'
import { defineConfig } from 'adonis-ai-kit'

export default defineConfig({
  // Default provider used when none is specified
  default: 'openai',

  // Configured AI provider instances
  providers: {
    openai: {
      driver: 'openai',
      apiKey: env.get('OPENAI_API_KEY'),
      defaultModel: 'gpt-6-sol',
    },
    anthropic: {
      driver: 'anthropic',
      apiKey: env.get('ANTHROPIC_API_KEY'),
      defaultModel: 'claude-sonnet-5-5',
    },
    gemini: {
      driver: 'google',
      apiKey: env.get('GEMINI_API_KEY'),
      defaultModel: 'gemini-3.5-flash',
    },
  },

  // Fallback providers to try in order when the primary provider fails with 429/5xx errors
  fallbackCascade: ['anthropic', 'gemini'],

  // Circuit breaker settings per provider:model
  circuitBreaker: {
    failureThreshold: 5,        // Open circuit after 5 consecutive failures
    recoveryTimeoutMs: 30_000,  // Wait 30s before trying a probe request
    halfOpenMaxAttempts: 2,     // Require 2 successful probes before closing circuit
  },
})
```

`defineConfig` requires at least one provider and checks that `default` and every `fallbackCascade` entry are registered. When `fallbackCascade` is omitted, every other provider except `acp` and `custom` ones becomes a fallback. A fallback provider uses its own `defaultModel` (or `fallbackModels[provider]`); the model requested for the primary provider is never forwarded.

### Other Options

| Key | Description |
| :--- | :--- |
| `fallbackModels` | Model per fallback provider, e.g. `{ anthropic: 'claude-sonnet-5-5' }` |
| `budget` | `pricing` (USD per 1M tokens per model), `defaultAgentName`, `sink` (called with every cost record, may be async, never awaited) and `maxRecords` (records kept in memory, `0` keeps aggregates only; see [Persisting cost records](/guide/budget-and-cost#persisting-cost-records)). `maxTokensPerRequest` and `maxCostPerRequestUsd` log a warning when a call goes over them; with `budget.enforce: true` they also stop the tool loop after the step that crosses either limit (see [Token Budget](/guide/budget-and-cost)) |
| `catalog` | models.dev settings: `preferCache`, `cachePath`, `overridePath`, `ttlMs`, `autoPricing`, `systemProviders` |
| `agentConfigsDir` / `agentSkillsDir` | Agent manifests and skills (default `resources/agent-configs`, `resources/agent-skills`) |
| `resolver` / `languageModels` | Resolve and build entries of `models` chains (`resolver: 'catalog'` wires the built-in `ModelsDevSource` and configured provider keys/URLs automatically) |
| `defaultModels` | Default dynamic model chain (`Array<ResolvedModel \| string>`) used when a call omits `models`, `provider`, and `model` |
| `fetch` / `timeoutMs` | Custom `fetch` transport (e.g. an undici proxy dispatcher) and timeout in ms (default `180_000`) for SDK providers and `LanguageModelFactory` chains; the `models.dev` catalog download uses its own fixed 6-second timeout |
| `acp` | Default `permissionPolicy`, `inheritEnv`, `shareDriver`, and `env` for ACP drivers created lazily by `LanguageModelFactory` |
| `jsonRecovery` | Default `jsonRecovery` flag for calls that pass `schema` (default `false`) |
| `conversations` | `store` (a `ConversationStore`, `'memory'`, or `'lucid'`), `durable`, `connection`, `conversationsTable`, `messagesTable` (default: in memory; `'lucid'`/`durable` auto-wires `LucidConversationStore` when `@adonisjs/lucid` is present; see [Lucid persistence](/guide/lucid)) |
| `mcp` | MCP server definitions; call `ai.mcp.registerTools(ai.getToolRegistry())` to register their tools (see [MCP Servers as Tools](/guide/mcp-tools)) |
| `approvals` | `mode`, `secret`, `ttlMs`, `allowVolatileStore` for `ask` tools |
| `transmit` | Optional `@adonisjs/transmit` wiring: `true` or `{ channelFor, registerRoutes, routeHandlerModifier }` (see [Realtime Transmit](/guide/transmit)); also settable with `new AiProvider(app, { transmit })` |

---

## Creating the Manager Yourself

The service provider builds the `ai` singleton. To build a manager by hand (a worker, a test, or a library on top of
the kit), pass the config and, optionally, the services it should use instead of creating its own:

```ts
import { AiManager, CircuitBreaker, CostTracker, defineConfig } from 'adonis-ai-kit/core'

const ai = new AiManager(defineConfig({ /* ... */ }), {
  logger,
  costTracker: new CostTracker({ sink: saveCostRecord }),
  circuitBreaker: sharedBreaker, // shared with code that calls runModelChain directly
})
```

The fields are `logger`, `costTracker`, `toolRegistry`, `catalog`, `agentLoader`, `confirmation`, `mcp`,
`circuitBreaker` and `observer`. The positional form `new AiManager(config, logger, costTracker, ...)` still works and is deprecated.

## Environment Variables

Define your API credentials in `.env`:

```dotenv
OPENAI_API_KEY=sk-proj-...
ANTHROPIC_API_KEY=sk-ant-...
GEMINI_API_KEY=AIzaSy...
```

Add validation in `start/env.ts`:

```ts
// start/env.ts
import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  OPENAI_API_KEY: Env.schema.string.optional(),
  ANTHROPIC_API_KEY: Env.schema.string.optional(),
  GEMINI_API_KEY: Env.schema.string.optional(),
})
```

When `apiKey` is omitted, the drivers read `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` / `GOOGLE_API_KEY` or `GROQ_API_KEY` from the environment. The same applies to the other settings the config leaves out: `OPENAI_BASE_URL`, `ANTHROPIC_BASE_URL`, `OPENAI_ORG_ID` and `OLLAMA_BASE_URL` (default `http://localhost:11434/v1`).

---

## Provider Drivers

| Driver | Package | Settings |
| :--- | :--- | :--- |
| `'openai'` | `@ai-sdk/openai` | `apiKey`, `organization`, `project`, `baseURL`, `headers` |
| `'anthropic'` | `@ai-sdk/anthropic` | `apiKey`, `baseURL`, `headers` |
| `'google'` / `'gemini'` | `@ai-sdk/google` | `apiKey`, `baseURL`, `headers` |
| `'groq'` | `@ai-sdk/groq` | `apiKey`, `baseURL`, `headers` |
| `'ollama'` | `@ai-sdk/openai-compatible` | `baseURL` (default `http://localhost:11434/v1`), `headers` |
| `'acp'` | `@mcpc-tech/acp-ai-provider` | Local coding agents (see [ACP Coding Agents](/guide/acp-agents)) |
| `'custom'` | any | `factory` returns an AI SDK `LanguageModel` or `(modelId) => LanguageModel` |

Every driver accepts `defaultModel`.

---

## Custom Base URLs & Proxies

If you route requests through an AI Gateway (e.g. Cloudflare AI Gateway, Portkey, LiteLLM) or a corporate reverse proxy, specify the `baseURL`:

```ts
// config/ai.ts
providers: {
  openai: {
    driver: 'openai',
    apiKey: env.get('OPENAI_API_KEY'),
    baseURL: 'https://gateway.ai.cloudflare.com/v1/account-id/gateway-name/openai',
  },
}
```

---

## Self-Hosted & OpenAI-Compatible Providers

For Ollama, use the `ollama` driver:

```ts
// config/ai.ts
providers: {
  local: {
    driver: 'ollama',
    baseURL: env.get('OLLAMA_BASE_URL', 'http://localhost:11434/v1'),
    defaultModel: 'llama3.2',
  },
}
```

For other private LLM servers (vLLM, LM Studio, Together AI), use the `custom` driver:

```ts
// config/ai.ts
providers: {
  vllm: {
    driver: 'custom',
    defaultModel: 'llama-3.3-70b',
    factory: async () => {
      const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible')
      const provider = createOpenAICompatible({
        name: 'vllm',
        baseURL: env.get('VLLM_URL', 'http://localhost:8000/v1'),
        apiKey: env.get('VLLM_KEY'),
        headers: { 'X-Custom-Tenant': 'production' },
      })
      return (modelId) => provider(modelId)
    },
  },
}
```

`custom` and `acp` providers are never added to the fallback cascade automatically.

---

## Dynamic Multi-Tenant Credentials

In multi-tenant SaaS environments where customers bring their own keys (BYOK), pass a dynamic `models` chain. Each entry is a `ResolvedModel` object or a model reference string; the provider cascade is then not used:

```ts
import ai from 'adonis-ai-kit/services/main'

const result = await ai.generateText({
  prompt: 'Generate monthly executive briefing',
  models: [
    {
      providerID: 'anthropic',
      modelID: 'claude-sonnet-5-5',
      npm: '@ai-sdk/anthropic',
      apiKey: tenant.anthropicApiKey,
      credentialKey: `tenant:${tenant.id}:anthropic`,
    },
    'openai/gpt-6-sol', // Platform failover (resolved through config.resolver)
  ],
  onFallback: ({ fromModel, toModel, errorClass }) => logger.warn(`${fromModel} -> ${toModel} (${errorClass})`),
})
```

- `result.provider` is the `providerID` of the model that answered and `result.model` is its `modelID`.
- `fromModel` and `toModel` in `onFallback` are breaker keys: the `credentialKey` when the model has one, otherwise `provider/model`.
- Entries are tried in order. Retryable failures (429, 5xx, network) and entries that cannot be attempted (missing provider package, config error, open breaker) move on to the next entry. So do 401, 403 and 402, which are about the entry's key (see [Credential errors in model chains](/guide/resilience-and-fallbacks#credential-errors-in-model-chains)). Bad requests, caller aborts and any failure after a tool has run are thrown as they are, and a retryable failure of an ACP agent is thrown as `AcpCallFailedError`. `streamText` falls back on errors before the first chunk.
- Each entry has its own circuit breaker, keyed by `credentialKey` when present, so one bad tenant key does not block the others.
- String entries need `config.resolver` (`'catalog'` or a `CatalogModelResolver`); without one a `ProviderConfigError` is thrown.
- Models are built by `config.languageModels` (a `LanguageModelFactory`). When it is absent, a default one is created lazily. `manager.shutdown()` shuts it down, which stops ACP agents.
- `schema`, `stopWhen`, `maxRetries` and `onStepFinish` work on the chain path too. An empty `models` array uses the provider cascade.
- `npm` can be any of the built-in provider packages: `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/google-vertex`, `@ai-sdk/azure`, `@ai-sdk/amazon-bedrock`, `@ai-sdk/groq`, `@ai-sdk/mistral`, `@ai-sdk/cohere`, `@ai-sdk/xai`, `@ai-sdk/cerebras`, `@ai-sdk/deepinfra`, `@ai-sdk/togetherai`, `@ai-sdk/perplexity`, `@ai-sdk/gateway`, `@ai-sdk/vercel`, `@ai-sdk/openai-compatible`, `@openrouter/ai-sdk-provider`, `@gitlab/gitlab-ai-provider`. Register others with `ProviderFactoryRegistry.register()`.
