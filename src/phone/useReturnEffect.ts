// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Runs again each time a page comes back into view, so a title shows the file it has now

import { useCallback, useRef } from 'react'
import { useFocusEffect } from '@react-navigation/native'

// The first time a page shows is its own load and does not count. onReturn has to keep its identity between renders
export function useReturnEffect(onReturn: () => void): void {
  const shown = useRef(false)
  useFocusEffect(useCallback(() => {
    if (shown.current) onReturn()
    shown.current = true
  }, [onReturn]))
}
