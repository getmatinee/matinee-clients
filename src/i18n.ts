// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Locale switching and server-driven date/time formatting for the five UI languages

import AsyncStorage from '@react-native-async-storage/async-storage'
import { catalogs } from './i18n.catalogs'
import { localeTag, normalizeLocale, SOURCE_LOCALE, SUPPORTED_LOCALES, type Locale } from './locales'

const LOCALE_KEY = 'matinee.uiLanguage'

let currentLocale: Locale = SOURCE_LOCALE
let storedLocale: Locale | null = null
const listeners = new Set<() => void>()

export function setLocale(locale: string): void {
  const normalized = normalizeLocale(locale)
  if (normalized !== storedLocale) {
    storedLocale = normalized
    AsyncStorage.setItem(LOCALE_KEY, normalized).catch(() => {})
  }
  if (normalized === currentLocale) return
  currentLocale = normalized
  listeners.forEach((listener) => listener())
}

// Bernese German is a dialect, which a device set to German for Switzerland does not ask for
const CHOSEN_ONLY: readonly Locale[] = ['de_CH']

// The catalog a device language starts in. One that only a choice selects gives way to the first catalog of its language
export function localeOfDevice(tag: string): Locale {
  const found = normalizeLocale(tag)
  return CHOSEN_ONLY.includes(found) ? normalizeLocale(found.split('_')[0]) : found
}

function deviceLocale(): Locale | null {
  try {
    return localeOfDevice(new Intl.DateTimeFormat().resolvedOptions().locale)
  } catch {
    return null
  }
}

export async function loadStoredLocale(): Promise<Locale | null> {
  try {
    const raw = await AsyncStorage.getItem(LOCALE_KEY)
    if (raw && (SUPPORTED_LOCALES as readonly string[]).includes(raw)) {
      storedLocale = raw as Locale
      setLocale(raw)
      return storedLocale
    }
  } catch {}
  const device = deviceLocale()
  if (device && device !== currentLocale) {
    currentLocale = device
    listeners.forEach((listener) => listener())
  }
  return null
}

export function getLocale(): Locale {
  return currentLocale
}

// BCP 47 form of the active language, for Intl and for matching a track language
export function getLanguageTag(): string {
  return localeTag(currentLocale)
}

type HourFormat = '12' | '24'

let currentTimezone = ''
let currentHourFormat: HourFormat = '24'

export function setServerDateTime(timezone: string, hourFormat: string): void {
  const tz = timezone || ''
  const hf: HourFormat = hourFormat === '12' ? '12' : '24'
  if (tz === currentTimezone && hf === currentHourFormat) return
  currentTimezone = tz
  currentHourFormat = hf
  listeners.forEach((listener) => listener())
}

export function timeFormatOptions(): Intl.DateTimeFormatOptions {
  const opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }
  if (currentTimezone) opts.timeZone = currentTimezone
  opts.hour12 = currentHourFormat === '12'
  return opts
}

export function formatEndsAt(remainingSeconds: number): string {
  const end = new Date(Date.now() + remainingSeconds * 1000)
  return end.toLocaleTimeString(getLanguageTag(), timeFormatOptions())
}

export function onLocaleChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function t(key: string, vars?: Record<string, string | number>): string {
  let text = catalogs[currentLocale][key] ?? catalogs[SOURCE_LOCALE][key] ?? key
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replace(`{${name}}`, String(value))
    }
  }
  return text
}
