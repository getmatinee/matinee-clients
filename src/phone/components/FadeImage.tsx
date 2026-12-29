// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Picture that fades in once it has loaded instead of popping in line by line

import type { ImageResizeMode, ImageSourcePropType, ImageStyle, StyleProp } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { durations, ease, useReducedMotion } from '../motion'

export default function FadeImage({
  source,
  style,
  resizeMode = 'cover',
  blurRadius,
  duration = durations.image,
  onError,
}: {
  source: ImageSourcePropType
  style?: StyleProp<ImageStyle>
  resizeMode?: ImageResizeMode
  blurRadius?: number
  duration?: number
  onError?: () => void
}) {
  const reduced = useReducedMotion()
  const opacity = useSharedValue(reduced ? 1 : 0)
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Animated.Image
      source={source}
      style={[style, animated]}
      resizeMode={resizeMode}
      blurRadius={blurRadius}
      // Android would fade the picture a second time on its own
      fadeDuration={0}
      onLoad={() => {
        opacity.value = ease(1, reduced, duration)
      }}
      onError={onError}
      accessibilityIgnoresInvertColors
    />
  )
}
