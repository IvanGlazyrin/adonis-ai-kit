export {
  FakeAssertionError,
  FakeScriptExhaustedError,
  fakeApiError,
  fakeModel,
} from './fake_model.js'
export type {
  FakeCall,
  FakeModel,
  FakeModelAssertions,
  FakeScriptEntry,
  FakeStep,
  FakeToolCall,
  FakeUsage,
} from './fake_model.js'
export { fakeTools } from './fake_tools.js'
export type { FakeTools } from './fake_tools.js'
export { fakeLanguageModels, fakeProvider, fakeResolver } from './fake_sources.js'
export { conversationStoreContract, fakeConversationStore } from './conversation_store_contract.js'
export type { ConversationStoreCheck } from './conversation_store_contract.js'

// AdonisJS testing integration
export { resetAi, restoreAi, bindAi, bindFakeAi, AI_TESTING_CONTAINER_KEY } from './reset.js'
export { withFakeAi, withFakeConversationStore, CONVERSATION_STORE_CONFIG_KEY } from './with_fake_ai.js'
export {
  isAiTestApp,
  isUsingVineJS,
  usingVineJS,
  adonisTestUtils,
  japaAdonisJsPlugin,
  lucidDatabaseTestUtils,
  queueFakeAdapter,
  registerAiTestingHooks,
  resetAiForTest,
} from './adonis.js'
export type { LucidDatabaseTestUtils, QueueFakeAdapter, ResetAiForTestOptions, AiTestResetResult } from './adonis.js'

// re-export preserved conversation store types
export type { ConversationStore } from '../conversations/types.js'
