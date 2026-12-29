// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Device-scoped audio settings, the same set the web player keeps in the browser, held in memory and persisted in AsyncStorage

import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { RepeatMode } from '../../modules/media-player'

export type AudioQuality = 'original' | 'high' | 'medium' | 'low'

export interface AudioPreferences {
  volumeLeveling: boolean
  streamQuality: AudioQuality
  downloadQuality: AudioQuality
  repeatMode: RepeatMode
  audiobookRate: number
}

// Original means untouched bytes
export const AUDIO_QUALITY_KBPS: Record<AudioQuality, number> = {
  original: 0,
  high: 320,
  medium: 192,
  low: 128,
}

export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2]

const STORAGE_KEY = 'matinee.playback.audio'
const DEFAULTS: AudioPreferences = {
  volumeLeveling: true,
  streamQuality: 'original',
  downloadQuality: 'original',
  repeatMode: 'all',
  audiobookRate: 1,
}

let current: AudioPreferences = DEFAULTS
let loading: Promise<AudioPreferences> | null = null
let persisting: Promise<void> = Promise.resolve()
const listeners = new Set<() => void>()

function isQuality(value: unknown): value is AudioQuality {
  return value === 'original' || value === 'high' || value === 'medium' || value === 'low'
}

export function clampPlaybackRate(rate: number): number {
  return PLAYBACK_RATES.includes(rate) ? rate : 1
}

function normalizeAudioPreferences(value: unknown): AudioPreferences {
  const stored = (value && typeof value === 'object' ? value : {}) as Partial<AudioPreferences>
  return {
    volumeLeveling: stored.volumeLeveling !== false,
    streamQuality: isQuality(stored.streamQuality) ? stored.streamQuality : DEFAULTS.streamQuality,
    downloadQuality: isQuality(stored.downloadQuality) ? stored.downloadQuality : DEFAULTS.downloadQuality,
    repeatMode: stored.repeatMode === 'off' || stored.repeatMode === 'one' || stored.repeatMode === 'all' ? stored.repeatMode : DEFAULTS.repeatMode,
    audiobookRate: clampPlaybackRate(Number(stored.audiobookRate)),
  }
}

export function loadAudioPreferences(): Promise<AudioPreferences> {
  if (!loading) {
    loading = AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
      let parsed: unknown = null
      try { parsed = raw ? JSON.parse(raw) : null } catch {}
      const next = normalizeAudioPreferences(parsed)
      if (JSON.stringify(next) !== JSON.stringify(current)) {
        current = next
        listeners.forEach((listener) => listener())
      }
      return current
    }).catch(() => current)
  }
  return loading
}

export function getAudioPreferences(): AudioPreferences {
  return current
}

export function setAudioPreferences(patch: Partial<AudioPreferences>): void {
  const next = normalizeAudioPreferences({ ...current, ...patch })
  if (JSON.stringify(next) === JSON.stringify(current)) return
  current = next
  const text = JSON.stringify(next)
  persisting = persisting.then(() => AsyncStorage.setItem(STORAGE_KEY, text)).catch(() => {})
  listeners.forEach((listener) => listener())
}

export function onAudioPreferencesChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useAudioPreferences(): AudioPreferences {
  return useSyncExternalStore(onAudioPreferencesChange, getAudioPreferences)
}
