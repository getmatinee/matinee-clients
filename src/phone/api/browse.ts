// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Listing calls of the home, library and search tabs that the shared client has no helper for

import { request, type ContinueItem, type Genre, type Library, type MediaItem } from '../../api'
import { isContinueItem } from '../components/browse/model'

export function getLibrary(libraryId: string): Promise<Library> {
  return request<Library>(`/libraries/${encodeURIComponent(libraryId)}`)
}

export async function getContinueRow(): Promise<ContinueItem[]> {
  const data = await request<ContinueItem[]>('/playback/recent?limit=20')
  return (data || []).filter(isContinueItem)
}

export async function getLibraryRecent(libraryId: string, limit = 20): Promise<MediaItem[]> {
  const data = await request<{ media?: MediaItem[] }>(`/libraries/${encodeURIComponent(libraryId)}/recent?limit=${limit}`)
  return data?.media || []
}

// Only the genres the library carries, the same list the web filter offers
export async function getLibraryGenres(libraryId: string): Promise<Genre[]> {
  const data = await request<Genre[]>(`/genres?library_id=${encodeURIComponent(libraryId)}`)
  return Array.isArray(data) ? data : []
}
