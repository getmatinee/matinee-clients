// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Drag-down gesture that folds the full player back into the mini player, as the web sheet does

import { useMemo, useRef } from 'react'
import { Animated, Dimensions, PanResponder } from 'react-native'

// dy in points and vy in points per millisecond, as PanResponder reports them
export function shouldDismiss(dy: number, vy: number, height: number): boolean {
  return dy > Math.min(160, height * 0.2) || (dy > 40 && vy > 0.9)
}

// Only a mostly vertical downward drag claims the touch, so taps, the seek bar and sideways swipes keep working
export function claimsDrag(dx: number, dy: number): boolean {
  return dy > 8 && Math.abs(dy) > Math.abs(dx) * 1.5
}

export function useSwipeDown(onDismiss: () => void, enabled: boolean) {
  const translateY = useRef(new Animated.Value(0)).current
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss
  const responder = useMemo(() => {
    const settle = () => Animated.spring(translateY, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start()
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => claimsDrag(gesture.dx, gesture.dy),
      onPanResponderMove: (_, gesture) => translateY.setValue(Math.max(0, gesture.dy)),
      onPanResponderRelease: (_, gesture) => {
        const height = Dimensions.get('window').height
        if (!shouldDismiss(gesture.dy, gesture.vy, height)) {
          settle()
          return
        }
        Animated.timing(translateY, { toValue: height, duration: 180, useNativeDriver: true }).start(() => dismiss.current())
      },
      onPanResponderTerminate: settle,
    })
  }, [translateY])
  return { panHandlers: enabled ? responder.panHandlers : undefined, translateY }
}
