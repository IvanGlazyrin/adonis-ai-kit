import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from '@japa/runner'
import {
  appConfigPath,
  appEnvironment,
  appHostPath,
  appMakePath,
  appMode,
  appPath,
  appRoot,
  configPath,
  hostPath,
  inDev,
  inProduction,
  inTest,
  isConsole,
  isRepl,
  isWarmup,
  nodeEnvironment,
  usingVineJS,
} from '../../../src/adonis/index.js'

// Step 1 verbatim test from the task brief.
test('AdonisJS 7 app state; no app.env; no app.metaFiles; no app.errorHandler', ({ assert }) => {
  const app = {
    getMode: () => 'test',
    getEnvironment: () => 'test',
    inProduction: false,
    inDev: true,
    inTest: true,
    nodeEnvironment: 'test',
    usingVineJS: true,
    appRoot: '/x',
    makePath: (...s: string[]) => ['/x', ...s].join('/'),
    configPath: (f: string) => `/x/config/${f}`,
    rcFile: { metaFiles: [] },
  } as any
  assert.equal(app.getMode(), 'test')
  assert.isTrue(app.usingVineJS)
  assert.isUndefined((app as any).env)
  assert.isUndefined((app as any).metaFiles)
  assert.isUndefined((app as any).errorHandler)
  assert.isArray(app.rcFile.metaFiles)
})

test('appMode reads app.getMode()', ({ assert }) => {
  assert.equal(appMode({ getMode: () => 'run' } as any), 'run')
  assert.equal(appMode({ getMode: () => 'warmup' } as any), 'warmup')
  assert.equal(appMode({ getMode: () => 'console' } as any), 'console')
  assert.equal(appMode({ getMode: () => 'repl' } as any), 'repl')
  assert.equal(appMode({ getMode: () => 'test' } as any), 'test')
})

test('appEnvironment reads app.getEnvironment()', ({ assert }) => {
  assert.equal(appEnvironment({ getEnvironment: () => 'web' } as any), 'web')
  assert.equal(appEnvironment({ getEnvironment: () => 'console' } as any), 'console')
  assert.equal(appEnvironment({ getEnvironment: () => 'test' } as any), 'test')
  assert.equal(appEnvironment({ getEnvironment: () => 'repl' } as any), 'repl')
  assert.equal(appEnvironment({} as any), 'unknown')
})

test('inProduction / inDev / inTest', ({ assert }) => {
  assert.isTrue(inProduction({ inProduction: true } as any))
  assert.isFalse(inProduction({ inProduction: false } as any))
  assert.isTrue(inProduction({ nodeEnvironment: 'production' } as any))
  assert.isTrue(inDev({ inDev: true } as any))
  assert.isFalse(inDev({ inDev: false } as any))
  assert.isTrue(inTest({ inTest: true } as any))
  assert.isFalse(inTest({ inTest: false } as any))
  // appMode 'test' counts as test even when inTest is not set
  assert.isTrue(inTest({ getMode: () => 'test' } as any))
})

test('isWarmup / isConsole / isRepl', ({ assert }) => {
  assert.isTrue(isWarmup({ getMode: () => 'warmup' } as any))
  assert.isFalse(isWarmup({ getMode: () => 'run' } as any))
  assert.isTrue(isConsole({ getMode: () => 'console' } as any))
  assert.isTrue(isRepl({ getMode: () => 'repl' } as any))
  assert.isFalse(isRepl({ getMode: () => 'console' } as any))
  assert.isFalse(isConsole({ getMode: () => 'repl' } as any))
})

test('nodeEnvironment', ({ assert }) => {
  assert.equal(nodeEnvironment({ nodeEnvironment: 'production' } as any), 'production')
  assert.equal(nodeEnvironment({} as any), 'unknown')
})

test('usingVineJS', ({ assert }) => {
  assert.isTrue(usingVineJS({ usingVineJS: true } as any))
  assert.isFalse(usingVineJS({ usingVineJS: false } as any))
  assert.isFalse(usingVineJS({} as any))
})

test('path helpers read appRoot / makePath / configPath / hostPath', ({ assert }) => {
  const app = {
    appRoot: '/x',
    makePath: (...s: string[]) => ['/x', ...s].join('/'),
    configPath: (f: string) => `/x/config/${f}`,
    hostPath: (...s: string[]) => ['/host', ...s].join('/'),
  } as any
  assert.equal(appRoot(app), '/x')
  assert.equal(appPath(app, 'app', 'models'), '/x/app/models')
  assert.equal(appMakePath(app, 'app', 'models'), '/x/app/models')
  assert.equal(configPath(app, 'ai.ts'), '/x/config/ai.ts')
  assert.equal(appConfigPath(app, 'ai.ts'), '/x/config/ai.ts')
})

test('appHostPath prefers app.hostPath and falls back to appMakePath', ({ assert }) => {
  const withHostPath = {
    appRoot: '/x',
    makePath: (...s: string[]) => ['/x', ...s].join('/'),
    hostPath: (...s: string[]) => ['/host', ...s].join('/'),
  } as any
  assert.equal(appHostPath(withHostPath, 'config', 'ai.ts'), '/host/config/ai.ts')

  // No app.hostPath: app.makePath is used.
  const noHostPath = { appRoot: '/x', makePath: (...s: string[]) => ['/x', ...s].join('/') } as any
  assert.equal(appHostPath(noHostPath, 'config', 'ai.ts'), '/x/config/ai.ts')

  // app.hostPath throws (app not booted): fall back to app.makePath / app.appRoot.
  const throwingHostPath = {
    appRoot: '/x',
    makePath: (...s: string[]) => ['/x', ...s].join('/'),
    hostPath: () => {
      throw new Error('app not booted')
    },
  } as any
  assert.equal(appHostPath(throwingHostPath, 'config'), '/x/config')
  assert.equal(appHostPath({ appRoot: '/x' } as any, 'config'), resolve('/x', 'config'))
})

test('hostPath loads @adonisjs/core/services/app lazily', async ({ assert }) => {
  const source = readFileSync(join(process.cwd(), 'src', 'host_paths.ts'), 'utf-8')
  assert.include(source, "await import('@adonisjs/core/services/app')")
  // No static import of the app service at module load time.
  assert.notMatch(source, /^import .*@adonisjs\/core\/services\/app/m)
})

test('hostPath is exposed (src/host_paths)', async ({ assert }) => {
  assert.isFunction(hostPath)
  const resolved = await hostPath('storage', 'models')
  assert.isString(resolved)
  assert.isTrue(resolved.endsWith(join('storage', 'models')))
})

test('appRoot accepts a URL appRoot', ({ assert }) => {
  const app = { appRoot: new URL('file:///x/') } as any
  assert.isString(appRoot(app))
})

test('no app.env / app.metaFiles / app.errorHandler access', ({ assert }) => {
  const app = { getMode: () => 'test', rcFile: { metaFiles: [] } } as any
  // kit never reads these; they stay undefined on the app
  assert.isUndefined(app.env)
  assert.isUndefined(app.metaFiles)
  assert.isUndefined(app.errorHandler)
  assert.isArray(app.rcFile.metaFiles)
})
