// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the letters of the jump bar

import assert from 'node:assert/strict'
import test from 'node:test'

import { getRawSortLetter, getSortLetter } from './sortLetter.ts'

test('library grids skip a leading article, like the server sort does', () => {
  assert.equal(getSortLetter('The Matrix'), 'M')
  assert.equal(getSortLetter('Der Untergang'), 'U')
  assert.equal(getSortLetter("L'Avventura"), 'A')
  assert.equal(getSortLetter('I Am Legend'), 'I')
  assert.equal(getSortLetter('1917'), '#')
  assert.equal(getSortLetter(''), '#')
})

test('grouped audiobooks are sorted on the raw title, so the article counts', () => {
  assert.equal(getRawSortLetter('The Expanse'), 'T')
  assert.equal(getRawSortLetter('  die Känguru-Chroniken'), 'D')
  assert.equal(getRawSortLetter('2001'), '#')
})
