// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Landing place of a dragged row, the rows that make room for it and the scrolling at the edges of the list

import assert from 'node:assert/strict'
import test from 'node:test'
import { moveItem } from '../reorder.ts'
import { dropIndex, edgeScroll, rowShift } from './components/collections/dragOrder.ts'

test('a row lands on the place its middle has reached and never outside the list', () => {
  for (const [from, offset, want] of [[2, 0, 2], [2, 31, 2], [2, 33, 3], [2, -33, 1], [2, 4000, 4], [2, -4000, 0]]) {
    assert.equal(dropIndex(from, offset, 64, 5), want, `${from} by ${offset}`)
  }
})

test('the rows stand where the new order puts them before the finger lets go', () => {
  const rows = ['a', 'b', 'c', 'd', 'e']
  for (let from = 0; from < rows.length; from++) {
    for (let to = 0; to < rows.length; to++) {
      const next = moveItem(rows, from, to)
      rows.forEach((row, index) => {
        if (index !== from) assert.equal(index + rowShift(index, from, to), next.indexOf(row), `${row} while ${from} goes to ${to}`)
      })
    }
  }
})

test('the list scrolls only near its edges and faster towards them', () => {
  assert.equal(edgeScroll(300, 100, 700, 60, 12), 0)
  assert.equal(edgeScroll(130, 100, 700, 60, 12), -6)
  assert.equal(edgeScroll(670, 100, 700, 60, 12), 6)
  assert.equal(edgeScroll(900, 100, 700, 60, 12), 12)
})
