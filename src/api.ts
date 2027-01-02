// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Matinee API client for the TV and phone apps

import { apiResponseError } from './apiError'
import type { TrickplayManifest } from './trickplay'
import { PixelRatio, Platform } from 'react-native'
import { uuid } from 'expo-modules-core'
import { deviceIdentityFrom, systemVersion, type DeviceForm } from './deviceIdentity'
import durable from './durableStorage'
import packageInfo from '../package.json'
import { getClientCapabilities } from './lib/codecSupport'
import type { PlaybackState } from './playbackProgress'
import type { PlaybackMarkers } from './skipPrompt'
import type { SeriesResume } from './seriesResume'
import type { PlaylistOrderEntry } from './playlistRows'
import type { ServerLetter } from './letterIndex'
import { parseChapters, type Chapter } from './chapters'
import { parseTitleExtras, type TitleExtras } from './extras'
import { parseSubtitleAppearance, type SubtitleAppearance } from './subtitleAppearance'
import { createSerialWriter, progressScope } from './progressQueueCore'
import { parseMediaFileTracks, subtitleOffsetOf } from './mediaFileTracks'
import { t } from './i18n'
import { languageName } from './trackLanguage'
import { readResponse as readHttpResponse, type HttpResponse } from './http'
import { findServer, versionVerdict } from './serverCheck'
import { clearScreenCaches } from './screenCache'
import { artworkWidth } from './layout'
import { dp } from './scale'

const STORAGE_KEY = 'matinee.connection'
const DEVICE_ID_KEY = 'matinee.deviceId'
const REVOCATIONS_KEY = 'matinee.pendingRevocations'

async function readResponse(url: string, options: RequestInit = {}, timeoutMs = 15_000): Promise<HttpResponse> {
  try {
    return await readHttpResponse(url, options, timeoutMs)
  } catch (error) {
    if ((error as Error)?.name === 'TimeoutError') throw new Error(t('connect.error'))
    throw error
  }
}

// Per-installation id, sent as the X-Matinee-Device header
let deviceId: string | null = null

export function generateUUID(): string {
  try {
    return uuid.v4()
  } catch {
    return (globalThis as unknown as { crypto: Crypto }).crypto.randomUUID()
  }
}

export async function ensureDeviceId(): Promise<string> {
  if (deviceId) return deviceId
  try {
    const stored = await durable.get(DEVICE_ID_KEY)
    if (stored) {
      deviceId = stored
      return stored
    }
  } catch {}
  deviceId = generateUUID()
  try {
    await durable.set(DEVICE_ID_KEY, deviceId)
  } catch {}
  return deviceId
}

// Takes over the installation id an earlier app on this device registered, so the server keeps one device for both
export async function adoptDeviceId(id: string): Promise<void> {
  deviceId = id
  await durable.set(DEVICE_ID_KEY, id)
}

export interface Connection {
  userId: string
  deviceRowId?: string
  baseUrl: string
  deviceToken: string
  username: string
}

export interface Library {
  id: string
  name: string
  library_type: string
  square_posters?: boolean
  advanced_settings?: Record<string, unknown>
}

interface MediaFile {
  id: string
  title?: string
  artist?: string
  track_number?: number
  disc_number?: number
  duration_seconds?: number
  file_path?: string
  replaygain_track_gain?: number
  replaygain_album_gain?: number
  missing_since?: string | null
}

export interface MediaItem {
  id: string
  title: string
  library_id?: string | null
  poster_url?: string
  backdrop_url?: string
  release_date?: string
  media_type: string
  square_poster?: boolean
  newest_first?: boolean
  overview?: string
  duration_minutes?: number
  rating_average?: number
  certification?: string
  certification_age?: number
  updated_at?: string
  album_artist?: string
  book_series?: string
  book_number?: number
  narrator?: string
  book_count?: number
  genres?: Genre[]
  files?: MediaFile[]
}

export interface Genre {
  id: string
  name: string
}

let connection: Connection | null = null
let connectionLoad: Promise<Connection | null> | null = null
let connectionGeneration = 0

// Registered by the phone app on iOS, which keeps the device token in the Keychain and stores the connection without it
export interface SecureTokenStore {
  write: (connection: Connection) => Promise<void>
  read: () => Promise<string | null>
  clear: () => Promise<void>
}

let secureTokenStore: SecureTokenStore | null = null

export function setSecureTokenStore(store: SecureTokenStore | null): void {
  secureTokenStore = store
}

// The token leaves the stored connection only once the Keychain holds it, so a failed Keychain write keeps the token in the stored connection
const persistConnection = createSerialWriter(async (value: Connection | null) => {
  const store = secureTokenStore
  if (!value) {
    await durable.set(STORAGE_KEY, null)
    await store?.clear().catch(() => {})
    return
  }
  if (store) {
    try {
      await store.write(value)
      await durable.set(STORAGE_KEY, JSON.stringify({ ...value, deviceToken: '' }))
      return
    } catch {}
  }
  await durable.set(STORAGE_KEY, JSON.stringify(value))
})

export function currentConnection(): Connection | null { return connection }

// Same server and account give the same scope string whatever spelling of the address they were stored with
export function connectionScope(conn: Connection | null = connection): string | null {
  return conn ? progressScope(conn.baseUrl, conn.userId) : null
}

async function readStoredConnection(raw: string | null): Promise<Connection | null> {
  const stored = raw ? JSON.parse(raw) as Connection : null
  if (stored && !stored.deviceToken && secureTokenStore) {
    stored.deviceToken = (await secureTokenStore.read().catch(() => null)) ?? ''
  }
  return stored?.deviceToken ? stored : null
}

export async function loadConnection(): Promise<Connection | null> {
  if (connection?.userId) return connection
  if (!connectionLoad) {
    const generation = connectionGeneration
    connectionLoad = durable.get(STORAGE_KEY).then(async (raw) => {
      if (generation === connectionGeneration) {
        const stored = await readStoredConnection(raw)
        if (stored && (!stored.userId || !stored.username)) {
          try {
            const account = await request<{ id: string; username?: string }>('/me/account', { timeoutMs: 4000 }, stored)
            if (!account.id || generation !== connectionGeneration) return connection
            stored.userId = account.id
            if (account.username) stored.username = account.username
            await persistConnection(stored)
          } catch {
            if (generation !== connectionGeneration) return connection
          }
        }
        if (generation === connectionGeneration) connection = stored
      }
      return connection
    }).catch(() => connection).finally(() => { connectionLoad = null })
  }
  return connectionLoad
}

