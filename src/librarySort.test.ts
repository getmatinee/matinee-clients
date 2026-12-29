// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Covers which sort options each library type offers and what the grouped audiobook listing removes

import assert from 'node:assert/strict'
import test from 'node:test'
import { sortModesFor } from './librarySort.ts'

function values(libraryType: string, grouped = false): string[] {
  return sortModesFor(libraryType, grouped).map((mode) => mode.value)
}

test('video library types offer the full sort list', () => {
  const full = ['title_asc', 'title_desc', 'created_at_desc', 'rating_desc', 'release_desc']
  assert.deepEqual(values('movie'), full)
  assert.deepEqual(values('tv'), full)
  assert.deepEqual(values('documentary'), full)
})

test('music drops the rating sort but keeps release date', () => {
  assert.deepEqual(values('music'), ['title_asc', 'title_desc', 'created_at_desc', 'release_desc'])
})

test('audiobooks drop both rating and release date', () => {
  assert.deepEqual(values('audiobooks'), ['title_asc', 'title_desc', 'created_at_desc'])
})

test('grouped audiobooks keep only the sorts the server listing understands', () => {
  assert.deepEqual(values('audiobooks', true), ['title_asc', 'title_desc', 'created_at_desc'])
})
