// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Focusable menu row with optional checkmark, shared by option lists in sheets

import { StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { colors, radius, space } from '../theme'
import { dp } from '../scale'
import FocusPressable from './FocusPressable'
import type { IconName } from './IconButton'
import Txt from './Txt'

export default function MenuRow({
  label,
  icon,
  value,
  active = false,
  onPress,
  onFocus,
  hasTVPreferredFocus = false,
}: {
  label: string
  icon?: IconName
  value?: string
  active?: boolean
  onPress: () => void
  onFocus?: () => void
  hasTVPreferredFocus?: boolean
}) {
  return (
    <FocusPressable onPress={onPress} onFocus={onFocus} hasTVPreferredFocus={hasTVPreferredFocus} style={styles.row} focusedStyle={styles.rowFocused}>
      <View style={styles.inner}>
        {icon && <MaterialIcons name={icon} size={dp(20)} color={colors.textMuted} />}
        <View style={styles.text}>
          <Txt weight={active ? 'semibold' : undefined} color={active ? 'primaryLight' : 'text'} numberOfLines={1}>
            {label}
          </Txt>
          {value ? <Txt variant="caption" numberOfLines={1}>{value}</Txt> : null}
        </View>
        {active && <MaterialIcons name="check" size={dp(20)} color={colors.primaryLight} />}
      </View>
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  row: {
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
  },
  rowFocused: { backgroundColor: colors.surfaceRaised },
  inner: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  text: { flex: 1 },
})