// Late answers for the forgotten connection see a new generation and leave the state alone
function forgetConnection(): void {
  connectionGeneration++
  clearScreenCaches()
  connection = null
  resetAssetToken()
}

// The logout route revokes the presented token in kids mode too, and needs no device row id, which a connection taken over from the Capacitor app lacks
export async function clearConnection(): Promise<void> {
  const active = connection
  forgetConnection()
  if (active) await rememberRevocation({ baseUrl: active.baseUrl, deviceToken: active.deviceToken }).catch(() => {})
  await persistConnection(null)
  void revokeSignedOutTokens()
}

interface Revocation {
  baseUrl: string
  deviceToken: string
}

async function pendingRevocations(): Promise<Revocation[]> {
  try {
    const parsed: unknown = JSON.parse((await durable.get(REVOCATIONS_KEY)) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((entry) => entry?.baseUrl && entry?.deviceToken) : []
  } catch {
    return []
  }
}

const writeRevocations = createSerialWriter(async (change: (list: Revocation[]) => Revocation[]) => {
  const next = change(await pendingRevocations())
  await durable.set(REVOCATIONS_KEY, next.length > 0 ? JSON.stringify(next) : null)
})

function rememberRevocation(entry: Revocation): Promise<void> {
  return writeRevocations((list) => [...list.filter((other) => other.deviceToken !== entry.deviceToken), entry])
}

// Signs one saved profile out on the server, with the same retry as a sign-out, and leaves the active connection alone
export async function revokeProfile(profile: Pick<Connection, 'baseUrl' | 'deviceToken'>): Promise<void> {
  await rememberRevocation({ baseUrl: profile.baseUrl, deviceToken: profile.deviceToken }).catch(() => {})
  void revokeSignedOutTokens()
}

// Asks the target profile's server whether this device may switch to it. The answer goes back raw, since the refusal carries which PINs it takes
export async function requestProfileUnlock(target: Connection, pin: string, fromToken: string | null): Promise<{ status: number; body: unknown }> {
  const response = await readResponse(`${target.baseUrl}/api/me/profile/unlock`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${target.deviceToken}`,
      'X-Matinee-Device': await ensureDeviceId(),
    },
    body: JSON.stringify({ pin, from_token: fromToken ?? '' }),
  })
  return { status: response.status, body: responseBody(response) }
}

// The account answer of a profile that is not the active one, to refresh its name, PIN flag and Kids mode
export async function getProfileAccount(target: Connection): Promise<Account> {
  return request<Account>('/me/account', { timeoutMs: 8000, credentialCheck: true }, target)
}

// Sign-outs without an answer are tried again at every start. Any status below 500 settles one
export async function revokeSignedOutTokens(): Promise<void> {
  for (const entry of await pendingRevocations().catch(() => [])) {
    const response = await readResponse(`${entry.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_token: entry.deviceToken }),
    }).catch(() => null)
    if (!response || response.status >= 500) continue
    await writeRevocations((list) => list.filter((other) => other.deviceToken !== entry.deviceToken)).catch(() => {})
  }
}

const revokedListeners = new Set<() => void>()

// Fires once the server refuses the device token, as it does for a deleted device or a disabled account
export function onConnectionRevoked(listener: () => void): () => void {
  revokedListeners.add(listener)
  return () => {
    revokedListeners.delete(listener)
  }
}

async function dropRevokedConnection(revoked: Connection): Promise<void> {
  if (connection !== revoked) return
  forgetConnection()
  for (const listener of revokedListeners) listener()
  await persistConnection(null).catch(() => {})
}

export async function getTrackLyrics(mediaFileId: string): Promise<string> {
  const { lyrics } = await request<{ lyrics: string }>(`/music/lyrics/${mediaFileId}`)
  return lyrics ?? ''
}

let handheld: DeviceForm = 'phone'

// The phone shell measures the screen before its first request. The TV build never calls it
export function setHandheldForm(form: DeviceForm): void {
  handheld = form
}

function currentDeviceIdentity() {
  const constants = typeof Platform.constants === 'object' ? (Platform.constants as { Model?: string; Release?: string }) : undefined
  return deviceIdentityFrom(
    Platform.isTV ? 'tv' : handheld,
    Platform.OS,
    (constants?.Model ?? '').trim(),
    systemVersion(Platform.OS, constants?.Release, Platform.Version),
    packageInfo.version,
  )
}

let noAnswerListener: (() => void) | null = null

// Lets the reachability check hear of a request the server did not answer, without this module importing it
export function setNoAnswerListener(listener: (() => void) | null): void {
  noAnswerListener = listener
}

