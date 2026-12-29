// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Centered error message with optional retry and back buttons

import { StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { t } from '../i18n'
import { colors, space } from '../theme'
import { dp } from '../scale'
import FocusButton from './FocusButton'
import FocusRow from './FocusRow'
import Txt from './Txt'

// Fill centres the message on a screen that has nothing else to show
export default function ErrorView({
  message,
  onRetry,
  onBack,
  hasTVPreferredFocus = true,
  fill = false,
}: {
  message: string
  onRetry?: () => void
  onBack?: () => void
  hasTVPreferredFocus?: boolean
  fill?: boolean
}) {
  return (
    <FocusRow style={[styles.container, fill && styles.fill]}>
      <MaterialIcons name="error-outline" size={dp(48)} color={colors.textMuted} />
      <Txt variant="secondary" style={styles.message}>
        {message}
      </Txt>
      <View style={styles.actions}>
        {onRetry && (
          <FocusButton label={t('common.retry')} onPress={onRetry} hasTVPreferredFocus={hasTVPreferredFocus} />
        )}
        {onBack && (
          <FocusButton
            label={t('common.back')}
            onPress={onBack}
            hasTVPreferredFocus={hasTVPreferredFocus && !onRetry}
          />
        )}
      </View>
    </FocusRow>
  )
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center', padding: space.xxl, gap: space.md },
  fill: { flex: 1 },
  message: { textAlign: 'center', maxWidth: dp(560) },
  actions: { flexDirection: 'row', gap: space.md },
})
