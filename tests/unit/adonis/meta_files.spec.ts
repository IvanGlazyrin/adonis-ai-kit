import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@japa/runner'
import {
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

test('AiProvider does not watch files itself; HMR is AdonisJS-owned metaFiles', ({ assert }) => {
  const source = readFileSync(join(process.cwd(), 'providers', 'ai_provider.ts'), 'utf-8')
  // AdonisJS `node ace serve --hmr` watches `app.rcFile.metaFiles`; the kit adds no watcher.
  assert.notInclude(source, 'fs.watch')
  assert.notInclude(source, 'watchFile')
  assert.notInclude(source, "node:fs")
  assert.notInclude(source, 'app.metaFiles')
})
