// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One sample line in the chosen subtitle look on a small screen, over a scene that is bright on the left and dark on the right as on the web

import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { t } from '../../../i18n'
import { cueLook, normalCueSize, type SubtitleAppearance } from '../../../subtitleAppearance'
import { radius } from '../../theme'
import { CueView } from '../video/SubtitleOverlay'

// The preview is a little screen, so its cue floor is the web's compact 0.6 rem
const PREVIEW_FLOOR = 9.6

export default function SubtitlePreview({ appearance }: { appearance: SubtitleAppearance }) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const look = cueLook(appearance, normalCueSize(size.width, size.height, PREVIEW_FLOOR))
  return (
    <View
      style={styles.stage}
      onLayout={(event) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
      accessible
      accessibilityLabel={t('account.subtitlePreviewSample')}
    >
      <LinearGradient colors={['#F3EEE4', '#C9B9A1', '#3A322C', '#131110']} locations={[0, 0.45, 0.55, 1]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
      {size.width > 0 ? (
        <View style={styles.cue} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <CueView lines={[[{ text: t('account.subtitlePreviewSample'), italic: false, bold: false }]]} look={look} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stage: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.card, overflow: 'hidden' },
  cue: { position: 'absolute', left: '6%', right: '6%', bottom: '8%', alignItems: 'center' },
})
