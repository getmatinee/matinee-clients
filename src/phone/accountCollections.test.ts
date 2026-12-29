// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Ordering of the playlist and watchlist pages, where pinned entries stay on top

import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('../api.ts', { exports: { request: async () => ({}) } })

const {
  coverChoices,
  isCollectionSort,
  pinnedFirst,
  playableTracks,
  sortCollection,
  toMusicTrack,
} = await import('./api/collections.ts')

const entry = (name: string, created_at: string) => ({ name, created_at })
const track = (id: string, extra: Record<string, unknown> = {}) => ({ media_file_id: id, track_title: id, album_id: 'album', album_title: 'Album', ...extra })

test('collections sort by name either way or newest first', () => {
  const items = [entry('b', '2024-01-02'), entry('a', '2024-01-01'), entry('c', '2024-01-03')]
  assert.deepEqual(sortCollection(items, 'title_asc').map((item) => item.name), ['a', 'b', 'c'])
  assert.deepEqual(sortCollection(items, 'title_desc').map((item) => item.name), ['c', 'b', 'a'])
  assert.deepEqual(sortCollection(items, 'created_at_desc').map((item) => item.name), ['c', 'b', 'a'])
  assert.deepEqual(items.map((item) => item.name), ['b', 'a', 'c'])
})

test('pinned entries stay first whatever the sort', () => {
  const items = [entry('b', '2024-01-02'), entry('Favorites', '2020-01-01'), entry('a', '2024-01-01')]
  const sorted = pinnedFirst(items, (item) => item.name === 'Favorites', 'title_desc')
  assert.deepEqual(sorted.map((item) => item.name), ['Favorites', 'b', 'a'])
})

test('only the three collection orders count as a stored sort', () => {
  assert.equal(isCollectionSort('created_at_desc'), true)
  assert.equal(isCollectionSort('rating_desc'), false)
  assert.equal(isCollectionSort(null), false)
})

test('the play queue leaves out tracks whose file is gone', () => {
  assert.deepEqual(playableTracks([track('a'), track('b', { unavailable: true })]).map((item) => item.media_file_id), ['a'])
})

test('a server track reaches the player as music with its gains', () => {
  const queued = toMusicTrack(track('a', { replaygain_track_gain: -3.5, replaygain_album_gain: null, duration_seconds: 200 }))
  assert.equal(queued.mediaFileId, 'a')
  assert.equal(queued.mediaType, 'music')
  assert.equal(queued.replaygainTrackGain, -3.5)
  assert.equal(queued.replaygainAlbumGain, undefined)
  assert.equal(queued.durationSeconds, 200)
})

test('cover choices list each album artwork once in track order', () => {
  const choices = coverChoices([
    track('a', { poster_url: '/p/1', album_title: 'One' }),
    track('b', { poster_url: '/p/1', album_title: 'One' }),
    track('c'),
    track('d', { poster_url: '/p/2', album_title: '' }),
  ])
  assert.deepEqual(choices, [{ url: '/p/1', title: 'One' }, { url: '/p/2', title: 'd' }])
})
