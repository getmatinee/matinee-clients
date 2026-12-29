// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What this device can decode and demux, sent with stream-session requests so the server can direct play

import CodecSupport from '../../modules/codec-support'
import { readCapabilities, type ClientCapabilities } from './capabilities'

let cached: ClientCapabilities | null = null

export function getClientCapabilities(): ClientCapabilities {
  if (!cached) {
    cached = readCapabilities(CodecSupport)
  }
  return cached
}
