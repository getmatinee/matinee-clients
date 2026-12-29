// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Server letter index for the A-Z jump bar, which wins over the letters seen in loaded pages

export interface ServerLetter {
  letter: string
  index: number
}

interface LetterListing {
  libraryId: string
  grouped: boolean
  genre?: string
}

// The index exists only for the ascending title order. Only the grouped audiobook grid names its listing, since every grid pages /media by library
export function lettersQuery(listing: LetterListing): Record<string, string> {
  const query: Record<string, string> = {}
  if (listing.grouped) query.listing = 'book_series'
  query.library_id = listing.libraryId
  if (listing.genre) query.genre = listing.genre
  query.sort = 'title'
  query.order = 'asc'
  return query
}

// The server index is exact, so a letter it lacks stays disabled even mid-load
export function mergeLetterIndex(server: ServerLetter[] | null, loaded: Map<string, number>): Map<string, number> {
  if (!server || server.length === 0) return loaded
  const map = new Map<string, number>()
  for (const { letter, index } of server) {
    if (index >= 0 && !map.has(letter)) map.set(letter, index)
  }
  return map
}

// Null while the target sits past the loaded pages
export function jumpRow(index: number | undefined, loadedCount: number, columns: number): number | null {
  if (index === undefined || index < 0 || index >= loadedCount) return null
  return Math.floor(index / columns)
}
