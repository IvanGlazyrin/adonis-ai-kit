import type { AiEvent, AiObserver } from './types.js'

/** Anything with an `emit(name, payload)` method, such as the AdonisJS emitter or a Node `EventEmitter`. */
export interface NamedEventEmitter {
  emit(name: string, payload: unknown): unknown
}

/** The AdonisJS event name(s) one `AiEvent` is sent under: `ai:<type>`, plus `ai:fallback_invoked` for `fallback`. */
export function aiEventNames(event: AiEvent): string[] {
  if (event.type === 'fallback') return [`ai:fallback`, `ai:fallback_invoked`]
  return [`ai:${event.type}`]
}

/**
 * Sends every event to `emitter` under its type with an `ai:` prefix: `call:completed` becomes `ai:call:completed`.
 * A `fallback` event is sent as both `ai:fallback` and `ai:fallback_invoked`.
 * An emitter that throws, or a listener that returns a rejected promise, is swallowed: events never fail the caller.
 */
export function emitterObserver(emitter: NamedEventEmitter): AiObserver {
  return {
    async emit(event: AiEvent) {
      for (const name of aiEventNames(event)) {
        try {
          await emitter.emit(name, event)
        } catch {
          // Observer errors are swallowed.
        }
      }
    },
  }
}
