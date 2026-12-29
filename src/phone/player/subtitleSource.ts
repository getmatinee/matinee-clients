// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Where the player's own overlay reads a text subtitle, the whole track the stream session names, or the file beside a download

import type { SideloadedSubtitle } from '../../api'

export type CueSource = { kind: 'url'; uri: string } | { kind: 'document'; path: string }

export interface SubtitleStream {
  local: boolean
  subtitles: SideloadedSubtitle[]
  subtitlePaths: string[]
}

interface CueAnswer {
  status: number
  retryAfter: string | null
  text: string
}

// The option key carries the rendition index, sub-2 for the third text track the server listed
export function renditionIndexOf(key: string): number | null {
  const match = /^sub-(\d+)$/.exec(key)
  return match ? Number(match[1]) : null
}

// The session's cue URL is the whole track on the file's own timeline for direct play and HLS alike
export function cueSourceFor(stream: SubtitleStream, key: string): CueSource | null {
  const index = renditionIndexOf(key)
  if (index == null) return null
  if (stream.local) {
    const position = stream.subtitles.findIndex((subtitle) => subtitle.index === index)
    const path = position >= 0 ? stream.subtitlePaths[position] : undefined
    return path ? { kind: 'document', path } : null
  }
  const uri = stream.subtitles.find((entry) => entry.index === index)?.cueUri
  return uri ? { kind: 'url', uri } : null
}

export interface CueReaders {
  url: (uri: string, signal: AbortSignal) => Promise<CueAnswer>
  document: (path: string) => Promise<string | null>
  wait: (ms: number, signal: AbortSignal) => Promise<void>
}

const DEFAULT_RETRY_MS = 3000
const LONGEST_RETRY_MS = 30_000
const EXTRACTION_TRIES = 10

// Retry-After in whole seconds. A date or a missing header waits the server's usual three seconds
export function retryDelayMs(retryAfter: string | null): number {
  const seconds = Number(retryAfter ?? '')
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_RETRY_MS
  return Math.min(seconds * 1000, LONGEST_RETRY_MS)
}

// Only a 200 carries cues. A 503 means the server still extracts the track, and every other answer is final, so its error body never reaches the parser
export async function readCueText(source: CueSource, readers: CueReaders, signal: AbortSignal): Promise<string> {
  if (source.kind === 'document') return (await readers.document(source.path)) ?? ''
  for (let attempt = 0; attempt < EXTRACTION_TRIES && !signal.aborted; attempt++) {
    const answer = await readers.url(source.uri, signal)
    if (answer.status === 200) return answer.text
    if (answer.status !== 503) return ''
    if (attempt + 1 < EXTRACTION_TRIES) await readers.wait(retryDelayMs(answer.retryAfter), signal)
  }
  return ''
}
