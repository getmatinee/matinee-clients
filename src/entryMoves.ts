// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The moves a remote offers for one entry of a manually ordered list

export interface EntryMove {
  label: 'common.moveUp' | 'common.moveDown' | 'common.moveToTop'
  to: number
}

// The top is offered only where it is more than one step away, since one step up already leads there from the second place
export function entryMoves(index: number, count: number): EntryMove[] {
  const moves: EntryMove[] = []
  if (index > 0) moves.push({ label: 'common.moveUp', to: index - 1 })
  if (index >= 0 && index < count - 1) moves.push({ label: 'common.moveDown', to: index + 1 })
  if (index > 1) moves.push({ label: 'common.moveToTop', to: 0 })
  return moves
}
