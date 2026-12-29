// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Playlists and watchlists of the phone app, their endpoints and the ordering rules the web pages share

import { request, type MediaItem } from '../../api'
import type { MusicTrack } from '../../audio'
import type { PlaylistRow as Row } from '../../playlistRows'

export type CollectionKind = 'playlists' | 'lists'

export type CollectionSort = 'title_asc' | 'title_desc' | 'created_at_desc'

export const COLLECTION_SORTS: CollectionSort[] = ['title_asc', 'title_desc', 'created_at_desc']

interface CollectionEntry {
  id: string
  name: string
  description?: string | null
  is_public: boolean
  owner: boolean
  created_at?: string
  cover_urls?: string[]
}

export interface PlaylistEntry extends CollectionEntry {
  cover_url?: string | null
  track_count: number
  synced?: boolean
}

export interface WatchlistEntry extends CollectionEntry {
  is_favorites: boolean
  item_count: number
}

export interface RawTrack {
  media_file_id: string
  track_title: string
  artist?: string
  track_number?: number
  disc_number?: number
  album_id: string
  album_title: string
  album_artist?: string
  album_year?: number
  poster_url?: string
  library_id?: string
  duration_seconds?: number
  replaygain_track_gain?: number | null
  replaygain_album_gain?: number | null
  position?: number
  unavailable?: boolean
}

export interface GhostTrack {
  id: string
  title: string
  artist?: string
  album?: string
  source?: string
  position: number
}

export type PlaylistRow = Row<RawTrack, GhostTrack>

export interface ShareUser {
  id: string
  username: string
  email: string
  shared: boolean
}

export function isCollectionSort(value: unknown): value is CollectionSort {
  return COLLECTION_SORTS.includes(value as CollectionSort)
}

export function sortCollection<T extends { name: string; created_at?: string }>(items: T[], sort: CollectionSort): T[] {
  const sorted = [...items]
  if (sort === 'title_desc') sorted.sort((a, b) => b.name.localeCompare(a.name))
  else if (sort === 'created_at_desc') sorted.sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())
  else sorted.sort((a, b) => a.name.localeCompare(b.name))
  return sorted
}

export function pinnedFirst<T extends { name: string; created_at?: string }>(items: T[], isPinned: (item: T) => boolean, sort: CollectionSort): T[] {
  return [...items.filter(isPinned), ...sortCollection(items.filter((item) => !isPinned(item)), sort)]
}

export function playableTracks(tracks: RawTrack[]): RawTrack[] {
  return tracks.filter((track) => !track.unavailable)
}

export function toMusicTrack(track: RawTrack): MusicTrack {
  return {
    mediaFileId: track.media_file_id,
    trackTitle: track.track_title,
    artist: track.artist,
    trackNumber: track.track_number,
    discNumber: track.disc_number,
    albumId: track.album_id,
    albumTitle: track.album_title,
    albumArtist: track.album_artist,
    albumYear: track.album_year,
    posterUrl: track.poster_url,
    libraryId: track.library_id,
    durationSeconds: track.duration_seconds,
    replaygainTrackGain: track.replaygain_track_gain ?? undefined,
    replaygainAlbumGain: track.replaygain_album_gain ?? undefined,
    mediaType: 'music',
  }
}

// One choice per distinct album artwork, in track order
export function coverChoices(tracks: RawTrack[]): Array<{ url: string; title: string }> {
  const seen = new Set<string>()
  const choices: Array<{ url: string; title: string }> = []
  for (const track of tracks) {
    const url = track.poster_url
    if (!url || seen.has(url)) continue
    seen.add(url)
    choices.push({ url, title: track.album_title || track.track_title })
  }
  return choices
}

export async function listPlaylists(): Promise<PlaylistEntry[]> {
  const data = await request<{ playlists?: PlaylistEntry[] }>('/playlists')
  return data.playlists || []
}

export async function listWatchlists(): Promise<WatchlistEntry[]> {
  const data = await request<{ lists?: WatchlistEntry[] }>('/lists')
  return data.lists || []
}

export function createCollection(kind: CollectionKind, name: string): Promise<unknown> {
  return request(`/${kind}`, { method: 'POST', body: JSON.stringify({ name }) })
}

export function renameCollection(kind: CollectionKind, entry: CollectionEntry, name: string): Promise<unknown> {
  return request(`/${kind}/${entry.id}`, { method: 'PUT', body: JSON.stringify({ name, description: entry.description || '' }) })
}

export function setCollectionPublic(kind: CollectionKind, entry: CollectionEntry, isPublic: boolean): Promise<unknown> {
  return request(`/${kind}/${entry.id}`, {
    method: 'PUT',
    body: JSON.stringify({ name: entry.name, description: entry.description || '', is_public: isPublic }),
  })
}

// An empty url returns the playlist to the mosaic of its covers
export function setPlaylistCover(entry: PlaylistEntry, url: string): Promise<unknown> {
  return request(`/playlists/${entry.id}`, {
    method: 'PUT',
    body: JSON.stringify({ name: entry.name, description: entry.description || '', is_public: entry.is_public, cover_url: url }),
  })
}

export function deleteCollection(kind: CollectionKind, id: string): Promise<unknown> {
  return request(`/${kind}/${id}`, { method: 'DELETE' })
}

export async function getPlaylistDetail(id: string): Promise<{ playlist: PlaylistEntry; tracks: RawTrack[]; ghosts: GhostTrack[] }> {
  const data = await request<{ playlist: PlaylistEntry; tracks?: RawTrack[]; ghost_tracks?: GhostTrack[] }>(`/playlists/${id}`)
  return { playlist: data.playlist, tracks: data.tracks || [], ghosts: data.ghost_tracks || [] }
}

export function removeGhostTrack(playlistId: string, ghostId: string): Promise<unknown> {
  return request(`/playlists/${playlistId}/ghost-tracks/${ghostId}`, { method: 'DELETE' })
}

export async function getWatchlistDetail(id: string): Promise<{ list: WatchlistEntry; items: MediaItem[] }> {
  const data = await request<{ list: WatchlistEntry; items?: MediaItem[] }>(`/lists/${id}`)
  return { list: data.list, items: data.items || [] }
}

export async function getShares(kind: CollectionKind, id: string): Promise<ShareUser[]> {
  const data = await request<{ users?: ShareUser[] }>(`/${kind}/${id}/shares`)
  return data.users || []
}

export function saveShares(kind: CollectionKind, id: string, userIds: string[]): Promise<unknown> {
  return request(`/${kind}/${id}/shares`, { method: 'PUT', body: JSON.stringify({ user_ids: userIds }) })
}
