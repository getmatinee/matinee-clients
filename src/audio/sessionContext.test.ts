// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The native session carries the account in the spelling download owners use together with its kids policy, and sign-out leaves nothing playing under it

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { progressScope } from '../progressQueueCore.ts'

const calls: [string, ...unknown[]][] = []
let keychain: string | null = null
let active: { baseUrl: string; userId: string; deviceToken: string; username: string } | null = null
let openStoredKids!: (raw: string) => void
const storedKids = new Promise<string>((resolve) => { openStoredKids = resolve })
Object.assign(globalThis, {
  sessionTest: {
    player: {
      addListener: () => ({ remove() {} }),
      getState: async () => ({ state: {}, queue: { tracks: [] } }),
      setSessionContext: async (context: { token: string }) => {
        calls.push(['setSessionContext', context])
        keychain = context.token
      },
      clearSessionContext: async () => {
        calls.push(['clearSessionContext'])
        keychain = null
      },
      readSecureToken: async () => keychain,
      stop: async () => { calls.push(['stop']) },
      pause: async () => {},
    },
    api: {
      connectionScope: (conn = active) => (conn ? progressScope(conn.baseUrl, conn.userId) : null),
      currentConnection: () => active,
      ensureDeviceId: async () => 'install-1',
    },
    storage: { getItem: async (key: string) => (key === 'matinee.kidsPolicy' ? storedKids : null), setItem: async () => {} },
  },
})
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (/\/src\/(audio|offline)\//.test(context.parentURL ?? '')) {
      const modules: Record<string, string> = {
        '../../modules/media-player': 'export default globalThis.sessionTest.player',
        '../api': 'const a=globalThis.sessionTest.api;export const connectionScope=(...x)=>a.connectionScope(...x),currentConnection=()=>a.currentConnection(),ensureDeviceId=()=>a.ensureDeviceId(),getFavoriteTrackIds=async()=>[],addFavoriteTrack=async()=>({}),removeFavoriteTrack=async()=>({})',
        '@react-native-async-storage/async-storage': 'export default globalThis.sessionTest.storage',
      }
      if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const session = await import('./sessionContext.ts')
const { setAudioPreferences } = await import('./preferences.ts')
const kids = await import('../offline/kidsPolicy.ts')
hooks.deregister()

const connection = { baseUrl: 'https://Media.Example:443/', userId: 'viewer', deviceToken: 'mtk_device', username: 'viewer' }
const child = { ...connection, userId: 'child', deviceToken: 'mtk_child', username: 'child' }
const sends = () => calls.filter(([name]) => name === 'setSessionContext').map(([, context]) => context as NonNullable<ReturnType<typeof session.sessionContextFor>>)
const settle = () => new Promise((resolve) => setImmediate(resolve))

test('the native session names the server the way catalog owners do, or the downloader drops every job', () => {
  const context = session.sessionContextFor(connection, 'install-1', { volumeLeveling: false, streamQuality: 'medium', downloadQuality: 'original', repeatMode: 'all', audiobookRate: 1 })
  assert.deepEqual(context, { baseUrl: 'https://media.example', userId: 'viewer', token: 'mtk_device', deviceId: 'install-1', quality: 'medium', volumeLeveling: false, kids: null })
  assert.equal(JSON.stringify([context!.baseUrl, context!.userId]), progressScope(connection.baseUrl, connection.userId))
  assert.equal(session.sessionContextFor({ ...connection, deviceToken: 'eyJ.session' }, 'install-1', { volumeLeveling: true, streamQuality: 'original', downloadQuality: 'original', repeatMode: 'all', audiobookRate: 1 }), null,
    'only a device token is handed to the native layer, which keeps it across restarts')
})

test('the first session after a cold start already carries the kids policy stored for the account', async () => {
  active = child
  calls.length = 0
  const sync = session.syncSessionContext()
  await settle()
  assert.equal(sends().length, 0, 'nothing goes over before the stored policies are read')
  openStoredKids(JSON.stringify({ [progressScope(child.baseUrl, child.userId)!]: { profileEnabled: true, active: true, maxAge: 9, libraryIds: ['kids-lib'] } }))
  await sync
  await settle()
  assert.deepEqual(sends().map((context) => context.kids), [{ active: true, maxAge: 9, libraryIds: ['kids-lib'], pending: false }])
})

test('a sync sends a changed context once and a changed audio setting again', async () => {
  active = connection
  calls.length = 0
  await session.syncSessionContext()
  await session.syncSessionContext()
  assert.equal(calls.filter(([name]) => name === 'setSessionContext').length, 1)
  setAudioPreferences({ streamQuality: 'low' })
  await session.syncSessionContext()
  assert.equal(calls.filter(([name]) => name === 'setSessionContext').length, 2)
  assert.equal((calls.at(-1)![1] as { quality: string }).quality, 'low')
})

test('the Keychain store gives back the token it was handed, and sign-out stops playback before it forgets the session', async () => {
  calls.length = 0
  keychain = null
  await session.keychainTokenStore.write(connection)
  assert.equal(await session.keychainTokenStore.read(), 'mtk_device')
  await session.keychainTokenStore.clear()
  assert.deepEqual(calls.slice(-2).map(([name]) => name), ['stop', 'clearSessionContext'])
  assert.equal(await session.keychainTokenStore.read(), null)
  calls.length = 0
  await session.syncSessionContext()
  assert.equal(calls.filter(([name]) => name === 'setSessionContext').length, 1, 'a sign-in after the sign-out hands the session over again')
})

test('a kids policy change reaches the native session on its own, and a change it does not carry sends nothing', async () => {
  const scope = progressScope(connection.baseUrl, connection.userId)!
  active = connection
  await session.syncSessionContext()
  assert.equal(sends().at(-1)!.kids, null, 'an account without a stored policy hands over null, which hides nothing')
  calls.length = 0
  kids.rememberKidsPolicy(scope, { pending: true })
  await settle()
  kids.rememberKidsPolicy(scope, { profileEnabled: true, active: true, maxAge: 12, libraryIds: ['kids-lib'], pending: false })
  await settle()
  assert.deepEqual(sends().map((context) => context.kids), [
    { active: false, maxAge: null, libraryIds: [], pending: true },
    { active: true, maxAge: 12, libraryIds: ['kids-lib'], pending: false },
  ])
  kids.rememberKidsPolicy(scope, { profileEnabled: false })
  kids.rememberKidsPolicy(progressScope('https://other.example', 'someone')!, { active: true })
  await settle()
  assert.equal(sends().length, 2, 'a policy the native side already holds is not sent again')
})