// credentialCheck marks a call whose bare 401 refuses a password or code the user typed rather than the device token
export async function request<T>(path: string, options: RequestInit & { timeoutMs?: number; credentialCheck?: boolean } = {}, conn?: Connection): Promise<T> {
  const active = conn ?? connection
  if (!active) throw new Error(t('tv.errNotConnected'))
  const { timeoutMs, credentialCheck, ...fetchOptions } = options
  const response = await readResponse(`${active.baseUrl}/api${path}`, {
    ...fetchOptions,
    headers: {
      // The content type of a form carries the boundary of its parts, which only the platform knows
      ...(fetchOptions.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      Authorization: `Bearer ${active.deviceToken}`,
      'X-Matinee-Device': await ensureDeviceId(),
      ...(options.headers || {}),
    },
  }, timeoutMs).catch((error) => {
    if (active === connection && (error as Error)?.name !== 'AbortError') noAnswerListener?.()
    throw error
  })
  if (!response.ok) {
    if (response.status >= 500 && active === connection) noAnswerListener?.()
    const body: unknown = responseBody(response)
    // The token check answers without a code, while a refused action such as a wrong PIN carries one
    if (response.status === 401 && !credentialCheck && active === connection && !(body as { code?: unknown } | null)?.code) {
      void dropRevokedConnection(active)
    }
    throw apiResponseError(response.status, body, t)
  }
  return (response.body ? JSON.parse(response.body) : undefined) as T
}

const versionMessages = { unreachable: 'connect.error', incompatible: 'connect.incompatible', outdated: 'connect.appOutdated' }

// Turns a proxy error page or a host that is no Matinee server into a readable message instead of a parse error
export async function resolveServer(input: string, signal?: AbortSignal): Promise<string> {
  const found = await findServer(input, async (baseUrl) => {
    try {
      const response = await readResponse(`${baseUrl}/api/version`, { signal })
      return versionVerdict(response.ok, responseBody(response))
    } catch (error) {
      if (signal?.aborted) throw error
      return null
    }
  })
  if (found?.verdict === 'ok') return found.baseUrl
  throw new Error(t(versionMessages[found?.verdict ?? 'unreachable']))
}

function responseBody(response: HttpResponse): any {
  try { return JSON.parse(response.body) } catch { return null }
}

async function readJson(response: HttpResponse): Promise<any> {
  try {
    return JSON.parse(response.body)
  } catch {
    throw new Error(t('connect.error'))
  }
}

function unreachable(): never {
  throw new Error(t('connect.error'))
}

// Kids mode follows the installation id, so a device signed out in kids mode mints its token only after the PIN ends kids mode
export interface KidsModeUnlock {
  kidsPinRequired: true
  unlock: (pin: string) => Promise<Connection>
  cancel: () => void
}

// local skips the directory sign-in. activate false only fetches the token, for a second profile
export async function connect(
  serverUrl: string,
  username: string,
  password: string,
  options: { totpCode?: string; local?: boolean; signal?: AbortSignal; activate?: boolean } = {},
): Promise<Connection | { twoFactorRequired: true } | KidsModeUnlock> {
  const { totpCode, local, signal, activate = true } = options
  const baseUrl = await resolveServer(serverUrl, signal)
  const installation = await ensureDeviceId()
  const loginResponse = await readResponse(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', 'X-Matinee-Device': installation },
    body: JSON.stringify({ username, password, ...(totpCode ? { totp_code: totpCode } : {}), ...(local ? { local: true } : {}) }),
  }).catch(unreachable)
  return deviceConnection(baseUrl, installation, loginResponse, signal, activate)
}

// Redeems the ticket of a provider sign-in that returned over matinee://sso. The verifier proves this app started it
export async function connectWithTicket(
  serverUrl: string,
  ticket: string,
  verifier: string,
  options: { totpCode?: string; signal?: AbortSignal; activate?: boolean } = {},
): Promise<Connection | { twoFactorRequired: true } | KidsModeUnlock> {
  const { totpCode, signal, activate = true } = options
  const baseUrl = await resolveServer(serverUrl, signal)
  const installation = await ensureDeviceId()
  const loginResponse = await readResponse(`${baseUrl}/api/auth/sso/exchange`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', 'X-Matinee-Device': installation },
    body: JSON.stringify({ ticket, verifier, ...(totpCode ? { totp_code: totpCode } : {}) }),
  }).catch(unreachable)
  return deviceConnection(baseUrl, installation, loginResponse, signal, activate)
}

