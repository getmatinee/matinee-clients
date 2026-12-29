// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Registers hardware back-press handler and keeps the Apple TV menu key with the app while one of them takes the press

import { useEffect, useRef } from 'react'
import { BackHandler, Platform, TVEventControl } from 'react-native'
import { meantForEarlierPage } from '../backNavigation'

let takers = 0
// The native flag outlives a JavaScript reload, which starts this count at zero again
if (Platform.OS === 'ios') TVEventControl.disableTVMenuKey()

// tvOS hands the menu key to the app only while it is enabled, and then swallows a press that no handler takes
function countTaker(delta: 1 | -1) {
  const held = takers > 0
  takers += delta
  if (Platform.OS !== 'ios' || held === takers > 0) return
  if (takers > 0) TVEventControl.enableTVMenuKey()
  else TVEventControl.disableTVMenuKey()
}

const page = { leftAt: 0, shownAt: 0 }
const EXIT_SETTLE_MS = 600

export function pageLeft() {
  page.leftAt = performance.now()
}

export function pageShown() {
  page.shownAt = performance.now()
}

// Leaving the app asks for more than any other Back, so a press that came with the first look at the page does not count
export const tooSoonToLeave = (pressedAt: number) => meantForEarlierPage(pressedAt, performance.now(), page, EXIT_SETTLE_MS)

// Pass takes as false while the handler would return false, which on tvOS leaves the press to the system
export function useBackHandler(handler: (pressedAt: number) => boolean, takes = true) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', (event) => {
      const now = performance.now()
      const pressedAt = event?.timeStamp ?? now
      return meantForEarlierPage(pressedAt, now, page) || handlerRef.current(pressedAt)
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    if (!takes) return
    countTaker(1)
    return () => countTaker(-1)
  }, [takes])
}
