// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Cover of a queue track for the mini player and the now playing page, the downloaded copy while the server is out of reach

import { getCoverSnapshot, useLocalArtwork, useOfflineItem, useOnline } from '../../../offline'
import { coverSource } from './audioRules'

export function useTrackCover(track: { albumId: string; posterUrl?: string } | null | undefined): { path?: string; uri?: string } {
  const online = useOnline()
  const albumId = online ? undefined : track?.albumId
  // The selector reads the whole catalog, since a downloaded playlist holds covers of albums that have no download of their own
  const path = useOfflineItem(albumId, () => (albumId ? getCoverSnapshot(albumId) : undefined))
  const local = useLocalArtwork(path)
  return local ? { uri: local } : coverSource(track?.posterUrl)
}
