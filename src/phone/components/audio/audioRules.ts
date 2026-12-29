// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Rules behind the music and audiobook screens, kept free of React Native so the node tests load them directly

import type { AudioError, MusicTrack, ShuffleMode } from '../../../audio'
import { isAudiobookTrack } from '../../../audio/queuePolicy'
import type { DownloadRequest } from '../../../offline'
import type { FileState } from '../../api/audio'

export const NUDGE_SECONDS = 30

export function nextShuffleMode(mode: ShuffleMode): ShuffleMode {
  return mode === 'off' ? 'album' : mode === 'album' ? 'all' : 'off'
}

export function chapterStartTime(state: FileState | undefined): number {
  if (!state || state.watched) return 0
  return state.current_time_seconds ?? 0
}

interface ResumePoint {
  fileId: string | null
  startTime: number
  resuming: boolean
}

// The first unwatched chapter at its saved second, and the first chapter again once every one is watched
export function audiobookResumePoint(files: Array<{ id: string }>, states: Record<string, FileState>): ResumePoint {
  const target = files.find((file) => !states[file.id]?.watched) ?? files[0]
  if (!target) return { fileId: null, startTime: 0, resuming: false }
  const startTime = chapterStartTime(states[target.id])
  return { fileId: target.id, startTime, resuming: target.id !== files[0].id || startTime > 0 }
}

// Percent from 0 to 100, and a finished track draws no bar
export function trackProgressPercent(state: FileState | undefined): number {
  if (!state || state.watched) return 0
  return state.progress_percent ?? 0
}

interface DownloadableMedia {
  media_type: string
  title: string
  library_id?: string | null
  poster_url?: string | null
  backdrop_url?: string | null
  album_artist?: string | null
}

interface DownloadableFile {
  id: string
  title?: string
  artist?: string
  track_number?: number
  duration_seconds?: number
}

// The request the web music and audiobook pages send. A bitrate of zero keeps the original file
export function audioDownloadRequest(
  mediaId: string,
  media: DownloadableMedia,
  files: DownloadableFile[],
  audioKbps = 0,
): DownloadRequest | null {
  if (files.length === 0) return null
  return {
    mediaId,
    mediaType: media.media_type,
    title: media.title,
    libraryId: media.library_id ?? undefined,
    posterUrl: media.poster_url ?? null,
    backdropUrl: media.backdrop_url ?? null,
    files: files.map((file) => ({
      mediaFileId: file.id,
      title: file.title ?? media.title,
      artist: file.artist ?? media.album_artist ?? undefined,
      trackNumber: file.track_number ?? undefined,
      durationSeconds: file.duration_seconds ?? undefined,
    })),
    audioKbps,
  }
}

interface ErrorText {
  key: string
  vars?: Record<string, string>
}

// Superseded and ended sessions are this device's own doing, so they stay silent like on the web
export function playerErrorText(error: AudioError | null): ErrorText | null {
  if (!error) return null
  switch (error.kind) {
    case 'limit':
      return { key: 'player.streamLimitReached', vars: { limit: error.limit } }
    case 'stream':
      return { key: 'player.streamError' }
    case 'missing':
      return { key: 'detailCommon.fileMissing' }
    case 'expired':
      if (error.reason === 'superseded' || error.reason === 'ended') return null
      return { key: error.reason === 'stopped' ? 'player.stoppedByAdmin' : 'player.pausedExpired' }
    case 'blocked':
      return { key: 'player.tapToResume' }
  }
}

export function seekFraction(x: number, width: number): number {
  if (!(width > 0)) return 0
  return Math.max(0, Math.min(1, x / width))
}

// Stays inside the track. With an unknown duration only the lower bound holds
export function nudgeTarget(position: number, delta: number, duration: number): number {
  const target = Math.max(0, position + delta)
  return duration > 0 ? Math.min(duration, target) : target
}

interface NowPlayingLines {
  title: string
  subtitle: string
}

// For the mini player, where an audiobook leads with the book and names the chapter below it and a song leads with its title and artist
export function nowPlayingLines(track: MusicTrack): NowPlayingLines {
  if (isAudiobookTrack(track)) {
    return { title: track.albumTitle, subtitle: track.trackTitle }
  }
  return { title: track.trackTitle, subtitle: track.artist ?? track.albumArtist ?? '' }
}

export function seriesLabel(series: string, bookNumber?: number | null): string {
  return bookNumber ? `${series} #${bookNumber}` : series
}

// Hidden when it repeats the album artist, the way compilations name each track's own artist
export function trackArtistNote(fileArtist: string | undefined, albumArtist: string | undefined): string | undefined {
  return fileArtist && fileArtist !== albumArtist ? fileArtist : undefined
}

// Downloaded tracks may carry a local file address, streamed ones a server path that still needs the asset token
export function coverSource(posterUrl: string | undefined): { path?: string; uri?: string } {
  if (!posterUrl) return {}
  return /^(file|content):/.test(posterUrl) ? { uri: posterUrl } : { path: posterUrl }
}
