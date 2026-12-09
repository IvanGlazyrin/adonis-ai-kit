import { test } from '@japa/runner'
import { AiManager } from '../../../src/ai_manager.js'
import type { AgentPromptConfig } from '../../../src/agents/loader.js'
import { BudgetEnforcer } from '../../../src/budget/budget_enforcer.js'
import { defineConfig } from '../../../src/define_config.js'
import type { AiEvent } from '../../../src/events/types.js'
import { createTestManager, resolved, textModel } from './helpers/dx_helpers.js'

test.group('AiManager.withDefaults & scoped clients', () => {
  test('withDefaults binds models, metadata, budget, conversation and composes events', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'from scoped chain') })
    const conv = await m.conversations.start('u1')
    const budget = new BudgetEnforcer({ perSessionMaxTokens: 1000 })
    const outerEvents: string[] = []
    const callEvents: string[] = []

    const scoped = m.withDefaults({
      models: [resolved('a', 'k:1')],
      agentName: 'scoped-agent',
      metadata: { tenant: 'acme', step: 'base' },
      conversation: { id: conv.id, owner: 'u1' },
      budget: { enforcer: budget },
      onEvent: (e: AiEvent) => {
        if (e.type === 'call:completed') outerEvents.push(e.model)
      },
    })

    const res = await scoped.generateText({
      prompt: 'hi',
      metadata: { step: 'override' },
      onEvent: (e) => {
        if (e.type === 'call:completed') callEvents.push(e.model)
      },
    })

    assert.equal(res.text, 'from scoped chain')
    assert.equal(res.model, 'a')
    assert.deepEqual(outerEvents, ['a'])
    assert.deepEqual(callEvents, ['a'])
    assert.isDefined(res.conversation)
    assert.equal(budget.getSummary().sessionTokensUsed, 15)
    assert.strictEqual(scoped.getCircuitBreaker(), m.getCircuitBreaker())
    assert.strictEqual(scoped.getCostTracker(), m.getCostTracker())

    const lastCost = m.getCostTracker().getRecords().at(-1)
    assert.equal(lastCost?.agentName, 'scoped-agent')
    assert.equal(lastCost?.metadata?.tenant, 'acme')
    assert.equal(lastCost?.metadata?.step, 'override')
  })

  test('explicit provider/model on a call overrides inherited models default', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'from chain') })
    const scoped = m.withDefaults({ models: [resolved('a', 'k:1')] })

    const res = await scoped.generateText({ provider: 'main', model: 'main', prompt: 'hi' })
    assert.equal(res.text, 'from main')
    assert.equal(res.provider, 'main')
  })

  test('chaining withDefaults composes outer and inner defaults cleanly', async ({ assert }) => {
    const m = createTestManager({
      a: textModel('a', 'from a'),
      b: textModel('b', 'from b'),
    })
    const seen: string[] = []
    const outer = m.withDefaults({
      models: [resolved('a', 'k:1')],
      onEvent: (e) => {
        if (e.type === 'call:completed') seen.push(`outer:${e.model}`)
      },
    })
    const inner = outer.withDefaults({
      models: [resolved('b', 'k:2')],
      onEvent: (e) => {
        if (e.type === 'call:completed') seen.push(`inner:${e.model}`)
      },
    })

    const res = await inner.generateText({ prompt: 'hi' })
    assert.equal(res.model, 'b')
    assert.deepEqual(seen, ['outer:b', 'inner:b'])
  })

  test('scoped.agent() inherits bound models and defaults', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'from agent chain') })
    const promptConfig: AgentPromptConfig = {
      id: 'writer',
      description: 'Writes',
      mode: 'subagent',
      stopSteps: 2,
      skills: [],
      skillEntries: [],
      skillPrompts: {},
      skillLoading: 'eager',
      permissions: {},
      phases: [],
      systemPrompt: 'SYSTEM',
      eagerSystemPrompt: 'SYSTEM',
      body: 'SYSTEM',
    }
    ;(m.getAgentLoader() as any).loadAgentPrompt = async () => promptConfig

    const scoped = m.withDefaults({ models: [resolved('a', 'k:1')] })
    const runner = await scoped.agent('writer')
    const res = await runner.run('hello')
    assert.equal(res.text, 'from agent chain')
    assert.equal(res.model, 'a')
  })

  test('scoped.agent() keeps bound models when manifest specifies model/provider unless explicitly overridden', async ({
    assert,
  }) => {
    const m = createTestManager({ a: textModel('a', 'from agent chain') })
    const promptConfig: AgentPromptConfig = {
      id: 'writer',
      description: 'Writes',
      mode: 'subagent',
      model: 'main',
      provider: 'main',
      stopSteps: 2,
      skills: [],
      skillEntries: [],
      skillPrompts: {},
      skillLoading: 'eager',
      permissions: {},
      phases: [],
      systemPrompt: 'SYSTEM',
      eagerSystemPrompt: 'SYSTEM',
      body: 'SYSTEM',
    }
    ;(m.getAgentLoader() as any).loadAgentPrompt = async () => promptConfig

    const scoped = m.withDefaults({ models: [resolved('a', 'k:1')] })
    const runner = await scoped.agent('writer')
    const inherited = await runner.run('hello')
    assert.equal(inherited.text, 'from agent chain')
    assert.equal(inherited.model, 'a')

    const overridden = await runner.run({ model: 'main', provider: 'main', prompt: 'override' })
    assert.equal(overridden.text, 'from main')
    assert.equal(overridden.provider, 'main')
  })

  test('scoped.agent() keeps bound provider/model when manifest specifies model/provider', async ({ assert }) => {
    const m = new AiManager(
      defineConfig({
        default: 'main',
        providers: {
          main: { driver: 'custom', factory: () => textModel('main', 'from main'), defaultModel: 'main' },
          alt: { driver: 'custom', factory: () => textModel('alt', 'from alt'), defaultModel: 'alt' },
        },
        catalog: { autoPricing: false },
      }),
      { info() {}, warn() {}, error() {}, debug() {} }
    )
    const promptConfig: AgentPromptConfig = {
      id: 'writer',
      description: 'Writes',
      mode: 'subagent',
      model: 'main',
      provider: 'main',
      stopSteps: 2,
      skills: [],
      skillEntries: [],
      skillPrompts: {},
      skillLoading: 'eager',
      permissions: {},
      phases: [],
      systemPrompt: 'SYSTEM',
      eagerSystemPrompt: 'SYSTEM',
      body: 'SYSTEM',
    }
    ;(m.getAgentLoader() as any).loadAgentPrompt = async () => promptConfig

    const scoped = m.withDefaults({ provider: 'alt', model: 'alt' })
    const runner = await scoped.agent('writer')
    const inherited = await runner.run('hello')
    assert.equal(inherited.text, 'from alt')
    assert.equal(inherited.provider, 'alt')

    const overridden = await runner.run({ provider: 'main', model: 'main', prompt: 'override' })
    assert.equal(overridden.text, 'from main')
    assert.equal(overridden.provider, 'main')
  })
})
