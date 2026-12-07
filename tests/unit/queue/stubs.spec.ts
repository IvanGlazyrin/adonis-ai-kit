import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@japa/runner'

const repoRoot = join(import.meta.dirname, '..', '..', '..')
const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8')

test.group('queue scheduler + migration stubs', () => {
  test('stubs/start/scheduler.stub uses RunAgentJob.schedule + Job.schedule + ScheduleBuilder + cron + every + run', ({ assert }) => {
    const stub = read('stubs/start/scheduler.stub')

    assert.include(stub, 'start/scheduler')
    assert.include(stub, '@adonisjs/queue')
    assert.include(stub, 'RunAgentJob.schedule')
    assert.include(stub, 'Job.schedule')
    assert.include(stub, 'ScheduleBuilder')
    assert.include(stub, '.cron(')
    assert.include(stub, '.every(')
    assert.include(stub, '.run()')
    assert.include(stub, "app.getMode() === 'warmup'")
    assert.include(stub, "app.getEnvironment() === 'web'")
    assert.notInclude(stub, 'scheduler:run')
  })

  test('stubs/migrations/queue_jobs_schedules.stub uses KnexQueueSchemaService + queue_jobs + queue_schedules', ({ assert }) => {
    const stub = read('stubs/migrations/queue_jobs_schedules.stub')

    assert.include(stub, '@adonisjs/lucid/schema')
    assert.include(stub, 'BaseSchema')
    assert.include(stub, '@adonisjs/queue/drivers/knex_adapter')
    assert.include(stub, 'KnexQueueSchemaService')
    assert.include(stub, 'createJobsTable')
    assert.include(stub, 'createSchedulesTable')
    assert.include(stub, 'dropJobsTable')
    assert.include(stub, 'dropSchedulesTable')
    assert.include(stub, "'queue_jobs'")
    assert.include(stub, "'queue_schedules'")
    assert.include(stub, 'async up()')
    assert.include(stub, 'async down()')
    assert.notInclude(stub, 'scheduler:run')
  })

  test('stubs/main.ts exports scheduler + queue migration stubs; make:ai-job + stubs/make/ai_job.stub kept', ({ assert }) => {
    const main = read('stubs/main.ts')
    assert.include(main, 'schedulerStub')
    assert.include(main, 'queueJobsSchedulesMigrationStub')
    assert.include(main, 'make/ai_job.stub')
    assert.include(read('stubs/make/ai_job.stub'), '@adonisjs/queue')
    assert.include(read('commands/make_ai_job.ts'), 'make:ai-job')
  })
})
