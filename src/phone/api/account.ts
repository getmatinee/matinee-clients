// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Account endpoints of the phone settings, from the profile and its security to the kids profile

import { request } from '../../api'

export interface AccountDetails {
  id: string
  username: string
  display_name?: string
  avatar_url?: string | null
  email: string
  is_admin: boolean
  first_name: string | null
  last_name: string | null
  ui_language: string
  ui_theme: string
  preferred_audio_language: string | null
  preferred_subtitle_language: string | null
  subtitles_when_foreign_audio: boolean
  two_factor_enabled: boolean
  profile_pin_set?: boolean
  kids_profile_enabled: boolean
  kids_mode_active: boolean
  kids_max_age?: number
  kids_library_ids?: string[]
  auth_provider: string
}

export interface KidsSettings {
  kids_profile_enabled: boolean
  kids_mode_active: boolean
  max_age: number
  pin_set: boolean
  library_ids: string[]
}

export interface TotpSetup {
  secret: string
  qr_code: string
  otpauth_url: string
}

export interface DeviceEntry {
  id: string
  name: string
  label?: string
  detail?: string
  form_factor?: string
  created_at: string
  last_used_at: string | null
  last_seen_at: string | null
  ip?: string | null
}

export interface SignInEvent {
  succeeded: boolean
  method: string
  ip: string
  user_agent: string
  device: string
  created_at: string
}

// The server answers a wrong password or code with a bare 401, the same answer a revoked token gets
function checked<T>(path: string, options: RequestInit): Promise<T> {
  return request<T>(path, { ...options, credentialCheck: true })
}

export function loadAccount(): Promise<AccountDetails> {
  return request<AccountDetails>('/me/account')
}

// The update replaces every field, so each change goes out on top of the last saved account
export function saveAccount(saved: AccountDetails, patch: Partial<AccountDetails>): Promise<AccountDetails> {
  return request<AccountDetails>('/me/account', { method: 'PUT', body: JSON.stringify({ ...saved, ...patch }) })
}

// React Native reads the picture from uri when the form is sent, which the web type of a form part does not describe
export function uploadAvatar(uri: string, mimeType: string): Promise<{ avatar_url: string | null }> {
  const form = new FormData()
  form.append('image', { uri, name: 'picture', type: mimeType } as unknown as Blob)
  return request<{ avatar_url: string | null }>('/me/avatar', { method: 'POST', body: form, timeoutMs: 60000 })
}

export function removeAvatar(): Promise<{ avatar_url: string | null }> {
  return request<{ avatar_url: string | null }>('/me/avatar', { method: 'DELETE' })
}

export function changePassword(currentPassword: string, newPassword: string): Promise<unknown> {
  return checked('/me/password', { method: 'PUT', body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }) })
}

export function deleteAccount(password: string): Promise<unknown> {
  return checked('/me/account', { method: 'DELETE', body: JSON.stringify({ password }) })
}

export function setProfilePin(pin: string, password: string, totpCode: string | null): Promise<{ profile_pin_set: boolean }> {
  return checked('/me/profile-pin', { method: 'PUT', body: JSON.stringify({ pin, password, ...(totpCode ? { totp_code: totpCode } : {}) }) })
}

export function removeProfilePin(password: string, totpCode: string | null): Promise<{ profile_pin_set: boolean }> {
  return checked('/me/profile-pin', { method: 'DELETE', body: JSON.stringify({ password, ...(totpCode ? { totp_code: totpCode } : {}) }) })
}

export function setupTotp(): Promise<TotpSetup> {
  return request<TotpSetup>('/me/totp/setup', { method: 'POST' })
}

export function verifyTotp(code: string): Promise<unknown> {
  return checked('/me/totp/verify', { method: 'POST', body: JSON.stringify({ code }) })
}

export function disableTotp(password: string): Promise<unknown> {
  return checked('/me/totp/disable', { method: 'POST', body: JSON.stringify({ password }) })
}

export async function listDevices(): Promise<DeviceEntry[]> {
  const data = await request<{ devices?: DeviceEntry[] }>('/me/devices')
  return data.devices || []
}

export function revokeDevice(id: string): Promise<unknown> {
  return request(`/me/devices/${id}`, { method: 'DELETE' })
}

export async function listSignIns(): Promise<SignInEvent[]> {
  const data = await request<{ events?: SignInEvent[] }>('/me/sign-ins')
  return Array.isArray(data?.events) ? data.events : []
}

export function loadKids(): Promise<KidsSettings> {
  return request<KidsSettings>('/me/kids')
}

// The PUT rewrites the whole profile. A null pin clears the stored one, an absent pin keeps it
export function saveKids(payload: { kids_profile_enabled: boolean; max_age: number; library_ids: string[]; pin?: string | null }): Promise<KidsSettings> {
  return request<KidsSettings>('/me/kids', { method: 'PUT', body: JSON.stringify(payload) })
}
