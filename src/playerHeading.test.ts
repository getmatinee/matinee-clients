// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Two lines of the player title, read back from the joined title every player is opened with

import assert from 'node:assert/strict'
import test from 'node:test'
import { formatEpisodeTitle } from './episodeTitle.ts'
import { playerHeading } from './playerHeading.ts'

test('commas in the name of an episode never move a part of it into the line above', () => {
  const cases: [string, string | undefined, string, string][] = [
    [formatEpisodeTitle('Dark', 1, 4, 'Lies, and more'), 'Dark', 'Dark, S1 E4', 'Lies, and more'],
    [formatEpisodeTitle('Dark', null, null, 'Lies, and more'), 'Dark', 'Dark', 'Lies, and more'],
    [formatEpisodeTitle('Dark', 1, 4, null), 'Dark', 'Dark', 'S1 E4'],
    ['Me, Myself and Irene', undefined, '', 'Me, Myself and Irene'],
  ]
  for (const [full, series, above, title] of cases) assert.deepEqual(playerHeading(full, series), { above, title }, full)
})
