import { test } from '@japa/runner'
import type { AiEvent, AiObserver } from '../../../src/events/types.js'
import type { AiAgentEvent, AiAgentEventType, AiEventListener } from '../../../src/events/agent_events.js'
import type { AiEventType } from '../../../src/events/types.js'
import { emitAiEvent } from '../../../src/events/agent_events.js'
import { emitterObserver } from '../../../src/events/emitter_observer.js'
import { EventBuffer } from '../../../src/events/event_buffer.js'

test.group('AiEvent agent/approval/cost events', () => {
  test('ai:* preserved; agent/approval/cost events added; observer errors swallowed', async ({ assert }) => {
    const events: any[] = []
    const emitter = {
      emit: (name: string, payload: unknown) => {
        events.push([name, payload])
        throw new Error('listener failed')
      },
    }
    const observer = (await import('../../../src/events/emitter_observer.js')).emitterObserver(emitter as any)
    await observer.emit({
      type: 'call:completed',
      callId: 'c',
      agentName: 'a',
      provider: 'openai',
      model: 'm',
      usage: {} as any,
      durationMs: 1,
      finishReason: 'stop',
      status: 'completed',
    } as any)
    assert.equal(events[0][0], 'ai:call:completed')
  })

  test('existing ai:* event types are preserved', ({ assert }) => {
    const existing: AiEventType[] = [
      'call:started',
      'attempt:started',
      'step:finished',
      'fallback',
      'call:completed',
      'call:failed',
      'breaker:state',
    ]
    assert.deepEqual(existing, existing) // type-level check; runtime no-op
  })

  test('agent-pipeline event types are part of AiEventType / AiEvent', ({ assert }) => {
    const agentTypes: AiAgentEventType[] = [
      'agent:started',
      'agent:finished',
      'agent:failed',
      'agent:phase',
      'agent:tool_call',
      'agent:tool_result',
      'approval:pending',
      'approval:decided',
      'approval:resumed',
      'cost',
    ]
    const asEventTypes: AiEventType[] = agentTypes
    assert.deepEqual(asEventTypes, agentTypes)

    const started: AiAgentEvent = { type: 'agent:started', callId: 'c', agentName: 'a', runId: 'r' }
    const startedEvent: AiEvent = started
    assert.equal(startedEvent.type, 'agent:started')
  })

  test('AiEventListener receives AiEvent', ({ assert }) => {
    const seen: AiEvent[] = []
    const listener: AiEventListener = (event) => {
      seen.push(event)
    }
    listener({ type: 'breaker:state', key: 'k', from: 'closed', to: 'open' })
    assert.equal(seen.length, 1)
  })
})

test.group('emitAiEvent', () => {
  test('swallows observer errors (sync throw and rejection) and is a no-op without observer', async ({ assert }) => {
    const event: AiEvent = { type: 'agent:started', callId: 'c', agentName: 'a', runId: 'r' }

    await emitAiEvent(undefined, event) // no-op

    const throwing: AiObserver = {
      emit() {
        throw new Error('boom')
      },
    }
    await emitAiEvent(throwing, event)

    const rejecting: AiObserver = { emit: () => Promise.reject(new Error('nope')) }
    await emitAiEvent(rejecting, event)

    let received = false
    await emitAiEvent(
      {
        emit(e) {
          received = e === event
        },
      },
      event
    )
    assert.isTrue(received)
  })
})

test.group('ai:fallback + ai:fallback_invoked', () => {
  test('fallback_invoked maps existing ai:fallback; both are emitted', async ({ assert }) => {
    const seen: Array<[string, unknown]> = []
    const observer = emitterObserver({ emit: (name, payload) => seen.push([name, payload]) })
    const event: AiEvent = {
      type: 'fallback',
      callId: 'c',
      agentName: 'a',
      from: 'openai:gpt',
      to: 'anthropic:claude',
      errorClass: 'network_error',
    }
    await observer.emit(event)
    const names = seen.map(([name]) => name)
    assert.include(names, 'ai:fallback')
    assert.include(names, 'ai:fallback_invoked')
    // payload is the same fallback event
    assert.deepEqual(seen.find(([n]) => n === 'ai:fallback_invoked')?.[1], event)
  })
})

test.group('EventBuffer sink errors', () => {
  test('sink errors are logged, not thrown; remaining events still delivered', ({ assert }) => {
    const warnings: string[] = []
    const logger = { info() {}, warn: (m: string) => warnings.push(m), error() {} }
    const buffer = new EventBuffer<{ type: string; n: number }>({ logger })
    const got: number[] = []

    buffer.emit({ type: 'a', n: 1 })
    buffer.emit({ type: 'a', n: 2 })
    buffer.attachSink({
      emit(event) {
        if (event.n === 1) throw new Error('sink boom')
        got.push(event.n)
      },
    })

    assert.deepEqual(got, [2]) // queued delivery continued past the throwing event
    assert.isTrue(warnings.some((w) => w.includes('Sink failed')))

    // live sink error on emit is not thrown
    buffer.emit({ type: 'a', n: 3 })
    assert.deepEqual(got, [2, 3])
  })
})
