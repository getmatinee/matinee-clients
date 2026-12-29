// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Action tiles under the Play button. Offline only the ones that work without the server stay

export type FilmTile = 'watchlist' | 'watched' | 'download'
export type AlbumTile = 'shuffle' | 'download'
export type AudiobookTile = 'speed' | 'finished' | 'download'

export function filmTiles(online: boolean, parts: number): FilmTile[] {
  const tiles: FilmTile[] = []
  if (online) tiles.push('watchlist')
  if (online && parts > 0) tiles.push('watched')
  tiles.push('download')
  return tiles
}

export function albumTiles(playableTracks: number): AlbumTile[] {
  return playableTracks > 1 ? ['shuffle', 'download'] : ['download']
}

export function audiobookTiles(online: boolean, chapters: number): AudiobookTile[] {
  return online && chapters > 0 ? ['speed', 'finished', 'download'] : ['speed', 'download']
}
