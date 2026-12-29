// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for shuffle, audiobooks and the sleep timer

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  albumToTracks,
  orderedQueueAfter,
  orderedQueueWithout,
  queueAround,
  queueWithout,
  repeatModeForTrack,
  shouldShuffleIncoming,
  shuffleAllPool,
  shuffleModeForTrack,
  sleepMinutesLeft,
  sleepTimerFromSetting,
  tracksFromApi,
} from './queuePolicy.ts'
import type { DownloadedItem } from '../offline/types.ts'
import type { MusicTrack } from './types.ts'

function track(id: string, overrides: Partial<MusicTrack> = {}): MusicTrack {
  return { mediaFileId: id, trackTitle: `Track ${id}`, albumId: 'album-1', albumTitle: 'Album One', ...overrides }
}

test('a track missing from the new order is kept, not dropped', () => {
  const current = track('c')
  const { queue, index } = queueAround([track('a'), track('b')], current, true)
  assert.deepEqual(queue.map((t) => t.mediaFileId), ['c', 'a', 'b'])
  assert.equal(index, 0)
  assert.equal(queue[0], current)
})

test('the playing track survives a reorder as the same object', () => {
  const current = track('b')
  const order = [track('a'), track('b'), track('c')]
  const moved = queueAround(order, current, true)
  assert.equal(moved.index, 0)
  assert.equal(moved.queue[0], current)
  assert.notEqual(moved.queue[0], order[1])
  assert.deepEqual(moved.queue.map((t) => t.mediaFileId), ['b', 'a', 'c'])
  const inPlace = queueAround(order, current, false)
  assert.equal(inPlace.index, 1)
  assert.equal(inPlace.queue[1], current)
  assert.deepEqual(inPlace.queue.map((t) => t.mediaFileId), ['a', 'b', 'c'])
})

test('a book never shuffles and never repeats', () => {
  const book = track('b1', { mediaType: 'audiobook' })
  const song = track('s1', { mediaType: 'music' })
  assert.equal(shouldShuffleIncoming('album', book), false)
  assert.equal(shouldShuffleIncoming('album', song), true)
  assert.equal(shouldShuffleIncoming('album', undefined), true)
  assert.equal(shouldShuffleIncoming('all', song), false)
  assert.equal(shouldShuffleIncoming('off', song), false)
  assert.equal(shuffleModeForTrack('all', book), 'off')
  assert.equal(shuffleModeForTrack('all', song), 'all')
  assert.equal(repeatModeForTrack('one', book), 'off')
  assert.equal(repeatModeForTrack('one', song), 'one')
  assert.equal(repeatModeForTrack('one', null), 'one')
})

test('the sleep badge rounds up and never reads zero', () => {
  const now = 1_000_000
  assert.equal(sleepMinutesLeft(now + 29 * 60000 + 1, now), 30)
  assert.equal(sleepMinutesLeft(now + 60000, now), 1)
  assert.equal(sleepMinutesLeft(now + 5000, now), 1)
  assert.equal(sleepMinutesLeft(now - 5000, now), 1)
})

test('the sleep timer counts minutes from now', () => {
  const now = 1_000_000
  assert.deepEqual(sleepTimerFromSetting(30, now), { kind: 'minutes', endsAt: now + 1_800_000 })
  assert.deepEqual(sleepTimerFromSetting('track', now), { kind: 'track' })
  assert.equal(sleepTimerFromSetting(null, now), null)
})

