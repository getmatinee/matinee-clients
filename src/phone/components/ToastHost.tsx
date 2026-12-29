// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Draws the toast in front, clear of the tab bar, the mini player and the keyboard, or at the top of an open sheet

import { useEffect, useRef, useState } from 'react'
import { Animated, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMusicPlayer } from '../../audio'
import { toastBottom, useFootChrome, useShownToast, type Toast } from '../feedback'
import { useKeyboardHeight } from '../keyboard'
import { radius, space } from '../theme'
import { useColors } from '../ThemeContext'
import { MINI_PLAYER_HEIGHT } from './MiniPlayer'
import Txt from './Txt'

export default function ToastHost({ inSheet = false }: { inSheet?: boolean }) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight()
  const { currentTrack, queue } = useMusicPlayer()
  const toast = useShownToast()
  const chrome = useFootChrome()
  const [shown, setShown] = useState<Toast | null>(null)
  const opacity = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (toast) {
      setShown(toast)
      Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true }).start()
      return
    }
    Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setShown(null)
    })
  }, [toast, opacity])

  if (!shown) return null
  const miniPlayer = currentTrack && queue.length > 0 ? MINI_PLAYER_HEIGHT : 0
  const place = inSheet ? { top: insets.top + space.sm } : { bottom: toastBottom({ chrome, inset: insets.bottom, keyboard, miniPlayer }) }
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.toast, place, { opacity, backgroundColor: shown.kind === 'error' ? colors.dangerFill : colors.surface2, borderColor: colors.border }]}
    >
      <Txt variant="secondary" color={shown.kind === 'error' ? 'onDanger' : 'text'}>{shown.message}</Txt>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  toast: { position: 'absolute', left: space.lg, right: space.lg, padding: space.md, borderRadius: radius.control, borderWidth: StyleSheet.hairlineWidth },
})
