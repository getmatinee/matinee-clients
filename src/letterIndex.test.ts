// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the letter index of the jump bar

import assert from 'node:assert/strict'
import test from 'node:test'

import { jumpRow, lettersQuery, mergeLetterIndex } from './letterIndex.ts'

test('a library grid asks for the /media listing it pages, with its genre', () => {
  assert.deepEqual(lettersQuery({ libraryId: 'lib-1', grouped: false, genre: 'Drama' }), {
    library_id: 'lib-1',
    genre: 'Drama',
    sort: 'title',
    order: 'asc',
  })
  assert.deepEqual(lettersQuery({ libraryId: 'lib-2', grouped: false }), {
    library_id: 'lib-2',
    sort: 'title',
    order: 'asc',
  })
})

test('the grouped audiobook grid is named and keeps its genre filter', () => {
  assert.deepEqual(lettersQuery({ libraryId: 'lib-3', grouped: true, genre: 'Drama' }), {
    listing: 'book_series',
    library_id: 'lib-3',
    genre: 'Drama',
    sort: 'title',
    order: 'asc',
  })
})

test('the server index wins over the loaded pages and enables unloaded letters', () => {
  const loaded = new Map([
    ['A', 0],
    ['C', 1],
  ])
  const merged = mergeLetterIndex(
    [
      { letter: 'A', index: 0 },
      { letter: 'C', index: 1 },
      { letter: 'Z', index: 900 },
    ],
    loaded,
  )
  assert.equal(merged.get('Z'), 900)
  assert.equal(merged.get('C'), 1)
  assert.equal(merged.size, 3)
})

test('without a server index the loaded pages decide', () => {
  const loaded = new Map([['A', 0]])
  assert.equal(mergeLetterIndex(null, loaded), loaded)
  assert.equal(mergeLetterIndex([], loaded), loaded)
})

test('a jump lands on its row once loaded and waits while the target is past the pages', () => {
  assert.equal(jumpRow(13, 500, 6), 2)
  assert.equal(jumpRow(499, 500, 6), 83)
  assert.equal(jumpRow(500, 500, 6), null)
  assert.equal(jumpRow(undefined, 500, 6), null)
})
