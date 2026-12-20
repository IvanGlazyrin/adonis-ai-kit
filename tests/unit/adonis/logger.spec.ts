import { test } from '@japa/runner'
import { lazyLogger } from '../../../src/adonis/index.js'

test('lazyLogger resolves the logger on every call, not at creation', ({ assert }) => {
  const seen: string[] = []
  let made = 0
  const app = {
    container: {
      make(key: string) {
        made++
        assert.equal(key, 'logger')
        return { info: (m: string) => seen.push(m), warn() {}, error() {}, debug() {} }
      },
    },
  }

  const log = lazyLogger(app)
  assert.equal(made, 0)
  log.info('first')
  log.info('second')
  assert.equal(made, 2)
  assert.deepEqual(seen, ['first', 'second'])
})

test('lazyLogger is a no-op without a logger and never throws', ({ assert }) => {
  const throwing = { container: { make: () => { throw new Error('missing') } } }
  assert.doesNotThrow(() => lazyLogger(throwing).warn('x'))
  assert.doesNotThrow(() => lazyLogger(undefined).error('y'))
})

test('lazyLogger child uses logger.child and prefixes the name otherwise', ({ assert }) => {
  const seen: string[] = []
  const withChild = {
    container: {
      make: () => ({
        info: (m: string) => seen.push(m),
        warn() {}, error() {},
        child: (n: string) => ({ info: (m: string) => seen.push(`${n}:${m}`), warn() {}, error() {} }),
      }),
    },
  }
  lazyLogger(withChild, 'root').child('db').info('boom')
  assert.deepEqual(seen, ['root.db:boom'])

  const plain = { container: { make: () => ({ info: (m: string) => seen.push(m), warn() {}, error() {} }) } }
  lazyLogger(plain, 'root').child('db').info('boom')
  assert.deepEqual(seen, ['root.db:boom', '[root.db] boom'])
})
