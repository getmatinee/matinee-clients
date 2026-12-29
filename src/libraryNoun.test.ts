// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The counted word of a library

import assert from 'node:assert/strict'
import test from 'node:test'
import { libraryNoun } from './libraryNoun.ts'

test('a library counts what it holds, so an album is no title', () => {
  assert.equal(libraryNoun('music'), 'albums')
  assert.equal(libraryNoun('audiobooks'), 'books')
  assert.equal(libraryNoun('home'), 'titles')
})
