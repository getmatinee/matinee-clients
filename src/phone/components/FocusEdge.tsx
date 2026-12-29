// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Terracotta edge over a focused input, faded in over 120 ms at the web's 60 percent so the border colour itself never animates

import { useEffect } from 'react'
import { StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { durations, ease, useReducedMotion } from '../motion'
import { radius } from '../theme'
import { useColors } from '../ThemeContext'

const FOCUSED_OPACITY = 0.6

export default function FocusEdge({ focused, corner = radius.control }: { focused: boolean; corner?: number }) {
  const colors = useColors()
  const reduced = useReducedMotion()
  const shown = useSharedValue(0)
  useEffect(() => {
    shown.value = ease(focused ? FOCUSED_OPACITY : 0, reduced, durations.focus)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, reduced])
  const animated = useAnimatedStyle(() => ({ opacity: shown.value }))
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.edge, { borderRadius: corner, borderColor: colors.primary }, animated]} />
}

const styles = StyleSheet.create({
  edge: { borderWidth: 1.5 },
})
