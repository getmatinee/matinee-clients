// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests which gain a queue picks and that leveling never amplifies

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { replayGainDb, replayGainFactor } from './replayGain'

const current = { albumId: 'album-1', replaygainTrackGain: -8, replaygainAlbumGain: -4 }
const sameAlbum = [current, { albumId: 'album-1', replaygainTrackGain: -2, replaygainAlbumGain: -4 }]
const mixed = [current, { albumId: 'album-2', replaygainTrackGain: -1, replaygainAlbumGain: -3 }]

test('a whole album is levelled by its album gain', () => {
  assert.equal(replayGainDb(sameAlbum, current, true), -4)
})

test('a mixed queue is levelled per track', () => {
  assert.equal(replayGainDb(mixed, current, true), -8)
})

test('the setting off or no current track means no gain', () => {
  assert.equal(replayGainDb(sameAlbum, current, false), null)
  assert.equal(replayGainDb(sameAlbum, null, true), null)
})

test('a missing gain falls back to the other one', () => {
  const albumOnly = { albumId: 'album-1', replaygainAlbumGain: -6 }
  assert.equal(replayGainDb([albumOnly, { albumId: 'album-2' }], albumOnly, true), -6)
  const trackOnly = { albumId: 'album-1', replaygainTrackGain: -5 }
  assert.equal(replayGainDb([trackOnly], trackOnly, true), -5)
  assert.equal(replayGainDb([{ albumId: 'album-1' }], { albumId: 'album-1' }, true), null)
})

test('the factor attenuates and never amplifies', () => {
  assert.equal(replayGainFactor(null), 1)
  assert.equal(replayGainFactor(3), 1)
  assert.ok(Math.abs(replayGainFactor(-6) - 0.501) < 0.001)
})
