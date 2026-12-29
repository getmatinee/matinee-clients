// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the duration format

import assert from 'node:assert/strict'
import test from 'node:test'

import { formatDuration } from './format.ts'

test('under an hour stays in minutes and seconds', () => {
  assert.equal(formatDuration(90), '1:30')
  assert.equal(formatDuration(3599), '59:59')
})

test('an hour or more promotes to hours', () => {
  assert.equal(formatDuration(3600), '1:00:00')
  assert.equal(formatDuration(5400), '1:30:00')
})

test('a long audiobook keeps its hours', () => {
  assert.equal(formatDuration(36000), '10:00:00')
})

test('seconds are floored, never rounded up', () => {
  assert.equal(formatDuration(59.9), '0:59')
})

test('a value that is not a duration falls back', () => {
  assert.equal(formatDuration(null), '0:00')
  assert.equal(formatDuration(undefined), '0:00')
  assert.equal(formatDuration(NaN), '0:00')
  assert.equal(formatDuration(Infinity), '0:00')
  assert.equal(formatDuration(0), '0:00')
  assert.equal(formatDuration(-5), '0:00')
  assert.equal(formatDuration(null, { fallback: '' }), '')
})
