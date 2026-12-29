// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Short swell of a control whose state just changed on its own, such as a download that finished while its page was open

import { useEffect, useRef } from 'react'
import { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { pop, useReducedMotion } from '../motion'

const PEAK = 1.15

// Swells when on turns true after the first render, never for the state the control mounted with
export function usePop(on: boolean) {
  const reduced = useReducedMotion()
  const scale = useSharedValue(1)
  const was = useRef(on)
  useEffect(() => {
    if (on && !was.current) scale.value = pop(PEAK, reduced)
    was.current = on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])
  return useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
}