test('removing a queue entry keeps the playing track where it can, and moves on when it was the one removed', () => {
  const queue = [track('a'), track('b'), track('c')]
  const ids = (result: ReturnType<typeof queueWithout>) => result && [result.queue.map((t) => t.mediaFileId), result.index]
  assert.deepEqual(ids(queueWithout(queue, 1, 0)), [['b', 'c'], 0], 'an earlier entry shifts the playing one down')
  assert.deepEqual(ids(queueWithout(queue, 1, 2)), [['a', 'b'], 1])
  assert.deepEqual(ids(queueWithout(queue, 1, 1)), [['a', 'c'], 1], 'the playing entry gives way to the one after it')
  assert.deepEqual(ids(queueWithout(queue, 2, 2)), [['a', 'b'], 1], 'the last entry gives way to the one before it')
  assert.equal(queueWithout([track('a')], 0, 0), null, 'nothing left means stop')
  assert.deepEqual(ids(queueWithout(queue, 1, 7)), [['a', 'b', 'c'], 1])
})

test('removing one copy of a track queued twice leaves the other copy in the unshuffled order', () => {
  const ordered = [track('a'), track('b'), track('a'), track('c')]
  const ids = (tracks: MusicTrack[]) => tracks.map((t) => t.mediaFileId)
  const shuffled = [track('c'), track('a'), track('b'), track('a')]
  assert.deepEqual(ids(orderedQueueWithout(ordered, shuffled, 1)), ['b', 'a', 'c'])
  assert.deepEqual(ids(orderedQueueWithout(ordered, shuffled, 3)), ['a', 'b', 'c'])
  assert.deepEqual(ids(orderedQueueWithout(ordered, ordered, 2)), ['a', 'b', 'c'], 'an unshuffled queue loses the very entry')
  assert.deepEqual(ids(orderedQueueWithout([track('b')], shuffled, 1)), ['b'], 'a track the order never held changes nothing')
})

test('an album plays in disc and track order with the fields the car and the lock screen show', () => {
  const tracks = albumToTracks({
    id: 'album', title: 'Album', album_artist: 'Band', release_date: '1999-05-01', poster_url: '/p.jpg', library_id: 'lib', media_type: 'music',
    files: [
      { id: 'd2t1', track_number: 1, disc_number: 2, title: 'Second disc' },
      { id: 'd1t2', track_number: 2, disc_number: 1, artist: 'Guest', replaygain_track_gain: -3, replaygain_album_gain: null },
      { id: 'd1t1', track_number: 1, file_path: '/music/Band/01_Opening_Song.flac', duration_seconds: 200 },
    ],
  })
  assert.deepEqual(tracks.map((t) => t.mediaFileId), ['d1t1', 'd1t2', 'd2t1'])
  assert.equal(tracks[0].trackTitle, '01 Opening Song', 'an untagged file falls back to its filename')
  assert.equal(tracks[0].artist, 'Band')
  assert.equal(tracks[1].artist, 'Guest')
  assert.equal(tracks[0].albumYear, 1999)
  assert.equal(tracks[0].durationSeconds, 200)
  assert.equal(tracks[1].replaygainTrackGain, -3)
  assert.equal(tracks[1].replaygainAlbumGain, undefined, 'a null gain is no gain rather than zero')
  assert.equal(tracks[2].libraryId, 'lib')
})

test('server tracks whose files are gone stay out of the queue', () => {
  const tracks = tracksFromApi([
    { media_file_id: 'kept', track_title: 'Kept', album_id: 'a', album_title: 'A', album_artist: 'Band', library_id: 'lib' },
    { media_file_id: 'gone', track_title: 'Gone', album_id: 'a', album_title: 'A', unavailable: true },
  ])
  assert.deepEqual(tracks.map((t) => t.mediaFileId), ['kept'])
  assert.equal(tracks[0].albumArtist, 'Band')
  assert.equal(tracks[0].libraryId, 'lib')
  assert.equal(tracks[0].mediaType, 'music')
})

test('the play order survives a shuffle of its own tracks and of the library pool the app pushed', () => {
  const album = [track('a'), track('b'), track('c')]
  const pool = [track('x'), track('b'), track('y')]
  assert.equal(orderedQueueAfter(album, album, [track('c'), track('a'), track('b')]), album)
  assert.equal(orderedQueueAfter(album, pool, pool), album)
})

