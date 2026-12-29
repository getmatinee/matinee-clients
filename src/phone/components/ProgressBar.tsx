// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Thin played-share bar under a card or a row. A value outside 0 to 1 is clamped

import { StyleSheet, View } from 'react-native'
import { useColors } from '../ThemeContext'

export default function ProgressBar({ value, height = 3 }: { value: number; height?: number }) {
  const colors = useColors()
  const share = Math.max(0, Math.min(1, value))
  return (
    <View style={[styles.track, { height, backgroundColor: colors.fill3 }]} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}>
      <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: colors.primary }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  track: { width: '100%', borderRadius: 2, overflow: 'hidden' },
  fill: { height: '100%' },
})
