// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks that the server lists kept for the offline pages stay with their account and survive a restart

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

const stored = new Map<string, string>()
let scope: string | null = null

Object.assign(globalThis, {
  snapshotTest: {
    storage: {
      getItem: async (key: string) => stored.get(key) ?? null,
      setItem: async (key: string, value: string) => { stored.set(key, value) },
    },
    scope: () => scope,
  },
})
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/offline/')) {
      const modules: Record<string, string> = {
        '../api': 'export const connectionScope=()=>globalThis.snapshotTest.scope()',
        '@react-native-async-storage/async-storage': 'export default globalThis.snapshotTest.storage',
      }
      if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const snapshots = await import('./collectionSnapshots.ts')
hooks.deregister()

function device(initial: unknown = null) {
  let document = initial
  let writes = 0
  const open = () => snapshots.createCollectionSnapshots({
    read: async () => document,
    write: async (next) => {
      document = next
      writes++
    },
  })
  return { open, stored: () => document, writes: () => writes }
}

const libraries = [
  { id: 'films', name: 'Films', library_type: 'movies' },
  { id: 'music', name: 'Music', library_type: 'music' },
]

test('one account never sees the lists of another', async () => {
  const memory = device().open()
  await memory.rememberLibraries('home|anna', libraries)
  await memory.rememberWatchlists('home|anna', [{ id: 'w1', name: 'Later', items: [] }])
  assert.equal(await memory.recallLibraries('home|ben'), undefined)
  assert.equal(await memory.recallLibraries('cabin|anna'), undefined)
  assert.equal(await memory.recallWatchlists('home|ben'), undefined)
  await memory.rememberLibraries('home|ben', [libraries[1]])
  assert.deepEqual(await memory.recallLibraries('home|anna'), libraries, 'another account remembering its own lists leaves these alone')
})

test('the lists are still there after the app restarts', async () => {
  const phone = device()
  const before = phone.open()
  await before.rememberLibraries('home|anna', libraries)
  await before.rememberWatchlists('home|anna', [{ id: 'w1', name: 'Later', items: [{ media_id: 'm1', title: 'Film', media_type: 'movie', poster_url: '/api/assets?path=m1.jpg' }] }])
  const after = phone.open()
  assert.deepEqual(await after.recallLibraries('home|anna'), libraries)
  assert.deepEqual(await after.recallWatchlists('home|anna'), [{ id: 'w1', name: 'Later', items: [{ media_id: 'm1', title: 'Film', media_type: 'movie', poster_url: '/api/assets?path=m1.jpg' }] }])
})

test('only the fields the offline pages read are kept, in the order the account gave them', async () => {
  const phone = device()
  const memory = phone.open()
  const server = [
    { id: 'music', name: 'Music', library_type: 'music', advanced_settings: { scan: true } },
    { id: 'films', name: 'Films', library_type: 'movies', advanced_settings: {} },
  ]
  const listed = { media_id: 'm1', title: 'Film', media_type: 'movie', overview: 'Long text' }
  await memory.rememberLibraries('home|anna', server)
  await memory.rememberWatchlists('home|anna', [{ id: 'w1', name: 'Later', items: [listed] }])
  assert.deepEqual(phone.stored(), {
    version: 1,
    scopes: {
      'home|anna': {
        libraries: [{ id: 'music', name: 'Music', library_type: 'music' }, { id: 'films', name: 'Films', library_type: 'movies' }],
        watchlists: [{ id: 'w1', name: 'Later', items: [{ media_id: 'm1', title: 'Film', media_type: 'movie', poster_url: null }] }],
      },
    },
  })
})

test('an unchanged list is not written again', async () => {
  const phone = device()
  const memory = phone.open()
  await memory.rememberLibraries('home|anna', libraries)
  await memory.rememberLibraries('home|anna', libraries.map((library) => ({ ...library })))
  assert.equal(phone.writes(), 1)
  await memory.rememberLibraries('home|anna', [...libraries].reverse())
  assert.equal(phone.writes(), 2, 'a new order is a change')
})

test('a stored document of another shape reads as empty', async () => {
  assert.equal(await device({ version: 2, scopes: { 'home|anna': { libraries } } }).open().recallLibraries('home|anna'), undefined)
  assert.equal(await device('corrupt').open().recallLibraries('home|anna'), undefined)
  assert.equal(await device({ version: 1, scopes: { 'home|anna': { libraries: 'films' } } }).open().recallLibraries('home|anna'), undefined)
})

test('the stored lists follow the signed-in account', async () => {
  const anna = '["https://home.test","anna"]'
  const ben = '["https://home.test","ben"]'
  scope = anna
  await snapshots.rememberLibraries(anna, libraries)
  scope = ben
  assert.equal(await snapshots.recallLibraries(), undefined)
  await snapshots.rememberWatchlists(ben, [{ id: 'w2', name: 'Kids', items: [] }])
  scope = null
  await snapshots.rememberLibraries(null, [libraries[0]])
  assert.equal(await snapshots.recallLibraries(), undefined, 'nothing is kept or answered while signed out')
  scope = anna
  assert.deepEqual(await snapshots.recallLibraries(), libraries)
  assert.equal(await snapshots.recallWatchlists(), undefined)
  assert.deepEqual(Object.keys(JSON.parse(stored.get('matinee.collectionSnapshots')!).scopes), [anna, ben])
})

test('lists that arrive after a profile switch are kept for the account that asked for them', async () => {
  const anna = '["https://home.test","anna"]'
  const ben = '["https://home.test","ben"]'
  scope = anna
  const asked = scope
  scope = ben
  await snapshots.rememberWatchlists(asked, [{ id: 'private', name: 'Private', items: [] }])
  assert.deepEqual(await snapshots.recallWatchlists(), [{ id: 'w2', name: 'Kids', items: [] }], 'the account switched to keeps its own lists')
  assert.deepEqual(await snapshots.recallWatchlists(anna), [{ id: 'private', name: 'Private', items: [] }])
})