// Trades the short session of a sign-in answer for the device token the app keeps
async function deviceConnection(
  baseUrl: string,
  installation: string,
  loginResponse: HttpResponse,
  signal?: AbortSignal,
  activate = true,
): Promise<Connection | { twoFactorRequired: true } | KidsModeUnlock> {
  const login = await readJson(loginResponse)
  if (!loginResponse.ok) throw apiResponseError(loginResponse.status, login, t)
  if (login?.two_factor_required && !login?.token) return { twoFactorRequired: true }
  if (!login?.token) throw new Error(t('tv.errLoginFailed'))

  const sessionHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${login.token}`,
    'X-Matinee-Device': installation,
  }
  const mint = async (): Promise<{ response: HttpResponse; body: any }> => {
    const response = await readResponse(`${baseUrl}/api/me/devices`, {
      method: 'POST',
      signal,
      headers: sessionHeaders,
      body: JSON.stringify(currentDeviceIdentity()),
    }).catch(unreachable)
    return { response, body: responseBody(response) }
  }
  const finish = (device: any) => {
    if (!device.response.ok || !device.body?.token) throw new Error(device.body?.error || t('tv.errDeviceToken'))
    return saveDeviceConnection(baseUrl, { ...device.body, user: login.user }, signal, activate)
  }

  let first: { response: HttpResponse; body: any }
  try {
    first = await mint()
  } catch (error) {
    endLoginSession(baseUrl, login.token)
    throw error
  }
  if (first.response.status === 403 && first.body?.error === 'kids_mode_active') {
    let open = true
    const close = () => {
      if (!open) return
      open = false
      endLoginSession(baseUrl, login.token)
    }
    return {
      kidsPinRequired: true,
      cancel: close,
      unlock: async (pin: string) => {
        if (!open) throw new Error(t('tv.errLoginFailed'))
        const response = await readResponse(`${baseUrl}/api/me/kids/deactivate`, {
          method: 'POST',
          headers: sessionHeaders,
          body: JSON.stringify({ pin }),
        }).catch(unreachable)
        if (!response.ok) throw apiResponseError(response.status, responseBody(response), t)
        try {
          return await finish(await mint())
        } finally {
          close()
        }
      },
    }
  }
  endLoginSession(baseUrl, login.token)
  return finish(first)
}

// The password session only exists to mint the device token, so it ends at once and sign-in never waits for it
function endLoginSession(baseUrl: string, token: string) {
  void readResponse(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {})
}

export async function saveDeviceConnection(baseUrl: string, device: { token: string; id?: string; user?: { id: string; username: string } }, signal?: AbortSignal, activate = true): Promise<Connection> {
  if (signal?.aborted) throw Object.assign(new Error('AbortError'), { name: 'AbortError' })
  if (!device.token?.startsWith('mtk_') || typeof device.user?.id !== 'string' || typeof device.user.username !== 'string') {
    throw new Error(t('tv.errDeviceToken'))
  }
  const minted: Connection = {
    userId: device.user.id,
    baseUrl,
    deviceToken: device.token,
    deviceRowId: device.id ? String(device.id) : undefined,
    username: device.user.username,
  }
  if (activate) await activateConnection(minted)
  return minted
}

// Makes a saved profile the one every request, cache and stored sign-in belongs to. The token of the one it replaces stays valid
export async function activateConnection(next: Connection): Promise<void> {
  connectionGeneration++
  clearScreenCaches()
  resetAssetToken()
  connection = next
  await persistConnection(next)
}

export interface DevicePairing {
  baseUrl: string
  deviceCode: string
  userCode: string
  expiresAt: number
  intervalMs: number
}

// The TV keeps deviceCode to itself and hands userCode to the phone app that scanned its QR code
export async function startDevicePairing(serverUrl: string, signal?: AbortSignal): Promise<DevicePairing> {
  const baseUrl = await resolveServer(serverUrl, signal)
  const response = await readResponse(`${baseUrl}/api/auth/device/start`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'X-Matinee-Device': await ensureDeviceId() },
    body: JSON.stringify(currentDeviceIdentity()),
  })
  const data = responseBody(response)
  if (!response.ok) throw apiResponseError(response.status, data, t)
  if (typeof data?.device_code !== 'string' || !data.device_code || typeof data.user_code !== 'string' || !data.user_code
    || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw new Error(t('tv.connectFailed'))
  return {
    baseUrl, deviceCode: data.device_code, userCode: data.user_code,
    expiresAt: Date.now() + Math.min(data.expires_in, 600) * 1000,
    intervalMs: Math.max(1, Math.min(30, Number(data.interval) || 1)) * 1000,
  }
}

// activate false only mints the token, for a profile added beside the active one
export async function pollDevicePairing(pairing: DevicePairing, signal?: AbortSignal, activate = true): Promise<Connection | null> {
  const response = await readResponse(`${pairing.baseUrl}/api/auth/device/token`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'X-Matinee-Device': await ensureDeviceId() },
    body: JSON.stringify({ device_code: pairing.deviceCode }),
  })
  const data = responseBody(response)
  if (response.status === 202 && data?.status === 'pending') return null
  if (!response.ok) throw apiResponseError(response.status, data, t)
  return saveDeviceConnection(pairing.baseUrl, data, signal, activate)
}

// Sent on every app start, so the Devices list keeps the app and system version this device runs now
export function reportDeviceIdentity(): Promise<void> {
  return request('/me/device', { method: 'PUT', body: JSON.stringify(currentDeviceIdentity()) })
    .then(() => {}, () => {})
}

export function getLibraries(): Promise<Library[]> {
  return request<Library[]>('/libraries')
}

export async function getGenres(mediaType: string, libraryId?: string): Promise<Genre[]> {
  const library = libraryId ? `&library_id=${encodeURIComponent(libraryId)}` : ''
  const data = await request<Genre[]>(`/genres?type=${encodeURIComponent(mediaType)}${library}`)
  return data || []
}

export async function getLibraryMedia(
  libraryId: string,
  page = 1,
  limit = 60,
  options: { sort?: string; order?: string; genre?: string } = {},
): Promise<{ media: MediaItem[]; total: number }> {
  const sort = options.sort || 'title'
  const order = options.order || 'asc'
  const genre = options.genre ? `&genre=${encodeURIComponent(options.genre)}` : ''
  const data = await request<{ media: MediaItem[]; total: number }>(
    `/media?library_id=${libraryId}&sort=${sort}&order=${order}${genre}&page=${page}&limit=${limit}`,
  )
  return { media: data.media || [], total: data.total || 0 }
}

export async function getMediaLetters(query: Record<string, string>): Promise<ServerLetter[]> {
  const search = Object.entries(query)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')
  const data = await request<{ letters?: ServerLetter[] }>(`/media/letters?${search}`)
  return data.letters || []
}

export interface Playlist {
  id: string
  name: string
  owner: boolean
  track_count: number
  contains: boolean
  synced?: boolean
  cover_url?: string | null
  cover_urls?: string[]
}

// Albums by the viewer's own last play, newest first
export async function getRecentMusic(limit = 12): Promise<MediaItem[]> {
  const data = await request<MediaItem[]>(`/music/recent?limit=${limit}`)
  return data || []
}

const ARTIST_PAGE = 500

// Every album artist of a music library. The server caps a page at 500, so a short page is the last one
export async function getLibraryArtists(libraryId: string): Promise<ArtistHit[]> {
  const all: ArtistHit[] = []
  for (let page = 1; ; page++) {
    const rows = await request<ArtistHit[]>(`/music/artists?library_id=${encodeURIComponent(libraryId)}&page=${page}&limit=${ARTIST_PAGE}`)
    const list = Array.isArray(rows) ? rows : []
    all.push(...list)
    if (list.length < ARTIST_PAGE) return all
  }
}

// Pinned favourite tracks, served by /music/favorites rather than a playlists row
export const FAVORITES_ID = 'favorites'

const FAVORITES_PAGE = 500

// Every favorite track, newest first, read in pages
export async function getFavoriteTracks(): Promise<MusicTrack[]> {
  const all: MusicTrack[] = []
  for (let page = 1; ; page++) {
    const rows = await request<MusicTrack[] | null>(`/music/favorites?page=${page}&limit=${FAVORITES_PAGE}`)
    const list = Array.isArray(rows) ? rows : []
    all.push(...list)
    if (list.length < FAVORITES_PAGE) return all
  }
}

export async function getFavoriteTrackIds(): Promise<string[]> {
  const data = await request<string[]>('/music/favorites/ids')
  return data || []
}

export function addFavoriteTrack(mediaFileId: string): Promise<{ status: string }> {
  return request(`/music/favorites/${mediaFileId}`, { method: 'PUT' })
}

export function removeFavoriteTrack(mediaFileId: string): Promise<{ status: string }> {
  return request(`/music/favorites/${mediaFileId}`, { method: 'DELETE' })
}

export async function getPlaylists(mediaFileId?: string): Promise<Playlist[]> {
  const query = mediaFileId ? `?media_file_id=${encodeURIComponent(mediaFileId)}` : ''
  const data = await request<{ playlists: Playlist[] }>(`/playlists${query}`)
  return data.playlists || []
}

export interface MusicTrack {
  media_file_id: string
  track_title: string
  artist?: string
  track_number?: number
  disc_number?: number
  album_id: string
  album_title: string
  album_artist?: string
  album_year?: number
  library_id?: string
  poster_url?: string
  duration_seconds?: number
  replaygain_track_gain?: number
  replaygain_album_gain?: number
  unavailable?: boolean
}

export interface PlaylistDetail {
  playlist: Playlist
  tracks: MusicTrack[]
  ghosts: { id: string; title: string; artist?: string }[]
}

export async function getPlaylist(playlistId: string): Promise<PlaylistDetail> {
  const data = await request<{
    playlist: Playlist
    tracks?: MusicTrack[]
    ghost_tracks?: { id: string; title?: string; artist?: string }[]
  }>(`/playlists/${playlistId}`)
  return {
    playlist: data.playlist,
    tracks: data.tracks || [],
    ghosts: (data.ghost_tracks || []).map((ghost) => ({
      id: ghost.id,
      title: ghost.title || '',
      artist: ghost.artist,
    })),
  }
}

// Own lists come first with the favourites on top, then the lists others share with the viewer
export interface UserList {
  id: string
  name: string
  is_favorites: boolean
  owner: boolean
  item_count: number
  cover_urls?: string[]
}

export async function getUserLists(): Promise<UserList[]> {
  const data = await request<{ lists?: UserList[] }>('/lists')
  return data.lists || []
}

export async function getUserList(listId: string): Promise<{ list: UserList; items: MediaItem[] }> {
  const data = await request<{ list: UserList; items?: MediaItem[] }>(`/lists/${listId}`)
  return { list: data.list, items: data.items || [] }
}

// One list or playlist as the place a title or a track can be added to
export interface Membership {
  id: string
  name: string
  contains: boolean
}

// Lists shared by other accounts are view-only and no add target
export async function getUserListsFor(mediaId: string): Promise<Membership[]> {
  const data = await request<{ lists?: Array<Membership & { owner: boolean }> }>(`/lists?media_id=${encodeURIComponent(mediaId)}`)
  return (data.lists || []).filter((list) => list.owner).map(({ id, name, contains }) => ({ id, name, contains: Boolean(contains) }))
}

export function addUserListItem(listId: string, mediaId: string): Promise<{ message: string }> {
  return request(`/lists/${listId}/items`, { method: 'POST', body: JSON.stringify({ media_id: mediaId }) })
}

export function removeUserListItem(listId: string, mediaId: string): Promise<{ message: string }> {
  return request(`/lists/${listId}/items/${mediaId}`, { method: 'DELETE' })
}

export async function createUserListWith(name: string, mediaId: string): Promise<Membership> {
  const created = await request<{ id: string; name: string }>('/lists', { method: 'POST', body: JSON.stringify({ name }) })
  await addUserListItem(created.id, mediaId)
  return { id: created.id, name: created.name, contains: true }
}

// The titles take, in the order given, the places they hold among themselves, so titles the account cannot see keep theirs
export function reorderUserList(listId: string, mediaIds: string[]): Promise<{ message: string }> {
  return request(`/lists/${listId}/order`, { method: 'PUT', body: JSON.stringify({ media_ids: mediaIds }) })
}

export function createPlaylist(name: string): Promise<Playlist> {
  return request('/playlists', { method: 'POST', body: JSON.stringify({ name }) })
}

export function addPlaylistTrack(playlistId: string, mediaFileId: string): Promise<{ message: string }> {
  return request(`/playlists/${playlistId}/tracks`, {
    method: 'POST',
    body: JSON.stringify({ media_file_id: mediaFileId }),
  })
}

export function removePlaylistTrack(playlistId: string, mediaFileId: string): Promise<{ message: string }> {
  return request(`/playlists/${playlistId}/tracks/${mediaFileId}`, { method: 'DELETE' })
}

// The server refuses this with 409 for a playlist a plugin keeps in step with a source
export function reorderPlaylist(playlistId: string, entries: PlaylistOrderEntry[]): Promise<{ message: string }> {
  return request(`/playlists/${playlistId}/order`, { method: 'PUT', body: JSON.stringify({ entries }) })
}

export async function getAudiobooks(
  options: {
    libraryId?: string
    bookSeries?: string
    group?: boolean
    genre?: string
    sort?: string
    order?: string
    page?: number
    limit?: number
  } = {},
): Promise<{ media: MediaItem[]; total: number }> {
  const sort = options.sort || 'title'
  const order = options.order || 'asc'
  const library = options.libraryId ? `&library_id=${options.libraryId}` : ''
  const series = options.bookSeries ? `&book_series=${encodeURIComponent(options.bookSeries)}` : ''
  const group = options.group ? '&group=1' : ''
  const genre = options.genre ? `&genre=${encodeURIComponent(options.genre)}` : ''
  const data = await request<{ media: MediaItem[]; total: number }>(
    `/audiobooks?sort=${sort}&order=${order}${library}${series}${group}${genre}&page=${options.page ?? 1}&limit=${options.limit ?? 60}`,
  )
  return { media: data.media || [], total: data.total || 0 }
}

export async function getRelatedMedia(mediaId: string, limit = 12): Promise<MediaItem[]> {
  const data = await request<{ media: MediaItem[] }>(`/media/${mediaId}/related?limit=${limit}`)
  return data.media || []
}

export function getMediaDetail(mediaId: string): Promise<MediaItem> {
  return request<MediaItem>(`/media/${mediaId}`)
}

export interface SideloadedSubtitle {
  index: number
  language: string
  title: string
  forced: boolean
  uri: string
  cueUri: string | null
}

export async function startStream(
  mediaFileId: string,
  options: { quality?: string; audioTrackIndex?: number; subtitleTrackIndex?: number; previousAttemptId?: string; forceHls?: boolean } = {},
): Promise<{
  sessionId?: string
  url: string
  hls: boolean
  subtitles: SideloadedSubtitle[]
  sourceHeight: number | null
  attemptId?: string
  chapters: Chapter[]
  subtitleOffsetMs: number
  damagedAtSeconds: number | null
}> {
  const data = await request<{
    session_id?: string
    url: string
    format?: string
    source_height?: number
    attempt_id?: string
    subtitles?: { index?: number; language?: string; title?: string; forced?: boolean; url: string; vtt_url?: string }[]
    chapters?: unknown
    subtitle_offset_ms?: unknown
    damaged_at_seconds?: unknown
  }>('/stream/sessions', {
    method: 'POST',
    timeoutMs: 60_000,
    body: JSON.stringify({
      media_file_id: mediaFileId,
      ...getClientCapabilities(),
      quality: options.quality,
      audio_track_index: options.audioTrackIndex,
      // ExoPlayer plays any audio track of a file it opens. AVPlayer only switches between tracks the file declares as alternatives
      switches_audio: Platform.OS === 'android' || undefined,
      subtitle_track_index: options.subtitleTrackIndex,
      previous_attempt_id: options.previousAttemptId,
      force_hls: options.forceHls || undefined,
    }),
  })
  const hls = Boolean(data.session_id) && data.format !== 'audio' && data.format !== 'mp4'
  const subtitles = (data.subtitles || []).map((sub, position) => ({
    index: sub.index ?? position,
    language: sub.language || 'und',
    title: sub.title || languageName(sub.language) || t('common.subtitles'),
    forced: Boolean(sub.forced),
    uri: `${connection!.baseUrl}${sub.url}`,
    cueUri: sub.vtt_url ? `${connection!.baseUrl}${sub.vtt_url}` : null,
  }))
  return {
    sessionId: data.session_id,
    url: `${connection!.baseUrl}${data.url}`,
    hls,
    subtitles,
    sourceHeight: data.source_height && data.source_height > 0 ? data.source_height : null,
    attemptId: data.attempt_id || undefined,
    chapters: parseChapters(data.chapters),
    subtitleOffsetMs: subtitleOffsetOf(data.subtitle_offset_ms),
    damagedAtSeconds: typeof data.damaged_at_seconds === 'number' ? data.damaged_at_seconds : null,
  }
}

// Answers the stored value after the server's clamping. Zero deletes it
export async function saveSubtitleOffset(mediaFileId: string, offsetMs: number): Promise<number> {
  const data = await request<{ offset_ms?: unknown }>(`/playback/subtitle-offset/${encodeURIComponent(mediaFileId)}`, {
    method: 'PUT',
    body: JSON.stringify({ offset_ms: Math.round(offsetMs) }),
  })
  return subtitleOffsetOf(data?.offset_ms)
}

export interface MediaFileAudioTrack {
  track_index?: number | null
  language?: string | null
  channels?: string | null
  title?: string | null
  default_track?: boolean
}

export interface MediaFileSubtitleTrack {
  track_index?: number | null
  language?: string | null
  title?: string | null
  forced_track?: boolean
  playable: boolean
  burn_in?: boolean
}

export interface MediaFileTracks {
  audioTracks: MediaFileAudioTrack[]
  subtitleTracks: MediaFileSubtitleTrack[]
  defaults: { audioLanguage: string; subtitleLanguage: string; subtitleForced: boolean }
  seriesMediaId: string
  chapters: Chapter[]
  subtitleOffsetMs: number
}

export async function getMediaFileTracks(mediaFileId: string): Promise<MediaFileTracks> {
  const data = await request<unknown>(`/media-files/${mediaFileId}/tracks`, { timeoutMs: 30_000 })
  return parseMediaFileTracks(data)
}

export function setLibraryLanguagePrefs(
  libraryId: string,
  patch: { audio_language?: string; subtitle_language?: string },
): Promise<{ message: string }> {
  return request(`/me/library-languages/${libraryId}`, { method: 'PUT', body: JSON.stringify(patch) })
}

export async function getLibraryLanguagePrefs(): Promise<
  Record<string, { audio_language?: string | null; subtitle_language?: string | null }>
> {
  const data = await request<{
    overrides?: { library_id: string; audio_language?: string | null; subtitle_language?: string | null }[]
  }>('/me/library-languages')
  const byLibrary: Record<string, { audio_language?: string | null; subtitle_language?: string | null }> = {}
  for (const override of data.overrides || []) byLibrary[override.library_id] = override
  return byLibrary
}

export function setSeriesTrackPrefs(
  seriesMediaId: string,
  patch: { audio_language?: string; subtitle_language?: string; subtitle_forced?: boolean },
): Promise<{ message: string }> {
  return request(`/playback/series/${seriesMediaId}/tracks`, { method: 'PUT', body: JSON.stringify(patch) })
}

export function stopStream(sessionId?: string): void {
  if (!sessionId) return
  request(`/stream/sessions/${sessionId}`, { method: 'DELETE' }).catch(() => {})
}

export interface CastEntry {
  person_id: string
  name: string
  character?: string
  profile_url?: string
}

export async function getMediaCast(mediaId: string): Promise<CastEntry[]> {
  const data = await request<{ cast: CastEntry[] }>(`/media/${mediaId}/cast`)
  return data.cast || []
}

export interface Person {
  id: string
  name: string
  profile_url?: string
  biography?: string
  birthday?: string
  deathday?: string
  place_of_birth?: string
}

export async function getPerson(personId: string): Promise<{ person: Person; media: MediaItem[] }> {
  const data = await request<{ person: Person; media?: MediaItem[] }>(`/people/${personId}`)
  return { person: data.person, media: data.media || [] }
}

export interface MusicArtist {
  name: string
  biography?: string
  country?: string
  formed_year?: number
  born_year?: number
  died_year?: number
  genre?: string
  thumb_url?: string
}

export async function getMusicArtist(name: string): Promise<MusicArtist | null> {
  const data = await request<{ artist?: MusicArtist }>(`/music/artist?name=${encodeURIComponent(name)}`)
  return data.artist ?? null
}

// The server matches the artist name without regard to case
export async function getArtistAlbums(name: string): Promise<MediaItem[]> {
  const data = await request<{ media: MediaItem[] }>(
    `/music?album_artist=${encodeURIComponent(name)}&sort=release_date&order=desc&limit=500`,
  )
  return data.media || []
}

export interface ArtistHit {
  name: string
  album_count?: number
  poster_url?: string
}

export async function getPrevEpisode(mediaFileId: string): Promise<NextEpisode | null> {
  const data = await request<{ prev: NextEpisode | null }>(`/playback/prev/${mediaFileId}`)
  return data?.prev ?? null
}

// Named like an entry of Continue watching, so it plays the same way
export interface EpisodeHit extends ContinueItem {
  id: string
  still_url?: string
}

export interface SearchResults {
  media: MediaItem[]
  episodes: EpisodeHit[]
  artists: ArtistHit[]
  tracks: MusicTrack[]
  people: CastEntry[]
  hasMore?: Partial<Record<'media' | 'episodes' | 'artists' | 'tracks' | 'people', boolean>>
}

// Only titles take a limit, the server answers at most this many of the others
export const SEARCH_LIMITS = { titles: 60, episodes: 20, actors: 12, artists: 10, tracks: 20 }

export async function searchLibrary(query: string, signal?: AbortSignal): Promise<SearchResults> {
  const data = await request<{
    media?: MediaItem[]
    episodes?: EpisodeHit[]
    artists?: ArtistHit[]
    tracks?: MusicTrack[]
    people?: Array<{ id: string; name: string; profile_url?: string }>
    has_more?: SearchResults['hasMore']
  }>(`/search?q=${encodeURIComponent(query)}&limit=${SEARCH_LIMITS.titles}`, { signal })
  return {
    media: data.media || [],
    episodes: data.episodes || [],
    artists: data.artists || [],
    tracks: data.tracks || [],
    people: (data.people || []).map((person) => ({
      person_id: person.id,
      name: person.name,
      profile_url: person.profile_url,
    })),
    hasMore: data.has_more,
  }
}

export interface PlaybackVerdict {
  reason?: string
  status?: string
}

export function getResume(mediaFileId: string): Promise<PlaybackState> {
  return request(`/playback/state/${mediaFileId}`)
}

export interface MediaFilePlaybackState extends PlaybackState {
  progress_percent: number
  last_played_at?: string
}

export async function getMediaPlaybackState(mediaId: string): Promise<MediaFilePlaybackState[]> {
  const data = await request<MediaFilePlaybackState[]>(`/playback/media/${mediaId}`)
  return data || []
}

export interface PlaybackSummary {
  media_id: string
  watched: boolean
  in_progress: boolean
  progress_percent: number
}

export async function getPlaybackSummary(mediaIds: string[]): Promise<PlaybackSummary[]> {
  const ids = mediaIds.filter((id) => id && !id.includes(':'))
  if (ids.length === 0) return []
  const data = await request<PlaybackSummary[]>('/playback/summary', {
    method: 'POST',
    body: JSON.stringify({ media_ids: ids }),
  })
  return data || []
}

export function setWatched(
  mediaId: string,
  watched: boolean,
  opts: { seasonNumber?: number; episodeId?: string; mediaFileId?: string } = {},
): Promise<{ status: string; files: number }> {
  return request('/playback/watched', {
    method: 'POST',
    body: JSON.stringify({
      media_id: mediaId,
      watched,
      ...(opts.seasonNumber != null ? { season_number: opts.seasonNumber } : {}),
      ...(opts.episodeId ? { episode_id: opts.episodeId } : {}),
      ...(opts.mediaFileId ? { media_file_id: opts.mediaFileId } : {}),
    }),
  })
}

// Image URLs carry the scoped asset token and never the device token, so covers stay placeholders until one arrives
const ASSET_TOKEN_RENEW_MS = 60 * 60 * 1000
const ASSET_TOKEN_RETRY_MS = 15000
let assetToken: { token: string; expiresAt: number } | null = null
let assetTokenRequest: Promise<void> | null = null
let assetTokenRetryAt = 0
let assetTokenEpoch = 0
const assetTokenListeners = new Set<() => void>()

function resetAssetToken(): void {
  assetToken = null
  assetTokenRetryAt = 0
  assetTokenEpoch++
}

// Counts issued tokens, so a screen can re-render the covers it drew as placeholders
export function currentAssetTokenEpoch(): number {
  return assetTokenEpoch
}

export function onAssetTokenChange(listener: () => void): () => void {
  assetTokenListeners.add(listener)
  return () => {
    assetTokenListeners.delete(listener)
  }
}

export function ensureAssetToken(): Promise<void> {
  const active = connection
  if (assetTokenRequest || !active || Date.now() < assetTokenRetryAt) return assetTokenRequest ?? Promise.resolve()
  assetTokenRequest = request<{ token: string; expires_at: string }>('/me/asset-token', {}, active)
    .then((data) => {
      if (connection !== active || typeof data?.token !== 'string') return
      assetToken = { token: data.token, expiresAt: Date.parse(data.expires_at) || Date.now() + 11 * 60 * 60 * 1000 }
      assetTokenEpoch++
      for (const listener of assetTokenListeners) listener()
    })
    .catch(() => {
      assetTokenRetryAt = Date.now() + ASSET_TOKEN_RETRY_MS
    })
    .finally(() => {
      assetTokenRequest = null
    })
  return assetTokenRequest
}

function imageToken(): string | null {
  if (!connection) return null
  if (assetToken && assetToken.expiresAt > Date.now()) {
    if (assetToken.expiresAt - Date.now() < ASSET_TOKEN_RENEW_MS) void ensureAssetToken()
    return assetToken.token
  }
  void ensureAssetToken()
  return null
}

// TV screens name their width at 1080p, which draws two pixels per design dp. Phones name it in points, which the pixel ratio covers
function pixelsPerDesignDp(): number {
  return Platform.isTV ? PixelRatio.get() * dp(1) : PixelRatio.get() * 2
}

export function assetUrl(path?: string, width?: number, version?: string): string | undefined {
  if (!path || !connection) return undefined
  let url: string
  if (path.startsWith('http')) {
    url = path
  } else {
    const token = imageToken()
    if (!token) return undefined
    url = `${connection.baseUrl}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
    if (width) url += `&w=${artworkWidth(width, pixelsPerDesignDp())}`
  }
  if (version) url += `${url.includes('?') ? '&' : '?'}v=${encodeURIComponent(String(Date.parse(version) || version))}`
  return url
}

