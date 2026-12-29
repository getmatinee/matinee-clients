// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Start screen after the system splash, with the wordmark breathing like on the web's loading screen

import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { t } from '../../i18n'
import { pulse, useReducedMotion } from '../motion'
import { useColors } from '../ThemeContext'
import Wordmark from './Wordmark'

export default function BootScreen({ onShown }: { onShown?: () => void }) {
  const colors = useColors()
  const reduced = useReducedMotion()
  const opacity = useSharedValue(1)
  useEffect(() => {
    opacity.value = pulse(0.5, reduced)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced])
  const breathing = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <View style={[styles.root, { backgroundColor: colors.background }]} onLayout={onShown} accessible accessibilityLabel={t('common.loading')}>
      <Animated.View style={breathing}>
        <Wordmark height={48} style={styles.center} />
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  center: { alignSelf: 'center' },
})
