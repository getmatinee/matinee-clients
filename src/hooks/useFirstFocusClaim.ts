// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Claims focus the first time the Play button shows and never again, so a late arrival cannot pull focus away

import { useEffect, useState } from 'react'
import { FOCUS_REQUEST_HOLD_MS } from './useFocusPulse'

export function useFirstFocusClaim(ready: boolean): boolean {
  const [claimed, setClaimed] = useState(false)
  useEffect(() => {
    if (!ready || claimed) return
    const timer = setTimeout(() => setClaimed(true), FOCUS_REQUEST_HOLD_MS)
    return () => clearTimeout(timer)
  }, [ready, claimed])
  return ready && !claimed
}
