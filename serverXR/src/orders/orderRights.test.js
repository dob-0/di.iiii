// @vitest-environment node

import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { getCommunalSpaceId, setCommunalSpaceId } = require('../authAccess.js')
const { createOrderRights } = require('./orderRights.js')

const accounts = {
  ann: { id: 'ann', role: 'editor', spaces: ['shop'] },
  ben: { id: 'ben', role: 'editor', spaces: ['other'] },
  removed: { id: 'removed', role: 'editor', spaces: [] },
  viewer: { id: 'viewer', role: 'viewer', spaces: ['shop'] },
  owner: { id: 'owner', role: 'editor', spaces: [] },
  everywhere: { id: 'everywhere', role: 'editor', spaces: [], isUnrestricted: true },
  boss: { id: 'boss', role: 'admin', spaces: [] },
  demoted: { id: 'demoted', role: 'editor', spaces: [] }
}
const rightsOf = createOrderRights({
  findUserById: (id) => accounts[id] || null,
  isServerAdmin: (subject) => ['admin-token', 'local-owner'].includes(subject)
})
const shop = { id: 'shop', kind: 'normal', isPublic: true, ownerUserId: 'owner', trustedUserIds: ['ben'] }
const session = (subject, change = {}) => ({ authenticated: true, type: 'session', role: 'editor', subject, spaces: ['shop'], isUnrestricted: false, ...change })
const answer = (state, space = shop) => {
  const { read, manage } = rightsOf(state, space)
  return [read && 'read', manage && 'manage'].filter(Boolean).join(' ')
}

describe('what a caller may do with the orders of a space', () => {
  // The shared open space lets every signed-in person edit it. Its orders, if it
  // ever had some, are still only for the people named in an account's row.
  const before = getCommunalSpaceId()
  beforeAll(() => setCommunalSpaceId('shop'))
  afterAll(() => setCommunalSpaceId(before))

  it.each([
    ['nobody', { authenticated: false, type: 'session', role: null }, ''],
    ['a guest, also one whose cookie names the space', session('guest:1'), ''],
    ['a guest that says admin', session('guest:1', { role: 'admin', isUnrestricted: true }), ''],
    ['an account that can edit the space', session('ann'), 'read'],
    ['an account that can edit another space, though the cookie still names this one', session('ben'), ''],
    ['an editor who was removed a moment ago', session('removed'), ''],
    ['a viewer of the space', session('viewer', { role: 'viewer' }), ''],
    ['somebody made a viewer a moment ago', session('viewer'), ''],
    ['the owner, also with the space missing from the account', session('owner', { spaces: [] }), 'read manage'],
    ['an account that can edit every space', session('everywhere', { isUnrestricted: true }), 'read'],
    ['an admin', session('boss', { role: 'admin', isUnrestricted: true }), 'read manage'],
    ['an admin who was made an editor a moment ago', session('demoted', { role: 'admin', isUnrestricted: true }), ''],
    ['the cookie of a deleted admin account', session('gone', { role: 'admin', isUnrestricted: true }), ''],
    ['a session made from the admin token', session('admin-token', { role: 'admin' }), 'read manage'],
    ['the owner at the machine', session('local-owner', { role: 'admin' }), 'read manage'],
    ['the admin token', { authenticated: true, type: 'token', role: 'admin', subject: 'admin-token' }, 'read manage'],
    ['an editor token for this space', { authenticated: true, type: 'token', role: 'editor', subject: 'ann', spaces: ['shop'] }, ''],
    ['a sync key of this space', { authenticated: true, type: 'sync-key', role: 'editor', subject: 'sync-key:1', spaces: ['shop'], manageSpaces: ['shop'] }, ''],
    ['di.bo for an editor', session('ann', { actor: 'di.bo' }), ''],
    ['di.bo for an admin', session('boss', { actor: 'di.bo', role: 'admin', isUnrestricted: true }), ''],
    ['the terminal of an editor', session('ann', { actor: 'di.cli' }), 'read'],
    ['the terminal of an admin, who is an editor there and has no space', session('boss', { actor: 'di.cli' }), ''],
    ['a server without sign-in', { authenticated: true, type: 'disabled', role: 'admin', subject: 'auth-disabled' }, '']
  ])('%s: %s', (_who, state, expected) => {
    expect(answer(state)).toBe(expected)
  })

  it('gives nothing for a space that is not there', () => {
    expect(answer(session('boss', { role: 'admin' }), null)).toBe('')
    expect(answer(undefined)).toBe('')
  })
})
