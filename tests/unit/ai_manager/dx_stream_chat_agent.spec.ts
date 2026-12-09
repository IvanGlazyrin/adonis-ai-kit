import { test } from '@japa/runner'
import { tool } from 'ai'
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test'
import { z } from 'zod'
import type { AgentPromptConfig } from '../../../src/agents/loader.js'
import { BudgetEnforcer } from '../../../src/budget/budget_enforcer.js'
import { createTestManager, finish, resolved, textModel, usage } from './helpers/dx_helpers.js'

test.group('streamText.consume(), ChatBuilder & AgentRunner DX', () => {
  test('streamText({ schema, tools, conversation }).consume() returns output, toolCalls, steps, costUsd and conversation', async ({
    assert,
  }) => {
    let step = 0
    const toolAndJsonModel = new MockLanguageModelV4({
      provider: 'mock',
      modelId: 's1',
      doStream: async () => {
        step++
        if (step === 1) {
          return {
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              { type: 'tool-call', toolCallId: 'c1', toolName: 'ping', input: '{}' },
              { type: 'finish', finishReason: finish('tool-calls'), usage: usage(5, 3) },
            ]),
          }
        }
        return {
          stream: convertArrayToReadableStream([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '{"answer":42}' },
            { type: 'text-end', id: '1' },
            { type: 'finish', finishReason: finish('stop'), usage: usage(7, 4) },
          ]),
        }
      },
    })

    const m = createTestManager(
      { s1: toolAndJsonModel },
      {
        budget: { pricing: { s1: { input: 1, output: 2 } } },
      }
    )
    const conv = await m.conversations.start('u1')
    const ping = tool({ description: 'ping', inputSchema: z.object({}), execute: async () => 'pong' })

    const stream = await m.streamText({
      models: [resolved('s1', 'k:1')],
      prompt: 'go',
      maxSteps: 3,
      tools: { ping },
      schema: z.object({ answer: z.number() }),
      conversation: { id: conv.id, owner: 'u1' },
    })

    const result = await stream.consume()
    assert.deepEqual(result.output, { answer: 42 })
    assert.isArray(result.steps)
    assert.lengthOf(result.steps!, 2)
    assert.isArray(result.toolResults)
    assert.lengthOf(result.toolResults!, 1)
    assert.isNumber(result.costUsd)
    assert.isAbove(result.costUsd!, 0)
    assert.deepEqual(result.conversation, { id: conv.id, version: 1 })
  })

  test('chat() builder supports models, schema, jsonRecovery, budget and stream', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'prefix {"v":"ok"}') })
    const budget = new BudgetEnforcer({ perSessionMaxTokens: 500 })

    const gen = await m
      .chat()
      .models([resolved('a', 'k:1')])
      .system('be concise')
      .user('hi')
      .schema(z.object({ v: z.string() }))
      .jsonRecovery()
      .budget({ enforcer: budget })
      .generate()

    assert.deepEqual(gen.output, { v: 'ok' })

    const streamRes = await m
      .chat()
      .models([resolved('a', 'k:1')])
      .user('hi')
      .schema(z.object({ v: z.string() }))
      .jsonRecovery()
      .stream()
    const consumed = await streamRes.consume()
    assert.deepEqual(consumed.output, { v: 'ok' })
  })

  test('AgentRunnerOptions supports models, budget, jsonRecovery and useManifestSchema', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'Text: {"score":9}') })
    const budget = new BudgetEnforcer({ perSessionMaxTokens: 500 })
    const promptConfig: AgentPromptConfig = {
      id: 'scorer',
      description: 'Scores',
      mode: 'subagent',
      stopSteps: 3,
      skills: [],
      skillEntries: [],
      skillPrompts: {},
      skillLoading: 'eager',
      outputSchema: z.object({ score: z.number() }),
      permissions: {},
      phases: [],
      systemPrompt: 'SCORE',
      eagerSystemPrompt: 'SCORE',
      body: 'SCORE',
    }
    ;(m.getAgentLoader() as any).loadAgentPrompt = async () => promptConfig

    const runner = (await m.agent('scorer')).withOptions({
      models: [resolved('a', 'k:1')],
      budget: { enforcer: budget },
      jsonRecovery: true,
      useManifestSchema: true,
    })

    const res = await runner.run('score this')
    assert.deepEqual(res.output, { score: 9 })
    assert.equal(budget.getSummary().sessionTokensUsed, 15)
  })
})
