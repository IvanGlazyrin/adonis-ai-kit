---
description: "Your first result with Adonis AI Kit: install, configure, generate text, stream it, use tools and agents, and write your first test."
---

# Quick start: your first result

This page goes in order: requirements, install, minimal config, then your first text, streaming, structured output, conversation, tool, agent and test result. Each step has a runnable example. After that, jump into the deeper pages linked at the end.

> [!TIP]
> If you only want to see a provider working, run `node ace ai:test` after step 2. It sends one prompt to every configured provider and prints latency, cost and circuit-breaker state.

---

## 1. Requirements

- Node.js `>= 24.0.0`
- AdonisJS `>= 7.0.0`
- TypeScript `>= 5.0.0`
- `zod` `^3.25.76 || ^4.1.8` (a peer dependency; `ai` 7 already requires it)

More detail, including provider packages and manual installation: [Installation](./installation.md).

---

## 2. Install and configure

```bash
node ace add adonis-ai-kit
npm install @ai-sdk/openai
```

`node ace add` installs the package, registers the provider and the Ace commands, adds the env variables and creates `config/ai.ts` (an existing file is kept). Add your key to `.env`:

```dotenv
OPENAI_API_KEY=sk-...
```

A minimal `config/ai.ts`:

```ts
// config/ai.ts
import env from '#start/env'
import { defineConfig } from 'adonis-ai-kit'

export default defineConfig({
  default: 'openai',
  providers: {
    openai: {
      driver: 'openai',
      apiKey: env.get('OPENAI_API_KEY'),
      defaultModel: 'gpt-6-sol',
    },
  },
})
```

Every option is covered in [Configuration](./configuration.md).

---

## 3. First text result

```ts
// app/controllers/summary_controller.ts
import ai from 'adonis-ai-kit/services/main'

export default class SummaryController {
  async show() {
    const result = await ai.generateText({
      prompt: 'Summarize AdonisJS in one sentence.',
    })

    return {
      text: result.text,
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
    }
  }
}
```

```ts
// start/routes.ts
import router from '@adonisjs/core/services/router'

router.get('/summary', () => import('#controllers/summary_controller'))
```

Start the server and call it:

```bash
node ace serve --watch
curl http://localhost:3333/summary
```

More patterns (`messages`, `system`, temperature, `maxOutputTokens`): [Text & Chat Generation](./text-and-chat.md).

---

## 4. First streamed result (SSE)

```ts
// app/controllers/chat_controller.ts
import type { HttpContext } from '@adonisjs/core/http'
import ai from 'adonis-ai-kit/services/main'

export default class ChatController {
  async stream({ request, response }: HttpContext) {
    const stream = await ai.streamText({
      prompt: request.input('prompt'),
    })

    return response.streamAI(stream, { event: 'message' })
  }
}
```

```ts
// start/routes.ts
router.get('/chat', () => import('#controllers/chat_controller'))
```

The client consumes it with `EventSource`:

```ts
const source = new EventSource('/chat')
source.addEventListener('message', (event) => console.log(event.data))
```

`response.streamAI` supports `mode: 'sse' | 'events' | 'text' | 'ui'`, heartbeats and client-abort. See [Streaming & SSE Macro](./streaming.md).

---

## 5. First structured result

```ts
import { z } from 'zod'
import ai from 'adonis-ai-kit/services/main'

const result = await ai.generateText({
  prompt: 'Create a todo for shipping the docs.',
  schema: z.object({
    title: z.string(),
    done: z.boolean(),
  }),
})

console.log(result.output) // { title: '...', done: false }
```

---

## 6. First conversation

```ts
import ai from 'adonis-ai-kit/services/main'

const conversation = await ai.conversations.start('user:1')
const owner = 'user:1'

await ai.generateText({
  prompt: 'My name is Ivan.',
  conversation: { id: conversation.id, owner },
})

const second = await ai.generateText({
  prompt: 'What is my name?',
  conversation: { id: conversation.id, owner },
})

console.log(second.text) // "Ivan"
```

The history is stored and the owner is checked on every call. See [Conversations & History](./conversations.md).

---

## 7. First tool

