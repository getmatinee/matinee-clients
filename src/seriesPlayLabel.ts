// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Words of the play button on a series page, which name the episode it starts

import { seriesPlayLabelKey, type SeriesResume } from './seriesResume'

type Translate = (key: string, vars?: Record<string, string>) => string

// episode is a code such as S1 E4 and null where the numbers say nothing. A finished series starts over, so its button names none
export function seriesPlayLabel(t: Translate, resume: SeriesResume | null, episode: string | null): string {
  const key = seriesPlayLabelKey(resume)
  if (!episode || key === 'detailCommon.replay') return t(key)
  return t(key === 'common.play' ? 'player.playTitle' : 'player.resumeTitle', { title: episode })
}
