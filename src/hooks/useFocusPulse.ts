// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Asks a mounted control for the focus once, through a preferred focus flag that stays up for a moment

import { useCallback, useEffect, useState } from 'react'

// The new architecture mounts the latest committed tree, so a flag turned on and off again before the next frame never reaches the view
export const FOCUS_REQUEST_HOLD_MS = 400

export function useFocusPulse(): [boolean, () => void] {
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => setActive(false), FOCUS_REQUEST_HOLD_MS)
    return () => clearTimeout(timer)
  }, [active])
  const pulse = useCallback(() => setActive(true), [])
  return [active, pulse]
}
