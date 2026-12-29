// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Public surface of the phone music player. Screens read and drive playback through useMusicPlayer only

import { getAudioEngine } from './nativeEngine'

export type { AlbumSource, AudioError, MusicTrack, RepeatMode, ShuffleMode, SleepTimer } from './types'
export { MusicPlayerProvider, useMusicPlayer } from './MusicPlayerProvider'
export { toggleTrackFavorite, useIsFavoriteTrack } from './favorites'
export { AUDIO_QUALITY_KBPS, PLAYBACK_RATES, setAudioPreferences, useAudioPreferences, type AudioQuality } from './preferences'
export { clearSessionContext, keychainTokenStore, syncSessionContext } from './sessionContext'

// Video and music share one audio focus, and the video player takes it whenever it starts
export function pauseMusicForVideo(): void {
  getAudioEngine().pause()
}
