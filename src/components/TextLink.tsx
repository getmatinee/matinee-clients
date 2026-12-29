// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Line of text that opens another screen, such as the artist under an album title

import { StyleSheet } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { colors, radius, space } from '../theme'
import { dp } from '../scale'
import FocusPressable from './FocusPressable'
import Txt from './Txt'

export default function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <FocusPressable ring={false} onPress={onPress} style={styles.box} focusedStyle={styles.boxFocused}>
      {(focused) => (
        <>
          <Txt variant="secondary" color={focused ? 'primaryLight' : undefined} numberOfLines={1} style={styles.label}>
            {label}
          </Txt>
          <MaterialIcons name="chevron-right" size={dp(20)} color={focused ? colors.primaryLight : colors.textMuted} />
        </>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginHorizontal: -space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.sm,
  },
  boxFocused: { backgroundColor: colors.surface },
  label: { flexShrink: 1 },
})
