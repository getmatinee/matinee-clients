// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Pure rules of the browse tabs, from the continue rows over grid columns to the search sections, kept apart from React for the tests

import type { ArtistHit, ContinueItem, Library, MediaItem, MusicTrack as ServerTrack } from '../../../api'
import type { MusicTrack } from '../../../audio'
import { isSquareLibrary } from '../../../coverShape'
import { formatEpisodeTitle } from '../../../episodeTitle'
import { isSeriesType } from '../../../offline/kidsPolicy'
import type { RootStackParamList } from '../../navigation'
import { cardWidth, space } from '../../theme'

export function isAudioType(mediaType: string | undefined): boolean {
  return mediaType === 'music' || mediaType === 'audiobook'
}

// Same filter as the web home page. A video counts once it has a position, or at zero when the server lists it as started
export function isContinueItem(item: ContinueItem): boolean {
  if (item.watched) return false
  if (isAudioType(item.media_type)) return true
  return progressShare(item) > 0 || item.current_time_seconds === 0
}

// From 0 to 1 for the card bar, with the server's percent ahead of position by duration
export function progressShare(item: { progress_percent?: number | null; current_time_seconds?: number; duration_seconds?: number }): number {
  if (item.progress_percent != null && item.progress_percent > 0) return Math.min(item.progress_percent, 100) / 100
  const current = item.current_time_seconds ?? 0
  const duration = item.duration_seconds ?? 0
  if (duration <= 0 || current <= 0) return 0
  return Math.min(current / duration, 1)
}

export interface MarkedCard {
  item: MediaItem
  progress: number
  watched: boolean
}

// Summaries report a percent and the card takes a share from 0 to 1. Music keeps no summary, so its cards stay bare
export function cardMarksFor(
  items: MediaItem[],
  progressFor: (item: MediaItem) => number | undefined,
  watchedFor: (item: MediaItem) => boolean | undefined,
): MarkedCard[] {
  return items.map((item) => {
    if (item.media_type === 'music') return { item, progress: 0, watched: false }
    const watched = watchedFor(item) === true
    const percent = watched ? 0 : (progressFor(item) ?? 0)
    return { item, progress: Math.max(0, Math.min(1, percent / 100)), watched }
  })
}

const HOME_RELOAD_GAP_MS = 5_000

// Milliseconds until Home may reload. 0 means now, null waits until Home is on screen
export function homeReloadWait(lastLoadAt: number, now: number, loading: boolean, shown: boolean): number | null {
  if (!shown) return null
  const left = Math.min(HOME_RELOAD_GAP_MS, lastLoadAt + HOME_RELOAD_GAP_MS - now)
  if (left > 0) return left
  return loading ? HOME_RELOAD_GAP_MS : 0
}

// The title Home leads with, the most recent video still in progress, since the server orders the row by the last play
export function featuredResume(items: ContinueItem[]): ContinueItem | null {
  return items.find((item) => !isAudioType(item.media_type) && !item.watched && progressShare(item) < 1) ?? null
}

// Minutes still to watch, at least one while anything is left
export function minutesLeft(item: ContinueItem): number | null {
  const duration = item.duration_seconds ?? 0
  if (duration <= 0) return null
  return Math.max(1, Math.round((duration - Math.min(item.current_time_seconds, duration)) / 60))
}

export type ResumeTarget =
  | { name: 'Player'; params: RootStackParamList['Player'] }
  | { name: 'Album'; params: RootStackParamList['Album'] }
  | { name: 'Audiobook'; params: RootStackParamList['Audiobook'] }

// For an episode media_id is the series, so the player can offer the next episode and the series languages
export function resumeTarget(item: ContinueItem): ResumeTarget {
  if (item.media_type === 'music') return { name: 'Album', params: { mediaId: item.media_id } }
  if (item.media_type === 'audiobook') return { name: 'Audiobook', params: { mediaId: item.media_id } }
  const series = isSeriesType(item.media_type)
  return {
    name: 'Player',
    params: {
      mediaFileId: item.media_file_id,
      title: formatEpisodeTitle(item.title, item.season_number, item.episode_number, item.episode_title) || item.title,
      seriesMediaId: series ? item.media_id : undefined,
      seriesTitle: series ? item.title : undefined,
      filmMediaId: series ? undefined : item.media_id,
      startSeconds: item.current_time_seconds > 0 ? item.current_time_seconds : undefined,
      art: item.backdrop_url ?? item.poster_url,
    },
  }
}

export function showsRecentlyAdded(library: Library): boolean {
  const value = library.advanced_settings?.['show_recently_added']
  return typeof value === 'boolean' ? value : true
}

export function groupsBookSeries(library: Pick<Library, 'library_type' | 'advanced_settings'>): boolean {
  return library.library_type === 'audiobooks' && library.advanced_settings?.['group_book_series'] !== false
}

// Shape and width of a video card in a row, square where a plugin library delivers square covers
export function videoCard(item: { square_poster?: boolean }): { shape: 'cover' | 'poster'; width: number } {
  return item.square_poster ? { shape: 'cover', width: cardWidth.cover } : { shape: 'poster', width: cardWidth.poster }
}

export function libraryParams(library: Library): RootStackParamList['Library'] {
  return { libraryId: library.id, name: library.name, libraryType: library.library_type, square: isSquareLibrary(library) }
}

export const GRID_GUTTER = space.lg
export const GRID_GAP = space.md

// Narrowest cell in points before a column is dropped, so a 360 point phone shows three posters or two covers and a tablet scales up
const MIN_CELL = { poster: 100, cover: 140, round: 96 }

export function gridColumns(width: number, shape: keyof typeof MIN_CELL): number {
  const available = width - 2 * GRID_GUTTER + GRID_GAP
  return Math.max(2, Math.floor(available / (MIN_CELL[shape] + GRID_GAP)))
}

