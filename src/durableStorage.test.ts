// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Android TV stores in AsyncStorage alone, and tvOS keeps a value in the user defaults after reading an AsyncStorage copy once

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/durableStorage.ts')) {
      if (specifier === '@react-native-async-storage/async-storage') return { url: 'data:text/javascript,export default {}', shortCircuit: true }
      if (specifier === 'react-native') return { url: 'data:text/javascript,export const Platform={OS:"android"},Settings={}', shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const { durableStorage } = await import('./durableStorage.ts')
hooks.deregister()

function asyncStorage(entries: Record<string, string> = {}) {
  const items = new Map(Object.entries(entries))
  const calls: string[] = []
  const failing = new Set<string>()
  const run = async <T>(name: string, key: string, action: () => T): Promise<T> => {
    calls.push(`${name} ${key}`)
    if (failing.has(name)) throw new Error(`${name} failed`)
    return action()
  }
  return {
    items, calls, failing,
    getItem: (key: string) => run('getItem', key, () => items.get(key) ?? null),
    setItem: (key: string, value: string) => run('setItem', key, () => { items.set(key, value) }),
    removeItem: (key: string) => run('removeItem', key, () => { items.delete(key) }),
  }
}

function userDefaults() {
  const values: Record<string, unknown> = {}
  return { values, get: (key: string) => values[key], set: (changed: object) => { Object.assign(values, changed) } }
}

test('Android TV reads and writes AsyncStorage alone', async () => {
  const purgeable = asyncStorage({ token: 'kept' })
  const store = durableStorage(null, purgeable)
  assert.equal(await store.get('token'), 'kept')
  await store.set('token', 'new')
  assert.equal(await store.get('token'), 'new')
  await store.set('token', null)
  assert.equal(await store.get('token'), null)
  assert.deepEqual(purgeable.calls, ['getItem token', 'setItem token', 'getItem token', 'removeItem token', 'getItem token'])
})

test('tvOS reads a value that still sits in AsyncStorage once and keeps it in the user defaults', async () => {
  const purgeable = asyncStorage({ token: 'existing' })
  const defaults = userDefaults()
  const store = durableStorage(defaults, purgeable)
  assert.equal(await store.get('token'), 'existing')
  assert.equal(defaults.values.token, 'existing')
  assert.equal(purgeable.items.has('token'), false)
  purgeable.calls.length = 0
  assert.equal(await store.get('token'), 'existing')
  assert.equal(await store.get('never-stored'), null)
  assert.equal(await store.get('never-stored'), null)
  assert.deepEqual(purgeable.calls, ['getItem never-stored'])
})

test('a purge of the Caches directory leaves a value written on tvOS in place', async () => {
  const defaults = userDefaults()
  const purgeable = asyncStorage()
  await durableStorage(defaults, purgeable).set('token', 'kept')
  assert.deepEqual(purgeable.calls, [])
  assert.equal(await durableStorage(defaults, asyncStorage()).get('token'), 'kept')
})

test('a sign-out on tvOS holds even while the AsyncStorage copy could not be removed', async () => {
  const purgeable = asyncStorage({ token: 'existing' })
  purgeable.failing.add('removeItem')
  const defaults = userDefaults()
  const store = durableStorage(defaults, purgeable)
  assert.equal(await store.get('token'), 'existing')
  await store.set('token', null)
  assert.equal(purgeable.items.get('token'), 'existing')
  assert.equal(await durableStorage(defaults, purgeable).get('token'), null)
})

test('a failed AsyncStorage read on tvOS is asked again', async () => {
  const purgeable = asyncStorage({ token: 'existing' })
  purgeable.failing.add('getItem')
  const defaults = userDefaults()
  const store = durableStorage(defaults, purgeable)
  await assert.rejects(store.get('token'))
  assert.equal('token' in defaults.values, false)
  purgeable.failing.clear()
  assert.equal(await store.get('token'), 'existing')
})
