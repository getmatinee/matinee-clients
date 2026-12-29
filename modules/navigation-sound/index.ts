// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Null outside an Android build, where the system's own directional sound is all there is

import { requireOptionalNativeModule, type NativeModule } from 'expo-modules-core'

declare class NavigationSoundModuleType extends NativeModule {
  start(): void
}

export default requireOptionalNativeModule<NavigationSoundModuleType>('NavigationSound')
