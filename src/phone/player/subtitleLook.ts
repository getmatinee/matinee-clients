// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The account's subtitle appearance as last read from the server, so a download played without a connection keeps the same look

import durable from '../../durableStorage'
import { DEFAULT_SUBTITLE_APPEARANCE, parseSubtitleAppearance, type SubtitleAppearance } from '../../subtitleAppearance'

const KEY = 'matinee.phone.subtitleAppearance'

let cached: SubtitleAppearance = DEFAULT_SUBTITLE_APPEARANCE

void durable.get(KEY).then((stored) => {
  if (stored) cached = parseSubtitleAppearance(JSON.parse(stored))
}).catch(() => {})

export function cachedSubtitleAppearance(): SubtitleAppearance {
  return cached
}

export function rememberSubtitleAppearance(source: unknown): SubtitleAppearance {
  cached = parseSubtitleAppearance(source)
  void durable.set(KEY, JSON.stringify(cached)).catch(() => {})
  return cached
}
