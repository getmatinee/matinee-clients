// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests the rule that lets the home screen keep its rows on a return from the player

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clearScreenCaches, loadedRecently, makeScreenCache } from './screenCache'

const NOW = 1_000_000

const cases: { name: string; ageMs: number; fresh: boolean }[] = [
  { name: 'a load from a moment ago is fresh', ageMs: 0, fresh: true },
  { name: 'a load just under a minute old is still fresh', ageMs: 59_999, fresh: true },
  { name: 'a load a minute old is refetched', ageMs: 60_000, fresh: false },
  { name: 'a load from long ago is refetched', ageMs: 3_600_000, fresh: false },
]
for (const { name, ageMs, fresh } of cases) {
  test(name, () => {
    assert.equal(loadedRecently(NOW - ageMs, NOW), fresh)
  })
}

test('clearing the screen caches forgets a fresh load too', () => {
  const cache = makeScreenCache<null, { loadedAt: number }>().scope()
  cache.write(null, { loadedAt: NOW })
  clearScreenCaches()
  assert.equal(cache.read(null), null)
})

test('late writers cannot restore another account or Kids Mode cache', () => {
  const store = makeScreenCache<string, string>()
  const adult = store.scope()
  adult.write('home', 'adult titles')
  clearScreenCaches()
  const child = store.scope()
  adult.write('home', 'late adult titles')
  assert.equal(child.read('home'), null)
  child.write('home', 'child titles')
  assert.equal(adult.read('home'), null)
  adult.clear()
  assert.equal(child.read('home'), 'child titles')
})
