// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks that waiting progress sits in the storage tvOS keeps, and the adapter across connection changes with delayed storage and HTTP

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

const storage = new Map<string, string>([['matinee.progressQueue', '{corrupt']])
let active: { baseUrl: string; userId: string; username: string; deviceToken: string } | null = null
let send: (...args: any[]) => Promise<unknown> = async () => ({})
Object.assign(globalThis, {
  progressTestStorage: {
    get: async (key: string) => storage.get(key) ?? null,
    set: async (key: string, value: string | null) => {
      if (value === null) storage.delete(key)
      else storage.set(key, value)
    },
  },
  progressTestAPI: {
    currentConnection: () => active,
    request: (...args: any[]) => send(...args),
  },
})
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/progressQueue.ts')) {
      if (specifier === './durableStorage') {
        return { url: 'data:text/javascript,export default globalThis.progressTestStorage', shortCircuit: true }
      }
      if (specifier === './api') {
        return { url: 'data:text/javascript,export const {currentConnection,request}=globalThis.progressTestAPI', shortCircuit: true }
      }
    }
    return next(specifier, context)
  },
})
const { queueProgress, flushProgressQueue, getQueuedProgress, importQueuedProgress } = await import('./progressQueue.ts')
hooks.deregister()

test('an account switch stops later chunks and never replays old progress under the new token', async () => {
  const old = { baseUrl: 'https://old.test', userId: 'first-user', username: 'first', deviceToken: 'old-token' }
  active = old
  for (let i = 0; i < 450; i++) {
    await queueProgress({ media_file_id: `f${i}`, current_time_seconds: i, watched: false }, old)
  }
  let release!: () => void
  let entered!: () => void
  const started = new Promise<void>((resolve) => { entered = resolve })
  send = async (_path, _options, connection) => {
    assert.equal(connection, old)
    entered()
    await new Promise<void>((resolve) => { release = resolve })
    return {}
  }
  const pending = flushProgressQueue()
  await started
  active = { baseUrl: 'https://new.test', userId: 'second-user', username: 'second', deviceToken: 'new-token' }
  await queueProgress({ media_file_id: 'f449', current_time_seconds: 99, watched: false }, active)
  release()
  assert.equal(await pending, false)
  const sent: unknown[] = []
  send = async (_path, options, connection) => {
    assert.equal(connection, active)
    sent.push(JSON.parse(options.body).entries)
    return {}
  }
  assert.equal(await flushProgressQueue(), true)
  assert.equal(sent.length, 1)
  assert.equal((sent[0] as any[]).length, 1)
  assert.equal((sent[0] as any[])[0].current_time_seconds, 99)
  active = null
  assert.equal(await flushProgressQueue(), true)
  assert.equal(sent.length, 1)
  active = { ...old, deviceToken: 'replacement-token' }
  sent.length = 0
  assert.equal(await flushProgressQueue(), true)
  assert.deepEqual(sent.map((batch) => (batch as any[]).length), [200, 50])
})

test('a queued report is delivered under the attempt it was recorded with', async () => {
  active = { baseUrl: 'https://attempt.test', userId: 'attempt-user', username: 'first', deviceToken: 'token' }
  await queueProgress({ media_file_id: 'film', current_time_seconds: 30, watched: false, attempt_id: 'attempt-1' }, active)
  await queueProgress({ media_file_id: 'sequel', current_time_seconds: 5, watched: false, attempt_id: 'attempt-2' }, active)
  const sent: { media_file_id: string; attempt_id?: string }[] = []
  send = async (_path, options) => {
    sent.push(...JSON.parse(options.body).entries)
    return {}
  }
  assert.equal(await flushProgressQueue(), true)
  assert.deepEqual(
    sent.filter((entry) => entry.attempt_id).map((entry) => [entry.media_file_id, entry.attempt_id]),
    [['film', 'attempt-1'], ['sequel', 'attempt-2']],
  )
})

test('corrupt queue data is quarantined while new reports remain usable', () => {
  assert.equal(storage.get('matinee.progressQueue.corrupt'), '{corrupt')
  assert.doesNotThrow(() => JSON.parse(storage.get('matinee.progressQueue')!))
})

test('imported reports keep their own time, so a newer report on this device is not overwritten by an older one', async () => {
  active = { baseUrl: 'https://import.test', userId: 'import-user', username: 'viewer', deviceToken: 'token' }
  const scope = JSON.stringify(['https://import.test', 'import-user'])
  await queueProgress({ media_file_id: 'film', current_time_seconds: 99, watched: false }, active)
  const older = new Date(Date.now() - 60_000).toISOString()
  const imported = await importQueuedProgress({ version: 1, scopes: { [scope]: {
    film: { media_file_id: 'film', current_time_seconds: 30, watched: false, client_timestamp: older },
    song: { media_file_id: 'song', current_time_seconds: 12, watched: false, client_timestamp: older },
  } } })
  assert.equal(imported, 1)
  assert.equal(await importQueuedProgress({ scopes: {} }), 0, 'a document of another shape imports nothing')
  const sent: { media_file_id: string; current_time_seconds: number; client_timestamp: string }[] = []
  send = async (_path, options) => {
    sent.push(...JSON.parse(options.body).entries)
    return {}
  }
  assert.equal(await flushProgressQueue(), true)
  assert.deepEqual(sent.map((entry) => [entry.media_file_id, entry.current_time_seconds]).sort(), [['film', 99], ['song', 12]])
  assert.equal(sent.find((entry) => entry.media_file_id === 'song')?.client_timestamp, older)
})

test('unflushed progress answers for the account that recorded it and no other', async () => {
  const owner = { baseUrl: 'https://lookup.test', userId: 'owner', username: 'owner', deviceToken: 'token' }
  active = owner
  await queueProgress({ media_file_id: 'download', current_time_seconds: 640, watched: false }, owner)
  assert.equal((await getQueuedProgress('download'))?.current_time_seconds, 640)
  active = { ...owner, userId: 'someone-else' }
  assert.equal(await getQueuedProgress('download'), undefined)
  active = null
  assert.equal(await getQueuedProgress('download'), undefined)
})
