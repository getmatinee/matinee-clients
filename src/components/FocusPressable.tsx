// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Pressable every TV control builds on, with its focus state, the focus ring, the gated click and an optional grow on focus

import type { ReactNode, Ref } from 'react'
import { Platform, Pressable, StyleSheet, type PressableInstance, type PressableProps, type StyleProp, type ViewStyle } from 'react-native'
import { useFocusState } from '../hooks/useFocusState'
import { playUiSound } from '../lib/uiSound'
import { colors, focus } from '../theme'
import { FocusGrow, useReduceMotion } from './motion'

type FocusPressableProps = Omit<PressableProps, 'children' | 'style' | 'onPress' | 'onFocus' | 'onBlur' | 'android_disableSound'> & {
  ref?: Ref<PressableInstance>
  onPress?: () => void
  onFocus?: () => void
  onBlur?: () => void
  style?: StyleProp<ViewStyle>
  focusedStyle?: StyleProp<ViewStyle>
  ring?: boolean
  scale?: number
  glowRadius?: number
  clearance?: number
  frameStyle?: StyleProp<ViewStyle>
  children: ReactNode | ((focused: boolean) => ReactNode)
}

// Apple TV grows a focused control through the system's own focus animation, which also gives it the parallax shift
function tvParallax(scale: number, reduceMotion: boolean) {
  const shift = reduceMotion ? 0 : 2
  return { enabled: true, magnification: scale, shiftDistanceX: shift, shiftDistanceY: shift, tiltAngle: 0.05 }
}

// Growing needs clearance on both sides. Android TV draws the growth and the glow itself
export default function FocusPressable({
  ref,
  onPress,
  onFocus,
  onBlur,
  style,
  focusedStyle,
  ring = true,
  scale,
  glowRadius,
  clearance = focus.clearance,
  frameStyle,
  disabled,
  children,
  ...pressableProps
}: FocusPressableProps) {
  const { focused, onFocus: markFocused, onBlur: markBlurred } = useFocusState()
  const reduceMotion = useReduceMotion()
  const appleTV = Platform.OS === 'ios'

  const control = (
    <Pressable
      ref={ref}
      tvParallaxProperties={appleTV && scale !== undefined ? tvParallax(scale, reduceMotion) : undefined}
      {...pressableProps}
      android_disableSound
      disabled={disabled}
      onPress={
        onPress &&
        (() => {
          if (disabled) return
          playUiSound()
          onPress()
        })
      }
      onFocus={() => {
        markFocused()
        onFocus?.()
      }}
      onBlur={() => {
        markBlurred()
        onBlur?.()
      }}
      style={[ring && styles.ring, style, ring && focused && styles.ringFocused, focused && focusedStyle]}
    >
      {typeof children === 'function' ? children(focused) : children}
    </Pressable>
  )
  if (scale === undefined) return control
  return (
    <FocusGrow
      focused={focused}
      scale={appleTV ? 1 : scale}
      glowRadius={appleTV ? undefined : glowRadius}
      style={[clearance > 0 && { marginHorizontal: clearance }, frameStyle]}
    >
      {control}
    </FocusGrow>
  )
}

const styles = StyleSheet.create({
  ring: { borderWidth: focus.borderWidth, borderColor: 'transparent' },
  ringFocused: { borderColor: colors.primaryLight },
})
