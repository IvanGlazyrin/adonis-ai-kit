import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@japa/runner'
import {
  AI_AGENT_CONFIGS_META_FILE,
  AI_AGENT_META_FILES,
  AI_AGENT_SKILLS_META_FILE,
  AI_CONFIG_META_FILE,
  appMetaFiles,
  ensureMetaFile,
  hasMetaFile,
  metaFileNode,
  reloadOnMetaFileChange,
} from '../../../src/adonis/index.js'

test('meta files come from app.rcFile.metaFiles, never app.metaFiles', ({ assert }) => {
  const rcMetaFiles = [{ pattern: './config/ai.ts', reloadServer: true }]
  const app = {
    rcFile: { metaFiles: rcMetaFiles },
    // An AdonisJS 7/8 app may still expose other rc data; a top-level metaFiles is not the source.
    metaFiles: [{ pattern: './wrong.ts', reloadServer: true }],
  } as any

  assert.deepEqual(appMetaFiles(app), rcMetaFiles)
  assert.isTrue(hasMetaFile(app, './config/ai.ts'))
  assert.isFalse(hasMetaFile(app, './wrong.ts'))
  assert.isTrue(reloadOnMetaFileChange(app))
  assert.isTrue(reloadOnMetaFileChange(app, './config/ai.ts'))
  assert.isFalse(reloadOnMetaFileChange(app, './missing.ts'))
})

test('appMetaFiles tolerates a missing rcFile or metaFiles', ({ assert }) => {
  assert.deepEqual(appMetaFiles({} as any), [])
  assert.deepEqual(appMetaFiles({ rcFile: {} } as any), [])
  assert.deepEqual(appMetaFiles({ rcFile: { metaFiles: undefined } } as any), [])
  assert.deepEqual(appMetaFiles({ rcFile: { metaFiles: 'nope' } } as any), [])
  assert.deepEqual(appMetaFiles(undefined), [])
})

test('metaFileNode defaults reloadServer to true', ({ assert }) => {
  assert.deepEqual(metaFileNode('./config/ai.ts'), { pattern: './config/ai.ts', reloadServer: true })
  assert.deepEqual(metaFileNode('./resources/views', false), { pattern: './resources/views', reloadServer: false })
})

test('ensureMetaFile is idempotent, keeps an existing node and does not mutate its input', ({ assert }) => {
  const original = [{ pattern: './config/ai.ts', reloadServer: false }]
  const kept = ensureMetaFile(original, './config/ai.ts', true)
  assert.deepEqual(original, [{ pattern: './config/ai.ts', reloadServer: false }])
  assert.deepEqual(kept, [{ pattern: './config/ai.ts', reloadServer: false }])

  const added = ensureMetaFile([], './config/ai.ts')
  assert.deepEqual(added, [{ pattern: './config/ai.ts', reloadServer: true }])
  assert.deepEqual(ensureMetaFile(added, './config/ai.ts'), added)
})

test('AI_CONFIG_META_FILE is the kit config file', ({ assert }) => {
  assert.equal(AI_CONFIG_META_FILE, './config/ai.ts')
})

test('agent meta files cover the default AgentLoader directories', ({ assert }) => {
  assert.equal(AI_AGENT_CONFIGS_META_FILE, './resources/agent-configs/**/*.md')
  assert.equal(AI_AGENT_SKILLS_META_FILE, './resources/agent-skills/**/*')
  assert.deepEqual([...AI_AGENT_META_FILES], [AI_AGENT_CONFIGS_META_FILE, AI_AGENT_SKILLS_META_FILE])
})

test('the kit never watches files itself; HMR is AdonisJS-owned metaFiles', ({ assert }) => {
  // Repo-wide invariant instead of a brittle check of one file's exact text: no watcher anywhere in the
  // package source, and `app.metaFiles` is never read (only `app.rcFile.metaFiles`).
  const files = ['src', 'providers'].flatMap((dir) =>
    readdirSync(join(process.cwd(), dir), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .map((file) => join(process.cwd(), dir, file))
  )
  assert.isAtLeast(files.length, 1)

  for (const file of files) {
    const source = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '') // block comments
      .replace(/^\s*\/\/.*$/gm, '') // line comments
    assert.notMatch(source, /\bwatch(File)?\s*\(/, `${file} must not watch files`)
    assert.notMatch(source, /\bapp\.metaFiles\b/, `${file} must use app.rcFile.metaFiles`)
  }
})
