// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Button clicks through SoundManager, gated by the app setting. Directional sounds come from Android and navigation-sound

import { TurboModuleRegistry, type TurboModule } from 'react-native'
import { getCachedTVSettings } from '../appSettings'
import { shouldPlayUiSound } from '../uiSound'

interface SoundManager extends TurboModule {
  playTouchSound: () => void
}

const soundManager = TurboModuleRegistry.get<SoundManager>('SoundManager')

let suppressed = false
let lastAt = 0

export function setUiSoundsSuppressed(value: boolean): void {
  suppressed = value
}

export function playUiSound(): void {
  if (!soundManager) return
  const now = Date.now()
  if (!shouldPlayUiSound({ enabled: getCachedTVSettings().uiSounds, suppressed, lastAt, now })) return
  lastAt = now
  soundManager.playTouchSound()
}
