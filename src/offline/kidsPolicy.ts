// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Kids mode as this device last saw it for each account, kept so downloads stay filtered after an offline cold start

import AsyncStorage from '@react-native-async-storage/async-storage'

// Pending is an account whose kids mode this app has not been told yet, which hides every download until the account answers
export interface KidsPolicy {
  profileEnabled: boolean
  active: boolean
  maxAge: number | null
  libraryIds: string[]
  pending?: boolean
}

export interface KidsCheckedMedia {
  mediaType: string
  libraryId?: string | null
  certificationAge?: number | null
}

const STORAGE_KEY = 'matinee.kidsPolicy'
const listeners = new Set<() => void>()
let policies: Record<string, unknown> = {}
let version = 0
let loading: Promise<void> | null = null
let persisting: Promise<void> = Promise.resolve()

export function isAudioType(mediaType: string | undefined | null): boolean {
  return mediaType === 'music' || mediaType === 'audiobook'
}

export function isSeriesType(mediaType: string | undefined | null): boolean {
  return mediaType === 'tv_series' || mediaType === 'documentary_series'
}

function normalize(value: unknown): KidsPolicy {
  const policy = (value && typeof value === 'object' ? value : {}) as Partial<KidsPolicy>
  return {
    profileEnabled: policy.profileEnabled === true,
    active: policy.active === true,
    maxAge: typeof policy.maxAge === 'number' && Number.isFinite(policy.maxAge) ? policy.maxAge : null,
    libraryIds: Array.isArray(policy.libraryIds) ? policy.libraryIds.filter((id): id is string => typeof id === 'string') : [],
    ...(policy.pending === true ? { pending: true } : {}),
  }
}

// Read once per process, and a policy remembered before the read finished wins over the stored one
export function loadKidsPolicies(): Promise<void> {
  if (!loading) {
    loading = AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
      let stored: unknown = {}
      try { stored = raw ? JSON.parse(raw) : {} } catch {}
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) policies = { ...stored as Record<string, unknown>, ...policies }
      version++
      listeners.forEach((listener) => listener())
    }).catch(() => {})
  }
  return loading
}

// Changes whenever any policy changes, so a memoized snapshot can key on it
export function kidsPolicyVersion(): number {
  return version
}

export function getKidsPolicy(scope: string | null): KidsPolicy | null {
  if (!scope) return null
  const stored = policies[scope]
  return stored === undefined ? null : normalize(stored)
}

export function rememberKidsPolicy(scope: string, patch: Partial<KidsPolicy>): void {
  const next = normalize({ ...normalize(policies[scope]), ...patch })
  if (policies[scope] !== undefined && JSON.stringify(next) === JSON.stringify(normalize(policies[scope]))) return
  policies = { ...policies, [scope]: next }
  version++
  // Written only after the stored policies were read and merged, or a policy remembered first would take every other account off the disk
  persisting = persisting.then(() => loadKidsPolicies()).then(() => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(policies))).catch(() => {})
  listeners.forEach((listener) => listener())
}

export function subscribeKidsPolicy(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function kidsSettingsFrom(maxAge: unknown, libraryIds: unknown): Pick<KidsPolicy, 'maxAge' | 'libraryIds'> | null {
  if (typeof maxAge !== 'number' || !Number.isFinite(maxAge) || !Array.isArray(libraryIds)) return null
  return { maxAge, libraryIds: libraryIds.filter((id): id is string => typeof id === 'string') }
}

// The account carries the limits even in kids mode, and an answer without them keeps the stored ones
export function rememberAccountKids(scope: string, account: { kids_profile_enabled?: boolean; kids_mode_active?: boolean; kids_max_age?: unknown; kids_library_ids?: unknown }): void {
  const limits = kidsSettingsFrom(account.kids_max_age, account.kids_library_ids)
  rememberKidsPolicy(scope, { profileEnabled: account.kids_profile_enabled === true, active: account.kids_mode_active === true, pending: false, ...limits })
}

// For a sign-in taken over from the Capacitor app, which kept kids mode where this app cannot read it. Resolves once the marker is on disk
export async function hideDownloadsUntilAccount(scope: string): Promise<void> {
  await loadKidsPolicies()
  if (policies[scope] !== undefined) return
  rememberKidsPolicy(scope, { pending: true })
  await persisting
}

// Mirrors kidsPredicate on the server. A kids library is required, then a known certification within the age or an audio type
export function kidsAllowsMedia(policy: KidsPolicy | null, media: KidsCheckedMedia): boolean {
  if (policy?.pending) return false
  if (!policy?.active) return true
  if (!media.libraryId || !policy.libraryIds.includes(media.libraryId)) return false
  if (isAudioType(media.mediaType)) return true
  return typeof media.certificationAge === 'number' && policy.maxAge != null && media.certificationAge <= policy.maxAge
}
