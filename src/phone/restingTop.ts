// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Where the state of a tab page starts, so that its drawing stands in the middle of the screen on every tab

// above is the height between the page header and the drawing, which never moves up into it
export function restingTop(windowHeight: number, insetTop: number, headerHeight: number, artSize: number, above: number): number {
  return Math.max(0, Math.round(windowHeight / 2 - artSize / 2) - insetTop - headerHeight - above)
}
