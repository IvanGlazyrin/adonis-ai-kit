---
description: "The event catalog: LLM call events, agent pipeline events, approval events, and registering listeners in start/events."
---

# Events

Every `generateText`, `streamText`, `generateObject`, and agent run reports what happens to it as events. The AdonisJS
service provider forwards them to the emitter as `ai:<type>`, typed in `EventsList`. See also
[Events & Observability](./observability.md).

## LLM call events

| Event | Emitted name | When |
| :--- | :--- | :--- |
| `call:started` | `ai:call:started` | The call begins |
| `attempt:started` | `ai:attempt:started` | A model is tried |
| `step:finished` | `ai:step:finished` | A step of the tool loop ends |
| `fallback` | `ai:fallback` | The call moves on to another model |
| `fallback_invoked` / `fallback` | `ai:fallback_invoked` | Alias of `ai:fallback`, emitted alongside it |
| `call:completed` | `ai:call:completed` | The call ended with an answer |
| `call:failed` | `ai:call:failed` | The call ended with an error |
| `breaker:state` | `ai:breaker:state` | A circuit breaker changed state |

Existing `ai:call:*`, `ai:attempt:started`, `ai:step:finished`, `ai:fallback`, `ai:breaker:state` are unchanged;
`ai:fallback_invoked` is added. `ai:fallback` and `ai:fallback_invoked` both fire.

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

## `start/events`

The provider already forwards `ai:*` events to the emitter. `start/events.ts` is where you listen:

```ts
// start/events.ts
import emitter from '@adonisjs/core/services/emitter'

emitter.on('ai:call:completed', (event) => {
  logger.info({ agent: event.agentName, model: event.model, costUsd: event.costUsd }, 'ai call')
})

emitter.on('ai:fallback', (event) => logger.warn(`${event.from} -> ${event.to} (${event.errorClass})`))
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

A handler that throws or returns a rejected promise is logged and never fails the call.

## `make:ai-event`

```bash
node ace make:ai-event call:completed
node ace make:ai-event agent:finished
node ace make:ai-event approval:pending
node ace make:ai-event cost
```

`make:ai-event` creates `start/events.ts` from `stubs/start/events.stub` if it does not exist (never overwriting an
existing file) and appends `emitter.on('ai:<name>', (event) => { … })`. The `ai:` prefix is added if missing and not
doubled; the command is registered in `commands/main.ts` (`make:ai-event`).

## Observers, buffering, transmit

Pass an `observer` to `AiManager` / `AgentRunner`, or `onEvent` per call. `emitterObserver(emitter)` adapts anything
with `emit(name, payload)` (`NamedEventEmitter`, e.g. a Node `EventEmitter`) and sends `ai:<type>`. `EventBuffer`
(`adonis-ai-kit/events`) queues events in a bounded queue until `attachSink(...)`, counts by type, drops the oldest
when full, and a sink that throws is logged (`warn`) and never thrown. `transmitObserver(transmit, channelFor)`
forwards events to `@adonisjs/transmit` channels; `null`/`undefined` skips a channel; errors are swallowed.

```ts
import { EventBuffer, emitterObserver, transmitObserver } from 'adonis-ai-kit/events'

const buffer = new EventBuffer<AiEvent>({ logger })
const ai = new AiManager(config, { observer: buffer })
buffer.attachSink({ emit: (event) => transport.send(event) })
```
