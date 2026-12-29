// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Native audio engine of the phone app. Android plays in a media3 MediaLibraryService for Android Auto, iOS in an AVQueuePlayer for CarPlay

import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core'

export type RepeatMode = 'off' | 'all' | 'one'
export type ShuffleMode = 'off' | 'album' | 'all'

interface NativeTrack {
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

// isPlaying is the play intent, not the momentary rate. loading says the player is not rolling yet
export interface NativeStatePayload {
  isPlaying?: boolean
  index?: number
  positionSeconds?: number
  durationSeconds?: number
  loading?: boolean
  repeatMode?: RepeatMode
  shuffleMode?: ShuffleMode
  error?: { kind?: string; limit?: string; reason?: string } | null
}

export interface NativeQueuePayload {
  tracks?: NativeTrack[]
  index?: number
}

// Native code applies kids exactly as kidsAllowsMedia does. Null hides nothing, and a stored context without the key hides every download
export interface SessionContext {
  baseUrl: string
  userId: string
  token: string
  deviceId: string
  quality: string
  volumeLeveling: boolean
  kids: { active: boolean; maxAge: number | null; libraryIds: string[]; pending: boolean } | null
}

// What the native layer of the Capacitor app stored. Null when that app never signed in on this device
interface LegacySession {
  baseUrl: string
  userId: string
  token: string
  deviceId: string
}

type MediaPlayerEvents = {
  state: (state: NativeStatePayload) => void
  queue: (queue: NativeQueuePayload) => void
  sleepElapsed: () => void
  favorite: (event: { mediaFileId: string; favorite: boolean }) => void
}

// endsAt of setSleepTimer is epoch milliseconds, and kind is minutes, track or off
declare class MediaPlayerModule extends NativeModule<MediaPlayerEvents> {
  setQueue(tracks: NativeTrack[], startIndex: number, startTimeSeconds: number, paused: boolean): Promise<void>
  play(): Promise<void>
  pause(): Promise<void>
  stop(): Promise<void>
  seek(positionSeconds: number): Promise<void>
  skipTo(index: number, restart: boolean): Promise<void>
  setRepeatMode(mode: RepeatMode): Promise<void>
  setShuffleMode(mode: ShuffleMode): Promise<void>
  setPlaybackRate(rate: number): Promise<void>
  setVolume(volume: number, muted: boolean): Promise<void>
  setGain(factor: number): Promise<void>
  setFavorite(favorite: boolean | null): Promise<void>
  setSleepTimer(kind: string, endsAt: number): Promise<void>
  setQuality(quality: string): Promise<void>
  getState(): Promise<{ state: NativeStatePayload; queue: NativeQueuePayload }>
  setSessionContext(context: SessionContext): Promise<void>
  clearSessionContext(): Promise<void>
  legacySession(): Promise<LegacySession | null>
  readSecureToken(): Promise<string | null>
  rememberedPosition(albumId: string): Promise<{ mediaFileId: string; positionSeconds: number; watched: boolean; at: number } | null>
}

export default requireOptionalNativeModule<MediaPlayerModule>('MatineeMediaPlayer')
