---
title: AI library for AdonisJS
description: "Adonis AI Kit is an AI library for AdonisJS 7: providers, agents, tools, guardrails, budgets, streaming, MCP and ACP on the Vercel AI SDK v7."
layout: home

hero:
  name: "Adonis AI Kit"
  text: "The AI library for AdonisJS"
  tagline: "Vercel AI SDK v7, multi-provider cascading fallback, circuit breakers, tool security guardrails, token budget tracking, and ACP coding agents."
  image:
    src: /logo.svg
    alt: Adonis AI Kit
  actions:
    - theme: brand
      text: Get Started
      link: /guide/quick-start
    - theme: alt
      text: Single-page Reference
      link: /ai-sdk
    - theme: alt
      text: View on GitHub
      link: https://github.com/IvanGlazyrin/adonis-ai-kit

features:
  - title: Multi-Provider SRE Resilience
    details: Automated cascading failover (OpenAI, Anthropic, Gemini, Groq, Ollama, custom models) with isolated per-model circuit breakers and fail-closed side-effect guards.
    icon: 🛡️
  - title: Tool Security & HITL Guardrails
    details: Granular policy enforcement (allow, ask, deny), call limits, argument validation, and signed resumable approvals that survive process restarts.
    icon: 🔒
  - title: Live Cost & Token Budgeting
    details: Real-time USD pricing via models.dev, bounded ring-buffer usage tracking, and atomic pre-flight token reservations to stop budget blowouts.
    icon: 💰
  - title: Expressive AdonisJS Streaming
    details: Built-in response.streamAI() macro for Server-Sent Events (SSE), background heartbeat keep-alives, and instant client-disconnect abort propagation.
    icon: ⚡
  - title: Agent Client Protocol (ACP)
    details: Orchestrate CLI coding agents like Claude Code, opencode, or custom ACP agents with a sanitized child-process environment and optional MCP servers.
    icon: 🤖
  - title: MCP Servers as Tools
    details: Securely mount stdio or HTTP Model Context Protocol servers with deny-by-default policies, untrusted text sanitization, and anti-rug-pull pins.
    icon: 🔌
  - title: Conversations & Resumable Approvals
    details: Owner-scoped history in memory or Lucid, version-checked appends, and signed approvals that resume a paused run - even on another node.
    icon: 💬
  - title: Queue & Scheduler Ready
    details: Durable RunAgentJob and ResumeApprovalsJob, a scheduler stub, and typed helpers for @adonisjs/queue - without registering the app's provider.
    icon: 🧵
  - title: Auth-Aware Multi-Tenancy
    details: Per-request ScopedAiManager from @adonisjs/auth, user or org owners, and BYOK provider/model tables with masked keys.
    icon: 🔑
---

## Build AI features and agents the AdonisJS way

Adonis AI Kit is the AI library for AdonisJS 7. It gives you one native API for text,
structured output, streaming, agents, tools, MCP servers, ACP coding agents, budgets and
conversations across many providers - and it works with the AdonisJS pieces you already
use: the IoC container, Lucid, queue, transmit and auth.

<p style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
  <a href="https://www.npmjs.com/package/adonis-ai-kit"><img src="https://img.shields.io/npm/v/adonis-ai-kit?style=flat-square" alt="npm version"></a>
  <a href="https://adonisjs.com"><img src="https://img.shields.io/badge/AdonisJS-7-5A45FF?style=flat-square" alt="AdonisJS 7"></a>
  <a href="https://sdk.vercel.ai"><img src="https://img.shields.io/badge/Vercel%20AI%20SDK-7-black?style=flat-square" alt="Vercel AI SDK 7"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Node-24%2B-brightgreen?style=flat-square" alt="Node 24+"></a>
  <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="License: MIT"></a>
</p>

```bash
node ace add adonis-ai-kit
```

Read the [installation guide](/guide/installation).

```ts
import ai from 'adonis-ai-kit/services/main'

const result = await ai.generateText({
  prompt: 'Explain vector indexing in 3 sentences',
})

console.log(result.text)
console.log(result.usage) // input/output tokens
console.log(result.costUsd) // when pricing is known
```

