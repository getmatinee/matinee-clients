// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Covers the rules a player screen cannot express on its own, the retired-file guard, the expired verdict and the resume point

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createProgressReporter,
  expiredReason,
  resumePosition,
  saveIntervalFor,
  watchedFlag,
  type ProgressSnapshot,
} from './playbackProgress.ts'
import { flushQueued, pruneQueue, QUEUE_MAX_ENTRIES, type QueuedProgress } from './progressQueueCore.ts'

const FILE = 'file-1'
const FORCED = { force: true, minIntervalMs: 8000 }
const THROTTLED = { minIntervalMs: 8000 }

function snapshot(overrides: Partial<ProgressSnapshot> = {}): ProgressSnapshot {
  return { mediaFileId: FILE, currentTime: 120, watched: false, paused: true, stopped: false, ...overrides }
}

function harness(status?: string) {
  const sent: ProgressSnapshot[] = []
  const expired: string[] = []
  const reporter = createProgressReporter(
    async (snap) => {
      sent.push(snap)
      return status ? { status } : { status: 'updated' }
    },
    (fileId) => expired.push(fileId),
  )
  return { sent, expired, reporter }
}

test('a stopped report retires its file so later paused reports are dropped', async () => {
  const { sent, reporter } = harness()
  await reporter.save(snapshot({ stopped: true }), THROTTLED)
  await reporter.save(snapshot(), FORCED)
  assert.deepEqual(
    sent.map((s) => s.stopped),
    [true],
  )
})

test('an expired verdict retires the file and hands the id to the caller', async () => {
  const { sent, expired, reporter } = harness('expired')
  await reporter.save(snapshot(), FORCED)
  assert.deepEqual(expired, [FILE])
  reporter.retire(FILE)
  await reporter.save(snapshot({ currentTime: 130 }), FORCED)
  assert.equal(sent.length, 1)
})

test('an expired verdict that lands after the file was retired is ignored', async () => {
  const expired: string[] = []
  let release = () => {}
  const answer = new Promise<void>((resolve) => {
    release = resolve
  })
  const reporter = createProgressReporter(
    async () => {
      await answer
      return { status: 'expired' }
    },
    (fileId) => expired.push(fileId),
  )
  const pending = reporter.save(snapshot(), FORCED)
  reporter.retire(FILE)
  release()
  await pending
  assert.deepEqual(expired, [])
})

test('another file keeps reporting while one is retired', async () => {
  const { sent, reporter } = harness()
  reporter.retire(FILE)
  await reporter.save(snapshot({ mediaFileId: 'file-2' }), FORCED)
  assert.deepEqual(
    sent.map((s) => s.mediaFileId),
    ['file-2'],
  )
})

test('reset lifts the retire mark when playback resumes', async () => {
  const { sent, reporter } = harness()
  reporter.retire(FILE)
  reporter.reset()
  await reporter.save(snapshot({ paused: false }), FORCED)
  assert.equal(sent.length, 1)
})

test('a stopped report still goes out for a retired file', async () => {
  const { sent, reporter } = harness()
  reporter.retire(FILE)
  await reporter.save(snapshot({ stopped: true }), THROTTLED)
  assert.equal(sent.length, 1)
})

test('the keep-alive stops itself once its file is retired', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const { reporter } = harness()
  let ticks = 0
  reporter.startPausedKeepAlive(FILE, () => {
    ticks += 1
  })
  t.mock.timers.tick(10000)
  assert.equal(ticks, 1)
  reporter.retire(FILE)
  t.mock.timers.tick(30000)
  assert.equal(ticks, 1)
})

test('a stopped report carries no verdict, so it never reports an expiry', async () => {
  const { expired, reporter } = harness('expired')
  await reporter.save(snapshot({ stopped: true }), THROTTLED)
  assert.deepEqual(expired, [])
})

test('unforced saves inside the throttle window are skipped', async () => {
  const { sent, reporter } = harness()
  await reporter.save(snapshot(), THROTTLED)
  await reporter.save(snapshot({ currentTime: 121 }), THROTTLED)
  assert.equal(sent.length, 1)
})

test('a position the server hands back is resumed as it stands', () => {
  assert.equal(resumePosition({ media_file_id: FILE, current_time_seconds: 12, watched: false }), 12)
  assert.equal(resumePosition({ media_file_id: FILE, current_time_seconds: 1800, watched: false }), 1800)
})

test('a watched title starts over even with a position stored', () => {
  assert.equal(resumePosition({ media_file_id: FILE, current_time_seconds: 3400, watched: true }), 0)
})

test('a missing state or an empty position resumes at zero', () => {
  assert.equal(resumePosition(null), 0)
  assert.equal(resumePosition(undefined), 0)
  assert.equal(resumePosition({ media_file_id: FILE, watched: false }), 0)
  assert.equal(resumePosition({ media_file_id: FILE, current_time_seconds: 0, watched: false }), 0)
})

test('watched is never a client-side threshold guess', () => {
  assert.equal(watchedFlag(undefined), false)
  assert.equal(watchedFlag(true), true)
  assert.equal(watchedFlag(false), false)
})

