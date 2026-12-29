// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Pure rules of the movie and series pages, from the download requests the web builds to the season a series opens on

import type { DownloadRequest } from '../../../offline'
import type { SeriesDetail, SeriesEpisode, SeriesSeason, VideoDetail } from '../../api/video'

export type SeriesBaseRequest = Omit<DownloadRequest, 'files'>

// Same fields as mediaDownloadRequest in matinee-web/lib/musicTracks.ts plus the age the kids policy reads
export function movieDownloadRequest(mediaId: string, media: VideoDetail): DownloadRequest | null {
  const files = media.files ?? []
  if (files.length === 0) return null
  return {
    mediaId,
    mediaType: media.media_type,
    title: media.title,
    libraryId: media.library_id ?? undefined,
    certificationAge: typeof media.certification_age === 'number' ? media.certification_age : null,
    posterUrl: media.poster_url ?? null,
    backdropUrl: media.backdrop_url ?? null,
    files: files.map((file) => ({
      mediaFileId: file.id,
      title: file.title ?? media.title,
      durationSeconds: file.duration_seconds ?? undefined,
    })),
  }
}

export function seriesBaseRequest(seriesId: string, series: SeriesDetail): SeriesBaseRequest {
  return {
    mediaId: seriesId,
    mediaType: series.media_type || 'tv_series',
    title: series.title,
    libraryId: series.library_id ?? undefined,
    certificationAge: typeof series.certification_age === 'number' ? series.certification_age : null,
    posterUrl: series.poster_url ?? null,
    backdropUrl: series.backdrop_url ?? null,
  }
}

function episodeFile(season: SeriesSeason, episode: SeriesEpisode) {
  return {
    mediaFileId: episode.media_file_id!,
    title: episode.title ?? undefined,
    episodeId: episode.id,
    seasonNumber: season.season_number,
    episodeNumber: episode.episode_number,
    durationSeconds: episode.duration_minutes ? episode.duration_minutes * 60 : undefined,
    stillUrl: episode.still_url ?? undefined,
  }
}

// Episodes without a file have nothing to fetch and are left out, and a request left with none is no download
export function seriesDownloadRequest(
  base: SeriesBaseRequest,
  episodes: EpisodeRef[],
  variant?: Pick<DownloadRequest, 'maxHeight' | 'audioLang'>,
): DownloadRequest | null {
  const files = episodes.filter(({ episode }) => episode.media_file_id).map(({ season, episode }) => episodeFile(season, episode))
  return files.length > 0 ? { ...base, ...variant, files } : null
}

export function episodeDownloadRequest(base: SeriesBaseRequest, season: SeriesSeason, episode: SeriesEpisode): DownloadRequest | null {
  return seriesDownloadRequest(base, [{ season, episode }])
}

// Provider titles such as "Season 2" or "Staffel 2" repeat the tab and are not shown as a heading
export function seasonHeading(title?: string | null): string | null {
  const trimmed = (title ?? '').trim()
  if (!trimmed || /^(season|staffel|saison|stagione|temporada)\s*\d*$/i.test(trimmed)) return null
  return trimmed
}

export interface EpisodeRef {
  season: SeriesSeason
  episode: SeriesEpisode
}

export function findEpisode(seasons: SeriesSeason[], match: (episode: SeriesEpisode) => boolean): EpisodeRef | null {
  for (const season of seasons) {
    for (const episode of season.episodes ?? []) {
      if (episode.media_file_id && match(episode)) return { season, episode }
    }
  }
  return null
}

export function seasonWatched(season: SeriesSeason | undefined, watched: (mediaFileId: string) => boolean): boolean {
  const files = (season?.episodes ?? []).map((episode) => episode.media_file_id).filter((id): id is string => Boolean(id))
  return files.length > 0 && files.every(watched)
}
