// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Audio stays square on its own, and a video title only where the server announces its cover as square

import assert from 'node:assert/strict'
import test from 'node:test'
import { hasSquareCover, isSquareLibrary } from './coverShape.ts'

test('audio covers are square and video covers are posters', () => {
  for (const kind of ['music', 'audiobook']) assert.equal(hasSquareCover({ media_type: kind }), true, kind)
  for (const kind of ['movie', 'tv_series', 'documentary_series', 'other']) assert.equal(hasSquareCover({ media_type: kind }), false, kind)
})

test('a series is square when the server says so', () => {
  assert.equal(hasSquareCover({ media_type: 'tv_series', square_poster: true }), true)
  assert.equal(hasSquareCover({ media_type: 'tv_series', square_poster: false }), false)
})

test('a library is square by its type or by its plugin', () => {
  assert.equal(isSquareLibrary({ library_type: 'music' }), true)
  assert.equal(isSquareLibrary({ library_type: 'audiobooks' }), true)
  assert.equal(isSquareLibrary({ library_type: 'tv' }), false)
  assert.equal(isSquareLibrary({ library_type: 'tv', square_posters: true }), true)
})
