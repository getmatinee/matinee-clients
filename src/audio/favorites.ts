// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Favourite tracks of the signed-in account, one store behind every heart on screen and the heart the car shows

import { useSyncExternalStore } from 'react'
import { addFavoriteTrack, getFavoriteTrackIds, removeFavoriteTrack } from '../api'
import { createMembershipStore } from './membershipStore'

const store = createMembershipStore(getFavoriteTrackIds)
const none: ReadonlySet<string> = new Set()

export function subscribeFavoriteTracks(listener: () => void): () => void {
  return store.subscribe(listener)
}

export function favoriteTrackIds(): ReadonlySet<string> {
  return store.snapshot() ?? none
}

export function refreshFavoriteTracks(): Promise<void> {
  return store.refresh()
}

export function ensureFavoriteTracks(): void {
  store.ensure()
}

// Resolves to the new state and puts the heart back when the server refuses
export function toggleTrackFavorite(mediaFileId: string): Promise<boolean> {
  return store.toggle(mediaFileId, (member) => (member ? addFavoriteTrack(mediaFileId) : removeFavoriteTrack(mediaFileId)))
}

export function forgetFavoriteTracks(): void {
  store.reset()
}

export function useIsFavoriteTrack(mediaFileId: string | undefined): boolean {
  const ids = useSyncExternalStore(subscribeFavoriteTracks, favoriteTrackIds)
  return mediaFileId ? ids.has(mediaFileId) : false
}
