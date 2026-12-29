// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for profiles on a shared TV

import assert from 'node:assert/strict'
import test from 'node:test'

const mock = (name, exports) => test.mock.module(new URL(name, import.meta.url).href, { exports })
const store = new Map()
mock('../src/durableStorage.ts', { default: {
  get: async (key) => store.get(key) ?? null,
  set: async (key, value) => { if (value === null) store.delete(key); else store.set(key, value) },
} })

const log = []
let active = null
let unlockAnswer = () => ({ status: 200, body: { status: 'unlocked', kids_mode_active: false } })
const accounts = {
  mtk_admin: { id: 'admin', username: 'admin', display_name: 'Ada Admin', profile_pin_set: false, kids_mode_active: false },
  mtk_viewer: { id: 'viewer', username: 'viewer', display_name: 'Vera Viewer', profile_pin_set: true, kids_mode_active: false },
  mtk_kid: { id: 'kid', username: 'kid', display_name: 'Kim', profile_pin_set: false, kids_mode_active: true },
}
mock('../src/api.ts', {
  connectionScope: (connection) => (connection ? `${connection.baseUrl}|${connection.userId}` : null),
  currentConnection: () => active,
  activateConnection: async (next) => { log.push(['activate', next.userId]); active = next },
  clearConnection: async () => { log.push(['clear', active?.userId]); active = null },
  getAccount: async () => accounts[active.deviceToken],
  getProfileAccount: async (target) => accounts[target.deviceToken],
  requestProfileUnlock: async (target, pin, from) => { log.push(['unlock', target.userId, pin, from]); return unlockAnswer(target, pin) },
  revokeProfile: async (target) => { log.push(['revoke', target.deviceToken]) },
})
mock('../src/i18n.ts', { t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key) })

const { createProfileFlow } = await import('../src/hooks/useProfileFlow.ts')
const { rememberProfile, loadProfiles } = await import('../src/profiles.ts')

const SERVER = 'http://10.0.2.2:18096'
const connection = (user, token = `mtk_${user}`) => ({ baseUrl: SERVER, userId: user, username: user, deviceToken: token })

function setup() {
  store.clear()
  log.length = 0
  active = null
  unlockAnswer = () => ({ status: 200, body: { status: 'unlocked', kids_mode_active: false } })
  const shown = []
  let list = null
  const flow = createProfileFlow({
    enter: async (conn) => { log.push(['enter', conn.userId]); return accounts[conn.deviceToken] },
    settleMusic: async () => { log.push(['music stopped']) },
    show: (place) => shown.push(place),
    setList: (next) => { list = next },
  })
  return { flow, shown, list: () => list }
}

async function saved(...users) {
  for (const user of users) await rememberProfile(connection(user), accounts[`mtk_${user}`], false)
  return (await loadProfiles()).profiles
}

test('a TV with one saved account opens straight into it, without a picker or an unlock call', async () => {
  const { flow, shown, list } = setup()
  active = connection('admin')
  await flow.boot(active)
  assert.deepEqual(shown, [{ name: 'home' }])
  assert.ok(!log.some(([kind]) => kind === 'unlock'))
  assert.deepEqual(list().profiles.map((profile) => profile.displayName), ['Ada Admin'], 'the lone account is remembered for a later second one')
})

test('two saved accounts start on the picker, and the active one opens without asking the server', async () => {
  const { flow, shown } = setup()
  await saved('admin', 'viewer')
  active = connection('admin')
  await flow.boot(active)
  assert.deepEqual(shown, [{ name: 'profiles' }])
  const [admin] = (await loadProfiles()).profiles
  await flow.choose(admin, '')
  assert.deepEqual(shown.at(-1), { name: 'home' })
  assert.ok(!log.some(([kind]) => kind === 'unlock'))
})

test('a switch asks the server with the token being left, ends the music under the old account first and only then activates the new one', async () => {
  const { flow, shown } = setup()
  active = connection('admin')
  await flow.boot(active)
  const [, viewer] = await saved('admin', 'viewer')
  log.length = 0
  const outcome = await flow.choose(viewer, '')
  assert.equal(outcome.kind, 'unlocked')
  assert.deepEqual(log.slice(0, 4), [['unlock', 'viewer', '', 'mtk_admin'], ['music stopped'], ['activate', 'viewer'], ['enter', 'viewer']])
  assert.deepEqual(shown.at(-1), { name: 'home' })
  assert.equal((await loadProfiles()).active, `${SERVER}|viewer`)
  log.length = 0
  const [admin] = (await loadProfiles()).profiles.filter((profile) => profile.userId === 'admin')
  await flow.choose(admin, '')
  assert.deepEqual(log[0], ['unlock', 'admin', '', 'mtk_viewer'], 'the next switch leaves the profile the last one entered')
})

