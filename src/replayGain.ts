// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// ReplayGain selection for the music queue, the same rule the web player applies

export interface LeveledTrack {
  albumId?: string
  replaygainTrackGain?: number
  replaygainAlbumGain?: number
}

// Levels a whole album per album so its quiet tracks stay quiet, and a mixed queue per track
export function replayGainDb(queue: LeveledTrack[], current: LeveledTrack | null, leveling: boolean): number | null {
  if (!leveling || !current) return null
  const singleAlbum = queue.length > 0 && queue.every((entry) => entry.albumId === queue[0].albumId)
  const gain = singleAlbum
    ? (current.replaygainAlbumGain ?? current.replaygainTrackGain)
    : (current.replaygainTrackGain ?? current.replaygainAlbumGain)
  return gain ?? null
}

// Attenuation only, since amplifying past the player's ceiling would clip instead of making it louder
export function replayGainFactor(db: number | null): number {
  return db == null ? 1 : Math.min(1, Math.pow(10, db / 20))
}
