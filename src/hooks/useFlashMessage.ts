// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Message that shows for a few seconds, whose timer goes with the screen

import { useCallback, useEffect, useRef, useState } from 'react'

const FLASH_MS = 4000

export function useFlashMessage(): [string, (message: string) => void] {
  const [message, setMessage] = useState('')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  const flash = useCallback((next: string) => {
    if (timerRef.current) clearTimeout(timerRef.current)
    setMessage(next)
    timerRef.current = setTimeout(() => setMessage(''), FLASH_MS)
  }, [])

  return [message, flash]
}
