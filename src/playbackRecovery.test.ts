// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Administrative stops and the stream limit terminate retries, and delayed stream replacements are invalidated

import assert from 'node:assert/strict'
import test from 'node:test'
import { apiResponseError } from './apiError.ts'
import { createPlaybackRecovery, retriedRefusal } from './playbackRecovery.ts'

const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
function fixture(start: () => Promise<string> = async () => 'replacement') {
  const attached: string[] = []
  const released: string[] = []
  const errors: unknown[] = []
  let reloads = 0
  let starts = 0
  const fallbacks: boolean[] = []
  const state = { fileId: 'file', position: 120, paused: true, buffering: false, attached: true }
  const recovery = createPlaybackRecovery({
    state: () => state,
    start: (_file, forceHls) => { starts++; fallbacks.push(forceHls); return start() },
    attach: (stream: string) => attached.push(stream),
    release: (stream: string) => released.push(stream),
    damagedAt: () => null,
    damagedError: () => null,
    resumeAt: (position) => { state.position = position },
    setBuffering: (value) => { state.buffering = value },
    onGiveUp: (error) => errors.push(error),
    reload: () => { reloads++ },
  })
  return { recovery, state, attached, released, errors, fallbacks, starts: () => starts, reloads: () => reloads }
}

test('stopping paused playback cancels retries and ignores resume and decoder errors', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  f.recovery.scheduleRecovery()
  f.recovery.stopRecovery()
  assert.equal(f.recovery.isStopped(), true)
  f.state.paused = false
  f.recovery.scheduleRecovery()
  f.recovery.restoreStream()
  t.mock.timers.tick(60000)
  f.recovery.checkStall()
  assert.equal(f.starts(), 0)
  assert.equal(f.reloads(), 0)
})

test('a replacement arriving after stop is released even for the same file', async () => {
  let resolve!: (stream: string) => void
  const f = fixture(() => new Promise((done) => { resolve = done }))
  f.recovery.restartFromError()
  f.recovery.stopRecovery()
  resolve('late')
  await settle()
  assert.deepEqual(f.attached, [])
  assert.deepEqual(f.released, ['late'])
})

test('an old rejection cannot schedule retries in a new attempt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let reject!: (error: Error) => void
  const f = fixture(() => new Promise((_, fail) => { reject = fail }))
  f.recovery.restartFromError()
  f.recovery.resetForNewFile()
  reject(new Error('late failure'))
  await settle()
  t.mock.timers.tick(60000)
  assert.equal(f.reloads(), 0)
  assert.equal(f.starts(), 1)
})

test('server admin-stop rejection is terminal rather than automatically retried', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const error = Object.assign(new Error('translated stop'), { code: 'player.stoppedByAdmin' })
  const f = fixture(async () => { throw error })
  f.recovery.restartFromError()
  await settle()
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(60000)
  assert.equal(f.starts(), 1)
  assert.deepEqual(f.errors, [error])
  assert.equal(f.state.buffering, false)
})

test('a stream limit 429 is terminal and carries the translated limit message', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const body = { error: 'Maximum number of simultaneous streams reached', code: 'player.streamLimitReached', limit: 2 }
  const error = apiResponseError(429, body, (key, vars) =>
    key === 'player.streamLimitReached' ? `limit ${vars?.limit}` : key)
  const f = fixture(async () => { throw error })
  f.recovery.restartFromError()
  await settle()
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(60000)
  assert.equal(f.starts(), 1)
  assert.equal(f.reloads(), 0)
  assert.deepEqual(f.errors, [error])
  assert.equal(error.message, 'limit 2')
  assert.equal(f.state.buffering, false)
})

test('a new playback attempt restores recovery after a stop', async () => {
  const f = fixture()
  f.recovery.stopRecovery()
  f.recovery.resetForNewFile()
  f.recovery.restoreStream()
  await settle()
  assert.deepEqual(f.attached, ['replacement'])
})

test('an expired replacement ends recovery without retrying a retired attempt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const error = apiResponseError(409, { status: 'expired', reason: 'superseded' }, (key) => key)
  const f = fixture(async () => { throw error })
  f.recovery.restartFromError()
  await settle()
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(60000)
  assert.equal(f.starts(), 1)
  assert.equal(f.reloads(), 0)
  assert.deepEqual(f.errors, [error])
  assert.equal(f.state.buffering, false)
})

test('a file storage lost is terminal and says so', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const error = apiResponseError(404, { error: 'Media file not found on disk', code: 'detailCommon.fileMissing' }, (key) =>
    key === 'detailCommon.fileMissing' ? 'gone from storage' : key)
  const f = fixture(async () => { throw error })
  f.recovery.restartFromError()
  await settle()
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(60000)
  assert.equal(f.starts(), 1)
  assert.deepEqual(f.errors, [error])
  assert.equal(error.message, 'gone from storage')
})

