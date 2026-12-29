// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Device-local TV settings, not account-wide
import durable from './durableStorage'
import type { RepeatMode } from './queueAdvance'

export const COVER_SIZE_MIN = -3
export const COVER_SIZE_MAX = 3
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2]
const REPEAT_MODES: RepeatMode[] = ['off', 'all', 'one']

export interface TVSettings {
  coverSizeStep: number
  repeatMode: RepeatMode
  librarySort: Record<string, string>
  audiobookRate: number
  uiSounds: boolean
  volumeLeveling: boolean
}

const KEY = 'matinee.tvSettings'
const DEFAULTS: TVSettings = {
  coverSizeStep: 0,
  repeatMode: 'all',
  librarySort: {},
  audiobookRate: 1,
  uiSounds: true,
  volumeLeveling: true,
}

let cached: TVSettings | null = null

export async function getTVSettings(): Promise<TVSettings> {
  if (cached) return cached
  let parsed: TVSettings
  try {
    const raw = await durable.get(KEY)
    parsed = raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS }
    if (!Number.isInteger(parsed.coverSizeStep)) parsed.coverSizeStep = 0
    parsed.coverSizeStep = Math.max(COVER_SIZE_MIN, Math.min(COVER_SIZE_MAX, parsed.coverSizeStep))
    if (typeof parsed.librarySort !== 'object' || parsed.librarySort === null) parsed.librarySort = {}
    if (!PLAYBACK_RATES.includes(parsed.audiobookRate)) parsed.audiobookRate = 1
    if (!REPEAT_MODES.includes(parsed.repeatMode)) parsed.repeatMode = DEFAULTS.repeatMode
    if (typeof parsed.uiSounds !== 'boolean') parsed.uiSounds = DEFAULTS.uiSounds
    if (typeof parsed.volumeLeveling !== 'boolean') parsed.volumeLeveling = DEFAULTS.volumeLeveling
  } catch {
    parsed = { ...DEFAULTS }
  }
  cached = parsed
  return parsed
}

export function getCachedTVSettings(): TVSettings {
  return cached ?? { ...DEFAULTS }
}

export async function updateTVSettings(patch: Partial<TVSettings>): Promise<TVSettings> {
  const current = await getTVSettings()
  cached = { ...current, ...patch }
  await durable.set(KEY, JSON.stringify(cached)).catch(() => {})
  return cached
}
