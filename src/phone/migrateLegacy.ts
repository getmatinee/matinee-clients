// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Takeover of the sign-in, the installation id and the queued progress the Capacitor app left on this device

import MediaPlayer from '../../modules/media-player'
import Downloads from '../../modules/downloads'
import { adoptDeviceId, request, saveDeviceConnection, type Connection } from '../api'
import { apiErrorStatus } from '../apiError'
import durable from '../durableStorage'
import { hideDownloadsUntilAccount, loadKidsPolicies, rememberAccountKids } from '../offline/kidsPolicy'
import { importQueuedProgress } from '../progressQueue'
import { progressScope } from '../progressQueueCore'

const MIGRATED_KEY = 'matinee.legacyMigrated'
const PROGRESS_IMPORTED_KEY = 'matinee.legacyProgressImported'
const LEGACY_PROGRESS_PATH = 'matinee/progress.json'

interface LegacyAccount {
  id?: string
  username?: string
  kids_profile_enabled?: boolean
  kids_mode_active?: boolean
  kids_max_age?: unknown
  kids_library_ids?: unknown
}

// An unreachable server keeps the session, so downloads still play when the update lands offline. Only a refused token ends it
async function adoptLegacySession(): Promise<Connection | null> {
  const legacy = await MediaPlayer?.legacySession()
  // Kids mode is pinned to the installation id on the server, so the id moves over even when the session cannot
  if (legacy?.deviceId) await adoptDeviceId(legacy.deviceId)
  if (!legacy?.token?.startsWith('mtk_') || !legacy.userId || !legacy.baseUrl) return null
  const baseUrl = legacy.baseUrl.trim().replace(/\/+$/, '').replace(/\/api$/, '')
  const scope = progressScope(baseUrl, legacy.userId)
  if (!scope) return null
  let account: LegacyAccount | null = null
  try {
    account = await request<LegacyAccount>('/me/account', { timeoutMs: 8000 }, {
      baseUrl, userId: legacy.userId, deviceToken: legacy.token, username: '',
    })
    if (account.id && account.id !== legacy.userId) return null
  } catch (error) {
    if (apiErrorStatus(error) === 401) return null
  }
  // The marker is on disk before the session, so no restart can find the session without it
  await loadKidsPolicies()
  if (account) rememberAccountKids(scope, account)
  else await hideDownloadsUntilAccount(scope)
  return saveDeviceConnection(baseUrl, { token: legacy.token, user: { id: legacy.userId, username: account?.username ?? '' } })
}

// Reports of an account that is not signed in stay unclaimed. The flag keeps a file from being read twice
export async function importLegacyProgress(): Promise<void> {
  if (!Downloads) return
  const text = await Downloads.readDocument(LEGACY_PROGRESS_PATH)
  if (text == null) return
  if (!(await durable.get(PROGRESS_IMPORTED_KEY))) {
    let document: unknown = null
    try { document = JSON.parse(text) } catch {}
    await importQueuedProgress(document)
    await durable.set(PROGRESS_IMPORTED_KEY, '1')
  }
  await Downloads.deleteDocument(LEGACY_PROGRESS_PATH)
}

// Runs only while no connection is stored. The flag keeps a later sign-out from bringing the old session back
export async function migrateLegacy(): Promise<Connection | null> {
  if (await durable.get(MIGRATED_KEY).catch(() => null)) return null
  let adopted: Connection | null = null
  try {
    adopted = await adoptLegacySession()
  } catch {}
  await durable.set(MIGRATED_KEY, '1').catch(() => {})
  return adopted
}
