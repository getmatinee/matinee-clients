// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The Wi-Fi rule the native downloader keeps on this device, null until it answered and where the app runs without it

import { useCallback, useEffect, useState } from 'react'
import Downloads from '../../../../modules/downloads'
import { t } from '../../../i18n'
import { showToast } from '../../feedback'

export function useWifiOnly() {
  const [wifiOnly, setWifiOnly] = useState<boolean | null>(null)

  const read = useCallback(() => {
    void Downloads?.isUnmeteredOnly().then(setWifiOnly).catch(() => {})
  }, [])

  useEffect(read, [read])

  const changeWifiOnly = async (enabled: boolean) => {
    setWifiOnly(enabled)
    try {
      await Downloads!.setUnmeteredOnly(enabled)
    } catch {
      setWifiOnly(!enabled)
      showToast(t('common.saveFailed'), 'error')
    }
  }

  return { wifiOnly, changeWifiOnly, read }
}
