// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Matinee logo with the name, in the variant the web draws for the selected palette or for the dark band it sits on

import { Image, StyleSheet, type ImageStyle, type StyleProp } from 'react-native'
import { useTheme } from '../ThemeContext'
import { wordmarkVariant, type ThemeName } from '../theme'

const sources: Record<ThemeName, number> = {
  dark: require('../../../assets/phone/wordmark-dark.png'),
  light: require('../../../assets/phone/wordmark-light.png'),
  classic: require('../../../assets/phone/wordmark-classic.png'),
}

export default function Wordmark({ height = 30, style }: { height?: number; style?: StyleProp<ImageStyle> }) {
  const { name, colors } = useTheme()
  return (
    <Image
      source={sources[wordmarkVariant(name, colors)]}
      style={[styles.image, { height, width: Math.round((height * 608) / 192) }, style]}
      resizeMode="contain"
      accessibilityRole="header"
      accessibilityLabel="Matinee"
    />
  )
}

const styles = StyleSheet.create({
  image: { alignSelf: 'flex-start' },
})
