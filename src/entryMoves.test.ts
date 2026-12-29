// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the moves a remote offers for one entry of a manually ordered list

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entryMoves } from './entryMoves.ts'

const offered = (index: number, count: number) => entryMoves(index, count).map((move) => `${move.label.replace('common.', '')} ${move.to}`).join(', ')

test('an entry is offered only the places it can reach', () => {
  const cases: Array<{ name: string; index: number; count: number; want: string }> = [
    { name: 'the first of several can only go down', index: 0, count: 4, want: 'moveDown 1' },
    { name: 'the second goes up or down, and up already is the top', index: 1, count: 4, want: 'moveUp 0, moveDown 2' },
    { name: 'one in the middle goes up, down or to the top', index: 2, count: 4, want: 'moveUp 1, moveDown 3, moveToTop 0' },
    { name: 'the last goes up or to the top', index: 3, count: 4, want: 'moveUp 2, moveToTop 0' },
    { name: 'the only entry stays where it is', index: 0, count: 1, want: '' },
    { name: 'an entry that is not there has no moves', index: -1, count: 4, want: '' },
  ]
  for (const c of cases) {
    assert.equal(offered(c.index, c.count), c.want, c.name)
  }
})
