// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Centered modal card over a scrim for confirm dialogs and PIN entry

import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { cardSurface, colors, space } from '../theme'
import { dp } from '../scale'
import { useBackHandler } from '../hooks/useBackHandler'
import FocusGuide from './FocusGuide'
import Txt from './Txt'

export default function Dialog({
  title,
  children,
  actions,
  stacked = false,
  onBack,
}: {
  title: string
  children?: ReactNode
  actions: ReactNode
  stacked?: boolean
  onBack?: () => void
}) {
  useBackHandler(() => {
    if (onBack) {
      onBack()
      return true
    }
    return false
  }, onBack != null)

  return (
    <View style={styles.overlay}>
      <FocusGuide autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={styles.card}>
        <Txt variant="section">{title}</Txt>
        {children}
        <View style={[styles.actions, stacked && styles.stacked]}>{actions}</View>
      </FocusGuide>
    </View>
  )
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  card: {
    ...cardSurface,
    width: dp(460),
    backgroundColor: colors.surfaceSolid,
    alignItems: 'center',
  },
  actions: { flexDirection: 'row', gap: space.md, marginTop: space.xxl },
  // Long labels such as a menu entry stand one under the other at the full width of the card
  stacked: { flexDirection: 'column', alignSelf: 'stretch', gap: space.sm },
})
