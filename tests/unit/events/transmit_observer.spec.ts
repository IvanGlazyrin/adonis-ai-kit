import { test } from '@japa/runner'
import { transmitObserver } from '../../../src/events/transmit_observer.js'
import type { AiEvent } from '../../../src/events/types.js'

test.group('transmitObserver', () => {
  test('broadcasts events to a static channel or a dynamic channelFor resolver', ({ assert }) => {
    const sent: Array<{ channel: string; payload: unknown }> = []
    const transmit = {
      broadcast(channel: string, payload: unknown) {
        sent.push({ channel, payload })
      },
    }

    const staticObs = transmitObserver(transmit, 'ai:global')
    const event: AiEvent = {
      type: 'call:started',
      callId: 'c1',
      kind: 'text',
      agentName: 'writer',
      metadata: { sessionId: 's-99' },
      at: Date.now(),
    }
    staticObs.emit(event)
    assert.deepEqual(sent, [{ channel: 'ai:global', payload: event }])

    sent.length = 0
    const dynamicObs = transmitObserver(transmit, (e) =>
      e.type === 'call:started' && typeof e.metadata?.sessionId === 'string'
        ? `sessions/${e.metadata.sessionId}`
        : null
    )
    dynamicObs.emit(event)
    dynamicObs.emit({ type: 'breaker:state', key: 'openai:gpt', from: 'closed', to: 'open' })
    assert.deepEqual(sent, [{ channel: 'sessions/s-99', payload: event }])
  })
})
