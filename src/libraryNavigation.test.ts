// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps library visits alive through detail detours and ends them at the navigation roots

import assert from 'node:assert/strict'
import test from 'node:test'
import { libraryRouteId } from './libraryNavigation'

const library = { name: 'library', library: { id: 'films' } }
const detail = { name: 'detail', back: library }

test('nested media, people and playback routes belong to the same library visit', () => {
  for (const name of ['detail', 'series', 'album', 'actor', 'artist', 'artists', 'bookseries', 'player', 'musicplayer']) {
    assert.equal(libraryRouteId({ name, back: detail }), libraryRouteId(library))
  }
})

test('home, another library and settings end the library visit', () => {
  for (const name of ['home', 'settings', 'search', 'connect', 'playlists', 'watchlist']) {
    assert.equal(libraryRouteId({ name }), null)
    assert.notEqual(libraryRouteId({ name }), libraryRouteId(detail))
  }
  assert.notEqual(libraryRouteId({ name: 'library', library: { id: 'books' } }), libraryRouteId(detail))
  assert.equal(libraryRouteId({ name: 'album', back: { name: 'home' } }), null)
})
