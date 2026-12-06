import { test } from '@japa/runner'
import { AiManager } from '../../../src/ai_manager.js'
import { defineConfig } from '../../../src/define_config.js'
import { LucidConversationStore } from '../../../src/lucid/index.js'
import { fakeProvider, fakeModel, fakeTools } from '../../../src/testing/index.js'
import { createTestDatabase, type TestDatabaseHandle } from './helpers.js'

const SECRET = 'a'.repeat(32)
const quiet = { info() {}, warn() {}, error() {}, debug() {} }

test.group('approvals.mode=resumable + LucidConversationStore', (group) => {
  let handle: TestDatabaseHandle
  group.each.setup(async () => {
    handle = await createTestDatabase()
    return () => handle.close()
  })

  test("approvals.mode='resumable' + durable LucidConversationStore; resumable requires durable", async ({ assert }) => {
    const model = fakeModel([{ toolCalls: [{ name: 'danger', input: { n: 7 } }] }, { text: 'done' }])
    const tools = fakeTools({ danger: (input) => ({ ok: (input as { n: number }).n }) })
    const store = new LucidConversationStore(handle.db)

    const ai = new AiManager(
      defineConfig({
        default: 'main',
        providers: { main: fakeProvider(model) },
        catalog: { autoPricing: false },
        conversations: { store, durable: true },
        approvals: { mode: 'resumable', secret: SECRET }, // no allowVolatileStore
      }),
      quiet
    )
    assert.isTrue(ai.conversations.store.durable)

    const conversation = await ai.conversations.start('user:1')
    const paused = await ai.generateText({
      prompt: 'run',
      tools: tools.tools,
      toolPermissions: { danger: 'ask' },
      conversation: { id: conversation.id, owner: 'user:1' },
    })
    assert.equal(paused.status, 'awaiting-approval')
    assert.lengthOf(paused.pendingApprovals, 1)

    const resumed = await ai.conversations.resolveApprovals(
      conversation.id,
      'user:1',
      [{ approvalId: paused.pendingApprovals[0].approvalId, approved: true }],
      { tools: tools.tools, toolPermissions: { danger: 'ask' } }
    )
    assert.equal(resumed.status, 'completed')
    assert.lengthOf(tools.inputs.danger, 1)
  })

  test("approvals.mode='resumable' with non-durable store requires allowVolatileStore", async ({ assert }) => {
    const ai = new AiManager(
      defineConfig({
        default: 'main',
        providers: { main: fakeProvider(fakeModel([{ text: 'ok' }])) },
        catalog: { autoPricing: false },
        approvals: { mode: 'resumable', secret: SECRET },
      }),
      quiet
    )
    assert.isFalse(ai.conversations.store.durable)
    let err: any
    try {
      const c = await ai.conversations.start('user:1')
      await ai.generateText({ prompt: 'x', conversation: { id: c.id, owner: 'user:1' } })
    } catch (e) { err = e }
    assert.isDefined(err)
    assert.match(String(err.message ?? err), /durable/i)
  })
})