export interface ContinueItem {
  media_file_id: string
  media_id: string
  current_time_seconds: number
  duration_seconds?: number
  progress_percent?: number
  watched?: boolean
  title: string
  poster_url?: string
  backdrop_url?: string
  media_type: string
  square_poster?: boolean
  season_number?: number
  episode_number?: number
  episode_title?: string
}

export interface TVSeason {
  id: string
  season_number: number
  title?: string | null
  poster_url?: string | null
  episode_count: number
}

export interface TVEpisode {
  id: string
  season_id: string
  episode_number: number
  title?: string | null
  overview?: string | null
  still_url?: string | null
  duration_minutes?: number | null
  media_file_id?: string | null
  missing_since?: string | null
}

export interface NextEpisode {
  media_file_id: string
  episode_id: string
  series_media_id: string
  season_number: number
  episode_number: number
  title?: string | null
}

export async function getContinueItems(): Promise<ContinueItem[]> {
  const data = await request<ContinueItem[]>('/playback/recent?limit=20')
  return (data || []).filter((item) => !item.watched)
}

export function getSeasons(seriesMediaId: string): Promise<TVSeason[]> {
  return request<TVSeason[]>(`/tv/${seriesMediaId}/seasons`)
}

export function getEpisodes(seriesMediaId: string, seasonNumber: number): Promise<TVEpisode[]> {
  return request<TVEpisode[]>(`/tv/${seriesMediaId}/seasons/${seasonNumber}/episodes`)
}