// Switching shuffle off afterwards would otherwise rebuild the album the car replaced
test('a queue the car replaced becomes the play order', () => {
  const album = [track('a'), track('b'), track('c')]
  const car = [track('p'), track('q')]
  assert.deepEqual(orderedQueueAfter(album, album, car).map((t) => t.mediaFileId), ['p', 'q'])
  assert.deepEqual(orderedQueueAfter(album, album, [track('a'), track('b')]).map((t) => t.mediaFileId), ['a', 'b'])
  assert.deepEqual(orderedQueueAfter([], [], car).map((t) => t.mediaFileId), ['p', 'q'])
  assert.deepEqual(orderedQueueAfter(album, album, []), [])
})

function download(mediaId: string, overrides: Partial<DownloadedItem> = {}): DownloadedItem {
  return {
    owner: 'account', storageId: `storage-${mediaId}`, mediaId, mediaType: 'music', title: `Album ${mediaId}`, libraryId: 'lib',
    files: [], artwork: {}, status: 'ready', progress: 100, ...overrides,
  }
}

function held(mediaFileId: string, extra: Partial<DownloadedItem['files'][number]> = {}): DownloadedItem['files'][number] {
  return { mediaFileId, localPath: `matinee/${mediaFileId}.flac`, sizeBytes: 1, container: 'flac', ...extra }
}

test('shuffle all draws from the server library whenever the server listed it', () => {
  const served = [track('s1'), track('s2')]
  const result = shuffleAllPool(served, [download('a', { files: [held('d1')] })], 'lib', 'album')
  assert.equal(result.pool, served)
  assert.equal(result.mode, 'all')
})

test('shuffle all without the server draws from the music held on this device', () => {
  const downloads = [
    download('album', {
      detail: {
        id: 'album', title: 'Detail title', album_artist: 'Band', library_id: 'lib', media_type: 'music',
        files: [
          { id: 'd2', track_number: 2, title: 'Second' },
          { id: 'gone', track_number: 3, title: 'Not downloaded' },
          { id: 'd1', track_number: 1, title: 'First' },
        ],
      },
      files: [held('d1'), held('d2'), held('gone', { localPath: '' })],
    }),
    download('plain', { title: 'Saved rows only', files: [held('p1', { title: 'Row title', artist: 'Row artist', trackNumber: 1 })] }),
    download('book', { mediaType: 'audiobook', files: [held('ch1')] }),
    download('elsewhere', { libraryId: 'other', files: [held('x1')] }),
  ]
  const result = shuffleAllPool(null, downloads, 'lib', 'album')
  assert.equal(result.mode, 'all')
  assert.deepEqual(result.pool.map((t) => t.mediaFileId), ['d1', 'd2', 'p1'], 'books, other libraries and files not on the device stay out')
  assert.equal(result.pool[0].albumTitle, 'Detail title')
  assert.equal(result.pool[0].artist, 'Band')
  assert.equal(result.pool[0].albumId, 'album')
  assert.equal(result.pool[0].mediaType, 'music')
  assert.equal(result.pool[2].trackTitle, 'Row title', 'a download whose detail never arrived plays from its saved rows')
  assert.equal(result.pool[2].albumTitle, 'Saved rows only')
  assert.equal(result.pool[2].artist, 'Row artist')
  assert.deepEqual(shuffleAllPool(null, downloads, undefined, 'off').pool.map((t) => t.mediaFileId), ['d1', 'd2', 'p1', 'x1'])
})

test('shuffle all with nothing to draw from keeps the previous mode', () => {
  const book = download('book', { mediaType: 'audiobook', files: [held('ch1')] })
  assert.deepEqual(shuffleAllPool(null, [book], 'lib', 'album'), { pool: [], mode: 'album' })
  assert.deepEqual(shuffleAllPool(null, [], 'lib', 'off'), { pool: [], mode: 'off' })
  assert.deepEqual(shuffleAllPool([], [download('a', { files: [held('d1')] })], 'lib', 'off'), { pool: [], mode: 'off' })
})
