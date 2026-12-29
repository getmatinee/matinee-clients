// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Orientation, screen pinning, navigation bar, sign-in secret, network changes and the iOS Keychain. iOS has no pinning

import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core'

// The networkChange event fires when the device gains, loses or switches its network, and says nothing about whether the server answers
declare class PhoneSystemModule extends NativeModule<{ networkChange: () => void }> {
  lockLandscape(): Promise<void>
  lockPortrait(): Promise<void>
  unlockOrientation(): Promise<void>
  setNavigationBarStyle(dark: boolean): Promise<void>
  requestPinning(): Promise<boolean>
  releasePinning(): Promise<void>
  isPinned(): Promise<boolean>
  signInSecret(): Promise<{ verifier: string; challenge: string }>
  writeProfileToken(key: string, token: string): Promise<void>
  readProfileToken(key: string): Promise<string | null>
  removeProfileToken(key: string): Promise<void>
}

export default requireOptionalNativeModule<PhoneSystemModule>('MatineePhoneSystem')
