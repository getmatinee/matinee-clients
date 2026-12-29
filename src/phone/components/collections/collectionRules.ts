// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the playlist and watchlist pages show from the device while the server is out of reach, and how they keep the lists the server last gave them

import { FAVORITES_ID, type MediaItem } from '../../../api'
import type { DownloadedItem, DownloadRequest, WatchlistItemSnapshot, WatchlistSnapshot } from '../../../offline'
import { pinnedFirst, type CollectionSort, type PlaylistEntry, type RawTrack } from '../../api/collections'
import { hasLocalFile } from '../browse/model'

type TrackFile = DownloadRequest['files'][number]

type WatchlistItem = Pick<MediaItem, 'id' | 'title' | 'media_type' | 'poster_url'>

export interface OfflineTrackRow {
  track: RawTrack
  queueIndex: number | null
}

export interface ConfirmText {
  key: string
  vars: Record<string, string | number>
}

const LAST = Number.MAX_SAFE_INTEGER

function storedPlaylist(detail: unknown): { playlist?: Partial<PlaylistEntry>; tracks: RawTrack[] } {
  const stored = detail as { playlist?: unknown; tracks?: unknown } | null | undefined
  const playlist = stored?.playlist && typeof stored.playlist === 'object' ? (stored.playlist as Partial<PlaylistEntry>) : undefined
  const tracks = Array.isArray(stored?.tracks) ? (stored.tracks as RawTrack[]).filter((track) => typeof track?.media_file_id === 'string') : []
  return { playlist, tracks }
}

function trackFromFile(file: TrackFile): RawTrack {
  return {
    media_file_id: file.mediaFileId,
    track_title: file.title ?? '',
    artist: file.artist,
    track_number: file.trackNumber,
    disc_number: file.discNumber,
    album_id: file.albumId ?? '',
    album_title: file.albumTitle ?? '',
    album_artist: file.albumArtist,
    library_id: file.libraryId,
    duration_seconds: file.durationSeconds,
    position: file.position,
  }
}

// Favorites lead as they do online, and the rest follow the chosen sort with the creation time the download kept of each playlist
export function offlinePlaylists<T extends Pick<DownloadedItem, 'mediaId' | 'mediaType' | 'title' | 'files' | 'detail'>>(items: T[], sort: CollectionSort): T[] {
  const downloaded = items
    .filter((item) => item.mediaType === 'playlist' && hasLocalFile(item))
    .map((item) => ({ item, name: item.title, created_at: storedPlaylist(item.detail).playlist?.created_at }))
  return pinnedFirst(downloaded, (entry) => entry.item.mediaId === FAVORITES_ID, sort).map((entry) => entry.item)
}

// Only a track on the device gets a place in the queue
export function offlinePlaylistRows(item: Pick<DownloadedItem, 'files' | 'detail' | 'pendingRequest'>): OfflineTrackRow[] {
  const listed = new Map<string, { track: RawTrack; order: number }>()
  storedPlaylist(item.detail).tracks.forEach((track, order) => {
    if (!listed.has(track.media_file_id)) listed.set(track.media_file_id, { track, order })
  })
  const pending = (item.pendingRequest as Partial<DownloadRequest> | undefined)?.files
  const files = new Map<string, { file: TrackFile; held: boolean }>()
  for (const file of Array.isArray(pending) ? pending : []) files.set(file.mediaFileId, { file, held: false })
  for (const file of item.files) {
    if (file.localPath) files.set(file.mediaFileId, { file, held: true })
  }
  const entries = [...files.values()].map((entry) => ({ ...entry, listed: listed.get(entry.file.mediaFileId) }))
  entries.sort((a, b) => (a.file.position ?? LAST) - (b.file.position ?? LAST) || (a.listed?.order ?? LAST) - (b.listed?.order ?? LAST))
  let queueIndex = 0
  return entries.map((entry) => ({ track: entry.listed?.track ?? trackFromFile(entry.file), queueIndex: entry.held ? queueIndex++ : null }))
}

// Titles of a stored watchlist with a file on the device, in the list's order, each with the download it opens
export function offlineWatchlistTitles<T extends Pick<DownloadedItem, 'mediaId' | 'mediaType' | 'files'>>(
  items: WatchlistItemSnapshot[],
  downloads: T[],
): Array<{ entry: WatchlistItemSnapshot; download: T }> {
  const held = new Map(downloads.filter((download) => download.mediaType !== 'playlist' && hasLocalFile(download)).map((download) => [download.mediaId, download]))
  return items.flatMap((entry) => {
    const download = held.get(entry.media_id)
    return download ? [{ entry, download }] : []
  })
}

function itemSnapshots(items: WatchlistItem[]): WatchlistItemSnapshot[] {
  return items.map((item) => ({ media_id: item.id, title: item.title, media_type: item.media_type, poster_url: item.poster_url ?? null }))
}

// items null means the request failed and the stored items stay. A list without any items yet is left out
export function watchlistIndex(
  stored: WatchlistSnapshot[] | undefined,
  lists: Array<{ id: string; name: string; items: WatchlistItem[] | null }>,
): WatchlistSnapshot[] {
  const known = new Map((stored ?? []).map((list) => [list.id, list.items]))
  return lists.flatMap(({ id, name, items }) => {
    const kept = items ? itemSnapshots(items) : known.get(id)
    return kept ? [{ id, name, items: kept }] : []
  })
}

// One opened list replaces its stored items, and a list not stored yet goes last
export function withWatchlistItems(stored: WatchlistSnapshot[] | undefined, list: { id: string; name: string }, items: WatchlistItem[]): WatchlistSnapshot[] {
  const entry: WatchlistSnapshot = { id: list.id, name: list.name, items: itemSnapshots(items) }
  const lists = stored ?? []
  return lists.some((known) => known.id === list.id) ? lists.map((known) => (known.id === list.id ? entry : known)) : [...lists, entry]
}

// Only an answer is stored, so a failed request never puts an empty list over the stored one
export async function loadRemembered<T>(load: () => Promise<T>, remember: (value: T) => Promise<void>): Promise<T> {
  const value = await load()
  void remember(value).catch(() => {})
  return value
}

// Only a tap that fetches tracks asks first, while cancel, retry and remove stay with the download button
export function asksBeforeStart(item: Pick<DownloadedItem, 'status'> | undefined, fetching: string[]): boolean {
  return fetching.length > 0 && (!item || item.status === 'ready')
}

// Null starts without asking. Without a size only the count is asked about, and a single track of unknown size is no surprise
export function tracksConfirmText(count: number, size: string | null): ConfirmText | null {
  if (count <= 0) return null
  if (size) return count === 1 ? { key: 'offline.downloadTracksConfirmOne', vars: { size } } : { key: 'offline.downloadTracksConfirm', vars: { count, size } }
  return count > 1 ? { key: 'playlists.trackCount', vars: { count } } : null
}
