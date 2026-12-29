// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Full-screen loading state with the pulsing wordmark

import { Image, StyleSheet, View } from 'react-native'
import { colors } from '../theme'
import { dp } from '../scale'
import { Pulse } from './motion'

export default function BrandLoading() {
  return (
    <View style={styles.root}>
      <Pulse>
        <Image source={require('../../assets/wordmark.png')} style={styles.wordmark} accessibilityLabel="Matinee" />
      </Pulse>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  wordmark: { width: dp(152), height: dp(48) },
})