test('a session that stays gone is retried a bounded number of times, and Retry continues at the position the viewer had', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const offline = () => Promise.reject(new TypeError('Network request failed'))
  const f = fixture(offline)
  f.state.paused = false
  const resumed: number[] = []
  const player: { recovery?: ReturnType<typeof createPlaybackRecovery<string>> } = {}
  const recovery = player.recovery = createPlaybackRecovery<string>({
    state: () => f.state,
    start: () => offline(),
    attach: () => {},
    release: () => {},
    damagedAt: () => null,
    damagedError: () => null,
    resumeAt: (position) => { resumed.push(position) },
    setBuffering: (value) => { f.state.buffering = value },
    onGiveUp: (error) => f.errors.push(error),
    reload: () => { void Promise.resolve().then(() => player.recovery?.scheduleRecovery()) },
  })
  recovery.restoreStream()
  for (let i = 0; i < 20; i++) {
    await settle()
    t.mock.timers.tick(8000)
  }
  await settle()
  assert.equal(f.errors.length, 1, 'gives up once, so the player shows its error with Retry')
  assert.equal(f.state.buffering, false)
  assert.ok(resumed.length > 1 && resumed.every((position) => position === 120), 'every attempt aims at the remembered position')
  resumed.length = 0
  recovery.restartFromError()
  assert.deepEqual(resumed, [120], 'Retry continues there instead of at 0:00')
})

test('recovery reloads once and asks for HLS on the next failure', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(500)
  assert.equal(f.reloads(), 1)
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(1000)
  await settle()
  assert.deepEqual(f.fallbacks, [true])
  assert.equal(f.state.position, 120)
  assert.equal(f.state.paused, true)
  f.recovery.resetForNewFile()
  f.recovery.restoreStream()
  await settle()
  assert.deepEqual(f.fallbacks, [true, false])
})

test('startup position events cannot keep a failing decoder in a reload loop', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  f.state.paused = false
  for (let i = 0; i < 15; i++) {
    f.recovery.scheduleRecovery()
    f.recovery.noteProgress(0)
    f.recovery.noteProgress(120)
    t.mock.timers.tick(8000)
    await settle()
  }
  assert.equal(f.reloads(), 1)
  assert.equal(f.starts(), 4)
  assert.equal(f.errors.length, 1)
})

// Runs the stall check the way the hook does and returns the seconds until the player gave up
async function secondsUntilGiveUp(f: ReturnType<typeof fixture>, tick: (ms: number) => void, limit = 600) {
  for (let second = 0; second < limit; second += 2) {
    if (f.errors.length > 0) return second
    tick(2000)
    f.recovery.checkStall()
    await settle()
  }
  return limit
}

test('a stream that attaches but never shows a picture ends after 90 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  Object.assign(f.state, { position: 0, paused: false, buffering: true })
  f.recovery.resetForNewFile()
  const seconds = await secondsUntilGiveUp(f, (ms) => t.mock.timers.tick(ms))
  assert.ok(seconds >= 88 && seconds <= 94, `gave up after ${seconds} s`)
  assert.equal(f.reloads(), 1, 'the same session is tried again first')
  assert.equal(f.starts(), 0, 'and the work of the server is not thrown away')
})

test('a first picture after 40 seconds is not interrupted', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  Object.assign(f.state, { position: 300, paused: false, buffering: true })
  f.recovery.resetForNewFile()
  f.state.attached = false
  t.mock.timers.tick(14000)
  f.recovery.checkStall()
  f.state.attached = true
  for (let i = 0; i < 20; i++) {
    t.mock.timers.tick(2000)
    f.recovery.checkStall()
  }
  f.recovery.noteProgress(300)
  f.recovery.noteProgress(300.5)
  t.mock.timers.tick(2000)
  assert.equal(f.reloads() + f.starts(), 0)
  assert.equal(f.errors.length, 0)
})

test('a stream that fails at once ends within half a minute before the first picture', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture(async () => { throw new Error('segment failed') })
  Object.assign(f.state, { position: 0, paused: false, buffering: true })
  f.recovery.resetForNewFile()
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(500)
  f.recovery.scheduleRecovery()
  const seconds = await secondsUntilGiveUp(f, (ms) => t.mock.timers.tick(ms))
  assert.ok(seconds <= 30, `gave up after ${seconds} s`)
})

test('a long pause is not counted as waiting', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  f.recovery.resetForNewFile()
  for (let i = 0; i < 200; i++) {
    t.mock.timers.tick(2000)
    f.recovery.checkStall()
  }
  Object.assign(f.state, { paused: false, buffering: true })
  t.mock.timers.tick(2000)
  f.recovery.checkStall()
  assert.equal(f.recovery.isSlow(), false)
  assert.equal(f.reloads() + f.starts() + f.errors.length, 0)
})

