// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Music queue rules, meaning the play order around a shuffle, the book exceptions, the sleep timer and the album order

import { sortAlbumFiles, trackTitleFromFile } from '../albumFiles'
import type { MusicTrack as ApiTrack } from '../api'
import type { DownloadedItem } from '../offline/types'
import type { AlbumSource, MusicTrack, RepeatMode, ShuffleMode, SleepTimer } from './types'

export function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

// Keeps the exact track object attached to the player, and a track missing from the new order stays in front of it
export function queueAround<T extends { mediaFileId: string }>(order: T[], current: T, moveToFront: boolean): { queue: T[]; index: number } {
  const idx = order.findIndex((track) => track.mediaFileId === current.mediaFileId)
  if (idx < 0) return { queue: [current, ...order], index: 0 }
  const next = [...order]
  next[idx] = current
  if (!moveToFront) return { queue: next, index: idx }
  next.splice(idx, 1)
  next.unshift(current)
  return { queue: next, index: 0 }
}

function sameTracks(a: MusicTrack[], b: MusicTrack[]): boolean {
  const ids = new Set(a.map((track) => track.mediaFileId))
  const others = new Set(b.map((track) => track.mediaFileId))
  return ids.size === others.size && [...ids].every((id) => others.has(id))
}

// Shuffling reorders the queue but keeps the order it came from. Tracks that match neither that order nor the last queue this app pushed came from the car
export function orderedQueueAfter(ordered: MusicTrack[], pushed: MusicTrack[], incoming: MusicTrack[]): MusicTrack[] {
  if (incoming.length === 0) return []
  if (ordered.length === 0) return incoming
  return sameTracks(incoming, ordered) || sameTracks(incoming, pushed) ? ordered : incoming
}

export function isAudiobookTrack(track: { mediaType?: string } | null | undefined): boolean {
  return track?.mediaType === 'audiobook'
}

export function shuffleModeForTrack(mode: ShuffleMode, track: { mediaType?: string } | null): ShuffleMode {
  return isAudiobookTrack(track) ? 'off' : mode
}

export function repeatModeForTrack(mode: RepeatMode, track: { mediaType?: string } | null): RepeatMode {
  return isAudiobookTrack(track) ? 'off' : mode
}

export function shouldShuffleIncoming(mode: ShuffleMode, incoming: MusicTrack | undefined): boolean {
  return mode === 'album' && !isAudiobookTrack(incoming)
}

export const SLEEP_MINUTES = [15, 30, 45, 60]

// Rounds up and never shows zero, so the last minute still reads as one
export function sleepMinutesLeft(endsAt: number, now: number): number {
  return Math.max(1, Math.ceil((endsAt - now) / 60000))
}

export function sleepTimerFromSetting(setting: number | 'track' | null, now: number): SleepTimer {
  if (setting === null) return null
  if (setting === 'track') return { kind: 'track' }
  return { kind: 'minutes', endsAt: now + setting * 60_000 }
}

// The same file can be queued more than once, so the copy at the same turn leaves the unshuffled order and the others stay
export function orderedQueueWithout(ordered: MusicTrack[], queue: MusicTrack[], removed: number): MusicTrack[] {
  const fileId = queue[removed]?.mediaFileId
  let before = queue.slice(0, removed).filter((track) => track.mediaFileId === fileId).length
  const position = ordered.findIndex((track) => track.mediaFileId === fileId && before-- === 0)
  return position < 0 ? ordered : ordered.filter((_, index) => index !== position)
}

// Removing the playing track moves on to the one after it, or the one before when it was the last
export function queueWithout(queue: MusicTrack[], index: number, removed: number): { queue: MusicTrack[]; index: number } | null {
  if (removed < 0 || removed >= queue.length) return { queue, index }
  const next = queue.filter((_, position) => position !== removed)
  if (next.length === 0) return null
  if (removed < index) return { queue: next, index: index - 1 }
  return { queue: next, index: Math.min(index, next.length - 1) }
}

export function albumToTracks(album: AlbumSource): MusicTrack[] {
  return sortAlbumFiles(album.files).map((file) => ({
    mediaFileId: file.id,
    trackTitle: trackTitleFromFile(file),
    artist: file.artist || album.album_artist,
    trackNumber: file.track_number,
    discNumber: file.disc_number,
    albumId: album.id,
    albumTitle: album.title,
    albumArtist: album.album_artist || undefined,
    albumYear: album.release_date ? Number(album.release_date.slice(0, 4)) || undefined : undefined,
    posterUrl: album.poster_url,
    libraryId: album.library_id,
    durationSeconds: file.duration_seconds,
    mediaType: album.media_type,
    replaygainTrackGain: file.replaygain_track_gain ?? undefined,
    replaygainAlbumGain: file.replaygain_album_gain ?? undefined,
  }))
}

// Playlists, search and favourites hand out the server's track shape. Entries whose files are gone stay out of every queue
export function tracksFromApi(tracks: ApiTrack[], mediaType = 'music'): MusicTrack[] {
  return tracks.filter((track) => !track.unavailable).map((track) => ({
    mediaFileId: track.media_file_id,
    trackTitle: track.track_title,
    artist: track.artist,
    trackNumber: track.track_number,
    discNumber: track.disc_number,
    albumId: track.album_id,
    albumTitle: track.album_title,
    albumArtist: track.album_artist || undefined,
    albumYear: track.album_year || undefined,
    posterUrl: track.poster_url,
    libraryId: track.library_id,
    durationSeconds: track.duration_seconds,
    replaygainTrackGain: track.replaygain_track_gain ?? undefined,
    replaygainAlbumGain: track.replaygain_album_gain ?? undefined,
    mediaType,
  }))
}

// The album page reads the cached detail the same way, and the file rows saved with the request stand in when the detail never arrived
function downloadedAlbum(item: DownloadedItem): AlbumSource {
  const held = new Set(item.files.filter((file) => file.localPath).map((file) => file.mediaFileId))
  const detail = item.detail && typeof item.detail === 'object' && 'id' in item.detail ? (item.detail as AlbumSource) : null
  if (detail && Array.isArray(detail.files)) return { ...detail, media_type: item.mediaType, files: detail.files.filter((file) => held.has(file.id)) }
  return {
    id: item.mediaId,
    title: item.title,
    poster_url: item.posterUrl,
    library_id: item.libraryId,
    media_type: item.mediaType,
    files: item.files.filter((file) => held.has(file.mediaFileId)).map((file) => ({
      id: file.mediaFileId,
      title: file.title,
      artist: file.artist,
      track_number: file.trackNumber,
      duration_seconds: file.durationSeconds,
    })),
  }
}

// served is null when the server gave no list, and the downloads are used. Without any track the mode stays
export function shuffleAllPool(
  served: MusicTrack[] | null,
  downloads: DownloadedItem[],
  libraryId: string | undefined,
  previous: ShuffleMode,
): { pool: MusicTrack[]; mode: ShuffleMode } {
  const pool = served ?? downloads
    .filter((item) => item.mediaType === 'music')
    .map(downloadedAlbum)
    .filter((album) => !libraryId || !album.library_id || album.library_id === libraryId)
    .flatMap(albumToTracks)
  return { pool, mode: pool.length > 0 ? 'all' : previous }
}
