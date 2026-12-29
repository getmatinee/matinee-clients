// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Spring of a card or a prominent button under the finger, down to 0.96 on touch and back with a slight overshoot

import { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { PRESSED_SCALE, durations, ease, release, useReducedMotion } from '../motion'

export function usePressScale() {
  const reduced = useReducedMotion()
  const scale = useSharedValue(1)
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  return {
    style,
    onPressIn: () => {
      scale.value = ease(reduced ? 1 : PRESSED_SCALE, reduced, durations.press)
    },
    onPressOut: () => {
      scale.value = release(1, reduced)
    },
  }
}
