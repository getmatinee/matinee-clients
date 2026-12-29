// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Reads a WebVTT track into cues a player can draw itself, keeping the italics, the bold, the line breaks and whether the file pins a cue to the top

import { cuePlacement, type CuePlacement } from './subtitleCues'

export interface CueSpan {
  text: string
  italic: boolean
  bold: boolean
}

export interface SubtitleCue {
  startTime: number
  endTime: number
  placement: CuePlacement
  lines: CueSpan[][]
}

const TIMING = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s+-->\s+((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})(.*)$/

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '', rlm: '', quot: '"', apos: "'" }

// Seconds of hh:mm:ss.ttt or mm:ss.ttt, with a comma accepted for the SubRip habit
function parseTimestamp(value: string): number {
  const parts = value.replace(',', '.').split(':').map(Number)
  if (parts.some((part) => !Number.isFinite(part))) return NaN
  return parts.reduce((total, part) => total * 60 + part, 0)
}

// Line settings of 0 count lines from the top and -1 from the bottom, and a percentage is a share of the height
function placementOf(settings: string): CuePlacement {
  const raw = /(?:^|\s)line:([^\s,]+)/.exec(settings)?.[1]
  if (!raw) return 'bottom'
  const percent = raw.endsWith('%')
  const line = Number.parseFloat(raw)
  if (!Number.isFinite(line)) return 'bottom'
  return cuePlacement({ line, snapToLines: !percent })
}

function decode(text: string): string {
  return text.replace(/&(#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) return String.fromCharCode(Number(name.slice(1)))
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

// Only i and b change the look, every other tag such as a voice, a class or a karaoke time is dropped with its text kept
function spansOf(line: string): CueSpan[] {
  const spans: CueSpan[] = []
  let italic = 0
  let bold = 0
  for (const piece of line.split(/(<[^>]*>)/)) {
    if (!piece) continue
    const tag = /^<(\/?)([a-z]+)[^>]*>$/i.exec(piece)
    if (tag) {
      const step = tag[1] ? -1 : 1
      const name = tag[2].toLowerCase()
      if (name === 'i') italic = Math.max(0, italic + step)
      if (name === 'b') bold = Math.max(0, bold + step)
      continue
    }
    if (piece.startsWith('<')) continue
    const text = decode(piece)
    if (!text) continue
    const last = spans[spans.length - 1]
    if (last && last.italic === italic > 0 && last.bold === bold > 0) last.text += text
    else spans.push({ text, italic: italic > 0, bold: bold > 0 })
  }
  return spans
}

// Cues in file order, without a cue whose times do not parse or that has no text
export function parseWebVtt(source: string): SubtitleCue[] {
  const cues: SubtitleCue[] = []
  const blocks = source.replace(/\r\n?/g, '\n').split(/\n{2,}/)
  for (const block of blocks) {
    const lines = block.split('\n')
    const timingAt = lines.findIndex((line) => TIMING.test(line))
    if (timingAt < 0 || timingAt > 1) continue
    const match = TIMING.exec(lines[timingAt])!
    const startTime = parseTimestamp(match[1])
    const endTime = parseTimestamp(match[2])
    if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) continue
    const text = lines.slice(timingAt + 1).map(spansOf).filter((spans) => spans.some((span) => span.text.trim()))
    if (text.length === 0) continue
    cues.push({ startTime, endTime, placement: placementOf(match[3]), lines: text })
  }
  return cues.sort((a, b) => a.startTime - b.startTime)
}
