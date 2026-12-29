// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for messages while playback starts

import assert from 'node:assert/strict'
import test from 'node:test'
import { giveUpKey, PICTURE_DUE_SECONDS, secondsHeard, waitingKey } from './startText.ts'

test('only a slow first picture of a converted stream names the conversion', () => {
  assert.equal(waitingKey({ hls: true, slow: true, pictured: false }), 'player.converting')
  assert.equal(waitingKey({ hls: true, slow: false, pictured: false }), null)
  assert.equal(waitingKey({ hls: false, slow: true, pictured: false }), null, 'direct play converts nothing')
  assert.equal(waitingKey({ hls: true, slow: true, pictured: true }), null, 'a stall in the middle of a film is not its start')
})

test('a stream that gave up names the conversion only while the server answers', () => {
  assert.equal(giveUpKey(true, true), 'player.transcodeFailed')
  assert.equal(giveUpKey(true, false), 'player.startFailed')
  assert.equal(giveUpKey(false, true), 'player.startFailed')
})

test('sound that plays without a picture is counted, and the jump to the resume point is not', () => {
  let heard = secondsHeard(0, 0, 1200)
  assert.equal(heard, 0, 'a resumed film has not played for twenty minutes')
  heard = secondsHeard(heard, 1200, 1200)
  heard = secondsHeard(heard, 1200, 1201)
  assert.ok(heard < PICTURE_DUE_SECONDS)
  heard = secondsHeard(heard, 1201, 1202)
  assert.ok(heard >= PICTURE_DUE_SECONDS)
})
