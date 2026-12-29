// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps focus on the seek bar and the controls up while a seek cursor waits, for both players

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export interface ScrubFocus {
  preferSeekBar: boolean
  scrubbingRef: React.RefObject<boolean>
  requestSeekBar: () => void
  onGhostChange: (seconds: number | null) => void
}

export function useScrubFocus({
  visible,
  onActivity,
}: {
  visible: boolean
  onActivity: () => void
}): ScrubFocus {
  const [preferSeekBar, setPreferSeekBar] = useState(false)
  const scrubbingRef = useRef(false)
  const activityRef = useRef(onActivity)
  activityRef.current = onActivity

  const onGhostChange = useCallback((seconds: number | null) => {
    scrubbingRef.current = seconds != null
    activityRef.current()
  }, [])

  const requestSeekBar = useCallback(() => setPreferSeekBar(true), [])

  useEffect(() => {
    if (!visible) setPreferSeekBar(false)
  }, [visible])

  return useMemo(
    () => ({ preferSeekBar, scrubbingRef, requestSeekBar, onGhostChange }),
    [preferSeekBar, requestSeekBar, onGhostChange],
  )
}
