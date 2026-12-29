// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One sample cue at the size the player draws it, over a scene that is bright on the left and dark on the right

import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { t } from '../i18n'
import { dp } from '../scale'
import { radius, space } from '../theme'
import { cueLook, normalCueSize, type SubtitleAppearance } from '../subtitleAppearance'
import CueView from './CueView'

const SCENE = ['#e9dcc4', '#8a7a66', '#121010'] as const

export default function SubtitlePreview({ appearance }: { appearance: SubtitleAppearance }) {
  const { width, height } = useWindowDimensions()
  const look = cueLook(appearance, normalCueSize(width, height, dp(26)))
  return (
    <View style={styles.scene}>
      <LinearGradient colors={SCENE} start={{ x: 0, y: 0.5 }} end={{ y: 0.5, x: 1 }} style={StyleSheet.absoluteFill} />
      <CueView lines={[[{ text: t('account.subtitlePreviewSample'), italic: false, bold: false }]]} look={look} />
    </View>
  )
}

const styles = StyleSheet.create({
  scene: {
    minHeight: dp(132),
    borderRadius: radius.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-end',
    padding: space.lg,
    marginTop: space.md,
  },
})
