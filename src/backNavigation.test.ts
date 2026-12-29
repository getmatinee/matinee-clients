// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the Back key on every route

import assert from 'node:assert/strict'
import test from 'node:test'
import { meantForEarlierPage, rootBackOf } from './backNavigation.ts'

test('Back on the home route asks on Android TV and belongs to the system on tvOS', () => {
  assert.equal(rootBackOf('home', 'android'), 'exitDialog')
  assert.equal(rootBackOf('home', 'ios'), 'pass')
})

test('"Who is watching?" at the start is the first page, so Back there leaves the app as Home does', () => {
  assert.equal(rootBackOf('profiles', 'android'), 'exitDialog')
  assert.equal(rootBackOf('profiles', 'ios'), 'pass')
})

test('every other route goes the same way on both platforms', () => {
  const routes: [string, string][] = [
    ['library', 'home'], ['settings', 'home'], ['search', 'home'], ['playlists', 'home'], ['watchlist', 'home'],
    ['detail', 'parent'], ['series', 'parent'], ['album', 'parent'], ['actor', 'parent'], ['artist', 'parent'], ['artists', 'parent'],
    ['bookseries', 'parent'], ['playlist', 'parent'], ['userlist', 'parent'], ['genre', 'parent'], ['addprofile', 'parent'],
    ['player', 'pass'], ['musicplayer', 'pass'], ['connect', 'pass'], ['loading', 'pass'],
  ]
  for (const [route, action] of routes) {
    for (const os of ['android', 'ios']) assert.equal(rootBackOf(route, os), action, `${route} on ${os}`)
  }
})

test('a press counts only for the page it was made on', () => {
  const shown = { leftAt: 1000, shownAt: 3000 }
  const cases: [string, number, number, { leftAt: number; shownAt: number }, number, boolean][] = [
    ['made on the page before and handled late', 1200, 3010, shown, 0, true],
    ['made on this page', 3100, 3110, shown, 0, false],
    ['handled before the new page is on screen', 1200, 1300, { leftAt: 1000, shownAt: 500 }, 0, true],
    ['made in the first moment, where leaving the app asks for more', 3100, 3110, shown, 600, true],
    ['made once the page was there for a while', 3700, 3710, shown, 600, false],
    ['on the first page of all', 50, 60, { leftAt: 0, shownAt: 0 }, 0, false],
    ['while a page never shows', 17_000, 17_000, { leftAt: 1000, shownAt: 500 }, 0, false],
    ['from a clock that runs far behind', 5, 90_010, { leftAt: 80_000, shownAt: 90_000 }, 0, false],
  ]
  for (const [name, pressedAt, now, page, settle, stale] of cases) assert.equal(meantForEarlierPage(pressedAt, now, page, settle), stale, name)
})
