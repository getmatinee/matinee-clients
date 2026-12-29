// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Row or pane of controls that Apple TV reaches from any card beside it, where its focus engine only moves in a straight line

import type { ReactNode } from 'react'
import { Platform, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native'
import FocusGuide from './FocusGuide'

// Android TV finds the nearest control by distance and treats a guide as one rectangle that takes presses from its neighbours, so it keeps the plain view
export default function FocusRow({
  style,
  onLayout,
  children,
}: {
  style?: StyleProp<ViewStyle>
  onLayout?: (event: LayoutChangeEvent) => void
  children: ReactNode
}) {
  if (Platform.OS !== 'ios') return <View style={style} onLayout={onLayout}>{children}</View>
  return (
    <FocusGuide autoFocus style={style} onLayout={onLayout}>
      {children}
    </FocusGuide>
  )
}
