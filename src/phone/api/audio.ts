// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Server calls of the music and audiobook pages that src/api.ts does not carry

import { getAudiobooks, getMediaPlaybackState, request, type MediaItem } from '../../api'

export type AudioFile = NonNullable<MediaItem['files']>[number]

export interface AudioMedia extends MediaItem {
  library_id?: string
}

export interface FileState {
  watched: boolean
  current_time_seconds?: number
  progress_percent?: number
}

export function getAudioMedia(mediaId: string): Promise<AudioMedia> {
  return request<AudioMedia>(`/media/${mediaId}`)
}

export async function getFileStates(mediaId: string): Promise<Record<string, FileState>> {
  const states = await getMediaPlaybackState(mediaId)
  const map: Record<string, FileState> = {}
  for (const state of states) {
    map[state.media_file_id] = {
      watched: state.watched,
      current_time_seconds: state.current_time_seconds,
      progress_percent: state.progress_percent,
    }
  }
  return map
}

export function getSeriesBooks(name: string, libraryId?: string): Promise<MediaItem[]> {
  return getAudiobooks({ bookSeries: name, libraryId, sort: 'book_number', order: 'asc', limit: 500 }).then((page) => page.media)
}

// Empty when nobody pinned a cover, and the page then takes the cover of a book
export async function getBookSeriesCover(name: string, libraryId?: string): Promise<string> {
  const library = libraryId ? `&library_id=${encodeURIComponent(libraryId)}` : ''
  const data = await request<{ poster_url?: string }>(`/audiobooks/series-meta?name=${encodeURIComponent(name)}${library}`)
  return data?.poster_url ?? ''
}