// Height of the 16:9 picture across a page, held to half the window so a tablet on its side still shows what follows
export function backdropHeight(width: number, windowHeight: number): number {
  return Math.round(Math.min((width * 9) / 16, windowHeight / 2))
}

export function gridCellWidth(width: number, columns: number): number {
  return Math.floor((width - 2 * GRID_GUTTER - (columns - 1) * GRID_GAP) / columns)
}

// One wide picture fills the tile of a library, and covers share it side by side where no title has one
export function tilePictures(recent: MediaItem[]): { wide?: MediaItem; covers: MediaItem[] } {
  const wide = recent.find((item) => item.backdrop_url)
  return { wide, covers: wide ? [] : recent.filter((item) => item.poster_url) }
}

const MEDIA_TYPE_LABELS: Record<string, string> = {
  movie: 'mediaType.movie',
  tv_series: 'mediaType.series',
  documentary: 'mediaType.documentary',
  documentary_series: 'mediaType.documentarySeries',
  music: 'mediaType.album',
  audiobook: 'mediaType.audiobook',
}

export function mediaTypeLabelKey(mediaType: string): string {
  return MEDIA_TYPE_LABELS[mediaType] ?? 'metadataEditor.video'
}

// Genre chips on a detail page may hand over the id or the name, and the listing filters by name
export function genreName(genres: { id: string; name: string }[], wanted: string | undefined): string {
  if (!wanted) return ''
  return genres.find((genre) => genre.id === wanted)?.name ?? wanted
}

export function playerTrackOf(track: ServerTrack): MusicTrack {
  return {
    mediaFileId: track.media_file_id,
    trackTitle: track.track_title,
    artist: track.artist,
    trackNumber: track.track_number,
    discNumber: track.disc_number,
    albumId: track.album_id,
    albumTitle: track.album_title,
    posterUrl: track.poster_url,
    durationSeconds: track.duration_seconds,
    mediaType: 'music',
    replaygainTrackGain: track.replaygain_track_gain,
    replaygainAlbumGain: track.replaygain_album_gain,
  }
}

export function hasSearchResults(found: { media: unknown[]; episodes: unknown[]; artists: ArtistHit[]; tracks: unknown[]; people: unknown[] }): boolean {
  return found.media.length > 0 || found.episodes.length > 0 || found.artists.length > 0 || found.tracks.length > 0 || found.people.length > 0
}

// The server reports a cut list itself, and an older one that does not is taken as cut once a list reaches its limit
export function searchLimited(
  found: { media: unknown[]; episodes: unknown[]; artists: unknown[]; tracks: unknown[]; people: unknown[]; hasMore?: Partial<Record<string, boolean>> },
  limits: { titles: number; episodes: number; actors: number; artists: number; tracks: number },
): boolean {
  if (found.hasMore) return Object.values(found.hasMore).some(Boolean)
  return found.media.length >= limits.titles || found.episodes.length >= limits.episodes || found.people.length >= limits.actors || found.artists.length >= limits.artists || found.tracks.length >= limits.tracks
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export function releaseYear(date?: string | null): string | undefined {
  const year = date?.slice(0, 4)
  return year && /^\d{4}$/.test(year) ? year : undefined
}

// One finished file is enough, so a season opens while the next one still waits
export function hasLocalFile(item: { files: Array<{ localPath?: string }> }): boolean {
  return item.files.some((file) => Boolean(file.localPath))
}

export interface OfflineRow<T> {
  key: string
  title: string
  items: T[]
}

const OFFLINE_TYPE_ROWS: Array<{ key: string; titleKey: string; types: string[] }> = [
  { key: 'movies', titleKey: 'mediaType.movies', types: ['movie'] },
  { key: 'series', titleKey: 'mediaType.seriesPlural', types: ['tv_series'] },
  { key: 'documentaries', titleKey: 'mediaType.documentaries', types: ['documentary', 'documentary_series'] },
  { key: 'music', titleKey: 'mediaType.music', types: ['music'] },
  { key: 'audiobooks', titleKey: 'mediaType.audiobooks', types: ['audiobook'] },
  { key: 'other', titleKey: 'search.sectionOther', types: [] },
]

// Downloads from an unknown library go to a row of their media type. Playlists come last
export function offlineRows<T extends { mediaType: string; libraryId?: string; files: Array<{ localPath?: string }> }>(
  items: T[],
  libraries: Array<{ id: string; name: string }>,
  labels: (key: string) => string,
): OfflineRow<T>[] {
  const byLibrary = new Map<string, T[]>(libraries.map((library) => [library.id, []]))
  const byType = new Map<string, T[]>(OFFLINE_TYPE_ROWS.map((row) => [row.key, []]))
  const playlists: T[] = []
  for (const item of items) {
    if (!hasLocalFile(item)) continue
    if (item.mediaType === 'playlist') {
      playlists.push(item)
      continue
    }
    const libraryRow = item.libraryId ? byLibrary.get(item.libraryId) : undefined
    if (libraryRow) {
      libraryRow.push(item)
      continue
    }
    const type = OFFLINE_TYPE_ROWS.find((row) => row.types.includes(item.mediaType))?.key ?? 'other'
    byType.get(type)?.push(item)
  }
  return [
    ...libraries.map((library) => ({ key: `library:${library.id}`, title: library.name, items: byLibrary.get(library.id) ?? [] })),
    ...OFFLINE_TYPE_ROWS.map((row) => ({ key: `type:${row.key}`, title: labels(row.titleKey), items: byType.get(row.key) ?? [] })),
    { key: 'playlists', title: labels('common.playlists'), items: playlists },
  ].filter((row) => row.items.length > 0)
}
