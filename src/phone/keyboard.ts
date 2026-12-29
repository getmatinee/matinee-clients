// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Part of the screen the open software keyboard covers, measured up from the bottom edge, zero while it is closed

import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// React Native on Android reports the keyboard without the navigation bar under it, which the keyboard covers as well in an edge-to-edge window
export function keyboardCover(reportedHeight: number, bottomInset: number, os: string): number {
  if (reportedHeight <= 0) return 0
  return os === 'android' ? reportedHeight + bottomInset : reportedHeight
}

// The app draws edge to edge, where Android leaves the window size alone for the keyboard, so every input near the bottom lifts itself
export function useKeyboardHeight(): number {
  const insets = useSafeAreaInsets()
  const [reported, setReported] = useState(0)
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (event) => setReported(event.endCoordinates.height))
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setReported(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return keyboardCover(reported, insets.bottom, Platform.OS)
}
