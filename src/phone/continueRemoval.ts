// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Titles the viewer took out of a continue row, hidden from every Home load that may still have read them before the server agreed

// settledAt is the highest load ticket issued when the server confirmed, and null while the call runs
export interface Removal {
  mediaId: string
  settledAt: number | null
}

// Loads that started after the confirmation are the server's word, so they may show the title again once it was played elsewhere
export function hiddenBy(removals: readonly Removal[], ticket: number): Set<string> {
  return new Set(removals.filter((removal) => removal.settledAt == null || ticket <= removal.settledAt).map((removal) => removal.mediaId))
}

export function afterLoad(removals: readonly Removal[], ticket: number): Removal[] {
  return removals.filter((removal) => removal.settledAt == null || ticket <= removal.settledAt)
}

export function withoutHidden<T extends { media_id: string }>(items: readonly T[], hidden: ReadonlySet<string>): T[] {
  return items.filter((item) => !hidden.has(item.media_id))
}
