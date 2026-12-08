import { test } from '@japa/runner'
import {
  AUTH_MANAGER_KEY,
  authManager,
  authOrgId,
  authUser,
  authUserId,
  ownerFor,
  type AuthContextLike,
  type InferAuthEvents,
} from '../../../src/adonis/index.js'

test.group('adonis auth helpers', () => {
  test('AUTH_MANAGER_KEY is the auth manager container key', ({ assert }) => {
    assert.equal(AUTH_MANAGER_KEY, 'auth.manager')
  })

  test('authUser reads ctx.auth.user without attempting authentication', async ({ assert }) => {
    let checked = false
    const user = { id: 42 }
    const ctx = {
      auth: {
        user,
        check: async () => {
          checked = true
          return true
        },
      },
    }
    assert.strictEqual(await authUser(ctx), user)
    assert.isFalse(checked)
  })

  test('authUser calls check() when user is not loaded', async ({ assert }) => {
    let checked = 0
    const user = { id: 7 }
    const ctx = {
      auth: {
        user: undefined as typeof user | undefined,
        check: async () => {
          checked++
          ctx.auth.user = user
          return true
        },
      },
    }
    assert.strictEqual(await authUser(ctx), user)
    assert.equal(checked, 1)
  })

  test('authUser falls back to getUserOrFail and swallows its error', async ({ assert }) => {
    const user = { id: 9 }
    assert.strictEqual(await authUser({ auth: { getUserOrFail: () => user } }), user)
    assert.isUndefined(
      await authUser({
        auth: {
          getUserOrFail: () => {
            throw new Error('E_UNAUTHORIZED_ACCESS')
          },
        },
      })
    )
  })

  test('authUser tolerates check() throwing and is undefined without ctx.auth', async ({ assert }) => {
    assert.isUndefined(
      await authUser({
        auth: {
          check: async () => {
            throw new Error('no session')
          },
        },
      })
    )
    assert.isUndefined(await authUser({}))
    assert.isUndefined(await authUser(undefined))
  })

  test('authUserId supports id, userId, $primaryKeyValue and getUserId()', ({ assert }) => {
    assert.equal(authUserId({ id: 1 }), '1')
    assert.equal(authUserId({ userId: 'u2' }), 'u2')
    assert.equal(authUserId({ $primaryKeyValue: 3 }), '3')
    assert.equal(authUserId({ getUserId: () => 4 }), '4')
    assert.isUndefined(authUserId({}))
    assert.isUndefined(authUserId(undefined))
  })

  test('authOrgId supports orgId, organizationId, tenantId and org.id', ({ assert }) => {
    assert.equal(authOrgId({ orgId: 10 }), '10')
    assert.equal(authOrgId({ organizationId: 'o11' }), 'o11')
    assert.equal(authOrgId({ tenantId: 12 }), '12')
    assert.equal(authOrgId({ org: { id: 13 } }), '13')
    assert.isUndefined(authOrgId({}))
  })

  test('ownerFor defaults to user:<id>', ({ assert }) => {
    assert.equal(ownerFor({}, { id: 42 }), 'user:42')
    assert.equal(ownerFor({}, { id: 42 }, { userPrefix: 'account' }), 'account:42')
  })

  test('ownerFor prefers the organization when asked, and uses it without a user id', ({ assert }) => {
    assert.equal(ownerFor({}, { id: 42, orgId: 7 }, { preferOrg: true }), 'org:7')
    assert.equal(ownerFor({}, { id: 42, orgId: 7 }, { preferOrg: true, orgPrefix: 'tenant' }), 'tenant:7')
    assert.equal(ownerFor({}, { orgId: 7 }), 'org:7')
    assert.isUndefined(ownerFor({}, {}))
    assert.isUndefined(ownerFor({}, undefined))
  })

  test('InferAuthEvents is exported as a structural type (no @adonisjs/auth import)', ({ assert }) => {
    const knownEvents = Symbol('guard.knownEvents')
    type WebGuard = ((ctx: unknown) => { user?: { id: number }; [knownEvents]: { session_auth: { user: { id: number } } } })
    type Events = InferAuthEvents<{ web: WebGuard }>
    const events: Events = { session_auth: { user: { id: 1 } } }
    assert.equal(events.session_auth.user.id, 1)
  })

  test('authManager resolves auth.manager only when bound; never throws', async ({ assert }) => {
    const manager = { defaultGuard: 'web' }
    const app = {
      container: {
        hasBinding: (key: string) => key === 'auth.manager',
        make: async (key: string) => {
          if (key !== 'auth.manager') throw new Error(`unexpected ${key}`)
          return manager
        },
      },
    }
    assert.strictEqual(await authManager(app), manager)
    assert.isUndefined(await authManager({ container: { hasBinding: () => false } }))
    assert.isUndefined(
      await authManager({
        container: {
          hasBinding: () => true,
          make: async () => {
            throw new Error('auth not booted')
          },
        },
      })
    )
  })

  test('AuthContextLike keeps ctx.auth optional (no auth middleware)', ({ assert }) => {
    const ctx: AuthContextLike = {}
    assert.isUndefined(ctx.auth)
  })
})
