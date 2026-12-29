// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Rounded chip for tabs and filters, 36 points high in a full touch target

import { Pressable, StyleSheet, type AccessibilityRole, type StyleProp, type ViewStyle } from 'react-native'
import Animated from 'react-native-reanimated'
import { radius, space, touchTarget } from '../theme'
import { useColors } from '../ThemeContext'
import { ripples } from './Button'
import Icon, { type IconName } from './Icon'
import Txt from './Txt'
import { usePressScale } from './usePressScale'

export default function Pill({
  label,
  onPress,
  selected = false,
  disabled = false,
  trailingIcon,
  role = 'tab',
  accessibilityLabel,
  style,
}: {
  label: string
  onPress: () => void
  selected?: boolean
  disabled?: boolean
  trailingIcon?: IconName
  role?: AccessibilityRole
  accessibilityLabel?: string
  style?: StyleProp<ViewStyle>
}) {
  const colors = useColors()
  const press = usePressScale()
  return (
    <Animated.View style={[styles.target, style, press.style]}>
      <Pressable
        onPress={disabled ? undefined : onPress}
        onPressIn={disabled ? undefined : press.onPressIn}
        onPressOut={press.onPressOut}
        android_ripple={disabled ? undefined : { color: colors.fill3, foreground: true }}
        hitSlop={{ top: 4, bottom: 4 }}
        accessibilityRole={role}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={role === 'tab' ? { selected, disabled } : { disabled }}
        style={({ pressed }) => [
          styles.pill,
          { backgroundColor: selected ? colors.primarySoft : pressed && !ripples ? colors.fill3 : colors.fill2, opacity: disabled ? 0.4 : 1 },
        ]}
      >
        <Txt variant="label" color={selected ? 'primaryText' : 'text'} numberOfLines={1} style={styles.label}>{label}</Txt>
        {trailingIcon ? <Icon name={trailingIcon} size={16} color="textMuted" /> : null}
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  target: { minHeight: touchTarget, justifyContent: 'center' },
  pill: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, paddingHorizontal: space.md, borderRadius: radius.pill, overflow: 'hidden' },
  label: { flexShrink: 1 },
})
