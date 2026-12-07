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