## Capabilities

One API for the whole AI surface of an AdonisJS app. Text, structured output, streams,
agents and tools share the same provider stack, the same budgets and the same events.

### Text and structured output

`ai.generateText()` returns text, token usage and cost. `ai.generateObject()` takes a Zod
schema and returns a typed object, with JSON recovery when the model drifts.

### Streaming to the browser

`ai.streamText()` returns a stream you can consume in the terminal or hand to the
`response.streamAI()` macro: SSE out of the box, heartbeats for idle connections, and the
model call aborts the moment the client disconnects.

### Agents and skills

Declare agents as Markdown manifests in `resources/agent-configs`, give them tools,
permissions, output schemas and skills. Skills load eagerly or on demand through the
built-in `loadSkill` tool, and sub-agents become callable tools of their parent.

### Tools, MCP and ACP

`ToolRegistry` denies by default and enforces allow / ask / deny per tool. Mount stdio or
HTTP MCP servers as tools with anti-rug-pull pins, or run Claude Code, opencode and other ACP
agents as sanitized child processes.

### Conversations and approvals

History lives in memory or in Lucid, scoped to an owner and version-checked on append. A
tool marked `ask` pauses the run; a signed approval resumes it later - after a restart or on
another node.

### Budgets and live cost

`CostTracker` prices calls from models.dev, `BudgetEnforcer` and per-call budgets reserve
tokens before the first request, and `stopOnBudget` ends a tool loop before it overspends.

## AdonisJS-native by design

The kit follows the framework instead of fighting it:

- A service provider with `config/ai.ts`, registered in `adonisrc.ts`, and HMR meta files for the config and agent directories.
- Per-request `ScopedAiManager` bound from `@adonisjs/auth`, with user or org owners and BYOK model chains.
- Optional Lucid persistence, `@adonisjs/queue` jobs and scheduler, `@adonisjs/transmit` broadcasting, and an `AiException` → HTTP error mapping.
- Test fakes (`fakeModel`, `fakeTools`, `withFakeAi`) wired into Japa and `@adonisjs/lucid` test utilities.

## Automatic provider failover

Define an ordered fallback chain across providers and models. When one hits a rate limit
or goes down, the next takes over automatically - with a circuit breaker per credential key
so a dead provider stops being retried. Once a tool has run, fallback is refused: a side
effect is never repeated on another provider.

```ts
export default defineConfig({
  default: 'openai',
  providers: { openai: { /* ... */ }, anthropic: { /* ... */ } },
  fallbackCascade: ['anthropic'],
})
```

## Supported providers

For text, the kit works with any provider the AI SDK supports:

- OpenAI
- Anthropic
- Google Gemini and Vertex AI
- Groq
- Mistral
- xAI
- Cohere
- Perplexity
- OpenRouter
- Azure
- Amazon Bedrock
- Together AI, Cerebras, DeepInfra
- Ollama and any OpenAI-compatible endpoint

Each protocol maps to its AI SDK package automatically; a custom `npmPackage` is also accepted.

## What's inside

Each subpath is its own entry point; unused parts never load.

| Import | What you get |
| --- | --- |
| `adonis-ai-kit` | `AiManager`, config, errors and core types |
| `adonis-ai-kit/services/main` | the `ai` singleton |
| `adonis-ai-kit/adonis` | provider lifecycle, container helpers, HMR, auth scoping, error mapping |
| `adonis-ai-kit/agents` | `AgentRunner`, Markdown manifests, skills, sub-agents |
| `adonis-ai-kit/models` | model factory, resolver, catalog-backed keys, `testModel` |
| `adonis-ai-kit/guard` | `ToolRegistry`, permissions, confirmations, schemas |
| `adonis-ai-kit/budget` | `CostTracker`, `BudgetEnforcer`, per-call budgets |
| `adonis-ai-kit/events` | `AiEvent`, observers, `EventBuffer` |
| `adonis-ai-kit/conversations` | conversation stores and resumable approvals |
| `adonis-ai-kit/lucid` | `LucidConversationStore`, cost sink, BYOK tables |
| `adonis-ai-kit/catalog` | live models.dev pricing and limits |
| `adonis-ai-kit/mcp` | MCP servers as tools |
| `adonis-ai-kit/acp` | ACP coding agents as child processes |
| `adonis-ai-kit/queue` | `RunAgentJob`, `ResumeApprovalsJob`, scheduler |
| `adonis-ai-kit/testing` | model, tool and app fakes for tests |

