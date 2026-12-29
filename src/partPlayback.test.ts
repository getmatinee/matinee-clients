// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for films split into parts

import assert from 'node:assert/strict'
import test from 'node:test'
import { mediaParts, partsRuntimeSeconds } from './mediaFiles.ts'
import { fromTimeline, partAfter, titlePlayback, toTimeline } from './partPlayback.ts'
import { buildPartTimeline } from './partTimeline.ts'

const film = { files: [{ id: 'part1', duration_seconds: 3000, title: 'Part one' }, { id: 'part2', duration_seconds: 2000, title: 'Part two' }] }
const parts = mediaParts(film)
const timeline = buildPartTimeline(parts)

test('the parts keep the order the server lists them in', () => {
  assert.deepEqual(parts, [
    { id: 'part1', durationSeconds: 3000, title: 'Part one' },
    { id: 'part2', durationSeconds: 2000, title: 'Part two' },
  ])
  assert.equal(partsRuntimeSeconds(parts), 5000)
  assert.deepEqual(mediaParts(null), [])
})

test('a film whose first part is watched resumes the second and is not watched yet', () => {
  const playback = titlePlayback(parts, [{ media_file_id: 'part1', watched: true, progress_percent: 100 }])
  assert.deepEqual(playback, { fileId: 'part2', watched: false, resuming: true, remainingSeconds: 2000 })
})

test('a film counts as watched only once every part is', () => {
  const both = titlePlayback(parts, [
    { media_file_id: 'part1', watched: true },
    { media_file_id: 'part2', watched: true },
  ])
  assert.equal(both.watched, true)
  assert.equal(both.resuming, false)
  assert.equal(titlePlayback(parts, [{ media_file_id: 'part2', watched: true }]).watched, false)
})

test('the part played last wins when both are half watched', () => {
  const playback = titlePlayback(parts, [
    { media_file_id: 'part1', current_time_seconds: 600, last_played_at: '2026-09-01T20:00:00Z' },
    { media_file_id: 'part2', current_time_seconds: 300, last_played_at: '2026-09-02T20:00:00Z' },
  ])
  assert.equal(playback.fileId, 'part2')
  assert.equal(playback.remainingSeconds, 4100)
})

test('a title never played offers its first file with Play', () => {
  assert.deepEqual(titlePlayback(parts, []), { fileId: 'part1', watched: false, resuming: false, remainingSeconds: 5000 })
  assert.deepEqual(titlePlayback([], []), { fileId: undefined, watched: false, resuming: false, remainingSeconds: undefined })
})

test('the seek bar of a later part counts the parts before it', () => {
  assert.deepEqual(toTimeline(timeline, 'part2', 600, 2000), { position: 3600, duration: 5000 })
  assert.deepEqual(toTimeline(timeline, 'part1', 600, 3000), { position: 600, duration: 5000 })
})

test('an episode and a single file keep their own clock', () => {
  assert.deepEqual(toTimeline(buildPartTimeline([]), 'episode', 600, 1200), { position: 600, duration: 1200 })
  assert.deepEqual(toTimeline(buildPartTimeline([parts[0]]), 'part1', 600, 2990), { position: 600, duration: 2990 })
  assert.deepEqual(toTimeline(timeline, 'elsewhere', 600, 1200), { position: 600, duration: 1200 })
})

test('a time on the seek bar lands in the part that covers it', () => {
  assert.deepEqual(fromTimeline(timeline, 'part1', 3100), { fileId: 'part2', localTime: 100 })
  assert.deepEqual(fromTimeline(timeline, 'part2', 1000), { fileId: 'part1', localTime: 1000 })
  assert.deepEqual(fromTimeline(timeline, 'part1', 2900), { fileId: 'part1', localTime: 2900 })
  assert.deepEqual(fromTimeline(buildPartTimeline([]), 'episode', 3100), { fileId: 'episode', localTime: 3100 })
})

test('the end of one part leads to the next and the last part leads nowhere', () => {
  assert.equal(partAfter(timeline, 'part1'), 'part2')
  assert.equal(partAfter(timeline, 'part2'), undefined)
})

test('a file outside the parts never jumps back to the first part', () => {
  assert.equal(partAfter(timeline, 'episode'), undefined)
  assert.equal(partAfter(buildPartTimeline([]), 'episode'), undefined)
})