export function getSeriesResume(seriesMediaId: string): Promise<SeriesResume> {
  return request<SeriesResume>(`/playback/series/${seriesMediaId}/resume`)
}

// Null when the given file is the last episode of the series
export async function getNextEpisode(mediaFileId: string): Promise<NextEpisode | null> {
  const data = await request<{ next: NextEpisode | null }>(`/playback/next/${mediaFileId}`)
  return data?.next ?? null
}

export async function getPlaybackMarkers(mediaFileId: string): Promise<PlaybackMarkers> {
  return request<PlaybackMarkers>(`/playback/markers/${mediaFileId}`)
}

export interface UserPreferences extends SubtitleAppearance {
  autoplay_next: boolean
  autoplay_countdown_seconds: number
  auto_skip_intro: boolean
}

export async function getUserPreferences(): Promise<UserPreferences> {
  const data = await request<Record<string, unknown>>('/me/preferences')
  return {
    autoplay_next: data?.autoplay_next !== false,
    autoplay_countdown_seconds: Number(data?.autoplay_countdown_seconds) || 10,
    auto_skip_intro: Boolean(data?.auto_skip_intro),
    ...parseSubtitleAppearance(data),
  }
}

// The row is built on the server, so the title leaves it on every device. Its progress stays, and the next real play brings it back
export async function removeFromContinueWatching(mediaId: string): Promise<void> {
  await request(`/playback/recent/${encodeURIComponent(mediaId)}`, { method: 'DELETE' })
}