## How it fits together

```mermaid
flowchart LR
  App[AdonisJS app] --> Provider[AiProvider]
  Provider --> Manager[AiManager / ScopedAiManager]
  Manager --> Chain[Model chain + fallback]
  Chain --> Catalog[(models.dev catalog)]
  Manager --> Agents[Agents & skills]
  Agents --> Tools[Tools]
  Tools --> Guards[Guardrails & approvals]
  Tools --> MCP[MCP servers]
  Tools --> ACP[ACP agents]
  Manager --> Budget[Budget & cost]
  Manager --> Events[Events & observability]
```

## Frequently asked questions

### What is Adonis AI Kit?

It is the AI library for AdonisJS 7: one native API for text, structured output,
streaming, agents, tools, MCP servers, ACP coding agents, budgets and conversations across
many providers. Install it with `node ace add adonis-ai-kit`.

### Is this a Laravel AI equivalent for AdonisJS?

It fills the same role for AdonisJS 7: one library for providers, agents, tools, guardrails,
budgets and conversations. It is built on the Vercel AI SDK rather than a PHP stack, and
follows AdonisJS conventions (service provider, IoC container, Lucid, queue, transmit, auth).

### Which LLM providers can I use?

Any provider the AI SDK supports - OpenAI, Anthropic, Google Gemini, Groq, Mistral, xAI,
Cohere, Perplexity, OpenRouter, Azure, Bedrock, Together AI, Cerebras, DeepInfra, Ollama and
other OpenAI-compatible endpoints. The models.dev catalog resolves the provider package and
pricing automatically.

### What can I build with it?

Chat and assistants with streaming, agents with tools and skills, structured extraction into
Zod types, human-approved actions, MCP-backed coding helpers, and queued long-running
generations. See [Agents & Manifests](/guide/agents) and
[Tools & Security Guardrails](/guide/tools-guardrails).

### What happens if a provider goes down or rate-limits me?

Configure `fallbackCascade` (or a per-call `models` chain) and the next provider takes over
on 429, 5xx or network errors. Per-key circuit breakers stop retrying a dead provider, and
fallback is refused after a tool has run.

### Can a person approve an agent's actions before they run?

Yes. Mark a tool `ask` and the run pauses with a pending approval. With `approvals.mode:
'resumable'` a signed approval resumes the run later - after a restart or on another node.

### Can I use it with a React, Vue, Svelte or Inertia frontend?

Yes. `response.streamAI()` speaks SSE, and `mode: 'ui'` emits the AI SDK UI message stream,
so `useChat`-style clients work with React, Vue, Svelte or Inertia.

### How do I test code that calls AI models?

Use `adonis-ai-kit/testing`: `fakeModel` scripts responses and records calls, `fakeTools`
asserts tool calls, and `withFakeAi` binds a fake manager into the container and restores it
afterwards. No provider request, no API bill.

### Do I need `@adonisjs/lucid`?

No. Conversations default to the in-memory store and every optional peer is loaded lazily.
Lucid is needed only for durable conversations, the cost sink and the BYOK tables.

### Is it free?

Yes - MIT licensed. You pay only your AI providers for what you use.

### What are the requirements?

Node 24 or later and `@adonisjs/core ^7.0.0`.

## Get started

Install the package and get your first result in minutes.

- [Quick start](/guide/quick-start)
- [Configuration](/guide/configuration)
- [Agents & Manifests](/guide/agents)
- [Read the full guide](/guide/introduction)
- [View on GitHub](https://github.com/IvanGlazyrin/adonis-ai-kit)
