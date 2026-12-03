import { existsSync } from 'node:fs'
import { configure, processCLIArgs, run } from '@japa/runner'
import { assert } from '@japa/assert'

const argv = process.argv.splice(2)

/**
 * `npm test -- <path>...` support: japa treats positional args as suite names; remap path-like
 * positional args to `--files` filters. `npm test` (no args) is unchanged.
 */
function remapFileFilters(args: string[]): string[] {
  const out: string[] = []
  const files: string[] = []
  for (const arg of args) {
    if (arg === '--') continue
    const isFlag = arg.startsWith('-')
    const isPath = !isFlag && (arg.endsWith('.ts') || arg.endsWith('.js') || arg.endsWith('.mts') || arg.includes('*') || existsSync(arg))
    if (isPath) files.push(arg)
    else out.push(arg)
  }
  for (const file of files) {
    out.push(`--files=${file}`)
    if (!file.includes('*') && !/\.[a-z]+$/i.test(file) && existsSync(file)) {
      out.push(`--files=${file.replace(/\/+$/, '')}/*`)
    }
  }
  return out
}

processCLIArgs(remapFileFilters(argv))

configure({
  files: ['tests/unit/**/*.spec.ts'],
  plugins: [assert()],
})

run()
