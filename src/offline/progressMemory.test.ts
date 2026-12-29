// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks that the last position of a download stays on the device per account and survives a restart

import assert from 'node:assert/strict'
import test from 'node:test'
import { createProgressMemory, type ProgressMemoryDocument } from './progressMemory.ts'

function device(initial: unknown = null) {
  let stored = initial
  const open = () => createProgressMemory({ read: async () => stored, write: async (document: ProgressMemoryDocument) => { stored = document } })
  return { open, stored: () => stored }
}

test('the newer state of a file replaces the one before it', async () => {
  const memory = device().open()
  await memory.remember('home|anna', { film: { current_time_seconds: 120, watched: false, at: 1000 } })
  await memory.remember('home|anna', { film: { current_time_seconds: 640, watched: false, at: 2000 } })
  assert.deepEqual(await memory.recall('home|anna', 'film'), { current_time_seconds: 640, watched: false, at: 2000 })
})

test('the position is still there after the app restarts', async () => {
  const phone = device()
  await phone.open().remember('home|anna', { film: { current_time_seconds: 640, watched: false, at: 1000 } })
  assert.deepEqual(await phone.open().recall('home|anna', 'film'), { current_time_seconds: 640, watched: false, at: 1000 })
})

test('one account never resumes at the position of another', async () => {
  const memory = device().open()
  await memory.remember('home|anna', { film: { current_time_seconds: 640, watched: false, at: 1000 } })
  assert.equal(await memory.recall('home|ben', 'film'), undefined)
  assert.equal(await memory.recall('cabin|anna', 'film'), undefined)
})

test('a removed download takes its position with it and leaves the others', async () => {
  const phone = device()
  const memory = phone.open()
  await memory.remember('home|anna', { film: { current_time_seconds: 640, watched: false, at: 1000 }, episode: { current_time_seconds: 30, watched: false, at: 1000 } })
  await memory.forget('home|anna', ['film', 'never-played'])
  assert.equal(await memory.recall('home|anna', 'film'), undefined)
  assert.deepEqual(await memory.recall('home|anna', 'episode'), { current_time_seconds: 30, watched: false, at: 1000 })
  await memory.forget('home|anna', ['episode'])
  assert.deepEqual(phone.stored(), { version: 1, scopes: {} })
})

test('a position follows its file to a new id, and a newer one there stays', async () => {
  const phone = device()
  const memory = phone.open()
  await memory.remember('home|anna', {
    old: { current_time_seconds: 640, watched: false, at: 2000 },
    stale: { current_time_seconds: 10, watched: false, at: 1000 },
    played: { current_time_seconds: 900, watched: false, at: 3000 },
  })
  await memory.rename('home|anna', { old: 'new', stale: 'played', unknown: 'nothing' })
  assert.deepEqual(phone.stored(), { version: 1, scopes: { 'home|anna': {
    new: { current_time_seconds: 640, watched: false, at: 2000 },
    played: { current_time_seconds: 900, watched: false, at: 3000 },
  } } })
  const written = phone.stored()
  await memory.rename('home|ben', { old: 'new' })
  await memory.rename('home|anna', { old: 'other' })
  assert.equal(phone.stored(), written)
})

test('a stored document of another shape reads as empty', async () => {
  assert.equal(await device({ version: 2, scopes: { 'home|anna': { film: { current_time_seconds: 640, watched: false, at: 1000 } } } }).open().recall('home|anna', 'film'), undefined)
  assert.equal(await device('corrupt').open().recall('home|anna', 'film'), undefined)
})

test('an older state from the server never replaces what the device played after it', async () => {
  const phone = device()
  const memory = phone.open()
  await memory.remember('home|anna', { film: { current_time_seconds: 2400, watched: false, at: 5000 } })
  const written = phone.stored()
  await memory.remember('home|anna', { film: { current_time_seconds: 1200, watched: false, at: 3000 } })
  assert.deepEqual(await memory.recall('home|anna', 'film'), { current_time_seconds: 2400, watched: false, at: 5000 })
  assert.equal(phone.stored(), written)
})

test('a later position from another device replaces the one this device held', async () => {
  const memory = device().open()
  await memory.remember('home|anna', { film: { current_time_seconds: 1200, watched: false, at: 3000 } })
  await memory.remember('home|anna', { film: { current_time_seconds: 5400, watched: true, at: 9000 }, episode: { current_time_seconds: 60, watched: false, at: 0 } })
  assert.deepEqual(await memory.recall('home|anna', 'film'), { current_time_seconds: 5400, watched: true, at: 9000 })
  assert.deepEqual(await memory.recall('home|anna', 'episode'), { current_time_seconds: 60, watched: false, at: 0 })
})
