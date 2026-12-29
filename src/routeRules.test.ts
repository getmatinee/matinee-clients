// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Only a video or a new sign-in ends the music, and the cinema photo lies only behind the pages without artwork of their own

import assert from 'node:assert/strict'
import test from 'node:test'

import { showsAmbiance, stopsMusic } from './routeRules.ts'

const BROWSE = ['home', 'library', 'genre', 'bookseries', 'search', 'detail', 'series', 'album', 'actor', 'artist', 'artists', 'playlists', 'playlist', 'watchlist', 'userlist', 'settings', 'musicplayer', 'profiles', 'addprofile']

test('music plays on through every browse screen and stops for a video or the sign-in screen', () => {
  assert.deepEqual(BROWSE.filter(stopsMusic), [])
  assert.deepEqual(['player', 'connect'].map(stopsMusic), [true, true])
})

test('only the profile choice stands on the photo, and every other page is plain or brings its own picture', () => {
  assert.deepEqual([...BROWSE, 'player', 'connect', 'loading'].filter(showsAmbiance), ['profiles'])
})
