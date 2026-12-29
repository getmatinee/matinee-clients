// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the entries of a library are called when they are counted, because a music library holds albums and no titles

import type { CountedNoun } from './countText'

const LIBRARY_NOUNS: Record<string, CountedNoun> = {
  movie: 'movies',
  tv: 'series',
  documentary: 'documentaries',
  music: 'albums',
  audiobooks: 'books',
  other: 'videos',
}

export function libraryNoun(libraryType: string): CountedNoun {
  return LIBRARY_NOUNS[libraryType] ?? 'titles'
}
