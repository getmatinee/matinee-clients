// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for audiobook resume and player errors

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  audioDownloadRequest,
  audiobookResumePoint,
  chapterStartTime,
  coverSource,
  nextShuffleMode,
  nowPlayingLines,
  nudgeTarget,
  playerErrorText,
  seekFraction,
  seriesLabel,
  trackArtistNote,
  trackProgressPercent,
} from './components/audio/audioRules.ts'
import { catalogs } from '../i18n.catalogs'
import type { MusicTrack } from '../audio/index.tsx'

const chapters = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }]

test('shuffle cycles off, album, all', () => {
  assert.equal(nextShuffleMode('off'), 'album')
  assert.equal(nextShuffleMode('album'), 'all')
  assert.equal(nextShuffleMode('all'), 'off')
})

test('an audiobook resumes at the first unwatched chapter and its saved second', () => {
  const point = audiobookResumePoint(chapters, {
    c1: { watched: true },
    c2: { watched: false, current_time_seconds: 312 },
  })
  assert.deepEqual(point, { fileId: 'c2', startTime: 312, resuming: true })
})

test('a fresh audiobook starts at the top and offers play, not resume', () => {
  assert.deepEqual(audiobookResumePoint(chapters, {}), { fileId: 'c1', startTime: 0, resuming: false })
})

test('a finished audiobook starts over from the first chapter at zero', () => {
  const states = { c1: { watched: true, current_time_seconds: 50 }, c2: { watched: true }, c3: { watched: true } }
  assert.deepEqual(audiobookResumePoint(chapters, states), { fileId: 'c1', startTime: 0, resuming: false })
})

test('an audiobook without chapters has nothing to resume', () => {
  assert.deepEqual(audiobookResumePoint([], {}), { fileId: null, startTime: 0, resuming: false })
})

test('a watched chapter restarts and draws no progress bar', () => {
  assert.equal(chapterStartTime({ watched: true, current_time_seconds: 90 }), 0)
  assert.equal(chapterStartTime({ watched: false, current_time_seconds: 90 }), 90)
  assert.equal(trackProgressPercent({ watched: true, progress_percent: 40 }), 0)
  assert.equal(trackProgressPercent({ watched: false, progress_percent: 40 }), 40)
  assert.equal(trackProgressPercent(undefined), 0)
})

test('the download request names every track and keeps the original bitrate by default', () => {
  const request = audioDownloadRequest(
    'album-1',
    { media_type: 'music', title: 'Blue', library_id: null, poster_url: '/p.jpg', album_artist: 'Joni' },
    [
      { id: 'f1', title: 'All I Want', track_number: 1, duration_seconds: 210 },
      { id: 'f2', artist: 'Guest', track_number: 2 },
    ],
  )
  assert.deepEqual(request, {
    mediaId: 'album-1',
    mediaType: 'music',
    title: 'Blue',
    libraryId: undefined,
    posterUrl: '/p.jpg',
    backdropUrl: null,
    files: [
      { mediaFileId: 'f1', title: 'All I Want', artist: 'Joni', trackNumber: 1, durationSeconds: 210 },
      { mediaFileId: 'f2', title: 'Blue', artist: 'Guest', trackNumber: 2, durationSeconds: undefined },
    ],
    audioKbps: 0,
  })
})

test('an album without files offers no download', () => {
  assert.equal(audioDownloadRequest('a', { media_type: 'music', title: 'Empty' }, []), null)
})

test('sessions this device ended itself stay silent', () => {
  assert.equal(playerErrorText(null), null)
  assert.equal(playerErrorText({ kind: 'expired', reason: 'superseded' }), null)
  assert.equal(playerErrorText({ kind: 'expired', reason: 'ended' }), null)
})

test('player errors map to the web wording', () => {
  assert.deepEqual(playerErrorText({ kind: 'limit', limit: '2' }), { key: 'player.streamLimitReached', vars: { limit: '2' } })
  assert.deepEqual(playerErrorText({ kind: 'stream' }), { key: 'player.streamError' })
  assert.deepEqual(playerErrorText({ kind: 'missing' }), { key: 'detailCommon.fileMissing' })
  assert.deepEqual(playerErrorText({ kind: 'expired', reason: 'stopped' }), { key: 'player.stoppedByAdmin' })
  assert.deepEqual(playerErrorText({ kind: 'expired', reason: 'idle' }), { key: 'player.pausedExpired' })
  assert.deepEqual(playerErrorText({ kind: 'blocked' }), { key: 'player.tapToResume' })
})

test('every player error key has a translation', () => {
  const errors = [
    { kind: 'limit', limit: '1' },
    { kind: 'stream' },
    { kind: 'missing' },
    { kind: 'expired', reason: 'stopped' },
    { kind: 'expired', reason: 'idle' },
    { kind: 'blocked' },
  ] as const
  for (const error of errors) {
    const text = playerErrorText(error)
    assert.ok(text && text.key in catalogs.en_US, `${text?.key} is not in the catalogs`)
  }
})

test('the thirty second jumps stay inside the track', () => {
  assert.equal(nudgeTarget(10, -30, 600), 0)
  assert.equal(nudgeTarget(590, 30, 600), 600)
  assert.equal(nudgeTarget(100, 30, 600), 130)
  assert.equal(nudgeTarget(100, 30, 0), 130)
})

test('a drag outside the bar clamps to its ends', () => {
  assert.equal(seekFraction(-20, 300), 0)
  assert.equal(seekFraction(150, 300), 0.5)
  assert.equal(seekFraction(400, 300), 1)
  assert.equal(seekFraction(50, 0), 0)
})

const track: MusicTrack = {
  mediaFileId: 'f1',
  trackTitle: 'Chapter 3',
  artist: 'Author',
  albumId: 'b1',
  albumTitle: 'The Book',
  mediaType: 'audiobook',
}

test('an audiobook leads with the book and names the chapter below it', () => {
  assert.deepEqual(nowPlayingLines(track), { title: 'The Book', subtitle: 'Chapter 3' })
})

test('a song leads with its title, then the artist', () => {
  const song = { ...track, trackTitle: 'Song', artist: 'Band', albumTitle: 'Record', mediaType: 'music' }
  assert.deepEqual(nowPlayingLines(song), { title: 'Song', subtitle: 'Band' })
})

test('a local cover is used as it is and a server path gets the asset token later', () => {
  assert.deepEqual(coverSource('file:///data/art/1.jpg'), { uri: 'file:///data/art/1.jpg' })
  assert.deepEqual(coverSource('/api/media/1/poster'), { path: '/api/media/1/poster' })
  assert.deepEqual(coverSource(undefined), {})
})

test('a track names its own artist only when it differs from the album artist', () => {
  assert.equal(trackArtistNote('Band', 'Band'), undefined)
  assert.equal(trackArtistNote('Guest', 'Band'), 'Guest')
  assert.equal(trackArtistNote(undefined, 'Band'), undefined)
})

test('the series line carries the book number when there is one', () => {
  assert.equal(seriesLabel('Discworld', 4), 'Discworld #4')
  assert.equal(seriesLabel('Discworld', null), 'Discworld')
})
