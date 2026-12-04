import type { AiEvent, AiObserver } from './types.js'

/** Minimal structural contract satisfied by `@adonisjs/transmit` (`transmit.broadcast(channel, payload)`). */
export interface TransmitLike {
  broadcast(channel: string, payload: Record<string, unknown> | unknown): unknown
}

/**
 * Forwards AI lifecycle events to an `@adonisjs/transmit` channel.
 * Return `null` or `undefined` from `channelFor(event)` to skip broadcasting a given event.
 * A `broadcast` that throws or rejects, or a `channelFor` that throws, is swallowed: events never fail the caller.
 */
export function transmitObserver(
  transmit: TransmitLike,
  channelFor: string | ((event: AiEvent) => string | null | undefined)
): AiObserver {
  return {
    async emit(event: AiEvent) {
      try {
        const channel = typeof channelFor === 'function' ? channelFor(event) : channelFor
        if (!channel) return
        await transmit.broadcast(channel, event as unknown as Record<string, unknown>)
      } catch {
        // Observer errors are swallowed.
      }
    },
  }
}
