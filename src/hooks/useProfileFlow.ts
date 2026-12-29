// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Saved profiles of this TV and switching between them

import { useRef } from 'react'
import {
  activateConnection,
  clearConnection,
  currentConnection,
  getAccount,
  getProfileAccount,
  requestProfileUnlock,
  revokeProfile,
  type Account,
  type Connection,
} from '../api'
import { t } from '../i18n'
import {
  forgetProfile,
  loadProfiles,
  profileConnection,
  profileKey,
  rememberProfile,
  setActiveProfile,
  unlockOutcome,
  type ProfileList,
  type SavedProfile,
  type UnlockOutcome,
} from '../profiles'

export type ProfilePlace = { name: 'home' } | { name: 'profiles'; notice?: string; choose?: SavedProfile } | { name: 'connect'; notice?: string }

// enter readies the app for an account and answers its account, settleMusic ends the music session once its last report left
export interface ProfileHost {
  enter: (connection: Connection) => Promise<Account | null>
  settleMusic: () => Promise<void>
  show: (place: ProfilePlace) => void
  setList: (list: ProfileList) => void
}

const UNLOCKED: UnlockOutcome = { kind: 'unlocked', kidsModeActive: false }

export function createProfileFlow(host: ProfileHost) {
  // Token of the profile the TV is leaving, needed for the kids mode rules. Empty after a sign-out
  let leavingToken: string | null = null
  let entered = false

  const publish = async () => {
    const list = await loadProfiles()
    host.setList(list)
    return list
  }

  const enterActive = async (connection: Connection): Promise<boolean> => {
    const account = await host.enter(connection)
    if (currentConnection() !== connection) return false
    await rememberProfile(connection, account, true).catch(() => null)
    await publish()
    leavingToken = connection.deviceToken
    entered = true
    return true
  }

  const afterLeaving = async (notice?: string) => {
    entered = false
    const list = await publish()
    host.show(list.profiles.length > 0 ? { name: 'profiles', notice } : { name: 'connect', notice })
  }

  const switchTo = async (target: Connection) => {
    await host.settleMusic()
    await activateConnection(target)
    await setActiveProfile(profileKey(target))
    if (await enterActive(target)) host.show({ name: 'home' })
  }

  const unlock = async (profile: SavedProfile, pin: string): Promise<{ outcome: UnlockOutcome; target: Connection | null }> => {
    const target = await profileConnection(profile)
    if (!target) return { outcome: { kind: 'revoked' }, target }
    try {
      const { status, body } = await requestProfileUnlock(target, pin, leavingToken)
      return { outcome: unlockOutcome(status, body), target }
    } catch (error) {
      return { outcome: { kind: 'failed', message: (error as Error)?.message ?? '' }, target }
    }
  }

  const isActive = (profile: SavedProfile) => {
    const active = currentConnection()
    return active != null && profileKey(active) === profile.key
  }

  const signOut = async (notice?: string) => {
    const active = currentConnection()
    const key = active ? profileKey(active) : null
    await host.settleMusic()
    await clearConnection().catch(() => {})
    leavingToken = null
    if (key) await forgetProfile(key).catch(() => null)
    await afterLeaving(notice)
  }

  return {
    // With no second account saved the TV opens straight into the one it has, without a picker or an unlock call
    async boot(connection: Connection | null): Promise<void> {
      leavingToken = connection?.deviceToken ?? null
      const list = await publish()
      const others = list.profiles.filter((profile) => !connection || profile.key !== profileKey(connection))
      if (others.length > 0) host.show({ name: 'profiles' })
      else if (!connection) host.show({ name: 'connect' })
      else if (await enterActive(connection)) host.show({ name: 'home' })
    },

    enterActive,

    // The active profile opens without asking, every other one only on the server's yes
    async choose(profile: SavedProfile, pin: string): Promise<UnlockOutcome> {
      const active = currentConnection()
      if (active && isActive(profile)) {
        if (entered || (await enterActive(active))) host.show({ name: 'home' })
        return { kind: 'unlocked', kidsModeActive: profile.kidsModeActive }
      }
      const { outcome, target } = await unlock(profile, pin)
      if (outcome.kind === 'revoked') await forgetProfile(profile.key).then(host.setList, () => {})
      if (outcome.kind === 'unlocked' && target) await switchTo(target)
      return outcome
    },

    // The TV asks for the same PIN a switch would before it forgets a profile, so a child cannot hide a parent's profile. A locked account cannot answer and may go
    async remove(profile: SavedProfile, pin: string): Promise<UnlockOutcome> {
      const { outcome, target } = await unlock(profile, pin)
      if (outcome.kind !== 'unlocked' && outcome.kind !== 'locked' && outcome.kind !== 'revoked') return outcome
      if (isActive(profile)) {
        await signOut()
        return UNLOCKED
      }
      if (target && outcome.kind !== 'revoked') await revokeProfile(target)
      await forgetProfile(profile.key).catch(() => null)
      const list = await publish()
      if (list.profiles.length === 0) host.show({ name: 'connect' })
      return UNLOCKED
    },

    signOut,

    // The server refused the active profile's token, which ends only that profile on this TV
    async revoked(): Promise<void> {
      const list = await loadProfiles()
      const gone = list.profiles.find((profile) => profile.key === list.active)
      leavingToken = null
      await host.settleMusic()
      if (gone) await forgetProfile(gone.key).catch(() => null)
      const remaining = list.profiles.length - (gone ? 1 : 0)
      await afterLeaving(remaining > 0 && gone ? t('phone.shellProfileEnded', { name: gone.displayName }) : t('tv.connectSignedOut'))
    },

    // Signing in again to a saved account replaces its token, and the one it replaces is signed out on the server
    async added(connection: Connection): Promise<SavedProfile | null> {
      const key = profileKey(connection)
      const account = await getProfileAccount(connection).catch(() => null)
      const existing = (await loadProfiles()).profiles.find((profile) => profile.key === key)
      const old = existing ? await profileConnection(existing) : null
      const saved = await rememberProfile(connection, account, false)
      if (old && old.deviceToken !== connection.deviceToken) {
        const active = currentConnection()
        if (active && profileKey(active) === key) await activateConnection(connection)
        await revokeProfile(old)
      }
      await publish()
      return saved
    },

    // Kids mode changed on the active profile, which the picker marks on its circle
    async refreshActive(): Promise<void> {
      const active = currentConnection()
      if (!active) return
      const account = await getAccount().catch(() => null)
      await rememberProfile(active, account, true).catch(() => null)
      await publish()
    },
  }
}

export type ProfileFlow = ReturnType<typeof createProfileFlow>

export function useProfileFlow(host: ProfileHost): ProfileFlow {
  const hostRef = useRef(host)
  hostRef.current = host
  const flow = useRef<ProfileFlow | null>(null)
  if (!flow.current) {
    flow.current = createProfileFlow({
      enter: (connection) => hostRef.current.enter(connection),
      settleMusic: () => hostRef.current.settleMusic(),
      show: (place) => hostRef.current.show(place),
      setList: (list) => hostRef.current.setList(list),
    })
  }
  return flow.current
}
