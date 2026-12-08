import { test } from '@japa/runner'
import {
  ApprovalIncompleteError,
  ApprovalNotFoundError,
  ApprovalSignatureError,
} from '../../src/approvals/errors.js'
import {
  ConversationConflictError,
  ConversationCorruptError,
  ConversationNotFoundError,
} from '../../src/conversations/errors.js'
import {
  AcpCallFailedError,
  AiException,
  BudgetExceededError,
  CascadingFallbackError,
  ProviderConfigError,
  ProviderUnavailableError,
  SubAgentApprovalError,
  SubAgentError,
  ToolExecutionError,
} from '../../src/errors.js'

test.group('AiException', () => {
  test('carries message, code and cause', ({ assert }) => {
    const cause = new Error('root')
    const err = new AiException('x', 'E_AI_TEST', cause)
    assert.instanceOf(err, Error)
    assert.equal(err.name, 'AiException')
    assert.equal(err.message, 'x')
    assert.equal(err.code, 'E_AI_TEST')
    assert.equal(err.cause, cause)
  })

  test('defaults to E_AI_ERROR', ({ assert }) => {
    assert.equal(new AiException('x').code, 'E_AI_ERROR')
  })

  test('is a plain kit error, not an Adonis app and without an errorHandler', ({ assert }) => {
    const err = new AiException('x')
    assert.isUndefined((err as any).app)
    assert.isUndefined((err as any).errorHandler)
  })

  test('every kit error keeps an E_AI_* code', ({ assert }) => {
    const cases: Array<[AiException, string]> = [
      [new ProviderUnavailableError('openai'), 'E_AI_PROVIDER_UNAVAILABLE'],
      [new ProviderConfigError('openai', 'missing key'), 'E_AI_CONFIG_ERROR'],
      [new CascadingFallbackError([]), 'E_AI_FALLBACK_FAILED'],
      [new BudgetExceededError('over budget'), 'E_AI_BUDGET_EXCEEDED'],
      [new ToolExecutionError('search', 'boom'), 'E_AI_TOOL_EXECUTION_ERROR'],
      [new SubAgentError('researcher', new Error('boom')), 'E_AI_SUBAGENT_FAILED'],
      [new SubAgentApprovalError('researcher', 'delete_files'), 'E_AI_SUBAGENT_APPROVAL_REQUIRED'],
      [new AcpCallFailedError('claude', new Error('boom')), 'E_AI_ACP_CALL_FAILED'],
      [new ConversationConflictError('c1', 2), 'E_AI_CONVERSATION_CONFLICT'],
      [new ConversationNotFoundError(), 'E_AI_CONVERSATION_NOT_FOUND'],
      [new ConversationCorruptError('c1', 'bad JSON'), 'E_AI_CONVERSATION_CORRUPT'],
      [new ApprovalNotFoundError(), 'E_AI_APPROVAL_NOT_FOUND'],
      [new ApprovalIncompleteError(['a1']), 'E_AI_APPROVAL_INCOMPLETE'],
      [new ApprovalSignatureError(), 'E_AI_APPROVAL_INVALID'],
    ]

    for (const [err, code] of cases) {
      assert.instanceOf(err, AiException)
      assert.equal(err.code, code)
      assert.match(err.code, /^E_AI_/)
    }
  })
})
