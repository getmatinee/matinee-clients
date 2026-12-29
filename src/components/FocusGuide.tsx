// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// TVFocusGuideView with the prop subset the app uses, where a fresh empty destinations array clears a redirect

import type { ReactNode } from 'react'
import { TVFocusGuideView, type LayoutChangeEvent, type StyleProp, type ViewInstance, type ViewStyle } from 'react-native'

export default function FocusGuide({
  autoFocus,
  focusable,
  trapFocusUp,
  trapFocusDown,
  trapFocusLeft,
  trapFocusRight,
  destinations,
  style,
  onLayout,
  children,
}: {
  autoFocus?: boolean
  focusable?: boolean
  trapFocusUp?: boolean
  trapFocusDown?: boolean
  trapFocusLeft?: boolean
  trapFocusRight?: boolean
  destinations?: ViewInstance[]
  style?: StyleProp<ViewStyle>
  onLayout?: (event: LayoutChangeEvent) => void
  children: ReactNode
}) {
  return (
    <TVFocusGuideView
      autoFocus={autoFocus}
      focusable={focusable}
      trapFocusUp={trapFocusUp}
      trapFocusDown={trapFocusDown}
      trapFocusLeft={trapFocusLeft}
      trapFocusRight={trapFocusRight}
      destinations={destinations}
      style={style}
      onLayout={onLayout}
    >
      {children}
    </TVFocusGuideView>
  )
}
