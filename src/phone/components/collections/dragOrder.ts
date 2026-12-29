// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Where a dragged row lands and which rows make room for it, for lists whose rows are all equally high

// Half a row past the neighbour takes its place
export function dropIndex(from: number, offset: number, rowHeight: number, count: number): number {
  return Math.min(count - 1, Math.max(0, from + Math.round(offset / rowHeight)))
}

// In rows, so 1 moves the row at index one place down while another is dragged from from to to
export function rowShift(index: number, from: number, to: number): -1 | 0 | 1 {
  if (index > from && index <= to) return -1
  if (index < from && index >= to) return 1
  return 0
}

// Points to scroll per frame, faster the closer the finger is to the edge of the list and 0 away from both
export function edgeScroll(y: number, top: number, bottom: number, edge: number, fastest: number): number {
  const above = top + edge - y
  const below = y - (bottom - edge)
  if (above > 0) return -fastest * Math.min(1, above / edge)
  if (below > 0) return fastest * Math.min(1, below / edge)
  return 0
}
