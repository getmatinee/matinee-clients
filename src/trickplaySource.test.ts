// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The next file id arrives one render before its stream, and pairing it with the old stream's token is a refused request

import assert from 'node:assert/strict'
import test from 'node:test'
import { trickplaySource } from './trickplaySource.ts'

test('previews are only requested for the file whose token authorizes them', () => {
  const stream = { fileId: 'episode-1', url: 'https://host/api/stream/s1/master.m3u8?token=tok%2B1' }
  const cases: Array<[string, typeof stream | null, string, { fileId: string; token: string } | null]> = [
    ['the stream of the current file hands over its token', stream, 'episode-1', { fileId: 'episode-1', token: 'tok+1' }],
    ['the previous episode\'s stream is not paired with the next file', stream, 'episode-2', null],
    ['a stream without a token asks for nothing', { fileId: 'episode-1', url: 'https://host/api/stream/play' }, 'episode-1', null],
    ['no stream asks for nothing', null, 'episode-1', null],
  ]
  for (const [name, source, current, want] of cases) {
    assert.deepEqual(trickplaySource(source, current), want, name)
  }
})
