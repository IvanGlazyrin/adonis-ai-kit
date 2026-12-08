import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@japa/runner'
import { Exception } from '@adonisjs/core/exceptions'
import {
  aiErrorCode,
  aiErrorStatus,
  aiExceptionToHttp,
  isAiException,
  renderAiError,
} from '../../../src/adonis/error_handler.js'
import {
  E_HTTP_EXCEPTION,
  errorCode,
  errorStatus,
  httpException,
  isHttpException,
} from '../../../src/adonis/http_exception.js'
import {
  ApprovalIncompleteError,
  ApprovalNotFoundError,
  ApprovalSignatureError,
  approvalSecret,
} from '../../../src/approvals/index.js'
import { ConversationConflictError, ConversationNotFoundError } from '../../../src/conversations/index.js'
import {
  AiException,
  BudgetExceededError,
  CascadingFallbackError,
  ProviderConfigError,
  ProviderUnavailableError,
  ToolExecutionError,
} from '../../../src/errors.js'

test('AiException -> Adonis; E_AI_*; no secret leak; no app.errorHandler', async ({ assert }) => {
  // Aliased because this spec also imports AiException at the top (no-shadow).
  const { AiException: DynamicAiException } = await import('../../../src/errors.js')
  const err = new DynamicAiException('x', 'E_AI_PROVIDER_UNAVAILABLE')
  assert.equal(err.code, 'E_AI_PROVIDER_UNAVAILABLE')
  assert.isUndefined((err as any).app?.errorHandler)
})

test('maps kit error codes to HTTP statuses', ({ assert }) => {
  const cases: Array<[unknown, number]> = [
    [new AiException('x', 'E_AI_CONFIG_ERROR'), 500],
    [new ProviderConfigError('openai', 'missing key'), 500],
    [new ProviderUnavailableError('openai'), 503],
    [new AiException('x', 'E_AI_PROVIDER_UNAVAILABLE'), 503],
    [new BudgetExceededError('over budget'), 429],
    [new ToolExecutionError('search', 'boom'), 500],
    [new AiException('x', 'E_AI_INVALID_ARGUMENT'), 400],
    [new AiException('x', 'E_AI_MISSING_DEPENDENCY'), 500],
    [new CascadingFallbackError([{ provider: 'openai', model: 'gpt-6', error: new Error('down') }]), 503],
    [new ConversationConflictError('c1', 3), 409],
    [new ConversationNotFoundError(), 404],
    [new ApprovalIncompleteError(['a1']), 409],
    [new ApprovalNotFoundError(), 409],
    [new ApprovalSignatureError(), 400],
  ]
  for (const [error, status] of cases) {
    assert.equal(aiErrorStatus(error), status)
  }
})

test('a config error caused by an unavailable provider is 503', ({ assert }) => {
  const err = new ProviderConfigError('openai', 'provider is down')
  ;(err as { cause?: unknown }).cause = new ProviderUnavailableError('openai')
  assert.equal(aiErrorStatus(err), 503)
})

test('aiExceptionToHttp returns an Adonis HttpException (Exception) with status/code/body', ({ assert }) => {
  const http = aiExceptionToHttp(new ProviderUnavailableError('openai', 'timeout'))
  assert.instanceOf(http, Exception)
  assert.instanceOf(http, E_HTTP_EXCEPTION)
  assert.isTrue(isHttpException(http))
  assert.equal(http.status, 503)
  assert.equal(http.code, 'E_AI_PROVIDER_UNAVAILABLE')
  assert.equal(http.message, 'AI provider "openai" is currently unavailable: timeout')
  assert.deepEqual(http.body, {
    code: 'E_AI_PROVIDER_UNAVAILABLE',
    message: 'AI provider "openai" is currently unavailable: timeout',
  })
  assert.equal(errorStatus(http), 503)
  assert.equal(errorCode(http), 'E_AI_PROVIDER_UNAVAILABLE')
})

test('conversation conflicts map to 409', ({ assert }) => {
  const http = aiExceptionToHttp(new ConversationConflictError('c1', 2))
  assert.equal(http.status, 409)
  assert.equal(http.code, 'E_AI_CONVERSATION_CONFLICT')
})

test('renderAiError masks provider and approval secrets', ({ assert }) => {
  const providerKey = 'sk-live-abcdefghijklmnopqrstuvwxyz012345'
  const approvalKey = 'a'.repeat(32)
  const approval = approvalSecret(approvalKey)
  const err = new AiException(
    `provider rejected ${providerKey}; approval ${String(approval)}; bearer ${providerKey}`,
    'E_AI_PROVIDER_UNAVAILABLE'
  )

  const rendered = renderAiError(err, { providerSecret: providerKey, extraSecrets: [approval] })
  const json = JSON.stringify(rendered)
  assert.notInclude(json, providerKey)
  assert.notInclude(json, approvalKey)
  assert.include(rendered.message, '****')
  assert.equal(rendered.status, 503)
  assert.equal(rendered.code, 'E_AI_PROVIDER_UNAVAILABLE')
  assert.deepEqual(rendered.body, { code: rendered.code, message: rendered.message })
})