// Trailers and extras of a film or series, and the TMDB trailer link that may only open outside the app
export async function getTitleExtras(mediaId: string): Promise<TitleExtras> {
  return parseTitleExtras(await request<unknown>(`/media/${encodeURIComponent(mediaId)}/extras`))
}

// The server merges the changed fields into the stored set. Each write waits for the one before, so the last press wins
export const setUserPreferences = createSerialWriter(async (patch: Partial<UserPreferences>) => {
  await request('/me/preferences', { method: 'PUT', body: JSON.stringify(patch) })
})

export interface LanguageCount {
  language: string
  count: number
}

export async function getMediaLanguages(): Promise<{ audio: LanguageCount[]; subtitle: LanguageCount[] }> {
  const data = await request<{ audio?: LanguageCount[]; subtitle?: LanguageCount[] }>('/media/languages')
  return { audio: data.audio || [], subtitle: data.subtitle || [] }
}

export interface Account {
  id?: string
  ui_language?: string
  ui_theme?: string
  username?: string
  display_name?: string
  avatar_url?: string | null
  profile_pin_set?: boolean
  kids_profile_enabled?: boolean
  kids_mode_active?: boolean
  kids_max_age?: number
  kids_library_ids?: string[]
  preferred_audio_language?: string | null
  preferred_subtitle_language?: string | null
  subtitles_when_foreign_audio?: boolean
}

