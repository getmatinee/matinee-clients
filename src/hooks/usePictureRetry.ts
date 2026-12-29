// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Remembers the picture source that failed to load. It gets one more try after four seconds and another each time the server is reachable again

import { useCallback, useEffect, useRef, useState } from 'react'
import { onServerRecovered } from '../connectivity'

const RETRY_MS = 4000

export function usePictureRetry(source: string | null | undefined): { failed: boolean; onError: () => void } {
  const [failed, setFailed] = useState<string | null>(null)
  const retried = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => onServerRecovered(() => {
    retried.current = null
    setFailed(null)
  }), [])
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const onError = useCallback(() => {
    if (!source) return
    setFailed(source)
    if (retried.current === source) return
    retried.current = source
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setFailed((current) => (current === source ? null : current)), RETRY_MS)
  }, [source])

  return { failed: Boolean(source) && failed === source, onError }
}
