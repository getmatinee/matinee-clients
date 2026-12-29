// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for favourite hearts

import assert from 'node:assert/strict'
import test from 'node:test'

import { createMembershipStore } from './membershipStore.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const settle = () => new Promise((done) => setImmediate(done))

test('the ids load once, however many hearts subscribe', async () => {
  let calls = 0
  const store = createMembershipStore(async () => {
    calls++
    return ['a']
  })
  store.subscribe(() => {})
  store.subscribe(() => {})
  await settle()
  assert.equal(calls, 1)
  assert.equal(store.has('a'), true)
})

test('a toggle shows at once and every subscriber hears it', async () => {
  const store = createMembershipStore(async () => [])
  let heard = 0
  store.subscribe(() => heard++)
  await settle()
  const before = store.snapshot()
  const result = await store.toggle('a', async () => {})
  assert.equal(result, true)
  assert.equal(store.has('a'), true)
  assert.notEqual(store.snapshot(), before)
  assert.ok(heard >= 2)
})

test('a refused toggle rolls the heart back and reports the failure', async () => {
  const store = createMembershipStore(async () => ['a'])
  store.subscribe(() => {})
  await settle()
  await assert.rejects(store.toggle('a', async () => {
    assert.equal(store.has('a'), false)
    throw new Error('refused')
  }))
  assert.equal(store.has('a'), true)
})

test('a refused toggle on hearts that never loaded leaves them unloaded, so they still ask the server', async () => {
  let reachable = false
  let calls = 0
  const store = createMembershipStore(async () => {
    calls++
    if (!reachable) throw new Error('offline')
    return ['a', 'b']
  })
  store.subscribe(() => {})
  await settle()
  await assert.rejects(store.toggle('c', async () => { throw new Error('offline') }))
  assert.equal(store.snapshot(), null)
  reachable = true
  store.ensure()
  await settle()
  assert.equal(store.has('a'), true)
  assert.equal(store.has('c'), false)
  assert.ok(calls >= 2)
})

test('a load from before a reset does not land in the next account', async () => {
  const first = deferred<string[]>()
  const second = deferred<string[]>()
  const loads = [first.promise, second.promise]
  const store = createMembershipStore(() => loads.shift()!)
  store.subscribe(() => {})
  store.reset()
  first.resolve(['old'])
  await settle()
  assert.equal(store.has('old'), false)
  second.resolve(['new'])
  await settle()
  assert.equal(store.has('new'), true)
  assert.equal(store.has('old'), false)
})
