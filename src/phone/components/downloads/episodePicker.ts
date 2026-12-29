// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Selection rules of the series download picker and the variant an episode row downloads in

import { fileUnavailable } from '../../../mediaFiles'
import type { DownloadedItem, DownloadRequest, FileDownloadState } from '../../../offline'
import { languageKey } from '../../../trackLanguage'
import type { SeriesEpisode, SeriesSeason } from '../../api/video'
import type { EpisodeRef } from '../video/videoTitles'
import { QUALITY_HEIGHTS } from './downloadText'

type Translate = (key: string, vars?: Record<string, string | number>) => string

export type Selection = ReadonlySet<string>

export type SeasonState = 'none' | 'some' | 'all'

export type Variant = Pick<DownloadRequest, 'maxHeight' | 'audioLang'>

// Files the server marks missing cannot be fetched, so they are left out like episodes without a file
function fetchable(episode: SeriesEpisode): boolean {
  return Boolean(episode.media_file_id) && !fileUnavailable(episode)
}

export function seasonEpisodes(season: SeriesSeason): SeriesEpisode[] {
  return (season.episodes ?? []).filter(fetchable)
}

// Episode the picker leaves out keeps its row icon only while the device holds or fetches its file, to remove or cancel it
export function rowDownloads(episode: SeriesEpisode, held: Selection): boolean {
  return fetchable(episode) || held.has(episode.media_file_id ?? '')
}

export function seriesEpisodes(seasons: SeriesSeason[]): EpisodeRef[] {
  return seasons.flatMap((season) => seasonEpisodes(season).map((episode) => ({ season, episode })))
}

function fileIds(season: SeriesSeason): string[] {
  return seasonEpisodes(season).map((episode) => episode.media_file_id!)
}

function selectable(season: SeriesSeason, held: Selection): string[] {
  return fileIds(season).filter((id) => !held.has(id))
}

// Failed files stay in the pending request and count as held too, since any download of the series retries them
export function heldFiles(item: Pick<DownloadedItem, 'files' | 'pendingRequest'> | undefined): Selection {
  if (!item) return new Set()
  const pending = (item.pendingRequest as Partial<DownloadRequest> | undefined)?.files
  return new Set([...item.files, ...(Array.isArray(pending) ? pending : [])].map((file) => file.mediaFileId))
}

// episodeFileId is the row whose icon opened the picker, ticked alone while it is still selectable
export function initialSelection(seasons: SeriesSeason[], activeSeason: number | null, held: Selection, episodeFileId?: string): Selection {
  if (episodeFileId && seasons.some((season) => selectable(season, held).includes(episodeFileId))) return new Set([episodeFileId])
  const season = seasons.find((item) => item.season_number === activeSeason) ?? seasons[0]
  return new Set(season ? selectable(season, held) : [])
}

export function toggleEpisode(selection: Selection, mediaFileId: string, held: Selection): Selection {
  if (held.has(mediaFileId)) return selection
  const next = new Set(selection)
  if (!next.delete(mediaFileId)) next.add(mediaFileId)
  return next
}

// Season with nothing left to tick reads all when the device holds its episodes
export function seasonState(season: SeriesSeason, selection: Selection, held: Selection): SeasonState {
  const ids = selectable(season, held)
  if (ids.length === 0) return fileIds(season).length > 0 ? 'all' : 'none'
  const ticked = ids.filter((id) => selection.has(id)).length
  return ticked === 0 ? 'none' : ticked === ids.length ? 'all' : 'some'
}

export function seasonSelectable(season: SeriesSeason, held: Selection): boolean {
  return selectable(season, held).length > 0
}

export function toggleSeason(season: SeriesSeason, selection: Selection, held: Selection): Selection {
  const on = seasonState(season, selection, held) !== 'all'
  const next = new Set(selection)
  for (const id of selectable(season, held)) {
    if (on) next.add(id)
    else next.delete(id)
  }
  return next
}

// Replaces the selection inside this one season and keeps the one of every other season
export function selectUnwatched(season: SeriesSeason, selection: Selection, held: Selection, watched: (mediaFileId: string) => boolean): Selection {
  const next = new Set(selection)
  for (const id of selectable(season, held)) {
    if (watched(id)) next.delete(id)
    else next.add(id)
  }
  return next
}

// Without a watched episode left to skip the quick select would tick the whole season and is not offered
export function offersUnwatched(season: SeriesSeason, held: Selection, watched: (mediaFileId: string) => boolean): boolean {
  return selectable(season, held).some(watched)
}

export function seasonCount(season: SeriesSeason, selection: Selection): { selected: number; total: number } {
  const ids = fileIds(season)
  return { selected: ids.filter((id) => selection.has(id)).length, total: ids.length }
}

export function selectedEpisodes(seasons: SeriesSeason[], selection: Selection): EpisodeRef[] {
  return seriesEpisodes(seasons).filter(({ episode }) => selection.has(episode.media_file_id!))
}

// Null for a series this device never held. Otherwise the variant of the running request, else of the file that landed last
export function storedVariant(item: Pick<DownloadedItem, 'files' | 'pendingRequest'> | undefined): Variant | null {
  if (!item) return null
  const pending = item.pendingRequest as Partial<DownloadRequest> | undefined
  const source = pending && Array.isArray(pending.files) && pending.files.length > 0 ? pending : item.files[item.files.length - 1]
  return source ? { maxHeight: source.maxHeight ?? 0, audioLang: source.audioLang || undefined } : null
}

// Null asks for the picker, since a series without a stored variant has no quality or language to follow yet
export function episodeStart(variant: Variant | null, request: DownloadRequest): DownloadRequest | null {
  return variant ? { ...request, maxHeight: variant.maxHeight, audioLang: variant.audioLang } : null
}

export function openingQuality(variant: Variant | null): number {
  const height = variant?.maxHeight ?? 0
  return QUALITY_HEIGHTS.includes(height) ? height : 0
}

// Null keeps the language the audio track defaults chose
export function storedLanguage(languages: string[] | null, variant: Variant | null): string | null {
  const wanted = languageKey(variant?.audioLang)
  if (!languages || !wanted) return null
  return languages.find((code) => languageKey(code) === wanted) ?? null
}

// The audio tracks of the tapped episode name the languages, else those of the first episode of the active season
export function languageProbe(seasons: SeriesSeason[], activeSeason: number | null, episodeFileId?: string): string | undefined {
  if (episodeFileId) return episodeFileId
  const season = seasons.find((item) => item.season_number === activeSeason)
  return (season ? seasonEpisodes(season)[0] : seriesEpisodes(seasons)[0]?.episode)?.media_file_id ?? undefined
}

// Reason is the worded wait of a parked file, empty when the state names none
export function heldLabel(t: Translate, state: FileDownloadState, reason: string): string {
  switch (state.kind) {
    case 'done':
      return t('offline.downloaded')
    case 'waiting':
      return reason || t('downloads.fileQueued')
    case 'preparing':
      return `${t('offline.preparing')} ${state.percent ?? 0}%`
    case 'downloading':
      return `${t('offline.downloading')} ${state.percent ?? 0}%`
    case 'failed':
      return t('downloads.failed')
    default:
      return ''
  }
}
