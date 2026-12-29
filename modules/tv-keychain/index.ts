// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The Apple TV Keychain for device tokens. Null on Android TV, where the tokens stay in the app's private storage

import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core'

declare class TVKeychainModule extends NativeModule {
  write(key: string, token: string): Promise<void>
  read(key: string): Promise<string | null>
  remove(key: string): Promise<void>
}

export default requireOptionalNativeModule<TVKeychainModule>('MatineeTVKeychain')