```ts
import { tool } from 'ai'
import { z } from 'zod'
import ai from 'adonis-ai-kit/services/main'

const weather = tool({
  description: 'Current weather for a city',
  inputSchema: z.object({ city: z.string() }),
  execute: async ({ city }) => ({ city, tempC: 21, sky: 'clear' }),
})

const result = await ai.generateText({
  prompt: 'What is the weather in Paris?',
  tools: { weather },
  maxSteps: 3,
})

console.log(result.text)
```

Tool permissions and guardrails: [Tools & Security Guardrails](./tools-guardrails.md).

---

## 8. First agent

Create a manifest at `resources/agent-configs/support.md`:

```markdown
---
id: support
description: Answers support questions about orders
provider: openai
model: gpt-6-sol
stop_steps: 4
permissions:
  lookupOrder: allow
---

You are a support agent. Be concise. Use `lookupOrder` when the user gives an order id.
```

```ts
import { tool } from 'ai'
import { z } from 'zod'
import ai from 'adonis-ai-kit/services/main'

const lookupOrder = tool({
  description: 'Look up an order by id',
  inputSchema: z.object({ orderId: z.string() }),
  execute: async ({ orderId }) => ({ orderId, status: 'out for delivery' }),
})

const support = await ai.agent('support', { tools: { lookupOrder } })
const result = await support.run('Where is order ORD-101?')
console.log(result.text)
```

Agents and sub-agents: [Agents & Manifests](./agent-manifests.md). Skills: [Agent Skills](./skills.md).

---

## 9. First test

Use the kit fakes instead of a real provider:

```ts
// tests/unit/summary.spec.ts
import { test } from '@japa/runner'
import { fakeModel, fakeProvider } from 'adonis-ai-kit/testing'
import { AiManager, defineConfig } from 'adonis-ai-kit'

test('summarizes', async ({ assert }) => {
  const model = fakeModel([{ text: 'A short summary.' }])
  const ai = new AiManager(
    defineConfig({ default: 'mock', providers: { mock: fakeProvider(model) } })
  )

  const result = await ai.generateText({ prompt: 'Summarize this.' })
  assert.equal(result.text, 'A short summary.')
  model.assertCalledTimes(1)
})
```

Testing in an AdonisJS app (`withFakeAi`, `resetAi`, Lucid/Queue hooks): [Testing & Test Doubles](./testing.md).

---

## 10. First resilience check

Add a fallback provider:

```bash
npm install @ai-sdk/anthropic
```

```ts
// config/ai.ts
import env from '#start/env'
import { defineConfig } from 'adonis-ai-kit'

export default defineConfig({
  default: 'openai',
  providers: {
    openai: { driver: 'openai', apiKey: env.get('OPENAI_API_KEY'), defaultModel: 'gpt-6-sol' },
    anthropic: { driver: 'anthropic', apiKey: env.get('ANTHROPIC_API_KEY'), defaultModel: 'claude-sonnet-5-5' },
  },
  fallbackCascade: ['anthropic'],
})
```

A `429`/`5xx` on OpenAI moves the call to Anthropic; a `400`/auth error does not. Each `provider:model` has its own circuit breaker. See [Failover & Circuit Breaker](./resilience-and-fallbacks.md).

---

## Where to go next

Follow the same order: basics, then depth.

1. **Basics** - [Text & Chat](./text-and-chat.md), [Streaming](./streaming.md), [Conversations](./conversations.md), [Lucid persistence](./lucid.md), [Auth & Multi-tenancy](./auth.md).
2. **Agents & workflows** - [Agents](./agent-manifests.md), [Tools & Guardrails](./tools-guardrails.md), [Approvals (HITL)](./resumable-approvals.md), [Queue & Scheduler](./queue.md), [MCP](./mcp-tools.md), [ACP](./acp-agents.md).
3. **Operations** - [Failover](./resilience-and-fallbacks.md), [Errors](./errors.md), [Budget & Cost](./budget-and-cost.md), [Events & Observability](./observability.md), [Transmit](./transmit.md), [Catalog](./catalog.md).
4. **Tooling** - [Testing](./testing.md), [Ace commands](./ace.md).