test('the save cadence matches the web player per media type', () => {
  assert.equal(saveIntervalFor(), 8000)
  assert.equal(saveIntervalFor('movie'), 8000)
  assert.equal(saveIntervalFor('music'), 8000)
  assert.equal(saveIntervalFor('audiobook'), 2000)
})

function queued(fileId: string, seconds: number, stamp: string): QueuedProgress {
  return { media_file_id: fileId, current_time_seconds: seconds, watched: false, client_timestamp: stamp }
}

test('a batch the server takes empties the queue', async () => {
  const doc = { a: queued('a', 10, '2026-01-01T00:00:00Z'), b: queued('b', 20, '2026-01-01T00:00:01Z') }
  const sent: string[] = []
  const done = await flushQueued(doc, {
    batch: async (entries) => {
      sent.push(...entries.map((e) => e.media_file_id))
      return true
    },
    one: async () => {},
  })
  assert.equal(done, true)
  assert.deepEqual(sent.sort(), ['a', 'b'])
  assert.deepEqual(Object.keys(doc), [])
})

// The one-by-one fallback for a server without the batch endpoint
test('a failure midway through the fallback keeps only the unsent entries', async () => {
  const doc = {
    b: queued('b', 20, '2026-01-01T00:00:01Z'),
    a: queued('a', 10, '2026-01-01T00:00:00Z'),
    c: queued('c', 30, '2026-01-01T00:00:02Z'),
  }
  const sent: string[] = []
  const done = await flushQueued(doc, {
    batch: async () => false,
    one: async (entry) => {
      if (entry.media_file_id === 'c') throw new Error('offline again')
      sent.push(entry.media_file_id)
    },
  })
  assert.equal(done, false)
  // Oldest first, whatever order the queue holds them in
  assert.deepEqual(sent, ['a', 'b'])
  assert.deepEqual(Object.keys(doc), ['c'])
})

test('a report made while the flush was in flight survives it', async () => {
  const doc: Record<string, QueuedProgress> = { a: queued('a', 10, '2026-01-01T00:00:00Z') }
  const done = await flushQueued(doc, {
    batch: async () => {
      doc.a = queued('a', 15, '2026-01-01T00:00:05Z')
      return true
    },
    one: async () => {},
  })
  assert.equal(done, true)
  assert.equal(doc.a?.current_time_seconds, 15)
})

test('a batch failure other than a missing endpoint leaves the queue untouched', async () => {
  const doc = { a: queued('a', 10, '2026-01-01T00:00:00Z') }
  const done = await flushQueued(doc, {
    batch: async () => {
      throw new Error('500')
    },
    one: async () => {
      throw new Error('must not be tried')
    },
  })
  assert.equal(done, false)
  assert.deepEqual(Object.keys(doc), ['a'])
})

// One entry the server always refuses must not keep the rest of the queue, and with it the app, offline
const rejections: { name: string; status?: number; refused?: boolean; kept: boolean }[] = [
  { name: 'a 404 for a deleted file is dropped and the flush completes', status: 404, refused: true, kept: false },
  { name: 'a 403 is dropped the same way', status: 403, refused: true, kept: false },
  { name: 'a 404 page from a proxy in front of a stopped server keeps the entry', status: 404, refused: false, kept: true },
  { name: 'a 401 keeps the entry for the next sign-in', status: 401, refused: true, kept: true },
  { name: 'a 429 keeps the entry', status: 429, refused: true, kept: true },
  { name: 'a 5xx keeps the entry', status: 503, kept: true },
  { name: 'a network error without a status keeps the entry', kept: true },
]
for (const { name, status, refused, kept } of rejections) {
  test(name, async () => {
    const doc = { a: queued('a', 10, '2026-01-01T00:00:00Z'), b: queued('b', 20, '2026-01-01T00:00:01Z') }
    const sent: string[] = []
    const done = await flushQueued(doc, {
      batch: async () => false,
      one: async (entry) => {
        if (entry.media_file_id === 'a') {
          const err = new Error('rejected') as Error & { status?: number; refused?: boolean }
          if (status !== undefined) err.status = status
          if (refused !== undefined) err.refused = refused
          throw err
        }
        sent.push(entry.media_file_id)
      },
    })
    assert.equal(done, !kept)
    assert.deepEqual(Object.keys(doc), kept ? ['a', 'b'] : [])
    assert.deepEqual(sent, kept ? [] : ['b'])
  })
}

const NOW = Date.parse('2026-03-01T00:00:00Z')
const DAY = 24 * 60 * 60 * 1000

function filled(count: number, offsetMs = 0): Record<string, QueuedProgress> {
  const doc: Record<string, QueuedProgress> = {}
  for (let i = 0; i < count; i++) {
    doc[`f${i}`] = queued(`f${i}`, i, new Date(NOW - offsetMs - (count - i) * 1000).toISOString())
  }
  return doc
}

