// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Requests stop waiting when a server stalls or the owning screen leaves

import assert from 'node:assert/strict'
import test from 'node:test'
import { readResponse } from './http'

test('the deadline aborts a server that accepts a connection without answering', async (t) => {
  let signal: AbortSignal | null | undefined
  t.mock.method(globalThis, 'fetch', (_url: unknown, options?: RequestInit) => {
    signal = options?.signal
    return new Promise(() => {})
  })
  await assert.rejects(readResponse('https://server.test', {}, 5), { name: 'TimeoutError' })
  assert.equal(signal?.aborted, true)
})

test('the deadline also covers a response body that never finishes', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, text: () => new Promise(() => {}) }))
  await assert.rejects(readResponse('https://server.test', {}, 5), { name: 'TimeoutError' })
})

test('caller cancellation interrupts a pending request', async (t) => {
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}))
  const controller = new AbortController()
  const pending = readResponse('https://server.test', { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})

test('an already cancelled caller starts no network request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected request') })
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(readResponse('https://server.test', { signal: controller.signal }), { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 0)
})
