// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The web's ambiance photo behind the tab pages, held under 85 to 92 percent of the page ground and a light scrim, in the dark and classic palettes only

import { StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { fillImage } from '../../fillImage'
import { durations } from '../motion'
import { withAlpha, type ThemeName } from '../theme'
import { useTheme } from '../ThemeContext'
import FadeImage from './FadeImage'

const loginPhotos = (): number[] => [
  require('../../../assets/phone/login-curtain.jpg'),
  require('../../../assets/phone/login-popcorn.jpg'),
]

const picked = new Map<string, number>()

// One photo per set for the whole session, as the web picks once per page load
export function sessionPick<T>(set: string, photos: T[], random: () => number = Math.random): T {
  let index = picked.get(set)
  if (index === undefined) {
    index = Math.floor(random() * photos.length)
    picked.set(set, index)
  }
  return photos[index]
}

export function showsAmbiance(theme: ThemeName): boolean {
  return theme !== 'light'
}

export function loginPhoto(): number {
  return sessionPick('login', loginPhotos())
}

export default function Ambiance() {
  const { name, colors } = useTheme()
  if (!showsAmbiance(name)) return null
  const ground = colors.background
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <FadeImage source={require('../../../assets/phone/ambiance-theatre.jpg')} style={fillImage} duration={durations.ambiance} />
      <LinearGradient colors={[withAlpha(ground, 0.9), withAlpha(ground, 0.85), withAlpha(ground, 0.92)]} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(colors.scrim, 0.4) }]} />
    </View>
  )
}
