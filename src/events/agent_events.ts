import type { ErrorClass } from '../error_classifier.js'
import type { TokenUsage } from '../types.js'
import type { AiEvent, AiObserver } from './types.js'

/**
 * Agent-pipeline event type names (without the `ai:` prefix the AdonisJS emitter adds).
 *
 * `ai:agent:*` wraps one agent run; `ai:approval:*` an `ask` tool waiting for / resolving a human
 * decision; `ai:cost` a recorded cost. `ai:fallback_invoked` mirrors `ai:fallback`.
 */
export type AiAgentEventType =
  | 'agent:started'
  | 'agent:finished'
  | 'agent:failed'
  | 'agent:phase'
  | 'agent:tool_call'
  | 'agent:tool_result'
  | 'approval:pending'
  | 'approval:decided'
  | 'approval:resumed'
  | 'cost'

/** Fields every agent-pipeline event carries. */
export interface AiAgentEventBase {
  /** Unique per underlying model call. */
  callId: string
  /** Agent name (`agentName`, e.g. a manifest id). */
  agentName: string
  /** Unique per agent run (one `run`/`resume`/`scoped` invocation). */
  runId: string
  /** Conversation id, when the run continues a stored conversation. */
  conversationId?: string
  /** Conversation owner, when set. */
  owner?: string
  /** Tool name, for tool/approval events. */
  toolName?: string
  /** Tool-call id, for tool/approval events. */
  toolCallId?: string
  /** Approval id, for `approval:*` events. */
  approvalId?: string
  /** Cost in USD, when known. */
  costUsd?: number
  /** Token usage, when known. */
  usage?: TokenUsage
  /** Duration in milliseconds, when known. */
  durationMs?: number
  /** Error class, for `agent:failed`. */
  errorClass?: ErrorClass
  /** Free-form message. */
  message?: string
}

/** Fields carried by approval events. */
export interface AiApprovalEventFields {
  approvalId?: string
  toolName?: string
  toolCallId?: string
  /** Whether the human approved; set on `approval:decided`. */
  approved?: boolean
  /** Reason for a denial or expiry. */
  message?: string
}

/** Fields carried by tool events. */
export interface AiAgentToolEventFields {
  toolName?: string
  toolCallId?: string
  /** Tool input (`agent:tool_call`) or output (`agent:tool_result`). */
  input?: unknown
  output?: unknown
}

/** One agent-pipeline event. */
export type AiAgentEvent =
  | (AiAgentEventBase & { type: 'agent:started' })
  | (AiAgentEventBase & { type: 'agent:finished'; usage?: TokenUsage; costUsd?: number; durationMs?: number })
  | (AiAgentEventBase & {
      type: 'agent:failed'
      errorClass?: ErrorClass
      message?: string
      durationMs?: number
    })
  | (AiAgentEventBase & { type: 'agent:phase'; phase: string; message?: string })
  | (AiAgentEventBase & AiAgentToolEventFields & { type: 'agent:tool_call'; toolName: string; toolCallId: string })
  | (AiAgentEventBase & AiAgentToolEventFields & { type: 'agent:tool_result'; toolName: string; toolCallId: string })
  | (AiAgentEventBase & AiApprovalEventFields & { type: 'approval:pending'; approvalId: string })
  | (AiAgentEventBase & AiApprovalEventFields & { type: 'approval:decided'; approvalId: string })
  | (AiAgentEventBase & AiApprovalEventFields & { type: 'approval:resumed'; approvalId?: string })
  | (AiAgentEventBase & { type: 'cost'; costUsd?: number; usage?: TokenUsage; durationMs?: number })

/** A listener for AI events (AdonisJS `emitter.on('ai:…', listener)`, `AiObserver.emit`, etc.). */
export type AiEventListener = (event: AiEvent) => void | Promise<void>

/**
 * Hands `event` to `observer`. An observer that throws or rejects is swallowed and never fails the
 * caller; a missing observer is a no-op. Returns `observer.emit`'s promise, already caught.
 */
export async function emitAiEvent(observer: AiObserver | undefined, event: AiEvent): Promise<void> {
  if (!observer) return
  try {
    await observer.emit(event)
  } catch {
    // Observer errors are swallowed: events must never break the agent run.
  }
}
