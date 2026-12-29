// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Pressable with the four web button kinds that springs under the finger. A busy button keeps its width and refuses a second press

import { ActivityIndicator, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated from 'react-native-reanimated'
import { radius, space, touchTarget, type ColorRole } from '../theme'
import { useColors } from '../ThemeContext'
import Icon, { type IconName } from './Icon'
import Txt from './Txt'
import { usePressScale } from './usePressScale'

export type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger'

const ink: Record<ButtonKind, ColorRole> = { primary: 'onPrimary', secondary: 'text', ghost: 'primaryText', danger: 'onDanger' }

// Android answers a press with its ripple, so the pressed fill is the iOS answer only
export const ripples = Platform.OS === 'android'

// compact draws a 36 point button inside the full touch target. tile stacks the icon over a two-line label for a row of equal actions
export default function Button({
  label,
  onPress,
  kind = 'primary',
  icon,
  busy = false,
  disabled = false,
  compact = false,
  tile = false,
  style,
  accessibilityLabel,
}: {
  label: string
  onPress: () => void
  kind?: ButtonKind
  icon?: IconName
  busy?: boolean
  disabled?: boolean
  compact?: boolean
  tile?: boolean
  style?: StyleProp<ViewStyle>
  accessibilityLabel?: string
}) {
  const colors = useColors()
  const press = usePressScale()
  const fill = tile ? 'transparent' : { primary: colors.primary, secondary: colors.fill2, ghost: 'transparent', danger: colors.dangerFill }[kind]
  const pressedFill = tile ? colors.fill2 : { primary: colors.primaryPressed, secondary: colors.fill3, ghost: colors.fill, danger: colors.dangerFill }[kind]
  const tint: ColorRole = tile ? (kind === 'danger' ? 'danger' : 'text') : ink[kind]
  const inactive = disabled || busy
  return (
    <Animated.View style={[styles.target, style, press.style]}>
      <Pressable
        onPress={inactive ? undefined : onPress}
        onPressIn={inactive ? undefined : press.onPressIn}
        onPressOut={press.onPressOut}
        android_ripple={inactive ? undefined : { color: kind === 'primary' ? colors.primaryPressed : colors.fill3, foreground: kind !== 'primary' }}
        hitSlop={compact ? { top: 4, bottom: 4 } : undefined}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled: inactive, busy }}
        style={({ pressed }) => [
          tile ? styles.tile : styles.base,
          compact && styles.compact,
          { backgroundColor: pressed && !inactive && !ripples ? pressedFill : fill, opacity: disabled ? 0.5 : 1 },
        ]}
      >
        <View style={[tile ? styles.stacked : styles.content, busy && styles.hidden]}>
          {icon ? <Icon name={icon} size={tile ? 22 : compact ? 16 : 18} color={tint} /> : null}
          <Txt
            variant={tile ? 'label' : 'button'}
            color={tile && kind !== 'danger' ? 'textMuted' : tint}
            numberOfLines={tile ? 2 : 1}
            style={tile ? styles.tileLabel : null}
          >
            {label}
          </Txt>
        </View>
        {busy ? <ActivityIndicator style={StyleSheet.absoluteFill} color={colors[tint]} /> : null}
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  target: { minHeight: touchTarget, justifyContent: 'center' },
  base: { minHeight: touchTarget, borderRadius: radius.control, overflow: 'hidden', paddingHorizontal: space.lg, justifyContent: 'center', alignItems: 'center' },
  compact: { minHeight: 36, paddingHorizontal: space.md },
  tile: { flexGrow: 1, borderRadius: radius.control, overflow: 'hidden', paddingHorizontal: space.xs, paddingVertical: space.sm, alignItems: 'center' },
  content: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stacked: { alignItems: 'center', gap: space.xs },
  tileLabel: { textAlign: 'center' },
  hidden: { opacity: 0 },
})
