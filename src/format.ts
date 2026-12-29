// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Duration and release year formatting for the TV app

interface FormatDurationOptions {
  fallback?: string
}

export function formatDuration(seconds: number | null | undefined, options: FormatDurationOptions = {}): string {
  const { fallback = '0:00' } = options
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return fallback
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${m}:${String(s).padStart(2, '0')}`
}

// Reads the year from the ISO string, since a Date parse shifts UTC-midnight release dates into the previous year west of UTC
export function releaseYear(date: string | null | undefined): string {
  return date ? String(date).slice(0, 4) : ''
}
