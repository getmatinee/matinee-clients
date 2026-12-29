// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The signed-in account for one settings page, with changes that save one after the other and fall back to the saved copy

import { useCallback, useEffect, useRef, useState } from 'react'
import { setLocale, t } from '../../../i18n'
import { loadAccountKids } from '../../../offline'
import { loadAccount, saveAccount, type AccountDetails } from '../../api/account'
import { showToast } from '../../feedback'
import { failureText } from './accountRules'

export function useAccountSettings() {
  const [account, setAccount] = useState<AccountDetails | null>(null)
  const [failed, setFailed] = useState(false)
  const saved = useRef<AccountDetails | null>(null)
  const queue = useRef<Promise<void>>(Promise.resolve())

  const accept = (next: AccountDetails) => {
    saved.current = next
    setAccount(next)
  }

  const load = useCallback(async () => {
    try {
      accept(await loadAccount())
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // Each change waits for the one before, because the update replaces the whole account with the last saved copy plus the patch
  const commit = useCallback((patch: Partial<AccountDetails>) => {
    setAccount((prev) => (prev ? { ...prev, ...patch } : prev))
    queue.current = queue.current.then(async () => {
      const base = saved.current
      if (!base) return
      try {
        const next = await saveAccount(base, patch)
        accept(next)
        if (patch.ui_language) setLocale(next.ui_language)
      } catch (error) {
        setAccount(saved.current)
        showToast(failureText(error, t('common.saveFailed')), 'error')
      }
    })
  }, [])

  // The device keeps the kids limits for offline filtering, so every kids profile change refreshes them
  const reload = useCallback(async () => {
    try {
      accept(await loadAccountKids(loadAccount))
    } catch {}
  }, [])

  return { account, failed, load, commit, reload }
}
