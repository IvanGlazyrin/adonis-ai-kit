/**
 * AdonisJS 7 HMR / meta-files helpers.
 *
 * AdonisJS owns file watching: `node ace serve --hmr` watches the meta files declared in `adonisrc.ts`
 * (`app.rcFile.metaFiles`, each `MetaFileNode { pattern, reloadServer }` from `@adonisjs/application/types`).
 * The kit never calls `node:fs.watch`, and an HMR reload restarts the process instead of reopening
 * resources in place: `AiProvider.shutdown()` runs through the once-registered `app.terminating` hook
 * and `warmup` apps are skipped. There is no `app.metaFiles` in AdonisJS 7.
 */
import type { MetaFileNode } from '@adonisjs/application/types'
import { appMetaFiles } from './app_state.js'

/** `config/ai.ts`, registered by `configure` as a meta file that reloads the server when it changes. */
export const AI_CONFIG_META_FILE = './config/ai.ts'

/** Agent manifests, watched by AdonisJS HMR in development (globs are supported by `metaFiles`). */
export const AI_AGENT_CONFIGS_META_FILE = './resources/agent-configs/**/*.md'
/** Agent skills (every file: skills may ship references next to their entry file). */
export const AI_AGENT_SKILLS_META_FILE = './resources/agent-skills/**/*'
/** Every kit-owned meta file pattern that `configure` may register. */
export const AI_AGENT_META_FILES = [AI_AGENT_CONFIGS_META_FILE, AI_AGENT_SKILLS_META_FILE] as const

/** A `MetaFileNode`; `reloadServer` defaults to `true` (the dev server reloads when the file changes). */
export function metaFileNode(pattern: string, reloadServer = true): MetaFileNode {
  return { pattern, reloadServer }
}

function isMetaFileNode(node: unknown): node is MetaFileNode {
  return (
    typeof node === 'object' &&
    node !== null &&
    typeof (node as MetaFileNode).pattern === 'string'
  )
}

/** True when `app.rcFile.metaFiles` already declares `pattern` (never reads `app.metaFiles`). */
export function hasMetaFile(app: unknown, pattern: string): boolean {
  return appMetaFiles(app).some((node) => isMetaFileNode(node) && node.pattern === pattern)
}

/**
 * Idempotently ensure `pattern` is in a `metaFiles` list. Returns a new array; the input is not mutated.
 * An existing node for the pattern is kept as-is (its `reloadServer` is not changed).
 */
export function ensureMetaFile(
  metaFiles: readonly MetaFileNode[],
  pattern: string,
  reloadServer = true
): MetaFileNode[] {
  const list = Array.isArray(metaFiles) ? [...metaFiles] : []
  if (list.some((node) => isMetaFileNode(node) && node.pattern === pattern)) return list
  list.push(metaFileNode(pattern, reloadServer))
  return list
}

/**
 * True when AdonisJS HMR would reload the server for `pattern` (or any meta file when omitted):
 * the entry exists in `app.rcFile.metaFiles` with `reloadServer: true`.
 */
export function reloadOnMetaFileChange(app: unknown, pattern?: string): boolean {
  return appMetaFiles(app).some(
    (node) =>
      isMetaFileNode(node) &&
      node.reloadServer === true &&
      (pattern === undefined || node.pattern === pattern)
  )
}
