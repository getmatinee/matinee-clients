// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The phone build takes over the Capacitor app's device token, installation id, kids mode lock and queued progress once, and nothing it should refuse

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { progressScope } from '../progressQueueCore.ts'

interface Legacy { baseUrl: string; userId: string; token: string; deviceId: string }
type Conn = { baseUrl: string; userId: string; deviceToken: string; username: string }

let legacy: Legacy | null = null
const documents = new Map<string, string>()
const durable = new Map<string, string>()
const storage = new Map<string, string>()
const log: unknown[][] = []
let account: () => Promise<unknown> = async () => ({})
let active: Conn | null = null
const sent: { connection: Conn; entries: { media_file_id: string }[] }[] = []
const sentIds = () => sent.map((batch) => batch.entries.map((e) => e.media_file_id))

Object.assign(globalThis, {
  migrateTest: {
    player: { legacySession: async () => legacy },
    downloads: {
      readDocument: async (path: string) => documents.get(path) ?? null,
      deleteDocument: async (path: string) => { documents.delete(path) },
    },
    durable: {
      get: async (key: string) => durable.get(key) ?? null,
      set: async (key: string, value: string | null) => { if (value === null) durable.delete(key); else durable.set(key, value) },
    },
    storage: {
      getItem: async (key: string) => storage.get(key) ?? null,
      setItem: async (key: string, value: string) => { storage.set(key, value) },
      removeItem: async (key: string) => { storage.delete(key) },
    },
    api: {
      adoptDeviceId: async (id: string) => { log.push(['adoptDeviceId', id]) },
      saveDeviceConnection: async (baseUrl: string, device: { token: string; user: { id: string; username: string } }) => {
        log.push(['save', baseUrl, device])
        return { baseUrl, userId: device.user.id, deviceToken: device.token, username: device.user.username }
      },
      currentConnection: () => active,
      request: async (path: string, options: { body?: string } = {}, connection: Conn) => {
        if (path === '/me/account') {
          log.push(['account', connection])
          return account()
        }
        sent.push({ connection, entries: JSON.parse(options.body!).entries })
        return {}
      },
    },
  },
})
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? ''
    const api = 'const a=globalThis.migrateTest.api;export const adoptDeviceId=(...x)=>a.adoptDeviceId(...x),saveDeviceConnection=(...x)=>a.saveDeviceConnection(...x),currentConnection=()=>a.currentConnection(),request=(...x)=>a.request(...x)'
    const modules: Record<string, string> = parent.endsWith('/migrateLegacy.ts')
      ? {
          '../../modules/media-player': 'export default globalThis.migrateTest.player',
          '../../modules/downloads': 'export default globalThis.migrateTest.downloads',
          '../durableStorage': 'export default globalThis.migrateTest.durable',
          '../api': api,
        }
      : parent.endsWith('/progressQueue.ts')
        ? { '@react-native-async-storage/async-storage': 'export default globalThis.migrateTest.storage', './api': api }
        : parent.endsWith('/kidsPolicy.ts')
          ? { '@react-native-async-storage/async-storage': 'export default globalThis.migrateTest.storage' }
          : {}
    if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`, shortCircuit: true }
    return next(specifier, context)
  },
})
const { importLegacyProgress, migrateLegacy } = await import('./migrateLegacy.ts')
const { flushProgressQueue } = await import('../progressQueue.ts')
const kids = await import('../offline/kidsPolicy.ts')
hooks.deregister()

const PROGRESS = 'matinee/progress.json'
const valid: Legacy = { baseUrl: 'https://media.example', userId: 'viewer-id', token: 'mtk_legacy', deviceId: 'capacitor-install' }

function reset(session: Legacy | null) {
  legacy = session
  durable.clear()
  documents.clear()
  log.length = 0
  account = async () => ({ id: 'viewer-id', username: 'viewer' })
}

const entry = (id: string, minutesAgo: number) => ({
  media_file_id: id, current_time_seconds: 60, watched: false, client_timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
})

test('a device that never ran the Capacitor app has nothing to take over', async () => {
  reset(null)
  assert.equal(await migrateLegacy(), null)
  assert.deepEqual(log, [])
})

test('a session token that is not a device token is refused, while the installation id that holds kids mode moves over', async () => {
  reset({ ...valid, token: 'eyJhbGciOiJIUzI1NiJ9.session.token' })
  assert.equal(await migrateLegacy(), null)
  assert.deepEqual(log, [['adoptDeviceId', 'capacitor-install']], 'the account is not touched for a refused token')
  reset({ ...valid, token: '', baseUrl: '' })
  assert.equal(await migrateLegacy(), null)
  assert.deepEqual(log, [['adoptDeviceId', 'capacitor-install']])
})

test('a valid session becomes the connection under the same installation id', async () => {
  reset(valid)
  const connection = await migrateLegacy()
  assert.deepEqual(connection, { baseUrl: 'https://media.example', userId: 'viewer-id', deviceToken: 'mtk_legacy', username: 'viewer' })
  assert.deepEqual(log.map(([name]) => name), ['adoptDeviceId', 'account', 'save'], 'the account lookup already goes out as the old device')
  assert.deepEqual(log[0], ['adoptDeviceId', 'capacitor-install'])
  assert.equal((log[1][1] as Conn).deviceToken, 'mtk_legacy')
  assert.equal(await migrateLegacy(), null, 'it runs once, so a later sign-out does not bring the old session back')
})

test('an unreachable server keeps the session so downloads play offline, a refused token ends it', async () => {
  reset(valid)
  account = async () => { throw new TypeError('Network request failed') }
  assert.equal((await migrateLegacy())?.username, '', 'the username follows with the first account answer')
  reset(valid)
  account = async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }) }
  assert.equal(await migrateLegacy(), null)
  reset(valid)
  account = async () => ({ id: 'someone-else', username: 'other' })
  assert.equal(await migrateLegacy(), null, 'a token that belongs to another account is not taken over')
})

test('queued progress moves over under its own account, and progress of another account stays unclaimed', async () => {
  reset(valid)
  const own = progressScope(valid.baseUrl, valid.userId)!
  const other = progressScope(valid.baseUrl, 'other-id')!
  documents.set(PROGRESS, JSON.stringify({ version: 1, scopes: { [own]: { film: entry('film', 5) }, [other]: { song: entry('song', 3) } } }))
  const connection = (await migrateLegacy()) as Conn
  await importLegacyProgress()
  assert.equal(documents.has(PROGRESS), false, 'the file is deleted once its entries are in the queue')
  active = connection
  assert.equal(await flushProgressQueue(), true)
  assert.deepEqual(sentIds(), [['film']])
  assert.equal(sent[0].connection, connection)
  sent.length = 0
  assert.equal(await flushProgressQueue(), true)
  assert.deepEqual(sent, [], 'the other account does not leak into this one')
  active = { ...connection, userId: 'other-id', deviceToken: 'mtk_other' }
  assert.equal(await flushProgressQueue(), true)
  assert.deepEqual(sentIds(), [['song']], 'it reaches the server once its own account signs in')
})

test('queued progress is imported on a later start when the first one stopped after the session was saved, and never twice', async () => {
  reset(valid)
  storage.clear()
  const own = progressScope(valid.baseUrl, valid.userId)!
  documents.set(PROGRESS, JSON.stringify({ version: 1, scopes: { [own]: { film: entry('film', 5) } } }))
  const connection = (await migrateLegacy()) as Conn
  assert.equal(documents.has(PROGRESS), true, 'the session is in, the import has not run yet')
  await importLegacyProgress()
  assert.equal(documents.has(PROGRESS), false)
  active = connection
  sent.length = 0
  assert.equal(await flushProgressQueue(), true)
  assert.deepEqual(sentIds(), [['film']])
  documents.set(PROGRESS, JSON.stringify({ version: 1, scopes: { [own]: { film: entry('film', 5) } } }))
  await importLegacyProgress()
  assert.equal(documents.has(PROGRESS), false, 'a file left behind by a failed delete is removed')
  sent.length = 0
  assert.equal(await flushProgressQueue(), true)
  assert.deepEqual(sent, [], 'and its reports are not sent a second time')
})

test('a phone upgraded offline hides every download until the account says whether kids mode is on, across a restart', async () => {
  const kid = { ...valid, userId: 'kid-id' }
  reset(kid)
  account = async () => { throw new TypeError('Network request failed') }
  const scope = progressScope(kid.baseUrl, kid.userId)!
  assert.ok(await migrateLegacy())
  const film = { mediaType: 'movie', libraryId: 'any', certificationAge: 0 }
  assert.equal(kids.kidsAllowsMedia(kids.getKidsPolicy(scope), film), false)
  assert.equal(kids.kidsAllowsMedia(kids.getKidsPolicy(scope), { mediaType: 'music', libraryId: 'any' }), false)
  assert.deepEqual(JSON.parse(storage.get('matinee.kidsPolicy')!)[scope], { profileEnabled: false, active: false, maxAge: null, libraryIds: [], pending: true }, 'the marker is on disk before the session')
  kids.rememberAccountKids(scope, { kids_profile_enabled: true, kids_mode_active: false })
  assert.equal(kids.kidsAllowsMedia(kids.getKidsPolicy(scope), film), true, 'the first account answer replaces the marker')

  const grown = { ...valid, userId: 'grown-id' }
  reset(grown)
  account = async () => ({ id: 'grown-id', username: 'grown', kids_profile_enabled: true, kids_mode_active: true, kids_max_age: 6, kids_library_ids: ['kids-lib'] })
  assert.ok(await migrateLegacy())
  const policy = kids.getKidsPolicy(progressScope(grown.baseUrl, grown.userId))
  assert.deepEqual(policy, { profileEnabled: true, active: true, maxAge: 6, libraryIds: ['kids-lib'] }, 'an online upgrade stores the real policy at once')
})