// Connections taken over without a reachable server have no username yet, and the first account answer fills it in
export async function getAccount(timeoutMs?: number): Promise<Account> {
  const active = connection
  const account = await request<Account>('/me/account', { timeoutMs })
  if (active && active === connection && !active.username && account.username) {
    active.username = account.username
    void persistConnection(active).catch(() => {})
  }
  return account
}

interface ServerStatus {
  default_language?: string
  timezone?: string
  hour_format?: string
}

export function getServerStatus(timeoutMs?: number): Promise<ServerStatus> {
  return request<ServerStatus>('/auth/status', { timeoutMs })
}

const kidsModeListeners = new Set<(active: boolean) => void>()

// Fires after the server accepted a switch, so the phone's offline filter follows kids mode without another account request
export function onKidsModeChange(listener: (active: boolean) => void): () => void {
  kidsModeListeners.add(listener)
  return () => {
    kidsModeListeners.delete(listener)
  }
}

export async function activateKidsMode(): Promise<{ kids_mode_active: boolean }> {
  const result = await request<{ kids_mode_active: boolean }>('/me/kids/activate', { method: 'POST' })
  for (const listener of kidsModeListeners) listener(true)
  return result
}

export async function deactivateKidsMode(pin: string): Promise<{ kids_mode_active: boolean }> {
  const result = await request<{ kids_mode_active: boolean }>('/me/kids/deactivate', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  })
  for (const listener of kidsModeListeners) listener(false)
  return result
}

export async function updateAccountFields(patch: Record<string, unknown>): Promise<Account> {
  const account = await request<Record<string, unknown>>('/me/account')
  return request<Account>('/me/account', {
    method: 'PUT',
    body: JSON.stringify({ ...account, ...patch }),
  })
}

export async function getTrickplayManifest(mediaFileId: string, streamToken: string, signal?: AbortSignal): Promise<Partial<TrickplayManifest>> {
  if (!connection) throw new Error(t('tv.errNotConnected'))
  const response = await readResponse(
    `${connection.baseUrl}/api/trickplay/${mediaFileId}/manifest?token=${encodeURIComponent(streamToken)}`,
    { signal },
  )
  if (!response.ok) throw apiResponseError(response.status, responseBody(response), t)
  return JSON.parse(response.body)
}
