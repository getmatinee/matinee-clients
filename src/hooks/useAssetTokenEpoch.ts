// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Re-renders on every new asset token, so covers drawn as placeholders pick up their real URL

import { useSyncExternalStore } from 'react'
import { currentAssetTokenEpoch, onAssetTokenChange } from '../api'

export function useAssetTokenEpoch(): number {
  return useSyncExternalStore(onAssetTokenChange, currentAssetTokenEpoch)
}
