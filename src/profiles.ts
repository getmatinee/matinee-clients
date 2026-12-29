// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Accounts that stay signed in on one device, each with its own device token, and the server's answer to switching between them

import durable from './durableStorage'
import { connectionScope, type Account, type Connection } from './api'

const LIST_KEY = 'matinee.profiles'
const TOKEN_PREFIX = 'matinee.profileToken.'

// key holds server and account, so one person on two servers has two profiles. avatarUrl loads without a token
export interface SavedProfile {
  key: string
  baseUrl: string
  userId: string
  username: string
  displayName: string
  avatarUrl?: string
  deviceRowId?: string
  profilePinSet: boolean
  kidsModeActive: boolean
  locked: string
}

export interface ProfileList {
  active: string | null
  profiles: SavedProfile[]
}

// The iPhone keeps the tokens in the Keychain, every other device in the private storage of the app
export interface ProfileTokenVault {
  read: (key: string) => Promise<string | null>
  write: (key: string, token: string) => Promise<void>
  remove: (key: string) => Promise<void>
}

const privateStorageVault: ProfileTokenVault = {
  read: (key) => durable.get(TOKEN_PREFIX + key),
  write: (key, token) => durable.set(TOKEN_PREFIX + key, token),
  remove: (key) => durable.set(TOKEN_PREFIX + key, null),
}

let vault: ProfileTokenVault = privateStorageVault

export function setProfileTokenVault(next: ProfileTokenVault): void {
  vault = next
}

export function profileKey(connection: Pick<Connection, 'baseUrl' | 'userId'>): string | null {
  return connectionScope({ ...connection, deviceToken: '', username: '' })
}

// First letters of the first two words, or the first two letters of a single word
export function profileInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  const letters = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)
  return letters.toUpperCase()
}

export interface ProfileColor {
  fill: string
  ink: string
}

// Terracotta, popcorn gold and their warm neighbours, each with the ink its initials need for a contrast of at least 4.5 on any palette
export const PROFILE_COLORS: readonly ProfileColor[] = [
  { fill: '#B5502E', ink: '#FFFFFF' },
  { fill: '#E7BE72', ink: '#2A1E16' },
  { fill: '#96421F', ink: '#FFFFFF' },
  { fill: '#C7843F', ink: '#2A1E16' },
  { fill: '#855A1C', ink: '#FFFFFF' },
  { fill: '#E39A6B', ink: '#2A1E16' },
]

// The same account gets the same colour on every device and in both apps, since an FNV-1a hash of the id decides it
export function profileColor(userId: string): ProfileColor {
  let hash = 0x811c9dc5
  for (let i = 0; i < userId.length; i++) hash = Math.imul(hash ^ userId.charCodeAt(i), 16777619) >>> 0
  return PROFILE_COLORS[hash % PROFILE_COLORS.length]
}

// The active profile first, then the others in the order they were added
export function orderedProfiles(list: ProfileList): SavedProfile[] {
  const active = list.profiles.find((profile) => profile.key === list.active)
  return active ? [active, ...list.profiles.filter((profile) => profile !== active)] : [...list.profiles]
}

function withProfile(list: ProfileList, profile: SavedProfile, makeActive: boolean): ProfileList {
  const exists = list.profiles.some((entry) => entry.key === profile.key)
  const profiles = exists ? list.profiles.map((entry) => (entry.key === profile.key ? profile : entry)) : [...list.profiles, profile]
  return { active: makeActive ? profile.key : list.active, profiles }
}

function withoutProfile(list: ProfileList, key: string): ProfileList {
  return { active: list.active === key ? null : list.active, profiles: list.profiles.filter((entry) => entry.key !== key) }
}

function profileFrom(connection: Connection, account: Account | null, previous?: SavedProfile): SavedProfile | null {
  const key = profileKey(connection)
  if (!key) return null
  const username = account?.username || connection.username || previous?.username || ''
  return {
    key,
    baseUrl: connection.baseUrl,
    userId: connection.userId,
    username,
    displayName: account?.display_name || previous?.displayName || username,
    avatarUrl: account ? account.avatar_url || undefined : previous?.avatarUrl,
    deviceRowId: connection.deviceRowId ?? previous?.deviceRowId,
    profilePinSet: account ? account.profile_pin_set === true : previous?.profilePinSet ?? false,
    kidsModeActive: account ? account.kids_mode_active === true : previous?.kidsModeActive ?? false,
    locked: '',
  }
}

