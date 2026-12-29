// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Turns what the device knows of its downloads into the progress, watched marks and resume points the pages show while the server is out of reach

import type { SeriesResume } from '../seriesResume'

export interface KnownState {
  current_time_seconds?: number
  watched: boolean
  at: number
}

interface EpisodeFile {
  mediaFileId: string
  localPath?: string
  durationSeconds?: number
  title?: string
  episodeId?: string
  seasonNumber?: number
  episodeNumber?: number
}

// The fields of the server's next and previous episode answers that the player reads
export interface NeighbourEpisode {
  media_file_id: string
  episode_id: string
  series_media_id: string
  season_number: number
  episode_number: number
  title?: string | null
}

// What the native audio player last played of one audiobook on this device
export interface LastPlayed {
  mediaFileId: string
  positionSeconds: number
  watched: boolean
  at: number
}

interface FileProgress {
  watched: boolean
  current_time_seconds?: number
  progress_percent?: number
}

// Percent from 0 to 100, and a started file of unknown length counts as one percent so it still reads as started
export function knownPercent(state: { current_time_seconds?: number; watched: boolean }, durationSeconds?: number | null): number {
  if (state.watched) return 100
  const seconds = Math.max(0, state.current_time_seconds ?? 0)
  if (seconds <= 0) return 0
  const duration = Math.max(0, durationSeconds ?? 0)
  return duration > 0 ? Math.min(100, (seconds / duration) * 100) : 1
}

export function deviceEpisodeStates(files: EpisodeFile[], known: Record<string, KnownState | null | undefined>): Record<string, { watched: boolean; progress: number }> {
  const states: Record<string, { watched: boolean; progress: number }> = {}
  for (const file of files) {
    const state = known[file.mediaFileId]
    if (!state) continue
    const progress = knownPercent(state, file.durationSeconds)
    if (state.watched || progress > 0) states[file.mediaFileId] = { watched: state.watched, progress }
  }
  return states
}

// Follows the list on the series page, which starts with the newest video where the library asks for it
function episodesInOrder(files: EpisodeFile[], newestFirst: boolean): EpisodeFile[] {
  const step = newestFirst ? -1 : 1
  return files
    .filter((file) => file.episodeId && file.seasonNumber != null && file.episodeNumber != null)
    .sort((a, b) => step * (a.seasonNumber! - b.seasonNumber! || a.episodeNumber! - b.episodeNumber!))
}

// The downloaded episode this account played last, or the downloaded one after it once that is finished. Null when it played none of them or nothing is left
export function deviceSeriesResume(
  seriesMediaId: string,
  files: EpisodeFile[],
  known: Record<string, KnownState | null | undefined>,
  newestFirst: boolean,
): SeriesResume | null {
  const episodes = episodesInOrder(files, newestFirst)
  let last = -1
  episodes.forEach((file, index) => {
    const state = known[file.mediaFileId]
    if (!state || (!state.watched && (state.current_time_seconds ?? 0) <= 0)) return
    if (last < 0 || state.at > known[episodes[last].mediaFileId]!.at) last = index
  })
  if (last < 0) return null
  const finished = known[episodes[last].mediaFileId]!.watched
  const target = episodes[finished ? last + 1 : last]
  if (!target) return null
  const state = finished ? undefined : known[target.mediaFileId]!
  return {
    series_media_id: seriesMediaId,
    status: 'resume',
    media_file_id: target.mediaFileId,
    episode_id: target.episodeId!,
    season_number: target.seasonNumber!,
    episode_number: target.episodeNumber!,
    episode_title: null,
    still_url: null,
    position_seconds: state?.current_time_seconds ?? 0,
    duration_seconds: target.durationSeconds ?? null,
    progress_percent: state ? knownPercent(state, target.durationSeconds) : 0,
  }
}

// If the native player played last, its file has the position and every file before it counts as finished
export function offlineBookStates(
  files: Array<{ id: string; duration_seconds?: number | null }>,
  known: Record<string, KnownState | null | undefined>,
  last: LastPlayed | null,
): Record<string, FileProgress> {
  const newest = files.reduce((at, file) => Math.max(at, known[file.id]?.at ?? -1), -1)
  const stopped = last && last.at > newest ? files.findIndex((file) => file.id === last.mediaFileId) : -1
  const states: Record<string, FileProgress> = {}
  if (last && stopped >= 0) {
    files.slice(0, stopped).forEach((file) => { states[file.id] = { watched: true, progress_percent: 100 } })
    const state = { watched: last.watched, current_time_seconds: last.positionSeconds }
    states[last.mediaFileId] = { ...state, progress_percent: knownPercent(state, files[stopped].duration_seconds) }
    return states
  }
  for (const file of files) {
    const state = known[file.id]
    if (!state) continue
    states[file.id] = { watched: state.watched, current_time_seconds: state.current_time_seconds, progress_percent: knownPercent(state, file.duration_seconds) }
  }
  return states
}

// Used while the server is out of reach. Episodes that are not on the device are skipped
export function downloadedNeighbour(
  seriesMediaId: string,
  files: EpisodeFile[],
  mediaFileId: string,
  step: 1 | -1,
  newestFirst: boolean,
): NeighbourEpisode | null {
  const episodes = episodesInOrder(files.filter((file) => file.localPath), newestFirst)
  const index = episodes.findIndex((file) => file.mediaFileId === mediaFileId)
  const neighbour = index < 0 ? undefined : episodes[index + step]
  if (!neighbour) return null
  return {
    media_file_id: neighbour.mediaFileId,
    episode_id: neighbour.episodeId!,
    series_media_id: seriesMediaId,
    season_number: neighbour.seasonNumber!,
    episode_number: neighbour.episodeNumber!,
    title: neighbour.title ?? null,
  }
}
