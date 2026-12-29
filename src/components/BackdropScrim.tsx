// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The scrims over a backdrop that keep the text column and the top bar legible on the brightest artwork

import { StyleSheet } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { gradientStops, gradients } from '../theme'

// fadeFrom is the share of the height down to which the backdrop stays clear before it fades into the page
export default function BackdropScrim({ fadeFrom, top = false }: { fadeFrom: number; top?: boolean }) {
  return (
    <>
      {top && <LinearGradient colors={gradients.heroTop} locations={gradientStops.heroTop} style={StyleSheet.absoluteFill} />}
      <LinearGradient colors={gradients.heroFade} locations={[fadeFrom, 1]} style={StyleSheet.absoluteFill} />
      <LinearGradient
        colors={gradients.heroSide}
        locations={gradientStops.heroSide}
        start={{ x: 0, y: 0.5 }}
        end={{ y: 0.5, x: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </>
  )
}
