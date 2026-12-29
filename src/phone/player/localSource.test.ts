// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests how a downloaded file and its subtitles become the player's local source, and where it resumes

import assert from 'node:assert/strict'
import test from 'node:test'
import type { DownloadedFile } from '../../offline/index.ts'
import { resumePosition } from '../../playbackProgress.ts'
import { titlePlayback } from '../../partPlayback.ts'
import { devicePartStates, downloadResumeState, localStream, localTracks, siblingUri } from './localSource.ts'

const root = 'file:///data/user/0/ch.matinee.mobile/files/'
const filePath = 'matinee/media/s1/f1.mp4'

test('a subtitle path takes the root of the file uri', () => {
  assert.equal(siblingUri(root + filePath, filePath, 'matinee/media/s1/f1.de.vtt'), `${root}matinee/media/s1/f1.de.vtt`)
})

test('an encoded file uri keeps the subtitle encoded the same way', () => {
  const spaced = 'matinee/media/my show/f1.mp4'
  assert.equal(siblingUri(`${root}matinee/media/my%20show/f1.mp4`, spaced, 'matinee/media/my show/f1.vtt'), `${root}matinee/media/my%20show/f1.vtt`)
})

test('absolute paths and uris need no root', () => {
  assert.equal(siblingUri(root + filePath, filePath, '/var/mobile/f1.vtt'), 'file:///var/mobile/f1.vtt')
  assert.equal(siblingUri(root + filePath, filePath, 'file:///x/f1.vtt'), 'file:///x/f1.vtt')
})

test('a path that cannot be placed is dropped rather than guessed', () => {
  assert.equal(siblingUri('content://provider/1', filePath, 'matinee/media/s1/f1.vtt'), null)
  assert.equal(siblingUri(root + filePath, filePath, ''), null)
})

const file: DownloadedFile = {
  mediaFileId: 'f1',
  localPath: filePath,
  sizeBytes: 1,
  container: 'mp4',
  durationSeconds: 5400,
  maxHeight: 720,
  subtitles: [
    { language: 'de', title: 'Deutsch', forced: false, default: false, localPath: 'matinee/media/s1/f1.de.vtt' },
    { language: '', title: '', forced: true, default: false, localPath: '' },
    { language: 'en', title: '', forced: true, default: false, localPath: 'matinee/media/s1/f1.en.vtt' },
  ],
}

test('the local stream plays the file directly with every subtitle it can place', () => {
  const stream = localStream(file, root + filePath)
  assert.equal(stream.url, root + filePath)
  assert.equal(stream.hls, false)
  assert.equal(stream.sourceHeight, 720)
  assert.deepEqual(stream.subtitles.map((s) => [s.index, s.language, s.forced]), [[0, 'de', false], [1, 'en', true]])
})

test('stored tracks name the audio offline and never offer a subtitle the device lacks', () => {
  const tracks = localTracks({
    ...file,
    tracks: {
      audio_tracks: [{ track_index: 1, language: 'ger' }],
      subtitle_tracks: [{ track_index: 3, language: 'fre', playable: true }],
      defaults: { audio_language: 'ger', subtitle_language: 'fre' },
      series_media_id: 'series',
    },
  })
  assert.equal(tracks.audioTracks.length, 1)
  assert.equal(tracks.subtitleTracks.length, 0)
  assert.equal(tracks.defaults.audioLanguage, 'ger')
  assert.equal(tracks.seriesMediaId, 'series')
  assert.deepEqual(localTracks({ ...file, tracks: undefined, audioLang: 'eng' }).defaults, { audioLanguage: 'eng', subtitleLanguage: '', subtitleForced: false })
})

const queuedAt = (seconds: number, watched = false) => async (id: string) =>
  ({ media_file_id: id, current_time_seconds: seconds, watched, client_timestamp: new Date().toISOString() })
const nothingQueued = async () => undefined
const rememberedAt = (seconds: number, watched = false) => async (id: string) => ({ media_file_id: id, current_time_seconds: seconds, watched })
const nothingRemembered = async () => undefined

function serverAt(seconds: number) {
  const asked: string[] = []
  return { asked, server: async (id: string) => { asked.push(id); return { media_file_id: id, current_time_seconds: seconds, watched: false } } }
}

