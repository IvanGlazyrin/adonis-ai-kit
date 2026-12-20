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

## AI library for AdonisJS

Adonis AI Kit is the AI library for AdonisJS 7. It wraps the Vercel AI SDK v7 with
provider fallback and circuit breakers, deny-by-default tool guardrails, token budgets,
Lucid-backed conversations, SSE streaming, MCP servers as tools and ACP coding agents,
using AdonisJS conventions (service provider, IoC container, Lucid, queue, transmit, auth).

[![npm version](https://img.shields.io/npm/v/adonis-ai-kit)](https://www.npmjs.com/package/adonis-ai-kit)
[![AdonisJS 7](https://img.shields.io/badge/AdonisJS-7-5A45FF)](https://adonisjs.com)
[![Vercel AI SDK 7](https://img.shields.io/badge/Vercel%20AI%20SDK-7-black)](https://sdk.vercel.ai)
[![Node 24+](https://img.shields.io/badge/Node-24%2B-brightgreen)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue)](https://opensource.org/licenses/MIT)

```bash
node ace add adonis-ai-kit
```

```ts
import ai from 'adonis-ai-kit/services/main'

const result = await ai.generateText({
  prompt: 'Explain vector indexing in 3 sentences',
})

console.log(result.text)
console.log(result.usage) // input/output tokens
console.log(result.costUsd) // when pricing is known
```

Start with the [quick start](/guide/quick-start), or read [why the kit exists](/guide/introduction).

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

### Is this a Laravel AI equivalent for AdonisJS?

It fills the same role for AdonisJS 7: one library for providers, agents, tools,
guardrails, budgets and conversations. It is built on the Vercel AI SDK rather than a
PHP stack, and follows AdonisJS conventions (service provider, IoC container, Lucid,
queue, transmit, auth).

### Which LLM providers can I use?

Any provider the AI SDK supports - OpenAI, Anthropic, Google, Groq, Mistral, Ollama and
other OpenAI-compatible endpoints. The models.dev catalog resolves the provider package
and pricing automatically.

### Do I need `@adonisjs/lucid`?

No. Conversations default to the in-memory store and every optional peer is loaded
lazily. Lucid is needed only for durable conversations, the cost sink and the BYOK tables.

### Can agents use MCP servers and ACP agents?

Yes. MCP servers (stdio or HTTP) are registered as tools with deny-by-default policies,
and ACP coding agents run as sanitized child processes. Both are optional peers.

### What are the requirements?

Node 24 or later and `@adonisjs/core ^7.0.0`.
