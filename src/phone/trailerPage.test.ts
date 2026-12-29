// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for the trailer page

import assert from 'node:assert/strict'
import test from 'node:test'
import { trailerEmbed } from '../extras.ts'
import { TRAILER_ORIGIN, trailerMayOpen, trailerPage } from './components/video/trailerPage.ts'

test('the trailer page frames the player with a referrer policy and a well-formed address', () => {
  const embed = trailerEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  assert.ok(embed)
  const page = trailerPage(embed)
  assert.ok(page.includes('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&amp;playsinline=1&amp;rel=0"'))
  assert.ok(page.includes('referrerpolicy="strict-origin-when-cross-origin"'), 'YouTube refuses a player that sends no referrer')
  assert.ok(page.includes('allow="autoplay;'))
  assert.equal(TRAILER_ORIGIN, 'https://ch.matinee.mobile', 'the referrer is the app id and never the address of the server')
})

test('the web view opens the page and the player, and no address that would replace them', () => {
  const cases: [string, string, boolean][] = [
    ['the page itself', 'https://ch.matinee.mobile/', true],
    ['an empty frame', 'about:blank', true],
    ['the YouTube player', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1', true],
    ['the player on the main host', 'https://www.youtube.com/embed/dQw4w9WgXcQ', true],
    ['the Vimeo player', 'https://player.vimeo.com/video/76979871?autoplay=1', true],
    ['the video on YouTube itself', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', false],
    ['a channel', 'https://www.youtube.com/@channel', false],
    ['the Vimeo site', 'https://vimeo.com/76979871', false],
    ['a host that only starts like the app id', 'https://ch.matinee.mobile.example.com/', false],
    ['a consent page', 'https://consent.youtube.com/m?continue=x', false],
    ['an app link', 'vnd.youtube://dQw4w9WgXcQ', false],
    ['plain http', 'http://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', false],
    ['a channel whose handle names a player host', 'https://www.youtube.com/@player.vimeo.com', false],
    ['a player host after an @ in the query', 'https://www.youtube.com/watch?v=x&u=a@player.vimeo.com', false],
    ['a player host as the user of another host', 'https://player.vimeo.com@example.com/video/1', false],
    ['a player host with a port', 'https://player.vimeo.com:8443/video/1', false],
    ['the app id as the user of another host', 'https://ch.matinee.mobile@example.com/', false],
    ['the page with a query', 'https://ch.matinee.mobile?x=1', true],
  ]
  for (const [name, url, allowed] of cases) assert.equal(trailerMayOpen(url), allowed, name)
})
