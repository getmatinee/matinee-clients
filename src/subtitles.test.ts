// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for reading, styling and shifting subtitles

import assert from 'node:assert/strict'
import test from 'node:test'
import { cueLook, normalCueSize, parseSubtitleAppearance } from './subtitleAppearance.ts'
import { cuesActiveAt, formatSubtitleOffset, stepSubtitleOffset } from './subtitleCues.ts'
import { parseMediaFileTracks, subtitleOffsetOf } from './mediaFileTracks.ts'
import { parseWebVtt } from './webvtt.ts'

const VTT = `WEBVTT

NOTE a comment block

1
00:00:02.000 --> 00:00:04.500
<i>Hold</i> the <b>door</b> &amp; wait

00:00:08.000 --> 00:00:10.000 line:0
SIGN AT THE TOP

00:01:00.000 --> 00:00:59.000
broken times

00:22.000 --> 00:24.000 line:90% align:center
<v Anna>Second line one
and line two
`

test('a WebVTT track keeps italics, bold, line breaks and the cues pinned to the top', () => {
  const cues = parseWebVtt(VTT)
  assert.equal(cues.length, 3, 'the cue that ends before it starts is dropped')
  assert.deepEqual(cues[0].lines, [[
    { text: 'Hold', italic: true, bold: false },
    { text: ' the ', italic: false, bold: false },
    { text: 'door', italic: false, bold: true },
    { text: ' & wait', italic: false, bold: false },
  ]])
  assert.equal(cues[1].placement, 'top')
  assert.equal(cues[2].placement, 'bottom')
  assert.equal(cues[2].startTime, 22)
  assert.deepEqual(cues[2].lines.map((line) => line.map((span) => span.text).join('')), ['Second line one', 'and line two'])
})

test('a positive offset shows a cue later, a negative one earlier', () => {
  const cues = parseWebVtt(VTT)
  assert.deepEqual(cuesActiveAt(cues, 3, 0).map((cue) => cue.startTime), [2])
  assert.deepEqual(cuesActiveAt(cues, 3, 1.5), [], 'shown 1.5 s later, the cue at 2 s is not due at 3 s')
  assert.deepEqual(cuesActiveAt(cues, 4.4, 1.5).map((cue) => cue.startTime), [2])
  assert.deepEqual(cuesActiveAt(cues, 0.5, -1.25).map((cue) => cue.startTime), [], 'shown 1.25 s earlier it starts at 0.75 s')
  assert.deepEqual(cuesActiveAt(cues, 0.8, -1.25).map((cue) => cue.startTime), [2])
})

test('the offset moves in quarter seconds within five minutes and reads as signed seconds', () => {
  assert.equal(stepSubtitleOffset(0, 1), 250)
  assert.equal(stepSubtitleOffset(-250, -4), -1250)
  assert.equal(stepSubtitleOffset(299_900, 1), 300_000)
  assert.equal(formatSubtitleOffset(1250), '+1.25 s')
  assert.equal(formatSubtitleOffset(-500), '-0.50 s')
  assert.equal(subtitleOffsetOf('-1250'), -1250)
  assert.equal(subtitleOffsetOf(900_000), 300_000)
  assert.equal(subtitleOffsetOf('soon'), 0)
})

test('the appearance follows the web values, and an unknown value reads as the default', () => {
  assert.deepEqual(parseSubtitleAppearance({ subtitle_size: 'huge', subtitle_color: 'yellow', subtitle_background: 'neon' }), {
    subtitle_size: 'medium', subtitle_color: 'yellow', subtitle_background: 'translucent',
  })
  const base = normalCueSize(800, 450)
  assert.equal(base, 20, 'a 16:9 stage of 800 points is one fortieth of its width')
  assert.equal(normalCueSize(300, 168.75, 9.6), 9.6, 'a small preview keeps the floor it is given')
  const large = cueLook({ subtitle_size: 'large', subtitle_color: 'yellow', subtitle_background: 'solid' }, base)
  assert.equal(large.size, 25)
  assert.equal(large.color, '#FFE45C')
  assert.deepEqual(large.box, { color: '#000000', paddingHorizontal: 10, paddingVertical: 3, radius: 8 })
  const outline = cueLook({ subtitle_size: 'small', subtitle_color: 'cyan', subtitle_background: 'outline' }, base)
  assert.equal(outline.size, 16)
  assert.equal(outline.box, null)
  assert.equal(outline.outline, true)
  assert.equal(outline.paddingHorizontal, 3)
  assert.equal(cueLook(parseSubtitleAppearance({}), base).box?.color, 'rgba(0, 0, 0, 0.7)')
})

test('the /tracks answer a download keeps carries its chapters and the subtitle offset', () => {
  const tracks = parseMediaFileTracks({
    audio_tracks: [{ language: 'en' }],
    chapters: [{ start: 0, end: 20, title: ' Opening ' }, { start: 20, end: 20, title: 'empty' }, { start: 20, end: 50, title: '' }],
    subtitle_offset_ms: -750,
  })
  assert.deepEqual(tracks.chapters, [{ start: 0, end: 20, title: 'Opening' }, { start: 20, end: 50, title: '' }])
  assert.equal(tracks.subtitleOffsetMs, -750)
  assert.deepEqual(parseMediaFileTracks(undefined).chapters, [], 'a download saved by an older server has none')
})
