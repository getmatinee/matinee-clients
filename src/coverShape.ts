// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Which covers are square, the audio kinds and the libraries whose plugin delivers square pictures

const SQUARE_KINDS = ['music', 'audiobook', 'audiobooks']

export function hasSquareCover(item: { media_type: string; square_poster?: boolean }): boolean {
  return Boolean(item.square_poster) || SQUARE_KINDS.includes(item.media_type)
}

export function isSquareLibrary(library: { library_type: string; square_posters?: boolean }): boolean {
  return Boolean(library.square_posters) || SQUARE_KINDS.includes(library.library_type)
}
