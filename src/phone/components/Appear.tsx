// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Fades its children in once they mount, rising 8 points for an empty or error state and in place for content replacing a skeleton

import { useEffect, type ReactNode } from 'react'
import type { StyleProp, ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { ENTER_RISE, durations, ease, useReducedMotion } from '../motion'

export default function Appear({ rise = false, style, children }: { rise?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduced = useReducedMotion()
  const shown = useSharedValue(reduced ? 1 : 0)
  const duration = rise ? durations.enter : durations.content

  useEffect(() => {
    shown.value = ease(1, reduced, duration)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const animated = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: rise ? (1 - shown.value) * ENTER_RISE : 0 }],
  }))
  return <Animated.View style={[style, animated]}>{children}</Animated.View>
}