test('large queues respect the server limit of 200 entries per batch', async () => {
  const doc = filled(450)
  const sizes: number[] = []
  assert.equal(await flushQueued(doc, {
    batch: async (entries) => {
      sizes.push(entries.length)
      assert.ok(entries.length <= 200)
      return true
    },
    one: async () => {},
  }), true)
  assert.deepEqual(sizes, [200, 200, 50])
  assert.deepEqual(doc, {})
})

// An offline player must not grow the queue without bound, and a month-old report is not worth delivering
const pruning: { name: string; doc: Record<string, QueuedProgress>; kept: string[] | number }[] = [
  { name: 'a queue within the cap and the age window is left alone', doc: filled(3), kept: ['f0', 'f1', 'f2'] },
  {
    name: 'the cap drops the oldest entries by client timestamp',
    doc: filled(QUEUE_MAX_ENTRIES + 2),
    kept: QUEUE_MAX_ENTRIES,
  },
  {
    name: 'an entry older than thirty days is dropped on its own',
    doc: { old: queued('old', 5, new Date(NOW - 31 * DAY).toISOString()), ...filled(1) },
    kept: ['f0'],
  },
  { name: 'an entry just inside thirty days stays', doc: filled(2, 29 * DAY), kept: ['f0', 'f1'] },
]
for (const { name, doc, kept } of pruning) {
  test(name, () => {
    pruneQueue(doc, NOW)
    if (typeof kept === 'number') {
      assert.equal(Object.keys(doc).length, kept)
      assert.equal(doc.f0, undefined)
      assert.equal(doc.f1, undefined)
      assert.notEqual(doc[`f${QUEUE_MAX_ENTRIES + 1}`], undefined)
    } else {
      assert.deepEqual(Object.keys(doc).sort(), kept)
    }
  })
}

for (const reason of ['stopped', 'paused'] as const) {
  test(`a paused keep-alive preserves the ${reason} expiry reason`, async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] })
    const verdicts: string[] = []
    const reporter = createProgressReporter(async () => ({ status: 'expired', reason }), (file, why) => {
      verdicts.push(`${file}:${why}`)
      reporter.retire(file)
      reporter.stopPausedKeepAlive()
    })
    reporter.startPausedKeepAlive(FILE, () => { void reporter.save(snapshot(), FORCED) })
    t.mock.timers.tick(10000)
    await Promise.resolve()
    assert.deepEqual(verdicts, [`${FILE}:${reason}`])
    t.mock.timers.tick(30000)
    assert.equal(verdicts.length, 1)
  })
}

test('a delayed expiry from a previous attempt cannot stop a restarted copy of the same file', async () => {
  let resolve!: (value: { status: string; reason: string }) => void
  const verdicts: string[] = []
  const reporter = createProgressReporter(() => new Promise((done) => { resolve = done }), (file) => verdicts.push(file))
  const old = reporter.save(snapshot(), FORCED)
  reporter.retire(FILE)
  reporter.reset()
  resolve({ status: 'expired', reason: 'stopped' })
  await old
  assert.deepEqual(verdicts, [])
})

test('a superseded verdict is told apart from an administrative stop', () => {
  assert.equal(expiredReason('superseded'), 'superseded')
  assert.equal(expiredReason('stopped'), 'stopped')
  assert.equal(expiredReason('paused'), 'paused')
  assert.equal(expiredReason('ended'), 'ended')
  assert.equal(expiredReason(undefined), 'ended')
  assert.equal(expiredReason('whatever else'), 'ended')
})

test('a report names the attempt its playback started under, and a superseded one is no stop', async () => {
  const sent: ProgressSnapshot[] = []
  const verdicts: string[] = []
  const reporter = createProgressReporter(
    async (snap) => {
      sent.push(snap)
      return { status: 'expired', reason: 'superseded' }
    },
    (file, why) => verdicts.push(`${file}:${why}`),
  )
  await reporter.save(snapshot({ attemptId: 'attempt-1' }), FORCED)
  assert.deepEqual(sent.map((s) => s.attemptId), ['attempt-1'])
  assert.deepEqual(verdicts, [`${FILE}:superseded`])
})

// The player changes file one commit before it resets the position, pairing the new file id with the old playhead
test('a report is dropped when the position belongs to another file', async () => {
  const { sent, reporter } = harness()

  await reporter.save(snapshot({ mediaFileId: 'next-episode', currentTime: 3568 }), {
    ...FORCED,
    positionFileId: FILE,
  })
  assert.equal(sent.length, 0)

  await reporter.save(snapshot({ mediaFileId: FILE, currentTime: 3568, stopped: true }), {
    ...FORCED,
    positionFileId: FILE,
  })
  assert.deepEqual(
    sent.map((snap) => [snap.mediaFileId, snap.currentTime]),
    [[FILE, 3568]],
  )

  await reporter.save(snapshot({ mediaFileId: 'next-episode', currentTime: 0 }), {
    ...FORCED,
    positionFileId: 'next-episode',
  })
  assert.equal(sent.length, 2)
  assert.equal(sent[1].mediaFileId, 'next-episode')
})
