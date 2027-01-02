// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Ink and buttons drawn straight over the picture, which keep a dark palette in every theme so they read on any frame

import type { ComponentProps } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { palettes, hitSlop, radius, type Palette } from '../../theme'
import { useColors } from '../../ThemeContext'
import { CHROME_BUTTON } from '../../player/chromeLayout'
import Icon, { type IconName } from '../Icon'
import Txt from '../Txt'

export function useChrome(): Palette {
  const colors = useColors()
  return colors.scheme === 'dark' ? colors : palettes.dark
}

export function ChromeText({ muted = false, style, ...rest }: Omit<ComponentProps<typeof Txt>, 'color'> & { muted?: boolean }) {
  const chrome = useChrome()
  return <Txt {...rest} style={[{ color: muted ? chrome.textMuted : chrome.text }, style]} />
}

// While busy the button keeps its touch and its label and turns the spinner in place of its icon
export function ChromeButton({
  icon,
  label,
  onPress,
  size = 24,
  big = false,
  active = false,
  busy = false,
  disabled = false,
  style,
}: {
  icon: IconName
  label: string
  onPress: () => void
  size?: number
  big?: boolean
  active?: boolean
  busy?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const chrome = useChrome()
  const box = big ? 72 : CHROME_BUTTON
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy }}
      style={({ pressed }) => [
        styles.button,
        { width: box, height: box, backgroundColor: pressed ? chrome.fill3 : big && !busy ? chrome.scrim : undefined, opacity: disabled ? 0.35 : 1 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={chrome.primaryText} size="large" /> : <Icon name={icon} size={big ? 36 : size} tint={active ? chrome.primaryText : chrome.text} />}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: { borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
})
