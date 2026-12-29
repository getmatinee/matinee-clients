// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Round icon-only button with a 44 point touch target and a required spoken label

import { Pressable, StyleSheet } from 'react-native'
import { hitSlop, radius, touchTarget, type ColorRole } from '../theme'
import { useColors } from '../ThemeContext'
import { ripples } from './Button'
import Icon, { type IconName } from './Icon'

export default function IconButton({
  icon,
  label,
  onPress,
  color = 'text',
  size = 22,
  filled = false,
  disabled = false,
}: {
  icon: IconName
  label: string
  onPress: () => void
  color?: ColorRole
  size?: number
  filled?: boolean
  disabled?: boolean
}) {
  const colors = useColors()
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      android_ripple={disabled ? undefined : { color: colors.fill3, borderless: true, radius: touchTarget / 2 }}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: pressed && !ripples ? colors.fill3 : filled ? colors.fill2 : 'transparent', opacity: disabled ? 0.4 : 1 },
      ]}
    >
      <Icon name={icon} size={size} color={color} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
})
