// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The /tracks answer of a media file with its chapters and the account's subtitle offset, read the same way online and from a download

import { parseChapters } from './chapters'
import type { MediaFileAudioTrack, MediaFileSubtitleTrack, MediaFileTracks } from './api'
import { SUBTITLE_OFFSET_LIMIT_MS } from './subtitleCues'

// Whole milliseconds inside the five minutes the server stores, and zero for anything else
export function subtitleOffsetOf(value: unknown): number {
  const offset = Math.round(Number(value))
  if (!Number.isFinite(offset)) return 0
  return Math.max(-SUBTITLE_OFFSET_LIMIT_MS, Math.min(SUBTITLE_OFFSET_LIMIT_MS, offset))
}

// The /tracks answer, also as the phone stores it with a download
export function parseMediaFileTracks(data: unknown): MediaFileTracks {
  const answer = (data && typeof data === 'object' ? data : {}) as {
    audio_tracks?: MediaFileAudioTrack[]
    subtitle_tracks?: MediaFileSubtitleTrack[]
    defaults?: { audio_language?: string; subtitle_language?: string; subtitle_forced?: boolean }
    series_media_id?: string
    chapters?: unknown
    subtitle_offset_ms?: unknown
  }
  return {
    audioTracks: Array.isArray(answer.audio_tracks) ? answer.audio_tracks : [],
    subtitleTracks: Array.isArray(answer.subtitle_tracks) ? answer.subtitle_tracks : [],
    defaults: {
      audioLanguage: answer.defaults?.audio_language || '',
      subtitleLanguage: answer.defaults?.subtitle_language || '',
      subtitleForced: Boolean(answer.defaults?.subtitle_forced),
    },
    seriesMediaId: typeof answer.series_media_id === 'string' ? answer.series_media_id : '',
    chapters: parseChapters(answer.chapters),
    subtitleOffsetMs: subtitleOffsetOf(answer.subtitle_offset_ms),
  }
}
