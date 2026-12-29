// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for files that are unavailable

import assert from 'node:assert/strict'
import test from 'node:test'

import { allFilesUnavailable, anyFileUnavailable, fileUnavailable, mediaParts } from './mediaFiles.ts'

test('a file counts as unavailable only once missing_since is set', () => {
  assert.equal(fileUnavailable({ missing_since: '2026-09-01T10:00:00Z' }), true)
  assert.equal(fileUnavailable({}), false)
  assert.equal(fileUnavailable({ missing_since: null }), false)
  assert.equal(fileUnavailable(undefined), false)
})

test('one gone part makes the whole title unplayable', () => {
  const files = [{}, { missing_since: '2026-09-01T10:00:00Z' }]
  assert.equal(anyFileUnavailable(files), true)
  assert.equal(allFilesUnavailable(files), false)
})

test('a title is unavailable when every file is gone', () => {
  assert.equal(allFilesUnavailable([{ missing_since: '2026-09-01T10:00:00Z' }]), true)
  assert.equal(allFilesUnavailable([{}]), false)
})

// Episode payloads carry missing_since themselves rather than a file list
test('an episode payload is read by the same rule', () => {
  assert.equal(fileUnavailable({ missing_since: '2026-09-01T10:00:00Z' }), true)
  assert.equal(fileUnavailable({}), false)
})

test('a title without files is neither playable nor unavailable', () => {
  assert.equal(allFilesUnavailable([]), false)
  assert.equal(allFilesUnavailable(null), false)
  assert.equal(anyFileUnavailable([]), false)
  assert.equal(anyFileUnavailable(undefined), false)
})

test('a file without an id never becomes a part the player would try to open', () => {
  const parts = mediaParts({ files: [{ id: 'one', duration_seconds: 60 }, { duration_seconds: 30 }, { id: 'two', duration_seconds: 90 }] as never })
  assert.deepEqual(parts.map((part) => part.id), ['one', 'two'])
})
