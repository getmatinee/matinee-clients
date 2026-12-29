// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Settings row that is one control as a whole, with its value, switch or arrow at the right edge

import { StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { t } from '../i18n'
import { dp } from '../scale'
import { colors, radius, space } from '../theme'
import FocusPressable from './FocusPressable'
import Txt from './Txt'

export default function ValueRow({
  label,
  hint,
  value,
  on,
  failed = false,
  disabled = false,
  hasTVPreferredFocus = false,
  onPress,
  onFocus,
}: {
  label: string
  hint?: string
  value?: string
  on?: boolean
  failed?: boolean
  disabled?: boolean
  hasTVPreferredFocus?: boolean
  onPress: () => void
  onFocus?: () => void
}) {
  return (
    <FocusPressable
      disabled={disabled}
      onPress={onPress}
      onFocus={onFocus}
      hasTVPreferredFocus={hasTVPreferredFocus}
      accessibilityLabel={label}
      accessibilityState={on === undefined ? undefined : { checked: on }}
      style={[styles.row, disabled && styles.disabled]}
      focusedStyle={styles.focused}
    >
      <View style={styles.text}>
        <Txt>{label}</Txt>
        {hint ? <Txt variant="caption">{hint}</Txt> : null}
        {failed && (
          <Txt variant="caption" color="error">
            {t('common.changeSaveFailed')}
          </Txt>
        )}
      </View>
      {value ? (
        <Txt variant="secondary" numberOfLines={1} style={styles.value}>
          {value}
        </Txt>
      ) : null}
      {on === undefined ? (
        <MaterialIcons name="chevron-right" size={dp(22)} color={colors.textMuted} />
      ) : (
        <View style={[styles.track, on && styles.trackOn]}>
          <View style={[styles.thumb, on && styles.thumbOn]} />
        </View>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  row: {
    minHeight: dp(56),
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
  },
  focused: { backgroundColor: colors.surfaceRaised },
  disabled: { opacity: 0.45 },
  text: { flex: 1, gap: dp(2) },
  value: { flexShrink: 0, maxWidth: dp(280) },
  track: { width: dp(44), height: dp(24), borderRadius: dp(12), padding: dp(3), backgroundColor: colors.surfaceStrong },
  trackOn: { backgroundColor: colors.primary },
  thumb: { width: dp(18), height: dp(18), borderRadius: dp(9), backgroundColor: colors.textMuted },
  thumbOn: { alignSelf: 'flex-end', backgroundColor: colors.text },
})