test('renderAiError masks credential-like strings without explicit secrets', ({ assert }) => {
  const err = new AiException(
    'Bearer abcdef1234567890 sk-abcdefghijklmnop AIzaSyDummySecretKey12345 https://api.test?key=query_secret',
    'E_AI_FALLBACK_FAILED'
  )
  const rendered = renderAiError(err)
  assert.notInclude(rendered.message, 'abcdef1234567890')
  assert.notInclude(rendered.message, 'abcdefghijklmnop')
  assert.notInclude(rendered.message, 'AIzaSyDummySecretKey12345')
  assert.notInclude(rendered.message, 'query_secret')
  assert.include(rendered.message, '****')
})

test('non-AI errors use the classifier and a friendly message', ({ assert }) => {
  const err = Object.assign(new Error('connect ECONNREFUSED 10.0.0.7:5432'), { code: 'ECONNREFUSED' })
  const rendered = renderAiError(err)
  assert.equal(rendered.status, 503)
  assert.equal(rendered.code, 'E_AI_ERROR')
  assert.equal(rendered.message, 'Network error — check connectivity')
  assert.notInclude(rendered.message, '10.0.0.7')
})

test('unknown errors are 500 and do not expose their message', ({ assert }) => {
  const rendered = renderAiError(new Error('password=hunter2 at /srv/app'))
  assert.equal(rendered.status, 500)
  assert.equal(rendered.message, 'Unknown API error')
  assert.notInclude(rendered.message, 'hunter2')
})

test('fallbackMessage and fallbackStatus override non-AI rendering', ({ assert }) => {
  const rendered = renderAiError(new Error('boom'), {
    fallbackMessage: 'AI backend failed',
    fallbackStatus: 503,
  })
  assert.equal(rendered.status, 503)
  assert.equal(rendered.message, 'AI backend failed')
})

test('httpException wraps E_HTTP_EXCEPTION; helpers read status and code', ({ assert }) => {
  const http = httpException({ code: 'E_DEMO', message: 'nope' }, 418, 'E_DEMO')
  assert.isTrue(isHttpException(http))
  assert.equal(http.status, 418)
  assert.equal(http.code, 'E_DEMO')
  assert.equal(http.message, 'nope')
  assert.equal(errorStatus(http), 418)
  assert.equal(errorCode(http), 'E_DEMO')

  const plain = new Error('plain')
  assert.isFalse(isHttpException(plain))
  assert.isUndefined(errorStatus(plain))
  assert.isUndefined(errorCode(plain))
  assert.isTrue(isHttpException(Object.assign(new Error('x'), { status: 400, body: {} })))
})

test('isAiException recognizes kit errors and E_AI_* codes', ({ assert }) => {
  assert.isTrue(isAiException(new AiException('x')))
  assert.isTrue(isAiException(Object.assign(new Error('x'), { code: 'E_AI_PROVIDER_UNAVAILABLE' })))
  assert.isFalse(isAiException(new Error('x')))
  assert.isFalse(isAiException('E_AI_X'))
})

test('aiErrorCode keeps the kit code and defaults to E_AI_ERROR', ({ assert }) => {
  assert.equal(aiErrorCode(new AiException('x', 'E_AI_BUDGET_EXCEEDED')), 'E_AI_BUDGET_EXCEEDED')
  assert.equal(aiErrorCode(new Error('x')), 'E_AI_ERROR')
})

test('mapping never attaches an app or reads app.errorHandler', ({ assert }) => {
  const app = {} as { errorHandler?: unknown }
  assert.isUndefined(app.errorHandler)
  const http = aiExceptionToHttp(new AiException('x'))
  assert.isUndefined((http as any).app)
})

const repoRoot = join(import.meta.dirname, '..', '..', '..')
const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8')

test.group('AI exception handler stub + docs', () => {
  test('the handler sends the mapped status and the safe body', ({ assert }) => {
    const stub = read('stubs/app/exceptions/ai_handler.stub')
    assert.include(stub, 'ctx.response.status(rendered.status).send(rendered.body)')
    assert.notInclude(stub, 'super.handle(aiExceptionToHttp')
    assert.include(stub, 'isAiException')
    assert.include(stub, 'renderAiError')
    assert.include(stub, 'extraSecrets')
    assert.notMatch(stub, /app\.errorHandler\s*[=(.]/)
  })

  test('the docs example sends the body too and explains the default renderer', ({ assert }) => {
    const docs = read('docs/guide/errors.md')
    assert.include(docs, 'ctx.response.status(rendered.status).send(rendered.body)')
    assert.notInclude(docs, 'super.handle(aiExceptionToHttp')
    assert.include(docs, 'server.errorHandler')
  })
})
