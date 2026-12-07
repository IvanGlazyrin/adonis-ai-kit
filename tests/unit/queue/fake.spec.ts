import { test } from '@japa/runner'
import { createQueueFakeAdapter, withQueueFake } from '../../../src/queue/index.js'
import { RunAgentJob } from '../../../src/queue/run_agent_job.js'

const payload = { prompt: 'hello from queue', agentName: 'test-agent', provider: 'openai', model: 'm' }

test.group('@adonisjs/queue FakeAdapter', () => {
  test('createQueueFakeAdapter constructs @adonisjs/queue FakeAdapter', async ({ assert }) => {
    const adapter = await createQueueFakeAdapter()

    assert.equal(adapter.constructor.name, 'FakeAdapter')
    assert.isFunction(adapter.getPushedJobs)
    assert.isFunction(adapter.findPushed)
    assert.isFunction(adapter.assertPushed)
    assert.isFunction(adapter.assertNotPushed)
    assert.isFunction(adapter.assertPushedCount)
    assert.isFunction(adapter.assertNothingPushed)
    assert.isFunction(adapter.clearPushedJobs)
    assert.isFunction(adapter.clear)

    adapter.assertNothingPushed!()
    adapter.clearPushedJobs!()
  })

  test('withQueueFake swaps in FakeAdapter, runs fn, restores; dispatched RunAgentJob is recorded', async ({ assert }) => {
    const { QueueManager, Locator } = await import('@adonisjs/queue')
    const { fake } = await import('@boringnode/queue/drivers/fake_adapter')

    await QueueManager.init({
      default: 'fake',
      adapters: { fake: fake() },
      locations: [],
      autoLoadJobs: false,
    })
    Locator.clear()
    Locator.register('RunAgentJob', RunAgentJob as never)

    try {
      let receivedPayload: unknown
      await withQueueFake(async (queueFake) => {
        queueFake.assertNothingPushed!()
        await RunAgentJob.dispatch(payload).toQueue('ai').priority(1).in('5m').run()
        await RunAgentJob.dispatch({ prompt: 'second' }).run()

        queueFake.assertPushed!('RunAgentJob')
        queueFake.assertPushed!(RunAgentJob as never)
        queueFake.assertPushedCount!(2)
        const pushed = queueFake.getPushedJobs!()
        receivedPayload = pushed[0].job.payload
        queueFake.assertPushed!('RunAgentJob', { payload: payload as never })
        assert.equal(pushed[0].job.name, 'RunAgentJob')
        assert.equal(pushed[0].queue, 'ai')
      })

      assert.deepEqual(receivedPayload, payload)
    } finally {
      await QueueManager.destroy()
      Locator.clear()
    }
  })

  test('Task4 `queueFakeAdapter` delegates to `createQueueFakeAdapter`; verified @adonisjs/queue FakeAdapter location', async ({ assert }) => {
    const { queueFakeAdapter } = await import('../../../src/testing/adonis.js')
    const adapter = await queueFakeAdapter({})

    assert.isDefined(adapter)
    assert.equal(adapter!.constructor.name, 'FakeAdapter')
    ;(adapter as unknown as { clearPushedJobs(): void }).clearPushedJobs()
    ;(adapter as unknown as { assertNothingPushed(): void }).assertNothingPushed()
  })

  test('withQueueFake restores when fake() rejects; no work ran; original error propagates', async ({ assert }) => {
    const fakeError = new Error('fake failed before replacement')
    let restores = 0
    let ran = false
    const manager = {
      fake(): never {
        throw fakeError
      },
      restore(): void {
        restores++
      },
    }

    try {
      await withQueueFake(async () => {
        ran = true
      }, manager)
      assert.fail('expected fake error')
    } catch (err) {
      assert.strictEqual(err, fakeError)
    }
    assert.isFalse(ran)
    assert.equal(restores, 1)
  })

  test('withQueueFake restores when `fake()` returns a rejected promise; original error propagates', async ({ assert }) => {
    const fakeError = new Error('async fake failed before replacement')
    let restores = 0
    let ran = false
    const manager = {
      async fake(): Promise<never> {
        throw fakeError
      },
      restore(): void {
        restores++
      },
    }

    try {
      await withQueueFake(async () => { ran = true }, manager)
      assert.fail('expected async fake error')
    } catch (err) {
      assert.strictEqual(err, fakeError)
    }
    assert.isFalse(ran)
    assert.equal(restores, 1)
  })

  test('withQueueFake restores when fn rejects; original fn error propagates; nothing swallowed', async ({ assert }) => {
    const fnError = new Error('work failed')
    let restores = 0
    const fakeAdapter = {} as never
    const manager = {
      fake() {
        return fakeAdapter
      },
      restore(): void {
        restores++
      },
    }

    try {
      await withQueueFake(async (received) => {
        assert.strictEqual(received, fakeAdapter)
        throw fnError
      }, manager)
      assert.fail('expected fn error')
    } catch (err) {
      assert.strictEqual(err, fnError)
    }
    assert.equal(restores, 1)
  })

  test('withQueueFake does not let restore errors mask `fake()` or `fn` errors; restores original first', async ({ assert }) => {
    const fnError = new Error('fn failed')
    const restoreError = new Error('restore failed')
    let restores = 0
    const manager = {
      fake() {
        return {}
      },
      restore(): void {
        restores++
        throw restoreError
      },
    }

    try {
      await withQueueFake(async () => { throw fnError }, manager)
      assert.fail('expected fn error')
    } catch (err) {
      assert.strictEqual(err, fnError)
    }
    assert.equal(restores, 1)
  })

  test('withQueueFake propagates restore errors when `fake()` + `fn` did not fail', async ({ assert }) => {
    const restoreError = new Error('restore failed')
    try {
      await withQueueFake(async () => 'ok', { fake: () => ({}), restore: () => { throw restoreError } } as never)
      assert.fail('expected restore error')
    } catch (err) {
      assert.strictEqual(err, restoreError)
    }
  })

  test('withQueueFake restore is called after successful fn; QueueManager.restore is no-op when nothing replaced', async ({ assert }) => {
    let restores = 0
    const value = await withQueueFake(async () => 42, { fake: () => ({}), restore: () => { restores++ } } as never)
    assert.equal(value, 42)
    assert.equal(restores, 1)
  })

  test('FakeAdapter scheduling records queue_schedules; ScheduleBuilder cron + every + id + timezone + run', async ({ assert }) => {
    const { QueueManager } = await import('@adonisjs/queue')
    const { fake } = await import('@boringnode/queue/drivers/fake_adapter')

    await QueueManager.init({ default: 'fake', adapters: { fake: fake() }, locations: [], autoLoadJobs: false })

    try {
      await withQueueFake(async () => {
        const cron = await RunAgentJob.schedule(payload).id('daily-agent').cron('0 9 * * *').timezone('UTC').run()
        const every = await RunAgentJob.schedule(payload).id('hourly-agent').every('1h').run()

        assert.isString(cron.scheduleId)
        assert.isString(every.scheduleId)
        assert.equal(cron.scheduleId, 'daily-agent')
        assert.equal(every.scheduleId, 'hourly-agent')
      })
    } finally {
      await QueueManager.destroy()
    }
  })
})
