// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sort options for the library grid and the per-type rules that trim them

export interface SortMode {
  value: string
  sort: string
  order: 'asc' | 'desc'
  label: string
}

const SORT_MODES: SortMode[] = [
  { value: 'title_asc', sort: 'title', order: 'asc', label: 'sortSelect.titleAsc' },
  { value: 'title_desc', sort: 'title', order: 'desc', label: 'sortSelect.titleDesc' },
  { value: 'created_at_desc', sort: 'created_at', order: 'desc', label: 'sortSelect.recentlyAdded' },
  { value: 'rating_desc', sort: 'rating_average', order: 'desc', label: 'sortSelect.rating' },
  { value: 'release_desc', sort: 'release_date', order: 'desc', label: 'common.releaseDate' },
]

// The grouped audiobook listing on the server only understands these sorts
const GROUPED_SORT_VALUES = ['title_asc', 'title_desc', 'created_at_desc']

export function sortModesFor(libraryType: string, grouped: boolean): SortMode[] {
  const audio = libraryType === 'music' || libraryType === 'audiobooks'
  return SORT_MODES.filter((mode) => {
    if (grouped && !GROUPED_SORT_VALUES.includes(mode.value)) return false
    if (audio && mode.value === 'rating_desc') return false
    if (libraryType === 'audiobooks' && mode.value === 'release_desc') return false
    return true
  })
}
