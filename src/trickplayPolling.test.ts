// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Previews can finish well after playback starts and late replies must not revive stopped polling

import assert from 'node:assert/strict'
import test from 'node:test'
import { pollTrickplay } from './trickplayPolling.ts'
import type { TrickplayManifest } from './trickplay'

const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }

test('previews completed after the first retry become visible', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let calls = 0
  const visible: number[] = []
  const stop = pollTrickplay(async () => {
    calls++
    return calls >= 5 ? { ready: true, interval: 10, count: 120, width: 320, height: 180, columns: 5, rows: 5, url_template: '/api/trickplay/file/{index}.jpg?v=1' } : { ready: false }
  }, (manifest) => visible.push(manifest.count))
  t.after(stop)
  await settle()
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(15000)
    await settle()
  }
  assert.deepEqual(visible, [120])
  t.mock.timers.tick(60000)
  await settle()
  assert.equal(calls, 5)
})

test('a stopped player ignores late replies and cancels its request', async () => {
  let finish!: (manifest: Partial<TrickplayManifest>) => void
  let signal!: AbortSignal
  let visible = 0
  const stop = pollTrickplay((current) => {
    signal = current
    return new Promise((resolve) => { finish = resolve })
  }, () => { visible++ })
  stop()
  assert.equal(signal.aborted, true)
  finish({ ready: true, interval: 10, count: 120, width: 320, height: 180, columns: 5, rows: 5, url_template: '/api/trickplay/file/{index}.jpg?v=1' })
  await settle()
  assert.equal(visible, 0)
})

test('transient errors retry and polling ends after thirty minutes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let calls = 0
  const stop = pollTrickplay(async () => { calls++; throw new Error('offline') }, () => assert.fail('unexpected previews'))
  t.after(stop)
  await settle()
  t.mock.timers.tick(15000)
  await settle()
  assert.equal(calls, 2)
  t.mock.timers.tick(30 * 60 * 1000)
  await settle()
  assert.equal(calls, 2)
})

test('a slow request is aborted before another poll starts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let calls = 0
  let active = 0
  const stop = pollTrickplay((signal) => {
    calls++
    assert.equal(active++, 0)
    return new Promise((_, reject) => signal.addEventListener('abort', () => { active--; reject(new Error('aborted')) }, { once: true }))
  }, () => assert.fail('unexpected previews'))
  t.after(stop)
  t.mock.timers.tick(10000)
  await settle()
  assert.equal(active, 0)
  t.mock.timers.tick(15000)
  await settle()
  assert.equal(calls, 2)
})

for (const status of [401, 403, 404]) {
  test(`preview polling stops after HTTP ${status}`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    let calls = 0
    const stop = pollTrickplay(async () => {
      calls++
      throw Object.assign(new Error('unavailable'), { status })
    }, () => assert.fail('unexpected previews'))
    t.after(stop)
    await settle()
    t.mock.timers.tick(60000)
    await settle()
    assert.equal(calls, 1)
  })
}

test('an answer that calls itself ready without its sheet geometry is not shown', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let visible = 0
  const stop = pollTrickplay(async () => ({ ready: true, interval: 10, count: 42 }), () => { visible++ })
  t.after(stop)
  await settle()
  assert.equal(visible, 0)
})
