// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Focus state of a TV control, which every focusable keeps through this hook

import { useCallback, useState } from 'react'

export function useFocusState() {
  const [focused, setFocused] = useState(false)

  const onFocus = useCallback(() => setFocused(true), [])
  const onBlur = useCallback(() => setFocused(false), [])

  return { focused, onFocus, onBlur }
}
