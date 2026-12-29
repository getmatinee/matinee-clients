// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Kids mode from an account answer, kept on the device so an offline cold start still hides what kids mode hides

import { connectionScope } from '../api'
import { rememberAccountKids } from './kidsPolicy'

type AccountKids = Parameters<typeof rememberAccountKids>[1]

// Scope is read as the request goes out, so an answer that lands after a profile switch is kept for the account it came from
export async function loadAccountKids<T extends AccountKids>(load: () => Promise<T>): Promise<T> {
  const scope = connectionScope()
  const account = await load()
  if (scope) rememberAccountKids(scope, account)
  return account
}
