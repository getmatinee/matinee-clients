// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Re-renders the screen that calls it when the interface language changes, and answers that language

import { useEffect, useReducer } from 'react'
import { getLocale, onLocaleChange } from '../i18n'
import type { Locale } from '../locales'

export function useLocale(): Locale {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  useEffect(() => onLocaleChange(rerender), [])
  return getLocale()
}
