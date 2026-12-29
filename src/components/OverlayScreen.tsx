// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Page with a sheet or dialog over it, which takes the page out of the focus search while it is open

import type { ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import FocusGuide from './FocusGuide'

export default function OverlayScreen({ overlay, style, children }: { overlay: ReactNode; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <View style={styles.fill}>
      <FocusGuide autoFocus focusable={!overlay} style={style}>
        {children}
      </FocusGuide>
      {overlay || null}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
})
