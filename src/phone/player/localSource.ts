// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Turns a downloaded file into what the video player plays, the file uri, its WebVTT subtitles, the tracks it was saved with and where it resumes

import type { MediaFilePlaybackState, MediaFileTracks, SideloadedSubtitle } from '../../api'
import { apiErrorStatus } from '../../apiError'
import { parseMediaFileTracks } from '../../mediaFileTracks'
import type { Chapter } from '../../chapters'
import type { DownloadedFile } from '../../offline'
import { knownPercent } from '../../offline/deviceStates'
import type { MediaPart } from '../../partTimeline'
import type { PlaybackState } from '../../playbackProgress'
import type { QueuedProgress } from '../../progressQueueCore'

export interface LocalStream {
  url: string
  hls: false
  subtitles: SideloadedSubtitle[]
  subtitlePaths: string[]
  sourceHeight: number | null
  durationSeconds?: number
  chapters: Chapter[]
  subtitleOffsetMs: number
  damagedAtSeconds: null
}

// The catalog stores paths under the data root and hands out the file's uri only, so a subtitle beside it takes the same root
export function siblingUri(fileUri: string, filePath: string, otherPath: string): string | null {
  if (!otherPath) return null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(otherPath)) return otherPath
  if (otherPath.startsWith('/')) return `file://${encodeURI(otherPath)}`
  if (filePath && fileUri.endsWith(filePath)) return fileUri.slice(0, fileUri.length - filePath.length) + otherPath
  const encoded = encodeURI(filePath)
  if (filePath && fileUri.endsWith(encoded)) return fileUri.slice(0, fileUri.length - encoded.length) + encodeURI(otherPath)
  return null
}

// Subtitles whose file is missing or whose path cannot be placed are left out rather than failing the video
export function localStream(file: DownloadedFile, uri: string): LocalStream {
  const subtitles: SideloadedSubtitle[] = []
  const subtitlePaths: string[] = []
  for (const subtitle of file.subtitles ?? []) {
    const subtitleUri = siblingUri(uri, file.localPath, subtitle.localPath)
    if (!subtitleUri) continue
    subtitlePaths.push(subtitle.localPath)
    subtitles.push({
      index: subtitles.length,
      language: subtitle.language || 'und',
      title: subtitle.title ?? '',
      forced: Boolean(subtitle.forced),
      uri: subtitleUri,
      cueUri: null,
    })
  }
  const saved = parseMediaFileTracks(file.tracks)
  return {
    url: uri,
    hls: false,
    subtitles,
    subtitlePaths,
    sourceHeight: file.maxHeight && file.maxHeight > 0 ? file.maxHeight : null,
    durationSeconds: file.durationSeconds,
    chapters: saved.chapters,
    subtitleOffsetMs: saved.subtitleOffsetMs,
    damagedAtSeconds: null,
  }
}

// Reads the /tracks answer saved with the download. Only WebVTT files on the device can play as subtitles
export function localTracks(file: DownloadedFile): MediaFileTracks {
  const saved = parseMediaFileTracks(file.tracks)
  const stored = file.tracks && typeof file.tracks === 'object' ? (file.tracks as { defaults?: { audio_language?: unknown } }) : {}
  return {
    ...saved,
    subtitleTracks: [],
    defaults: {
      ...saved.defaults,
      audioLanguage: typeof stored.defaults?.audio_language === 'string' ? saved.defaults.audioLanguage : file.audioLang ?? '',
    },
  }
}

const LOCAL_RESUME_TIMEOUT_MS = 2500

interface ResumeSources {
  queued: (fileId: string) => Promise<QueuedProgress | undefined>
  server: ((fileId: string) => Promise<PlaybackState>) | null
  remembered: (fileId: string) => Promise<PlaybackState | undefined>
}

// Progress that was not sent yet is newer than the one from the server. A watched entry starts over
export async function downloadResumeState(fileId: string, sources: ResumeSources, timeoutMs = LOCAL_RESUME_TIMEOUT_MS): Promise<PlaybackState | null> {
  const entry = await sources.queued(fileId).catch(() => undefined)
  if (entry) return entry
  const remembered = () => sources.remembered(fileId).then((state) => state ?? null, () => null)
  if (!sources.server) return remembered()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs) })
  // Refusals below 500 are still the server's answer. Silence and a gateway's error fall back to the device, as the progress report reads them
  const answer = sources.server(fileId).then(
    (state) => ({ state }),
    (err) => ((apiErrorStatus(err) ?? 500) >= 500 ? null : { state: null }),
  )
  try {
    const answered = await Promise.race([answer, timeout])
    return answered ? answered.state : await remembered()
  } finally {
    clearTimeout(timer)
  }
}

// Builds the states the server would send, so an offline page shows the right resume label
export function devicePartStates(parts: MediaPart[], known: Array<PlaybackState | null | undefined>): MediaFilePlaybackState[] {
  const rows: MediaFilePlaybackState[] = []
  parts.forEach((part, index) => {
    const state = known[index]
    const seconds = Math.max(0, state?.current_time_seconds ?? 0)
    if (!state || (!state.watched && seconds <= 0)) return
    rows.push({ media_file_id: part.id, current_time_seconds: seconds, watched: state.watched, progress_percent: knownPercent(state, part.durationSeconds) })
  })
  return rows
}
