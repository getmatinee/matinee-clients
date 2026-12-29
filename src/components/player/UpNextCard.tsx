// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Countdown card near the end of an episode offering to play the next one now or dismiss the autoplay

import { StyleSheet, View } from 'react-native'
import FocusButton from '../FocusButton'
import Txt from '../Txt'
import { t } from '../../i18n'
import { pagePadding } from '../../layout'
import { colors, radius, space } from '../../theme'
import { dp } from '../../scale'

export default function UpNextCard({
  takeFocus = true,
  label,
  countdown,
  onPlayNow,
  onDismiss,
  onFocusAny,
  onBlurAny,
}: {
  takeFocus?: boolean
  label: string
  countdown: number
  onPlayNow: () => void
  onDismiss: () => void
  onFocusAny?: () => void
  onBlurAny?: () => void
}) {
  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.ring}>
          <Txt weight="semibold" tabular>
            {Math.max(0, countdown)}
          </Txt>
        </View>
        <Txt weight="semibold" numberOfLines={2} style={styles.title}>
          {t('tv.detailUpNext', { title: label })}
        </Txt>
      </View>
      <View style={styles.buttonRow}>
        <FocusButton
          label={t('player.playNow')}
          primary
          hasTVPreferredFocus={takeFocus}
          onPress={onPlayNow}
          onFocus={onFocusAny}
          onBlur={onBlurAny}
          style={styles.button}
        />
        <FocusButton label={t('common.dismiss')} onPress={onDismiss} onFocus={onFocusAny} onBlur={onBlurAny} style={styles.button} />
      </View>
    </View>
  )
}


const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    right: pagePadding,
    bottom: dp(170),
    width: dp(380),
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: dp(1),
    borderColor: colors.border,
    padding: space.lg,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  ring: {
    width: dp(44),
    height: dp(44),
    borderRadius: dp(22),
    borderWidth: dp(3),
    borderColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1 },
  buttonRow: { flexDirection: 'row', gap: space.md, marginTop: space.lg },
  // The row carries its own gap, so the button gives up the focus clearance
  button: { flex: 1, marginHorizontal: 0 },
})
