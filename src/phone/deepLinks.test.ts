// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for matinee links

import assert from 'node:assert/strict'
import test from 'node:test'

import { launchLink, stateFromPath } from './deepLinks.ts'

function inTab(tab: string, ...pages: object[]) {
  return { routes: [{ name: 'Tabs', state: { routes: [{ name: tab, state: { routes: pages } }] } }] }
}

const cases = [
  { name: 'the download notification opens the downloads tab', path: 'downloads', want: inTab('Downloads', { name: 'Start' }) },
  { name: 'a search link carries its query into the search tab', path: 'search?q=star%20wars', want: inTab('Search', { name: 'Start', params: { query: 'star wars' } }) },
  { name: 'a search link without a query opens the empty search', path: 'search', want: inTab('Search', { name: 'Start', params: undefined }) },
  { name: 'a link with a pairing code opens nothing, since a TV is signed in by its QR code', path: 'pair?code=ABCD-1234', want: undefined },
  { name: 'a series link opens the series page inside the home tab, so the tab bar stays', path: '/tv/detail?id=s1', want: inTab('Home', { name: 'Start' }, { name: 'Series', params: { mediaId: 's1' } }) },
  { name: 'a documentary link opens the movie page', path: 'documentaries/detail?id=d1', want: inTab('Home', { name: 'Start' }, { name: 'Detail', params: { mediaId: 'd1' } }) },
  { name: 'a music link opens the album page', path: 'music/detail?id=a1', want: inTab('Home', { name: 'Start' }, { name: 'Album', params: { mediaId: 'a1' } }) },
  { name: 'a person link passes the person id', path: 'people/detail?id=p1', want: inTab('Home', { name: 'Start' }, { name: 'Person', params: { personId: 'p1' } }) },
  { name: 'a detail link without an id is dropped', path: 'movies/detail', want: undefined },
  { name: 'an unknown route is dropped', path: 'settings/server', want: undefined },
]

for (const { name, path, want } of cases) {
  test(name, () => {
    assert.deepEqual(stateFromPath(path), want)
  })
}

test('the link that launched the app opens once and not again after a profile switch', async () => {
  let reads = 0
  const initial = launchLink(async () => { reads++; return 'matinee://tv/detail?id=s1' })
  assert.equal(await initial(), 'matinee://tv/detail?id=s1')
  assert.equal(initial(), null)
  assert.equal(reads, 1)
})
