// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Kids mode of the signed-in account as this device last saw it, for the player controls while the server cannot answer

import { connectionScope } from '../../api'
import { getKidsPolicy } from '../../offline/kidsPolicy'

export function cachedKidsMode(): boolean {
  return getKidsPolicy(connectionScope())?.active === true
}
