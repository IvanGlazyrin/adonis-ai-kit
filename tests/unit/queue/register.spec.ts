import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@japa/runner'
import type { ApplicationService } from '@adonisjs/core/types'
import { RegisterAiJobs, type QueueLocator } from '../../../src/queue/index.js'
import { ResumeApprovalsJob } from '../../../src/queue/resume_approvals_job.js'
import { RunAgentJob } from '../../../src/queue/run_agent_job.js'
import AiProvider from '../../../providers/ai_provider.js'

const repoRoot = join(import.meta.dirname, '..', '..', '..')

interface Registration {
  name: string
  JobClass: unknown
}

function app(mode: string = 'run'): ApplicationService {
  return { getMode: () => mode, container: { make: async () => undefined } } as unknown as ApplicationService
}

function locator(calls: Registration[] = []): QueueLocator & { calls: Registration[] } {
  return {
    calls,
    register(name: string, JobClass: unknown) {
      calls.push({ name, JobClass })
    },
  } as unknown as QueueLocator & { calls: Registration[] }
}

test.group('RegisterAiJobs', () => {
  test('registers RunAgentJob + ResumeApprovalsJob on QueueManager Locator', async ({ assert }) => {
    const registrations = locator()

    const result = await RegisterAiJobs(app(), { locator: registrations })

    assert.isTrue(result)
    assert.deepEqual(
      registrations.calls.map((call) => call.name),
      ['RunAgentJob', 'ResumeApprovalsJob']
    )
    assert.strictEqual(registrations.calls[0].JobClass, RunAgentJob)
    assert.strictEqual(registrations.calls[1].JobClass, ResumeApprovalsJob)
  })

  test('app is optional', async ({ assert }) => {
    const registrations = locator()
    await RegisterAiJobs(undefined, { locator: registrations })
    assert.lengthOf(registrations.calls, 2)
  })

  test('no-op when @adonisjs/queue is missing', async ({ assert }) => {
    let imported = false
    const result = await RegisterAiJobs(app(), {
      importQueue: async () => {
        imported = true
        throw new Error("Cannot find package '@adonisjs/queue'")
      },
    })

    assert.isFalse(result)
    assert.isTrue(imported)
  })

  test('no-op when @adonisjs/queue returns no Locator', async ({ assert }) => {
    const result = await RegisterAiJobs(app(), { importQueue: async () => null })
    assert.isFalse(result)
  })

  test('injectable locator receives both jobs without importing @adonisjs/queue', async ({ assert }) => {
    const registrations = locator()
    let imported = false

    const result = await RegisterAiJobs(app(), {
      locator: registrations,
      importQueue: async () => {
        imported = true
        throw new Error('must not import')
      },
    })

    assert.isTrue(result)
    assert.isFalse(imported)
    assert.lengthOf(registrations.calls, 2)
  })

  test('injectable importQueue receives Locator', async ({ assert }) => {
    const registrations = locator()
    const result = await RegisterAiJobs(app(), { importQueue: async () => ({ Locator: registrations }) })
    assert.isTrue(result)
    assert.lengthOf(registrations.calls, 2)
  })

  test('not called in warmup; checkMode is injectable', async ({ assert }) => {
    const registrations = locator()
    let imported = false

    const warmupResult = await RegisterAiJobs(app('warmup'), {
      locator: registrations,
      importQueue: async () => {
        imported = true
        return null
      },
    })
    assert.isFalse(warmupResult)
    assert.isFalse(imported)
    assert.lengthOf(registrations.calls, 0)

    const checkModeResult = await RegisterAiJobs(app('run'), { locator: registrations, checkMode: () => true })
    assert.isFalse(checkModeResult)
    assert.lengthOf(registrations.calls, 0)
  })

  test('works with real @adonisjs/queue Locator', async ({ assert }) => {
    const { Locator } = await import('@adonisjs/queue')
    Locator.clear()

    await RegisterAiJobs(app())

    assert.strictEqual(Locator.getOrThrow('RunAgentJob'), RunAgentJob)
    assert.strictEqual(Locator.getOrThrow('ResumeApprovalsJob'), ResumeApprovalsJob)
    Locator.clear()
  })

  test('@adonisjs/queue is an optional peer, not a hard runtime dependency', ({ assert }) => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      peerDependencies: Record<string, string>
      peerDependenciesMeta: Record<string, { optional?: boolean }>
      dependencies: Record<string, string>
      peerDependenciesMetaOptional?: unknown
    }

    assert.isDefined(pkg.peerDependencies['@adonisjs/queue'])
    assert.isTrue(pkg.peerDependenciesMeta['@adonisjs/queue']?.optional)
    assert.isUndefined(pkg.dependencies['@adonisjs/queue'])
    assert.equal(pkg.peerDependencies['@adonisjs/core'], '^7.0.0')
  })
})

test.group('AiProvider.start + RegisterAiJobs', () => {
  test('provider start registers AI jobs when @adonisjs/queue is available', async ({ assert }) => {
    const { Locator } = await import('@adonisjs/queue')
    Locator.clear()
    const provider = new AiProvider(app())

    await provider.start()

    assert.strictEqual(Locator.getOrThrow('RunAgentJob'), RunAgentJob)
    assert.strictEqual(Locator.getOrThrow('ResumeApprovalsJob'), ResumeApprovalsJob)
    Locator.clear()
  })

  test('provider start skips RegisterAiJobs in warmup', async ({ assert }) => {
    const { Locator } = await import('@adonisjs/queue')
    Locator.clear()
    const provider = new AiProvider(app('warmup'))

    await provider.start()

    assert.isUndefined(Locator.get('RunAgentJob'))
    assert.isUndefined(Locator.get('ResumeApprovalsJob'))
  })
})
