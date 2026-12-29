// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Input rules and labels of the account settings, the same checks the web settings make before it calls the server

import { apiErrorStatus } from '../../../apiError'
import type { AudioQuality } from '../../../audio'
import { getLanguageTag, t, timeFormatOptions } from '../../../i18n'
import { languageName } from '../../../trackLanguage'
import type { ThemeName } from '../../theme'

// The kids exit PIN and the profile PIN share one format on the server
export const PIN_MIN = 4
export const PIN_MAX = 6
export const KIDS_AGE_MAX = 18

export function pinDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, PIN_MAX)
}

// Six digits can only be the whole PIN, while four or five may still grow, so only the sixth sends on its own
export function pinComplete(digits: string): boolean {
  return digits.length === PIN_MAX
}

// Key of what a refused profile PIN change tells the user. The server words a wrong password in English only, and a wrong code carries no text at all
export function profilePinFailureKey(error: unknown, fallbackKey: string): string {
  const code = (error as { code?: unknown } | null)?.code
  if (code === 'errors.invalidAuthCode') return 'errors.invalidAuthCode'
  if (code === 'errors.directoryAccount') return 'errors.directoryAccount'
  if (code === 'errors.directoryUnavailable') return 'errors.directoryUnavailable'
  const status = apiErrorStatus(error)
  if (status === 429) return 'errors.tooManyAttempts'
  if (status === 401) return 'phone.accountWrongPassword'
  if (status === 400) return 'profilePin.newPinHint'
  return fallbackKey
}

export function clampAge(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(KIDS_AGE_MAX, Math.max(0, Math.round(value)))
}

// Returns the translation key of what blocks saving the kids profile, or null. An empty PIN keeps a stored one
export function kidsPinProblem(pin: string, confirmation: string, pinStored: boolean): string | null {
  if (pin) {
    if (!/^[0-9]{4,6}$/.test(pin)) return 'kids.pinInvalid'
    if (pin !== confirmation) return 'kids.pinMismatch'
    return null
  }
  return pinStored ? null : 'kids.pinRequired'
}

export function passwordChangeReady(current: string, next: string, confirmation: string): boolean {
  return current !== '' && next !== '' && confirmation !== ''
}

// Settings, the TV sign-in and sign out stay hidden from a child, and from anyone until the account answered. Offline no answer comes, so they show
export function showsAdultRows(kidsActive: boolean, accountSettled: boolean, online: boolean): boolean {
  return !kidsActive && (accountSettled || !online)
}

// Ids of libraries that were deleted since the profile was saved do not count
export function selectedLibraryCount(libraryIds: string[], libraries: Array<{ id: string }>): number {
  return libraries.filter((library) => libraryIds.includes(library.id)).length
}

export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id]
}

export const THEME_OPTIONS: Array<{ value: ThemeName; labelKey: string }> = [
  { value: 'dark', labelKey: 'userSettings.themeCoffee' },
  { value: 'light', labelKey: 'userSettings.themeCoffeeLight' },
  { value: 'classic', labelKey: 'userSettings.themeClassic' },
]

const MUSIC_QUALITY_LABELS: Record<AudioQuality, string> = {
  original: 'quality.original',
  high: 'quality.high',
  medium: 'quality.medium',
  low: 'quality.low',
}

export function musicQualityOptions(translate: typeof t): Array<{ value: string; label: string }> {
  return Object.entries(MUSIC_QUALITY_LABELS).map(([value, label]) => ({ value, label: translate(label) }))
}

export function preferredAudioLabel(language: string | null): string {
  if (!language) return t('lang.auto')
  return language === 'original' ? t('common.originalLanguage') : languageName(language) || language
}

// The host and port of a base URL, without the scheme the user rarely typed
export function serverLabel(baseUrl: string | undefined): string {
  return (baseUrl ?? '').replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '')
}

// The year is left out while it is the current one, since the lists it stands in are about the last weeks
export function formatShortDateTime(value: string, now = new Date()): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric'
  return date.toLocaleString(getLanguageTag(), { day: 'numeric', month: 'short', year, ...timeFormatOptions() })
}

// Refusals the server worded are shown as they came, anything else gets the caller's fallback
export function failureText(error: unknown, fallback: string): string {
  const refused = (error as { refused?: unknown } | null)?.refused === true
  const message = error instanceof Error ? error.message : ''
  return refused && message ? message : fallback
}
