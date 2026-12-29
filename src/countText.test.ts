// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for singular and plural counts

import assert from 'node:assert/strict'
import test from 'node:test'
import { t as translate } from './i18n.ts'
import { countText } from './countText.ts'

const words = (key: string, vars?: Record<string, string>) => (vars ? `${key}:${Object.values(vars).join()}` : key)

test('a count of one reads in the singular and every other count in the plural with its number', () => {
  for (const [noun, one, many] of [
    ['episodes', 'seriesDetail.episodesCountOne', 'seriesDetail.episodesCount'],
    ['seasons', 'seriesDetail.seasonsCountOne', 'seriesDetail.seasonsCount'],
    ['years', 'seriesDetail.yearsCountOne', 'seriesDetail.yearsCount'],
    ['tracks', 'playlists.trackCountOne', 'playlists.trackCount'],
    ['titles', 'personDetail.titlesCountOne', 'personDetail.titlesCount'],
    ['albums', 'artists.albumsCountOne', 'artists.albumsCount'],
    ['artists', 'artists.countOne', 'artists.count'],
    ['items', 'watchlist.itemCountOne', 'watchlist.itemCount'],
    ['chapters', 'audiobook.chaptersCountOne', 'audiobook.chaptersCount'],
    ['books', 'audiobooks.bookCountOne', 'audiobooks.bookCount'],
  ] as const) {
    assert.equal(countText(words, noun, 1), one)
    assert.equal(countText(words, noun, 0), `${many}:0`)
    assert.equal(countText(words, noun, 12), `${many}:12`)
    for (const key of [one, many]) assert.notEqual(translate(key), key, `${key} is in the catalog`)
    assert.ok(translate(one).startsWith('1 '), `${one} names one`)
  }
})
