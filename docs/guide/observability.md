---
description: "Observe AI calls end to end: per-call events, agent pipeline events, and wiring observers into an AdonisJS app."
---

# Events & Observability

Every `generateText`, `streamText` and `generateObject` call reports what happens to it as events: when it starts, each
model it tries, each step of its tool loop, each fallback, and how it ends.

## The events

| Event | When | Main fields |
| :--- | :--- | :--- |
| `call:started` | The call begins | `kind` (`text`, `stream`, `object`), `metadata`, `at` |
| `attempt:started` | A model is tried | `provider`, `model`, `breakerKey` |
| `step:finished` | A step of the tool loop ends | `stepNumber` (from 0 per attempt), `toolCalls`, `usage`, `finishReason` |
| `fallback` | The call moves on to another model | `from` (breaker key), `to`, `errorClass` |
| `call:completed` | The call ended with an answer | `provider`, `model`, `usage`, `costUsd`, `durationMs`, `status` |
| `call:failed` | The call ended with an error | `errorClass`, `message`, `durationMs` |
| `breaker:state` | A circuit breaker changed state | `key`, `from`, `to` |

Every event of a call carries the same `callId` and the `agentName`. A `call:started` is always followed by exactly one
`call:completed` or `call:failed`, also when the call is refused before a model is called (for example an invalid
argument). A stream reports its end when it ends: after it is consumed, fails or is aborted. A stream that nobody reads
does not end. `breaker:state` is not tied to a call and is sent only when the manager built its own breaker.

`toolCalls` lists each tool call of the step with its `input`, its `output` when the step has it, and `invalid: true`
when the model named an unknown tool or gave input that does not parse (that tool did not run).

On the AdonisJS emitter every event is named `ai:<type>` (for example `ai:call:started`, `ai:fallback`); `ai:fallback_invoked` is emitted alongside `ai:fallback` as an alias.

## Agent pipeline events

`AgentRunner` emits agent-pipeline events to an optional `observer?: AiObserver`. A scoped runner
(`agent.scoped(...)`, `ai.withDefaults(...).agent(...)`, `ScopedAiManager`) emits too; `ScopedAiManager.withDefaults`
precedence is unchanged. `resume()` delegates to `ai.conversations.resolveApprovals` / `resume`, then emits `approval:decided` for each decision and `approval:resumed`.

| Event | Emitted name | When |
| :--- | :--- | :--- |
| `agent:started` | `ai:agent:started` | The agent run begins |
| `agent:finished` | `ai:agent:finished` | The agent run ended with an answer |
| `agent:failed` | `ai:agent:failed` | The agent run ended with an error |
| `agent:phase` | `ai:agent:phase` | A phase/step of the agent run |
| `agent:tool_call` | `ai:agent:tool_call` | The agent called a tool |
| `agent:tool_result` | `ai:agent:tool_result` | A tool returned a result |
| `approval:pending` | `ai:approval:pending` | An `ask` tool is waiting for a human decision |
| `approval:decided` | `ai:approval:decided` | An approval was approved/denied/expired |
| `approval:resumed` | `ai:approval:resumed` | A paused run is being resumed (`resume`) |
| `cost` | `ai:cost` | Cost/usage for a run (also reported by `CostTracker` when an `observer` is set) |

Every agent event carries `callId`, `agentName`, `runId`, and optionally `conversationId`, `owner`, `toolName`,
`toolCallId`, `approvalId`, `costUsd`, `usage`, `durationMs`, `errorClass`, `message`. The `AiAgentEvent` type,
`AiAgentEventType`, `AiEventType`, `AiEventListener`, and `emitAiEvent(observer, event)` are exported from
`adonis-ai-kit/events` (and `adonis-ai-kit`). An observer that throws or rejects is logged/swallowed and never fails
the run. `emitAiEvent` is a no-op without an observer.

```ts
import { AgentRunner } from 'adonis-ai-kit/agents'
import { emitterObserver } from 'adonis-ai-kit/events'
import emitter from '@adonisjs/core/services/emitter'

const runner = await ai.agent('writer', { observer: emitterObserver(emitter) })
// or scoped:
const scoped = runner.scoped({ observer: emitterObserver(emitter) })
await scoped.run('Write a tagline')
```

## In an AdonisJS app

The service provider forwards every event to the AdonisJS emitter as `ai:<type>`. The names are typed (`EventsList`):

