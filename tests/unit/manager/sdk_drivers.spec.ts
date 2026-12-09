import { test } from '@japa/runner'
import { SDK_DRIVERS } from '../../../src/manager/sdk_drivers.js'

test.group('SDK drivers', () => {
  test('openai forwards project, organization, apiKey, baseURL and headers', ({ assert }) => {
    const settings = SDK_DRIVERS.openai.settings({
      apiKey: 'sk-test',
      organization: 'org_1',
      project: 'proj_1',
      baseURL: 'https://proxy.example/v1',
      headers: { 'X-Custom': '1' },
    })

    assert.equal(settings.apiKey, 'sk-test')
    assert.equal(settings.organization, 'org_1')
    assert.equal(settings.project, 'proj_1')
    assert.equal(settings.baseURL, 'https://proxy.example/v1')
    assert.deepEqual(settings.headers, { 'X-Custom': '1' })
  })
})