function parseList(raw: string | null): ProfileList {
  try {
    const parsed = raw ? JSON.parse(raw) : null
    const profiles = Array.isArray(parsed?.profiles) ? parsed.profiles.filter((entry: SavedProfile) => entry?.key && entry.baseUrl && entry.userId) : []
    return { active: typeof parsed?.active === 'string' ? parsed.active : null, profiles }
  } catch {
    return { active: null, profiles: [] }
  }
}

let chain: Promise<unknown> = Promise.resolve()

function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = chain.catch(() => {}).then(work)
  chain = run.catch(() => {})
  return run
}

export function loadProfiles(): Promise<ProfileList> {
  return serial(async () => parseList(await durable.get(LIST_KEY)))
}

async function store(change: (list: ProfileList) => ProfileList): Promise<ProfileList> {
  return serial(async () => {
    const next = change(parseList(await durable.get(LIST_KEY)))
    await durable.set(LIST_KEY, JSON.stringify(next))
    return next
  })
}

// Saves a signed-in account with its token. Called for every sign-in, so a device with one account keeps a list of one
export async function rememberProfile(connection: Connection, account: Account | null, makeActive: boolean): Promise<SavedProfile | null> {
  const key = profileKey(connection)
  if (!key || !connection.deviceToken) return null
  await vault.write(key, connection.deviceToken)
  const result: { saved: SavedProfile | null } = { saved: null }
  await store((list) => {
    result.saved = profileFrom(connection, account, list.profiles.find((entry) => entry.key === key))
    return result.saved ? withProfile(list, result.saved, makeActive) : list
  })
  return result.saved
}

export async function updateProfile(key: string, patch: Partial<Pick<SavedProfile, 'displayName' | 'avatarUrl' | 'profilePinSet' | 'kidsModeActive' | 'locked'>>): Promise<ProfileList> {
  return store((list) => ({ ...list, profiles: list.profiles.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)) }))
}

export async function setActiveProfile(key: string | null): Promise<ProfileList> {
  return store((list) => ({ ...list, active: key }))
}

// Drops the profile and its token from this device only. Revoking the token on the server is the caller's choice
export async function forgetProfile(key: string): Promise<ProfileList> {
  await vault.remove(key).catch(() => {})
  return store((list) => withoutProfile(list, key))
}

export async function profileConnection(profile: SavedProfile): Promise<Connection | null> {
  const token = await vault.read(profile.key).catch(() => null)
  if (!token?.startsWith('mtk_')) return null
  return { baseUrl: profile.baseUrl, userId: profile.userId, username: profile.username, deviceToken: token, deviceRowId: profile.deviceRowId }
}

export type UnlockOutcome =
  | { kind: 'unlocked'; kidsModeActive: boolean }
  | { kind: 'pin'; wrong: boolean; kidsExitOnly: boolean }
  | { kind: 'tooMany' }
  | { kind: 'revoked' }
  | { kind: 'locked'; message: string }
  | { kind: 'failed'; message: string }

// The server's answer to POST /api/me/profile/unlock as the picker acts on it
export function unlockOutcome(status: number, body: unknown): UnlockOutcome {
  const answer = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const code = typeof answer.code === 'string' ? answer.code : ''
  const error = typeof answer.error === 'string' ? answer.error : ''
  if (status === 200 && answer.status === 'unlocked') return { kind: 'unlocked', kidsModeActive: answer.kids_mode_active === true }
  if (status === 401 && (code === 'errors.profilePinRequired' || code === 'errors.profileWrongPin')) {
    const accepts = Array.isArray(answer.accepts) ? answer.accepts : []
    return { kind: 'pin', wrong: code === 'errors.profileWrongPin', kidsExitOnly: accepts.length > 0 && !accepts.includes('profile_pin') }
  }
  if (status === 429) return { kind: 'tooMany' }
  if (status === 401) return { kind: 'revoked' }
  if (status === 403 && error === 'Account is locked') return { kind: 'locked', message: error }
  return { kind: 'failed', message: error }
}