```ts
// start/events.ts
import emitter from '@adonisjs/core/services/emitter'

emitter.on('ai:call:completed', (event) => {
  logger.info({ agent: event.agentName, model: event.model, costUsd: event.costUsd }, 'ai call')
})

emitter.on('ai:fallback', (event) => {
  logger.warn(`${event.from} -> ${event.to} (${event.errorClass})`)
})
emitter.on('ai:fallback_invoked', (event) => { /* alias of ai:fallback */ })

emitter.on('ai:agent:started', (event) => { /* event.runId */ })
emitter.on('ai:agent:finished', (event) => { /* event.costUsd, event.usage */ })
emitter.on('ai:agent:failed', (event) => { /* event.errorClass, event.message */ })
emitter.on('ai:agent:phase', (event) => { /* event.phase */ })
emitter.on('ai:agent:tool_call', (event) => { /* event.toolName, event.toolCallId */ })
emitter.on('ai:agent:tool_result', (event) => { /* event.toolName, event.output */ })
emitter.on('ai:approval:pending', (event) => { /* event.approvalId */ })
emitter.on('ai:approval:decided', (event) => { /* event.approved */ })
emitter.on('ai:approval:resumed', (event) => { /* event.approvalId */ })
emitter.on('ai:cost', (event) => { /* event.costUsd, event.usage */ })
```

### Scaffolding a listener: `make:ai-event`

```bash
node ace make:ai-event call:completed
node ace make:ai-event agent:finished
node ace make:ai-event approval:pending
node ace make:ai-event cost
```

`make:ai-event` creates `start/events.ts` from `stubs/start/events.stub` if it does not exist (never overwriting an
existing file) and appends `emitter.on('ai:<name>', (event) => { … })`. The `ai:` prefix is added if missing and not
doubled; the command is registered in `commands/main.ts` (`make:ai-event`).

## Per call

`onEvent` receives the events of one call, for example to stream progress to the browser:

```ts
await ai.generateText({
  prompt,
  tools,
  onEvent: (event) => {
    if (event.type === 'step:finished') sendProgress(event.toolCalls.map((call) => call.toolName))
  },
})
```

A handler that throws or returns a rejected promise is logged with `warn` and never fails the call.

## Outside AdonisJS

Pass an `observer` to the manager. `emitterObserver(emitter)` adapts anything with `emit(name, payload)`, such as a Node
`EventEmitter`:

```ts
import { EventEmitter } from 'node:events'
import { AiManager, emitterObserver } from 'adonis-ai-kit/core'

const bus = new EventEmitter()
const ai = new AiManager(config, { observer: emitterObserver(bus) })
bus.on('ai:call:failed', (event) => alert(event))
```

## Buffering until a consumer exists

`EventBuffer` (from `adonis-ai-kit/events`) keeps events in a bounded queue until a sink is attached, then hands them over
in order. When the queue is full (`maxQueueSize`, default 1000) the oldest event is dropped and a warning is logged. It
also counts events by type. A sink that throws or rejects is logged (`warn`) and never thrown.

```ts
import { EventBuffer } from 'adonis-ai-kit/events'

const buffer = new EventBuffer<AiEvent>({ logger })
const ai = new AiManager(config, { observer: buffer })
// later, once the transport is ready
buffer.attachSink({ emit: (event) => transport.send(event) })
buffer.getCount('call:failed')
```

## With `@adonisjs/transmit`

`transmitObserver(transmit, channelFor)` (from `adonis-ai-kit/events`) broadcasts AI lifecycle events straight to Transmit channels. An empty channel (`''`, `null`, `undefined`) is skipped, and observer errors are swallowed:

```ts
import transmit from '@adonisjs/transmit/services/main'
import { transmitObserver } from 'adonis-ai-kit/events'

const scoped = ai.withDefaults({
  onEvent: transmitObserver(transmit, (event) =>
    typeof event.metadata?.sessionId === 'string' ? `sessions/${event.metadata.sessionId}` : null
  ).emit,
})
```

## Testing a model or credential at runtime

Use `ai.testModel()` (or `testLanguageModel()` from `adonis-ai-kit/models`) to verify a configured provider, model ref, or user-supplied API key without affecting the `CircuitBreaker` or `CostTracker`. Errors are classified and secrets are redacted from `safeMessage`:

```ts
const check = await ai.testModel({
  providerId: 'openai',
  modelId: 'gpt-6-sol',
  protocol: 'openai',
  apiKey: userApiKey,
})
// { ok: true, provider: 'openai', model: 'gpt-6-sol', latencyMs: 312, response: 'OK' }
```

## AI SDK telemetry

`telemetry` on a call is passed to the AI SDK as is, for OpenTelemetry tracing:

```ts
await ai.generateText({ prompt, telemetry: { isEnabled: true, functionId: 'support-reply' } })
```
