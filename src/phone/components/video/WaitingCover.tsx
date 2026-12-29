// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What stands where the picture will be, the blurred artwork of the title with the spinner and what the player waits for

import { ActivityIndicator, Image, StyleSheet, View } from 'react-native'
import { assetUrl } from '../../../api'
import { space, withAlpha } from '../../theme'
import { ChromeText, useChrome } from './PlayerChrome'

const ART_WIDTH = 480

export default function WaitingCover({ art, text }: { art?: string; text: string }) {
  const chrome = useChrome()
  const uri = art?.startsWith('file:') ? art : assetUrl(art, ART_WIDTH)
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: chrome.video }]}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={18} accessibilityIgnoresInvertColors /> : null}
      <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: withAlpha(chrome.video, 0.6) }]} accessibilityLiveRegion="polite">
        <ActivityIndicator color={chrome.primaryText} size="large" />
        <ChromeText variant="secondary" style={styles.text}>{text}</ChromeText>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl },
  text: { textAlign: 'center' },
})