test('a download resumes where this device left it, not at the older position on the server', async () => {
  const { asked, server } = serverAt(120)
  assert.equal(resumePosition(await downloadResumeState('film', { queued: queuedAt(640), server, remembered: rememberedAt(300) })), 640)
  assert.deepEqual(asked, [])
})

test('a download this device finished starts over even while the server still holds a position', async () => {
  const { asked, server } = serverAt(120)
  assert.equal(resumePosition(await downloadResumeState('film', { queued: queuedAt(5400, true), server, remembered: rememberedAt(300) })), 0)
  assert.deepEqual(asked, [])
})

test('a download with nothing queued resumes at the server position', async () => {
  const { asked, server } = serverAt(120)
  assert.equal(resumePosition(await downloadResumeState('film', { queued: nothingQueued, server, remembered: rememberedAt(300) })), 120)
  assert.deepEqual(asked, ['film'])
})

test('a server that hangs only delays a download by the timeout', async () => {
  assert.equal(await downloadResumeState('film', { queued: nothingQueued, server: () => new Promise(() => {}), remembered: nothingRemembered }, 10), null)
  assert.equal(await downloadResumeState('film', { queued: async () => { throw new Error('storage') }, server: async () => { throw new Error('offline') }, remembered: async () => { throw new Error('storage') } }), null)
})

test('a download resumes offline at the position the server already took from the queue', async () => {
  assert.equal(resumePosition(await downloadResumeState('film', { queued: nothingQueued, server: null, remembered: rememberedAt(640) })), 640)
  assert.equal(resumePosition(await downloadResumeState('film', { queued: nothingQueued, server: null, remembered: rememberedAt(5400, true) })), 0)
})

test('a server that gives no answer leaves the resume to the device', async () => {
  const silent = async () => { throw new TypeError('Network request failed') }
  assert.equal(resumePosition(await downloadResumeState('film', { queued: nothingQueued, server: silent, remembered: rememberedAt(640) })), 640)
  assert.equal(resumePosition(await downloadResumeState('film', { queued: nothingQueued, server: () => new Promise(() => {}), remembered: rememberedAt(640) }, 10)), 640)
  const gateway = async () => { throw Object.assign(new Error('Bad Gateway'), { status: 502 }) }
  assert.equal(resumePosition(await downloadResumeState('film', { queued: nothingQueued, server: gateway, remembered: rememberedAt(640) })), 640)
})

test('a server that answers decides, even when it holds no progress for the file', async () => {
  const refused = async () => { throw Object.assign(new Error('Media file not found'), { status: 404 }) }
  assert.equal(await downloadResumeState('film', { queued: nothingQueued, server: refused, remembered: rememberedAt(640) }), null)
})

test('an offline film page shows the progress and resume of the position the device holds', () => {
  const parts = [{ id: 'film', durationSeconds: 5400 }]
  const rows = devicePartStates(parts, [{ media_file_id: 'film', current_time_seconds: 1350, watched: false }])
  assert.deepEqual(rows, [{ media_file_id: 'film', current_time_seconds: 1350, watched: false, progress_percent: 25 }])
  const playback = titlePlayback(parts, rows)
  assert.equal(playback.resuming, true)
  assert.equal(playback.remainingSeconds, 4050)
})

test('a film the device finished reads as watched, and one it never played has no row', () => {
  const parts = [{ id: 'one', durationSeconds: 3000 }, { id: 'two', durationSeconds: 3000 }]
  assert.deepEqual(devicePartStates(parts, [{ media_file_id: 'one', current_time_seconds: 3000, watched: true }, undefined]), [
    { media_file_id: 'one', current_time_seconds: 3000, watched: true, progress_percent: 100 },
  ])
  assert.deepEqual(devicePartStates(parts, [undefined, { media_file_id: 'two', current_time_seconds: 0, watched: false }]), [])
})

test('a position in a file of unknown length still counts as started', () => {
  const rows = devicePartStates([{ id: 'film' }], [{ media_file_id: 'film', current_time_seconds: 90, watched: false }])
  assert.equal(titlePlayback([{ id: 'film' }], rows).resuming, true)
})
