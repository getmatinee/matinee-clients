// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Light haptics. Android uses the feedback of the view, which needs no permission and follows the system setting

import { Platform } from 'react-native'
import { AndroidHaptics, ImpactFeedbackStyle, NotificationFeedbackType, impactAsync, notificationAsync, performAndroidHapticsAsync } from 'expo-haptics'

type Beat = 'on' | 'off' | 'long' | 'success'

// Android refuses a constant older than the device, so each beat falls back to the context click every version knows
export function androidHapticFor(beat: Beat, sdk: number): AndroidHaptics {
  if (beat === 'long') return AndroidHaptics.Long_Press
  if (beat === 'success') return sdk >= 30 ? AndroidHaptics.Confirm : AndroidHaptics.Context_Click
  if (sdk < 34) return AndroidHaptics.Context_Click
  return beat === 'on' ? AndroidHaptics.Toggle_On : AndroidHaptics.Toggle_Off
}

function play(beat: Beat, ios: () => Promise<void>): void {
  const done = Platform.OS === 'android' ? performAndroidHapticsAsync(androidHapticFor(beat, Number(Platform.Version))) : ios()
  done.catch(() => {})
}

export function toggleHaptic(on: boolean): void {
  play(on ? 'on' : 'off', () => impactAsync(ImpactFeedbackStyle.Light))
}

export function longPressHaptic(): void {
  play('long', () => impactAsync(ImpactFeedbackStyle.Medium))
}

export function successHaptic(): void {
  play('success', () => notificationAsync(NotificationFeedbackType.Success))
}
