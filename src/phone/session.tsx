// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sign-in state of the phone app and the profiles saved on it. The stack switches between the sign-in pages and the tabs on the connection alone

import { createContext, useContext } from 'react'
import type { Connection } from '../api'
import type { SavedProfile, UnlockOutcome } from '../profiles'

export interface SessionValue {
  connection: Connection | null
  notice?: string
  signedIn: (connection: Connection) => Promise<void>
  signOut: (notice?: string) => Promise<void>
  profiles: SavedProfile[]
  activeProfile: string | null
  chooseProfile: (profile: SavedProfile, pin: string) => Promise<UnlockOutcome>
  removeProfile: (profile: SavedProfile) => Promise<void>
  profileAdded: (connection: Connection) => Promise<SavedProfile | null>
  profilePinChanged: (set: boolean) => Promise<void>
  profilePictureChanged: (avatarUrl: string | null) => Promise<void>
}

export const SessionContext = createContext<SessionValue>({
  connection: null,
  signedIn: async () => {},
  signOut: async () => {},
  profiles: [],
  activeProfile: null,
  chooseProfile: async () => ({ kind: 'failed', message: '' }),
  removeProfile: async () => {},
  profileAdded: async () => null,
  profilePinChanged: async () => {},
  profilePictureChanged: async () => {},
})

export function useSession(): SessionValue {
  return useContext(SessionContext)
}
