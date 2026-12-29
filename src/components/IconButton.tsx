// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Round focusable icon button used by the player transport controls

import type { ComponentProps, Ref } from 'react'
import { StyleSheet, type PressableInstance } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { colors, focus } from '../theme'
import { dp } from '../scale'
import FocusPressable from './FocusPressable'

export type IconName = ComponentProps<typeof MaterialIcons>['name']
export default function IconButton({
  icon,
  onPress,
  size = dp(26),
  diameter = dp(56),
  focusable = true,
  overArt = false,
  hasTVPreferredFocus = false,
  accessibilityLabel,
  activeColor,
  onFocus,
  ref,
}: {
  icon: IconName
  onPress: () => void
  size?: number
  diameter?: number
  focusable?: boolean
  overArt?: boolean
  hasTVPreferredFocus?: boolean
  accessibilityLabel?: string
  activeColor?: string
  onFocus?: () => void
  ref?: Ref<PressableInstance>
}) {
  return (
    <FocusPressable
      ref={ref}
      scale={focus.controlScale}
      onPress={onPress}
      onFocus={onFocus}
      hasTVPreferredFocus={hasTVPreferredFocus}
      focusable={focusable}
      accessibilityLabel={accessibilityLabel}
      style={[styles.button, overArt && styles.overArt, { width: diameter, height: diameter, borderRadius: diameter / 2 }]}
      focusedStyle={styles.focused}
    >
      {(focused) => (
        <MaterialIcons name={icon} size={size} color={focused ? colors.textOnAccent : activeColor ?? colors.text} />
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  overArt: { backgroundColor: colors.panel },
  focused: { backgroundColor: colors.text },
})
