// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Size rule of the grey Matinee mark that stands in for a missing cover in the phone and the TV app

const MARK_SHARE = 0.42
const LABEL_FROM = 120

// Width over height of assets/cover-mark.png
const MARK_ASPECT = 326 / 384

export const COVER_MARK_OPACITY = 0.34

// Unit is one design size in layout units, so the TV passes its scale factor and the phone leaves it at 1
export function coverMark(width: number, height: number, unit = 1): { width: number; height: number; label: boolean } {
  const markWidth = Math.round(Math.min(width, height) * MARK_SHARE)
  return { width: markWidth, height: Math.round(markWidth / MARK_ASPECT), label: width >= LABEL_FROM * unit }
}
