// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Drives the scroll retry against a list that refuses unmeasured rows the way VirtualizedList does

import assert from 'node:assert/strict'
import test from 'node:test'
import { retryScrollToIndex } from './listScroll.ts'

type Scroll = { index: number; viewPosition?: number; animated?: boolean }

// Measures the rows after one it scrolled to when grows is set, and refuses any row beyond the measured ones
function fakeList(measured: number, count: number, grows = true) {
  const scrolls: Scroll[] = []
  const ref: { current: { scrollToIndex(params: Scroll): void } | null } = { current: null }
  const state = { measured, count }
  ref.current = {
    scrollToIndex(params) {
      if (params.index >= state.count) throw new Error('scrollToIndex out of range')
      if (params.index > state.measured) {
        retryScrollToIndex(ref, { index: params.index, highestMeasuredFrameIndex: state.measured }, 0.5)
        return
      }
      scrolls.push(params)
      if (grows) state.measured = Math.min(state.count - 1, params.index + 6)
    },
  }
  return { ref, scrolls, state }
}

test('a refused row is scrolled into view once the rows before it have rendered', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const list = fakeList(4, 40)
  list.ref.current!.scrollToIndex({ index: 8, viewPosition: 0.5, animated: true })
  assert.deepEqual(list.scrolls, [{ index: 4, viewPosition: 0.5, animated: false }])
  t.mock.timers.tick(100)
  assert.deepEqual(list.scrolls.at(-1), { index: 8, viewPosition: 0.5, animated: true })
})

test('a row that never gets measured stops after three attempts', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const list = fakeList(4, 40, false)
  list.ref.current!.scrollToIndex({ index: 30, viewPosition: 0.5, animated: true })
  for (let step = 0; step < 10; step++) t.mock.timers.tick(100)
  assert.equal(list.scrolls.length, 3)
  assert.ok(list.scrolls.every((scroll) => scroll.index === 4))
})

test('a list that unmounted or shrank before the retry is left alone', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const gone = fakeList(4, 40)
  gone.ref.current!.scrollToIndex({ index: 8, viewPosition: 0.5, animated: true })
  gone.ref.current = null
  t.mock.timers.tick(100)
  assert.equal(gone.scrolls.length, 1)
  const shrunk = fakeList(4, 40)
  shrunk.ref.current!.scrollToIndex({ index: 8, viewPosition: 0.5, animated: true })
  shrunk.state.count = 2
  assert.doesNotThrow(() => t.mock.timers.tick(100))
  assert.equal(shrunk.scrolls.length, 1)
})
