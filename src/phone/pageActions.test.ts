// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the action tiles

import assert from 'node:assert/strict'
import test from 'node:test'
import { albumTiles, audiobookTiles, filmTiles } from './components/pageActions.ts'

test('every page puts the download tile last', () => {
  const rows = [
    ...[true, false].flatMap((online) => [0, 1, 2].map((count) => filmTiles(online, count))),
    ...[0, 1, 2, 5].map((count) => albumTiles(count)),
    ...[true, false].flatMap((online) => [0, 1, 3].map((count) => audiobookTiles(online, count))),
  ]
  for (const row of rows) assert.equal(row.at(-1), 'download')
})

test('the film page online offers watchlist, watched and download', () => {
  assert.deepEqual(filmTiles(true, 1), ['watchlist', 'watched', 'download'])
  assert.deepEqual(filmTiles(true, 2), ['watchlist', 'watched', 'download'])
})

test('the film page offline keeps only the download tile', () => {
  assert.deepEqual(filmTiles(false, 1), ['download'])
  assert.deepEqual(filmTiles(false, 0), ['download'])
})

test('a film without a file has nothing to mark watched', () => {
  assert.deepEqual(filmTiles(true, 0), ['watchlist', 'download'])
})

test('an album offers shuffle only with more than one playable track', () => {
  assert.deepEqual(albumTiles(0), ['download'])
  assert.deepEqual(albumTiles(1), ['download'])
  assert.deepEqual(albumTiles(2), ['shuffle', 'download'])
})

test('the audiobook page online offers speed, finished and download', () => {
  assert.deepEqual(audiobookTiles(true, 3), ['speed', 'finished', 'download'])
})

test('the audiobook page offline keeps speed and download', () => {
  assert.deepEqual(audiobookTiles(false, 3), ['speed', 'download'])
})

test('an audiobook without chapters has nothing to mark finished', () => {
  assert.deepEqual(audiobookTiles(true, 0), ['speed', 'download'])
})