test('the wait is called slow after ten seconds and no longer once the picture runs', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  Object.assign(f.state, { position: 0, paused: false, buffering: true })
  f.recovery.resetForNewFile()
  assert.equal(f.recovery.isSlow(), false)
  t.mock.timers.tick(10000)
  assert.equal(f.recovery.isSlow(), true)
  f.recovery.noteProgress(0)
  assert.equal(f.recovery.isSlow(), true, 'the start position is not a picture')
  f.recovery.noteProgress(0.5)
  assert.equal(f.recovery.isSlow(), false)
})

test('a first start refused by a busy server is started again instead of reloading nothing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  Object.assign(f.state, { position: 0, paused: false, buffering: true, attached: false })
  f.recovery.resetForNewFile()
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(500)
  await settle()
  assert.equal(f.starts(), 1)
  assert.equal(f.reloads(), 0)
  assert.deepEqual(f.fallbacks, [false])
})

test('a server that stays busy ends the wait with its own reason, and a stream that did start clears it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const busy = Object.assign(new Error('busy'), { code: 'player.serverBusy' })
  let refused = true
  const f = fixture(async () => { if (refused) throw busy; return 'replacement' })
  Object.assign(f.state, { position: 0, paused: false, buffering: true, attached: false })
  f.recovery.resetForNewFile()
  f.recovery.scheduleRecovery()
  for (let i = 0; i < 20; i++) { t.mock.timers.tick(5000); await settle() }
  assert.deepEqual(f.errors, [busy])

  refused = false
  f.recovery.restartFromError()
  await settle()
  assert.deepEqual(f.attached, ['replacement'])
  Object.assign(f.state, { buffering: true, attached: true })
  t.mock.timers.tick(100_000)
  f.recovery.checkStall()
  assert.deepEqual(f.errors, [busy, undefined], 'a stream that then never shows a picture is not a busy server')
})

for (const code of ['player.fileUnreadable', 'player.transcodeFailed']) {
  test(`${code} ends recovery with the reason of the server`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    const error = Object.assign(new Error('reason'), { code })
    const f = fixture(async () => { throw error })
    f.recovery.restartFromError()
    await settle()
    t.mock.timers.tick(60000)
    assert.equal(f.starts(), 1)
    assert.deepEqual(f.errors, [error])
  })
}

test('sustained playback restores the first retry for a later interruption', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  f.state.paused = false
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(500)
  f.state.position = 126
  f.recovery.noteProgress(f.state.position)
  f.recovery.scheduleRecovery()
  t.mock.timers.tick(500)
  assert.equal(f.reloads(), 2)
})

const text = (key: string) => key

test('a retry inside a damaged part gives up at once and names where the file ends, while playing before it goes on', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const damaged = Object.assign(new Error('damaged'), { code: 'player.fileDamaged' })
  for (const [position, givesUp] of [[109, false], [110, true], [120, true], [300, true]] as const) {
    const f = fixture()
    f.state.position = position
    const named: number[] = []
    const recovery = createPlaybackRecovery<string>({
      state: () => f.state, start: async () => 'replacement',
      attach: (stream) => f.attached.push(stream), release: (stream) => f.released.push(stream),
      resumeAt: () => {}, setBuffering: (value) => { f.state.buffering = value },
      onGiveUp: (error) => f.errors.push(error), reload: () => {},
      damagedAt: () => 120, damagedError: (seconds) => { named.push(seconds); return damaged },
    })
    recovery.restartFromError()
    await settle()
    t.mock.timers.tick(60_000)
    await settle()
    assert.deepEqual(f.errors, givesUp ? [damaged] : [], `at ${position}`)
    assert.deepEqual(named, givesUp ? [120] : [])
    assert.deepEqual(givesUp ? f.released : f.attached, ['replacement'], `at ${position}`)
    assert.equal(f.state.buffering, !givesUp)
  }
})

test('a full disk and a damaged file are final, and storage that does not answer is retried until its own reason is shown', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  for (const [status, code, final] of [[507, 'player.storageFull', true], [422, 'player.fileDamaged', true], [503, 'player.storageOffline', false]] as const) {
    const error = apiResponseError(status, { error: 'refused', code }, text)
    const f = fixture(async () => { throw error })
    f.state.attached = false
    f.recovery.restartFromError()
    await settle()
    assert.deepEqual(f.errors, final ? [error] : [], code)
    for (let i = 0; i < 100 && f.errors.length === 0; i++) {
      t.mock.timers.tick(1000)
      await settle()
    }
    assert.deepEqual(f.errors, [error], code)
    assert.equal(f.starts() > 1, !final, code)
  }
})

test('a refusal that a later attempt can clear starts the retries instead of the error page', () => {
  const codes = { 'player.serverBusy': true, 'player.storageOffline': true, 'player.storageFull': false, 'player.fileDamaged': false, 'detailCommon.fileMissing': false }
  for (const [code, retried] of Object.entries(codes)) assert.equal(retriedRefusal(Object.assign(new Error(code), { code })), retried, code)
  assert.equal(retriedRefusal(new Error('offline')), false)
})
