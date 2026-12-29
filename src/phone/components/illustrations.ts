// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Line drawings of the empty, idle and error states, each a handful of strokes on a 96 point grid

// rect is x, y, width, height, radius and circle is x, y, radius. fill line uses the line colour without a stroke
export interface Shape {
  d?: string
  rect?: number[]
  circle?: number[]
  fill?: 'line'
}

export const GRID = 96

export const drawings = {
  emptyDownloads: [
    { d: 'M27 50 L33 86 H63 L69 50' },
    { d: 'M23 50 H73' },
    { d: 'M41 50 L43 86 M55 50 L53 86' },
    { d: 'M27 50 C21 41 30 33 38 38 C40 28 56 28 58 38 C66 33 75 41 69 50' },
    { d: 'M48 6 V23 M41 16 L48 23 L55 16' },
  ],
  searchIdle: [
    { circle: [43, 43, 19] },
    { d: 'M57 57 L75 75' },
    { d: 'M38 35 L52 43 L38 51 Z' },
  ],
  noResults: [
    { circle: [43, 43, 19] },
    { d: 'M57 57 L75 75' },
    { d: 'M37 37 L49 49 M49 37 L37 49' },
  ],
  offline: [
    { d: 'M24 42 A34 34 0 0 1 72 42' },
    { d: 'M32.4 50.4 A22 22 0 0 1 63.6 50.4' },
    { d: 'M40.9 58.9 A10 10 0 0 1 55.1 58.9' },
    { circle: [48, 68, 2.2], fill: 'line' },
    { d: 'M25 22 L71 80' },
  ],
  playlistsEmpty: [
    { d: 'M15 31 H55 M15 47 H49 M15 63 H39' },
    { d: 'M63 65 V32 L81 27 V59' },
    { circle: [56, 65, 7] },
    { circle: [74, 59, 7] },
  ],
  watchlistEmpty: [
    { d: 'M18 34 H78 V44 A6 6 0 0 0 78 56 V66 H18 V56 A6 6 0 0 0 18 44 Z' },
    { d: 'M34 40 V43 M34 48.5 V51.5 M34 57 V60' },
    { d: 'M55 43 V57 M48 50 H62' },
  ],
  error: [
    { d: 'M48 20 L81 75 H15 Z' },
    { d: 'M48 41 V57' },
    { circle: [48, 65, 2.2], fill: 'line' },
  ],
  homeEmpty: [
    { rect: [20, 46, 56, 32, 4] },
    { d: 'M21 44 L19 36 L71 24 L73 32 Z' },
    { d: 'M32 33 L36 40.5 M45 30 L49 37.5 M58 27 L62 34.5' },
    { d: 'M43 55 L55 62 L43 69 Z' },
  ],
} satisfies Record<string, Shape[]>

export type IllustrationName = keyof typeof drawings
