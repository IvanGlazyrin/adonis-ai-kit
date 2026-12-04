/** Directory that holds the `.stub` files at runtime (`dist/stubs` once built). */
export const stubsRoot = import.meta.dirname

/** `config/ai.ts` stub, rendered by `configure` via `codemods.makeUsingStub(stubsRoot, aiConfigStub, {})`. */
export const aiConfigStub = 'config/ai.stub'

/** Conversations migration stub. */
export const conversationsMigrationStub = 'migrations/create_ai_conversations_tables.stub'

/** Fake AI test scaffold (`stubs/make/fake_ai.stub`), rendered via `codemods.makeUsingStub(stubsRoot, fakeAiStub, {})`. */
export const fakeAiStub = 'make/fake_ai.stub'
