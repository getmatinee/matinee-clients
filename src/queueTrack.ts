// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One entry of the music player's queue, and the shape a server track takes there

import type { MusicTrack } from './api'

export interface QueueTrack {
  mediaFileId: string
  title: string
  album: string
  albumId?: string
  artist?: string
  mediaType?: string
  trackNumber?: number
  discNumber?: number
  durationSeconds: number
  resumeSeconds?: number
  posterUrl?: string
  backdropUrl?: string
  replaygainTrackGain?: number
  replaygainAlbumGain?: number
}

export function queueTrackOf(track: MusicTrack): QueueTrack {
  return {
    mediaFileId: track.media_file_id,
    title: track.track_title,
    album: track.album_title,
    albumId: track.album_id,
    artist: track.artist,
    mediaType: 'music',
    trackNumber: track.track_number ?? 0,
    discNumber: track.disc_number ?? 1,
    durationSeconds: track.duration_seconds ?? 0,
    posterUrl: track.poster_url,
    replaygainTrackGain: track.replaygain_track_gain,
    replaygainAlbumGain: track.replaygain_album_gain,
  }
}
