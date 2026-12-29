// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

import { requireOptionalNativeModule } from 'expo-modules-core'

interface CodecSupportModule {
  getDecodableVideoCodecs(): string[]
  getDecodableAudioCodecs(): string[]
  getSupportedContainers(): string[]
  getVideoLimits(): string[]
}

export default requireOptionalNativeModule<CodecSupportModule>('CodecSupport')
