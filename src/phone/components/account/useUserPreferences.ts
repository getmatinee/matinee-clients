// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Playback and subtitle preferences every device of the account shares, refused by the server while Kids mode is on

import { useCallback, useEffect, useState } from 'react'
import { getUserPreferences, setUserPreferences, type UserPreferences } from '../../../api'
import { t } from '../../../i18n'
import { showToast } from '../../feedback'
import { rememberSubtitleAppearance } from '../../player/subtitleLook'

export function useUserPreferences() {
  const [prefs, setPrefs] = useState<UserPreferences | null>(null)

  useEffect(() => {
    let cancelled = false
    getUserPreferences()
      .then((next) => {
        rememberSubtitleAppearance(next)
        if (!cancelled) setPrefs(next)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const change = useCallback(async (patch: Partial<UserPreferences>) => {
    if (!prefs) return
    const next = { ...prefs, ...patch }
    setPrefs(next)
    try {
      await setUserPreferences(patch)
      rememberSubtitleAppearance(next)
    } catch {
      setPrefs(prefs)
      showToast(t('common.saveFailed'), 'error')
    }
  }, [prefs])

  return { prefs, change }
}
