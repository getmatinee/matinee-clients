// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Requests of the movie, series and person pages that the shared API client lacks, in the shapes matinee-web reads

import { request, type MediaItem, type Person, type TVEpisode, type TVSeason } from '../../api'

interface AudioTrackRow {
  language?: string | null
}

// GET /media/:id carries the library, which the shared MediaItem leaves out
export type VideoDetail = MediaItem & { library_id?: string | null }

export interface SeriesEpisode extends TVEpisode {
  audio_tracks?: AudioTrackRow[]
}

export interface SeriesSeason extends TVSeason {
  overview?: string | null
  episodes?: SeriesEpisode[]
}

// GET /tv/:id, the series with every season and its episodes in one answer, as the web series page loads it
export interface SeriesDetail extends Omit<MediaItem, 'files'> {
  library_id?: string | null
  series?: { total_seasons?: number; total_episodes?: number }
  seasons?: SeriesSeason[]
}

export function getSeriesDetail(seriesId: string): Promise<SeriesDetail> {
  return request<SeriesDetail>(`/tv/${seriesId}`)
}

// GET /people/:id also names the IMDb id and a homepage, which the shared Person leaves out
export type PersonDetail = Person & { imdb_id?: string; homepage?: string }
