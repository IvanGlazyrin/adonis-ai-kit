import { Readable } from 'node:stream'
import { HttpResponse } from '@adonisjs/core/http'
import type { AiStreamPart, StreamAIOptions, StreamTextResult } from './types.js'

const DEFAULT_HEARTBEAT_MS = 15_000

type BodyStreamMode = 'sse' | 'events' | 'text'

function isSseMode(mode: BodyStreamMode): boolean {
  return mode === 'sse' || mode === 'events'
}

/** Headers for a plain or SSE body; the UI mode takes its headers from the SDK response. */
function streamHeaders(mode: BodyStreamMode): Record<string, string> {
  if (isSseMode(mode)) {
    return {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    }
  }
  return {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  }
}

/** AI SDK UI message stream: hand over the SDK's own protocol, compatible with `useChat`. */
function pipeUiStream(
  response: HttpResponse,
  streamResult: StreamTextResult,
  setHeaders: (headers: Record<string, string>) => void,
  abortGeneration: () => void
): void {
  const uiResponse = streamResult.toUIMessageStreamResponse()
  const headers: Record<string, string> = {}
  uiResponse.headers.forEach((value, key) => {
    headers[key] = value
  })
  setHeaders(headers)
  response.status(uiResponse.status)
  if (!uiResponse.body) {
    response.send('')
    return
  }
  const body = Readable.fromWeb(uiResponse.body as import('node:stream/web').ReadableStream)
  body.on('close', () => {
    if (!body.readableEnded) abortGeneration()
  })
  response.stream(body)
}

/**
 * Registers the response.streamAI macro on the AdonisJS HttpResponse class.
 * Streams LLM output to React/Inertia clients via Server-Sent Events, the AI SDK UI message
 * stream (`useChat`), or raw text.
 *
 * Headers are set through `response.header()` so CORS/cookie headers set by middleware survive,
 * the body goes through `response.stream()`, and a client disconnect aborts the LLM call.
 */
export function registerResponseMacro() {
  HttpResponse.macro('streamAI', function (
    this: HttpResponse,
    streamResult: StreamTextResult,
    options: StreamAIOptions = {}
  ) {
    const res = this.response

    if (res.headersSent) {
      return
    }

    const mode = options.mode ?? 'sse'
    const eventName = options.event ?? 'message'
    const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS

    const setHeaders = (headers: Record<string, string>) => {
      for (const [key, value] of Object.entries({ ...headers, ...(options.headers ?? {}) })) {
        this.header(key, value)
      }
    }

    let aborted = false
    const abortGeneration = () => {
      if (aborted) return
      aborted = true
      streamResult.abort?.('client disconnected')
    }

    // The client went away (or the response finished): stop spending tokens.
    res.on('close', () => {
      if (!res.writableFinished) abortGeneration()
    })

    // AI SDK UI message stream: hand over the SDK's own protocol, compatible with `useChat`.
    if (mode === 'ui') {
      pipeUiStream(this, streamResult, setHeaders, abortGeneration)
      return
    }

    setHeaders(streamHeaders(mode))
    this.status(200)

    let waiter: (() => void) | null = null
    const out = new Readable({
      read() {
        const resume = waiter
        waiter = null
        resume?.()
      },
      destroy(err, callback) {
        abortGeneration()
        const resume = waiter
        waiter = null
        resume?.()
        callback(err)
      },
    })

    /** Pushes a frame, waiting for the consumer when its buffer is full (backpressure). */
    const write = async (frame: string): Promise<void> => {
      if (out.destroyed) return
      if (!out.push(frame)) {
        await new Promise<void>((resolve) => {
          waiter = resolve
        })
      }
    }

    let heartbeat: ReturnType<typeof setInterval> | undefined
    if (isSseMode(mode) && heartbeatMs > 0) {
      heartbeat = setInterval(() => {
        if (!out.destroyed) out.push(': ping\n\n')
      }, heartbeatMs)
      heartbeat.unref?.()
    }

    void pumpFrames({
      streamResult,
      mode,
      eventName,
      options,
      out,
      write,
      stopHeartbeat: () => {
        if (heartbeat) clearInterval(heartbeat)
      },
    })

    this.stream(out)
  })
}

