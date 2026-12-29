// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Three bouncing bars on the track that is playing, held still while it is paused or the system asks for reduced motion

import { useEffect, useRef } from 'react'
import { Animated, Easing, StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { useReducedMotion } from '../../motion'
import { useColors } from '../../ThemeContext'

const HEIGHT = 14
const PERIODS = [520, 680, 440]
const RESTING = [0.45, 0.8, 0.6]

export default function NowPlayingBars({ playing }: { playing: boolean }) {
  const colors = useColors()
  const values = useRef(RESTING.map((rest) => new Animated.Value(rest))).current
  const reduced = useReducedMotion()

  useEffect(() => {
    if (!playing || reduced) {
      values.forEach((value, i) => value.setValue(RESTING[i]))
      return
    }
    const loops = values.map((value, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(value, { toValue: 1, duration: PERIODS[i], easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(value, { toValue: 0.25, duration: PERIODS[i], easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      ),
    )
    loops.forEach((loop) => loop.start())
    return () => loops.forEach((loop) => loop.stop())
  }, [playing, reduced, values])

  return (
    <View style={styles.row} accessible accessibilityLabel={t('player.nowPlaying')}>
      {/* Scaling runs from the middle, so the shift keeps each bar standing on the baseline */}
      {values.map((value, i) => (
        <Animated.View
          key={i}
          style={[styles.bar, { backgroundColor: colors.primaryText, transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [HEIGHT / 2, 0] }) }, { scaleY: value }] }]}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  bar: { width: 3, height: HEIGHT, borderRadius: 1 },
})
