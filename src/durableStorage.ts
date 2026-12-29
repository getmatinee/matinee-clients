// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps sign-in and settings. On tvOS AsyncStorage may be purged, so the user defaults hold them there

import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform, Settings } from 'react-native'

type Defaults = Pick<typeof Settings, 'get' | 'set'>
type Purgeable = Pick<typeof AsyncStorage, 'getItem' | 'setItem' | 'removeItem'>

// On tvOS a value can still sit in AsyncStorage, which is asked once per key. An empty string in the defaults marks a key they have answered for
export function durableStorage(defaults: Defaults | null, purgeable: Purgeable) {
  return {
    async get(key: string): Promise<string | null> {
      if (!defaults) return purgeable.getItem(key)
      const kept: unknown = defaults.get(key)
      if (typeof kept === 'string') return kept || null
      const carried = await purgeable.getItem(key)
      defaults.set({ [key]: carried ?? '' })
      if (carried) await purgeable.removeItem(key).catch(() => {})
      return carried
    },
    async set(key: string, value: string | null): Promise<void> {
      if (defaults) defaults.set({ [key]: value ?? '' })
      else if (value === null) await purgeable.removeItem(key)
      else await purgeable.setItem(key, value)
    },
  }
}

export default durableStorage(Platform.OS === 'ios' ? Settings : null, AsyncStorage)