test('a PIN, a lockout or a locked account keeps the active profile, and a refused token drops only the profile it belongs to', async () => {
  const { flow, shown } = setup()
  active = connection('admin')
  await flow.boot(active)
  const [, viewer, kid] = await saved('admin', 'viewer', 'kid')
  const answers = {
    pin: { status: 401, body: { code: 'errors.profilePinRequired', accepts: ['profile_pin'] } },
    tooMany: { status: 429, body: { code: 'errors.tooManyAttempts' } },
    locked: { status: 403, body: { error: 'Account is locked' } },
  }
  for (const [kind, answer] of Object.entries(answers)) {
    unlockAnswer = () => answer
    assert.equal((await flow.choose(viewer, '')).kind, kind)
    assert.equal(active.userId, 'admin')
  }
  assert.equal(shown.at(-1).name, 'home')
  unlockAnswer = () => ({ status: 401, body: { error: 'Invalid token' } })
  assert.equal((await flow.choose(kid, '')).kind, 'revoked')
  assert.deepEqual((await loadProfiles()).profiles.map((profile) => profile.userId), ['admin', 'viewer'])
  assert.ok(!log.some(([kind]) => kind === 'activate'))
})

test('removing a profile needs the same yes as a switch, signs only that profile out on the server and keeps the active one', async () => {
  const { flow } = setup()
  active = connection('admin')
  await flow.boot(active)
  const [, viewer] = await saved('admin', 'viewer')
  unlockAnswer = (_target, pin) => (pin === '2222'
    ? { status: 200, body: { status: 'unlocked', kids_mode_active: false } }
    : { status: 401, body: { code: pin ? 'errors.profileWrongPin' : 'errors.profilePinRequired', accepts: ['profile_pin'] } })
  assert.deepEqual(await flow.remove(viewer, ''), { kind: 'pin', wrong: false, kidsExitOnly: false })
  assert.equal((await flow.remove(viewer, '1234')).kind, 'pin')
  assert.ok(!log.some(([kind]) => kind === 'revoke'))
  assert.equal((await flow.remove(viewer, '2222')).kind, 'unlocked')
  assert.deepEqual(log.filter(([kind]) => kind === 'revoke'), [['revoke', 'mtk_viewer']])
  assert.deepEqual((await loadProfiles()).profiles.map((profile) => profile.userId), ['admin'])
  assert.equal(active.userId, 'admin')
})

test('signing out ends the active profile only, opens the picker while others remain and the sign-in page after the last', async () => {
  const { flow, shown } = setup()
  active = connection('admin')
  await flow.boot(active)
  await saved('admin', 'kid')
  await flow.signOut()
  assert.deepEqual(log.filter(([kind]) => kind === 'music stopped' || kind === 'clear'), [['music stopped'], ['clear', 'admin']])
  assert.deepEqual(shown.at(-1), { name: 'profiles', notice: undefined })
  assert.deepEqual((await loadProfiles()).profiles.map((profile) => profile.userId), ['kid'])
  const [kid] = (await loadProfiles()).profiles
  log.length = 0
  await flow.choose(kid, '')
  assert.deepEqual(log[0], ['unlock', 'kid', '', null], 'after a sign-out every Kids mode account of the TV counts as left')
  await flow.signOut()
  assert.deepEqual(shown.at(-1), { name: 'connect', notice: undefined })
})

test('a refused token on the active profile drops it and names it on the picker', async () => {
  const { flow, shown } = setup()
  active = connection('viewer')
  await flow.boot(active)
  await saved('admin')
  active = null
  await flow.revoked()
  assert.deepEqual(shown.at(-1), { name: 'profiles', notice: 'phone.shellProfileEnded {"name":"Vera Viewer"}' })
  assert.deepEqual((await loadProfiles()).profiles.map((profile) => profile.userId), ['admin'])
})

test('adding an account already saved replaces its token and signs the old token out', async () => {
  const { flow } = setup()
  active = connection('admin')
  await flow.boot(active)
  await saved('viewer')
  const added = await flow.added(connection('viewer', 'mtk_viewer2'))
  assert.equal(added.displayName, 'Vera Viewer')
  assert.deepEqual(log.filter(([kind]) => kind === 'revoke'), [['revoke', 'mtk_viewer']])
  assert.equal(active.userId, 'admin', 'adding never switches by itself')
})

test('removing the last saved profile while none is signed in goes to the sign-in page', async () => {
  const { flow, shown } = setup()
  const [admin] = await saved('admin')
  await flow.boot(null)
  assert.deepEqual(shown, [{ name: 'profiles' }])
  assert.equal((await flow.remove(admin, '')).kind, 'unlocked')
  assert.deepEqual(shown.at(-1), { name: 'connect' })
})
