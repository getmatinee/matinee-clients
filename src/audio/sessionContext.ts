// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Credentials and audio settings the native media layer needs for the car, the lock screen and background downloads

import MediaPlayer, { type SessionContext } from '../../modules/media-player'
import { connectionScope, currentConnection, ensureDeviceId, type Connection, type SecureTokenStore } from '../api'
import { getKidsPolicy, loadKidsPolicies, subscribeKidsPolicy } from '../offline/kidsPolicy'
import { forgetFavoriteTracks } from './favorites'
import { getAudioEngine } from './nativeEngine'
import { getAudioPreferences, type AudioPreferences } from './preferences'

// The native layer compares download owners with the base URL and user id as written, so the address goes over in its scope spelling
export function sessionContextFor(connection: Connection, deviceId: string, prefs: AudioPreferences): SessionContext | null {
  const scope = connectionScope(connection)
  if (!scope || !connection.deviceToken.startsWith('mtk_')) return null
  const [baseUrl, userId] = JSON.parse(scope) as [string, string]
  const kids = getKidsPolicy(scope)
  return {
    baseUrl,
    userId,
    token: connection.deviceToken,
    deviceId,
    quality: prefs.streamQuality,
    volumeLeveling: prefs.volumeLeveling,
    kids: kids && { active: kids.active, maxAge: kids.maxAge, libraryIds: kids.libraryIds, pending: kids.pending === true },
  }
}

let synced: string | null = null
let chain: Promise<void> = Promise.resolve()

function serial(work: () => Promise<void>): Promise<void> {
  const run = chain.catch(() => {}).then(work)
  chain = run.catch(() => {})
  return run
}

// Forced when the stored connection depends on it, since the native side may have dropped a token this module still counts as sent
async function push(connection: Connection, force = false): Promise<void> {
  if (!MediaPlayer) throw new Error('native media player unavailable')
  const deviceId = await ensureDeviceId()
  await loadKidsPolicies()
  const context = sessionContextFor(connection, deviceId, getAudioPreferences())
  if (!context) throw new Error('connection has no native session')
  const key = JSON.stringify(context)
  if (key === synced && !force) return
  await MediaPlayer.setSessionContext(context)
  synced = key
}

// Idempotent, and a connection replaced while this waited for its turn is left alone
export function syncSessionContext(): Promise<void> {
  return serial(async () => {
    const connection = currentConnection()
    if (!MediaPlayer || !connection) return
    await push(connection)
  })
}

subscribeKidsPolicy(() => {
  void syncSessionContext().catch(() => {})
})

// Stops what the account was playing too, since the native player would otherwise keep streaming with revoked credentials
export function clearSessionContext(): Promise<void> {
  return serial(async () => {
    synced = null
    forgetFavoriteTracks()
    if (!MediaPlayer) return
    await getAudioEngine().stop()
    await MediaPlayer.clearSessionContext()
  })
}

// The native session keeps its token in the Keychain on iOS, which makes it the place the stored connection reads its token back from
export const keychainTokenStore: SecureTokenStore = {
  write: (connection) => serial(() => push(connection, true)),
  read: async () => (MediaPlayer ? MediaPlayer.readSecureToken() : null),
  clear: () => clearSessionContext(),
}
