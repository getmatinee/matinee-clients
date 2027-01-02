// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// How much of the picture the controls of the phone player cover

import { space } from '../theme'

export const CHROME_BUTTON = 44

// Portrait puts the tools in a second row under the title
export function topChromeHeight(portrait: boolean): number {
  return space.sm + CHROME_BUTTON + (portrait ? space.xs + CHROME_BUTTON : 0)
}
