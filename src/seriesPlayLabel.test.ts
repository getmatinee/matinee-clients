// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the play button of a series says before, during and after watching it

import assert from 'node:assert/strict'
import test from 'node:test'
import { seriesPlayLabel } from './seriesPlayLabel.ts'
import type { SeriesResume } from './seriesResume.ts'

const t = (key: string, vars?: Record<string, string>) => [key, vars?.title].filter(Boolean).join(' ')
const at = (status: SeriesResume['status'], position: number) => ({ status, position_seconds: position }) as SeriesResume

test('the button names the episode it starts, and a finished series or one without numbers keeps the plain word', () => {
  const cases: [string, SeriesResume | null, string | null, string][] = [
    ['never watched', null, 'S1 E1', 'player.playTitle S1 E1'],
    ['untouched episode after a finished one', at('resume', 0), 'S1 E5', 'player.playTitle S1 E5'],
    ['stopped halfway', at('resume', 60), 'S1 E4', 'player.resumeTitle S1 E4'],
    ['all watched', at('completed', 0), 'S1 E1', 'detailCommon.replay'],
    ['listed by date', at('resume', 60), null, 'detailCommon.resume'],
  ]
  for (const [name, resume, episode, want] of cases) assert.equal(seriesPlayLabel(t, resume, episode), want, name)
})
