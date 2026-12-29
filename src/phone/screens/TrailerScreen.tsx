// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Plays a trailer from YouTube or Vimeo. Kids mode hides the link to the site

import { Linking, StyleSheet, View } from 'react-native'
import { trailerEmbed, trailerSite } from '../../extras'
import { t } from '../../i18n'
import type { RootScreenProps } from '../navigation'
import { palettes, radius, space } from '../theme'
import Button from '../components/Button'
import Screen from '../components/Screen'
import { TRAILER_ORIGIN, trailerMayOpen, trailerPage } from '../components/video/trailerPage'

export default function TrailerScreen({ route }: RootScreenProps<'Trailer'>) {
  const { url, title, inAppOnly } = route.params
  const embed = trailerEmbed(url)
  // tvOS has no web view and both apps share one bundle, so the package loads only when the phone opens a trailer
  const { WebView } = require('react-native-webview') as typeof import('react-native-webview')
  return (
    <Screen title={title}>
      <View style={styles.page}>
        {embed ? (
          <View style={styles.player}>
            <WebView
              source={{ html: trailerPage(embed), baseUrl: TRAILER_ORIGIN }}
              originWhitelist={['*']}
              onShouldStartLoadWithRequest={(request) => trailerMayOpen(request.url)}
              setSupportMultipleWindows={false}
              incognito
              allowsInlineMediaPlayback
              allowsFullscreenVideo
              mediaPlaybackRequiresUserAction={false}
              style={styles.view}
            />
          </View>
        ) : null}
        {inAppOnly ? null : (
          <Button
            label={t('extras.watchTrailerOn', { site: trailerSite(url) })}
            icon="external-link"
            kind="secondary"
            onPress={() => void Linking.openURL(url).catch(() => {})}
          />
        )}
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.lg, paddingTop: space.sm },
  player: { aspectRatio: 16 / 9, borderRadius: radius.card, overflow: 'hidden', backgroundColor: palettes.dark.video },
  view: { flex: 1, backgroundColor: palettes.dark.video },
})