/**
 * Writes the model's text (or full stream events in `events` mode) as frames until it ends or fails,
 * then closes the body. A failure is reported to `onError` and, for SSE modes, sent as an error event;
 * a finished stream sends the DONE marker.
 */
async function pumpFrames(input: {
  streamResult: StreamTextResult
  mode: BodyStreamMode
  eventName: string
  options: StreamAIOptions
  out: Readable
  write: (frame: string) => Promise<void>
  stopHeartbeat: () => void
}): Promise<void> {
  const { streamResult, mode, eventName, options, out, write, stopHeartbeat } = input
  let fullText = ''
  try {
    if (mode === 'events') {
      for await (const part of streamResult.fullStream) {
        if (out.destroyed) break
        if (part.type === 'error') {
          throw part.error instanceof Error ? part.error : new Error(String(part.error))
        }
        if (part.type === 'abort') {
          throw Object.assign(new Error('Generation aborted'), { name: 'AbortError' })
        }
        if (part.type === 'text-delta') {
          fullText += part.text
          options.onChunk?.(part.text)
        }
        const payload = eventPayloadOf(part, options.exposeErrors)
        if (payload) {
          await write(sseFrame(eventName, payload))
        }
      }
    } else {
      for await (const chunk of streamResult.textStream) {
        if (out.destroyed) break

        fullText += chunk
        options.onChunk?.(chunk)
        await write(chunkFrame(mode, eventName, chunk))
      }
    }
    if (!out.destroyed) await finishStream(mode, write, options, fullText)
  } catch (err) {
    if (!out.destroyed) await failStream(mode, write, options, err)
  } finally {
    stopHeartbeat()
    out.push(null)
  }
}

/** A finished stream: the DONE marker for SSE, then the finish callback. */
async function finishStream(
  mode: BodyStreamMode,
  write: (frame: string) => Promise<void>,
  options: StreamAIOptions,
  fullText: string
): Promise<void> {
  if (isSseMode(mode)) await write('data: [DONE]\n\n')
  options.onFinish?.(fullText)
}

/** A failed stream: the error callback, then an error event for SSE. */
async function failStream(
  mode: BodyStreamMode,
  write: (frame: string) => Promise<void>,
  options: StreamAIOptions,
  err: unknown
): Promise<void> {
  const error = err instanceof Error ? err : new Error(String(err))
  options.onError?.(error)
  if (isSseMode(mode)) await write(errorFrame(error, options.exposeErrors))
}

function sseFrame(eventName: string, payload: Record<string, unknown>): string {
  return `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`
}

function eventPayloadOf(part: AiStreamPart, exposeErrors: boolean | undefined): Record<string, unknown> | undefined {
  switch (part.type) {
    case 'text-delta':
      return { type: 'text-delta', text: part.text }
    case 'tool-call':
      return { type: 'tool-call', toolCallId: part.toolCallId, toolName: part.toolName, input: part.input }
    case 'tool-result':
      return { type: 'tool-result', toolCallId: part.toolCallId, toolName: part.toolName, output: part.output }
    case 'tool-error':
      return {
        type: 'tool-error',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        error: exposeErrors
          ? part.error instanceof Error
            ? part.error.message
            : String(part.error)
          : 'Tool execution failed',
      }
    case 'finish-step':
      return { type: 'finish-step', finishReason: part.finishReason, usage: part.usage }
    case 'finish':
      return { type: 'finish', finishReason: part.finishReason, totalUsage: part.totalUsage }
    default:
      return undefined
  }
}

/** One text chunk: an SSE event for the SSE mode, the raw text otherwise. */
function chunkFrame(mode: BodyStreamMode, eventName: string, chunk: string): string {
  if (!isSseMode(mode)) return chunk
  return sseFrame(eventName, { type: 'chunk', text: chunk })
}

/** The SSE error event; the message reaches the client only when errors are exposed. */
function errorFrame(error: Error, exposeErrors: boolean | undefined): string {
  const message = exposeErrors ? error.message : 'Stream failed'
  return `event: error\ndata: ${JSON.stringify({ error: message })}\n\n`
}

// Module augmentations so TypeScript recognizes response.streamAI
declare module '@adonisjs/core/http' {
  interface HttpResponse {
    streamAI(streamResult: StreamTextResult, options?: StreamAIOptions): void
  }
}
