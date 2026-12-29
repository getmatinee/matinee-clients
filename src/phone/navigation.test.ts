// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for links between tabs and the pages above them

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { pageNames } from './navigation.ts'

const screens = join(dirname(fileURLToPath(import.meta.url)), 'screens')
const aboveTabs = ['PlayerScreen', 'NowPlayingScreen', 'ConnectTvScreen', 'ProfilesScreen', 'LoginScreen']

// Finds the calls on a screen's own navigation whose target is a page of a tab, also where a condition picks the name
function directPageCalls(text: string): string[] {
  const call = new RegExp(`navigation\\.(?:navigate|push|replace|popTo)\\([^,)]*'(?:${pageNames.join('|')})'`, 'g')
  return [...text.matchAll(call)].map((match) => match[0])
}

test('a screen above the tabs never opens a page of a tab through its own navigation', () => {
  for (const name of aboveTabs) {
    assert.deepEqual(directPageCalls(readFileSync(join(screens, `${name}.tsx`), 'utf8')), [], name)
  }
})

test('the check sees a plain call and a name picked by a condition', () => {
  assert.equal(directPageCalls("navigation.popTo('Series', { mediaId })").length, 1)
  assert.equal(directPageCalls("navigation.replace(book ? 'Audiobook' : 'Album', { mediaId })").length, 1)
  assert.equal(directPageCalls("navigation.navigate('Profiles', { pending })").length, 0)
  assert.equal(directPageCalls("leaveForPage(StackActions.push('Album', { mediaId }))").length, 0)
})
