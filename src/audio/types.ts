// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Shapes the music player hands to screens and to the native engine

import type { RepeatMode, ShuffleMode } from '../../modules/media-player'

export type { RepeatMode, ShuffleMode }

export interface MusicTrack {
  mediaFileId: string
  trackTitle: string
  artist?: string
  trackNumber?: number
  discNumber?: number
  albumId: string
  albumTitle: string
  albumArtist?: string
  albumYear?: number
  posterUrl?: string
  libraryId?: string
  durationSeconds?: number
  mediaType?: string
  replaygainTrackGain?: number
  replaygainAlbumGain?: number
}

export interface AlbumSource {
  id: string
  title: string
  album_artist?: string
  release_date?: string | null
  poster_url?: string
  library_id?: string
  media_type?: string
  files: Array<{ id: string; title?: string; artist?: string; track_number?: number; disc_number?: number; duration_seconds?: number; file_path?: string; replaygain_track_gain?: number | null; replaygain_album_gain?: number | null }>
}

export type AudioError = { kind: 'limit'; limit: string } | { kind: 'stream' } | { kind: 'missing' } | { kind: 'expired'; reason: string } | { kind: 'blocked' }

export type SleepTimer = { kind: 'minutes'; endsAt: number } | { kind: 'track' } | null

export interface MusicPlayerValue {
  queue: MusicTrack[]
  index: number
  currentTrack: MusicTrack | null
  isPlaying: boolean
  loading: boolean
  positionSeconds: number
  durationSeconds: number
  repeatMode: RepeatMode
  shuffleMode: ShuffleMode
  playbackRate: number
  sleepTimer: SleepTimer
  error: AudioError | null
  playAlbum: (album: AlbumSource, startFileId?: string, startTime?: number) => void
  playTracks: (tracks: MusicTrack[], startIndex?: number, startTime?: number) => void
  play: () => void
  pause: () => void
  toggle: () => void
  stop: () => void
  seek: (seconds: number) => void
  skipTo: (index: number) => void
  next: () => void
  previous: () => void
  setRepeatMode: (mode: RepeatMode) => void
  setShuffleMode: (mode: ShuffleMode) => void
  setPlaybackRate: (rate: number) => void
  setSleepTimer: (minutes: number | 'track' | null) => void
  removeFromQueue: (index: number) => void
}

export interface EngineState {
  isPlaying: boolean
  index: number
  positionSeconds: number
  durationSeconds: number
  loading: boolean
  repeatMode: RepeatMode
  shuffleMode: ShuffleMode
  error: AudioError | null
}
