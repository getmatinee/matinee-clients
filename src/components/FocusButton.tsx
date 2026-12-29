// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Standard focusable pill button with label, optional icon and primary variant

import { StyleProp, StyleSheet, ViewStyle } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { colors, focus, radius, space } from '../theme'
import { dp } from '../scale'
import FocusPressable from './FocusPressable'
import Txt from './Txt'
import type { IconName } from './IconButton'

// Block fills the width of its column, as wide as the fields above it. overArt gives a secondary button a dark surface that reads on bright artwork
export default function FocusButton({
  label,
  onPress,
  icon,
  opens = false,
  compact = false,
  primary = false,
  block = false,
  overArt = false,
  hasTVPreferredFocus = false,
  disabled = false,
  style,
  onFocus,
  onBlur,
}: {
  label: string
  onPress: () => void
  icon?: IconName
  opens?: boolean
  compact?: boolean
  primary?: boolean
  block?: boolean
  overArt?: boolean
  hasTVPreferredFocus?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  onFocus?: () => void
  onBlur?: () => void
}) {
  return (
    <FocusPressable
      scale={focus.controlScale}
      clearance={block ? 0 : focus.clearance}
      frameStyle={[block && styles.block, disabled && styles.disabled, style]}
      onPress={onPress}
      onFocus={onFocus}
      onBlur={onBlur}
      hasTVPreferredFocus={hasTVPreferredFocus}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={[styles.button, compact && styles.compact, primary ? styles.primary : overArt ? styles.overArt : styles.secondary]}
      focusedStyle={primary && styles.primaryFocused}
    >
      {icon && <MaterialIcons name={icon} size={dp(20)} color={primary ? colors.onPrimary : colors.text} />}
      <Txt weight="semibold" color={primary ? 'onPrimary' : 'text'}>
        {label}
      </Txt>
      {opens && <MaterialIcons name="expand-more" size={dp(20)} color={colors.textMuted} style={styles.opens} />}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  button: {
    paddingVertical: space.md,
    paddingHorizontal: space.xl,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  compact: { paddingVertical: space.sm, paddingHorizontal: space.lg },
  opens: { marginRight: -space.sm },
  primary: { backgroundColor: colors.primary },
  primaryFocused: { backgroundColor: colors.primaryHover },
  secondary: { backgroundColor: colors.surface },
  overArt: { backgroundColor: colors.panel },
  block: { alignSelf: 'stretch' },
  disabled: { opacity: 0.5 },
})
