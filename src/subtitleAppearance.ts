// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The account's subtitle size, colour and background, read with the web's defaults and turned into the measures a native cue is drawn with

export const SUBTITLE_SIZES = ['medium', 'small', 'large', 'extra_large'] as const
export const SUBTITLE_COLORS = ['white', 'yellow', 'cyan', 'green'] as const
export const SUBTITLE_BACKGROUNDS = ['translucent', 'outline', 'solid'] as const

type SubtitleSize = (typeof SUBTITLE_SIZES)[number]
type SubtitleColor = (typeof SUBTITLE_COLORS)[number]
type SubtitleBackground = (typeof SUBTITLE_BACKGROUNDS)[number]

export interface SubtitleAppearance {
  subtitle_size: SubtitleSize
  subtitle_color: SubtitleColor
  subtitle_background: SubtitleBackground
}

export const DEFAULT_SUBTITLE_APPEARANCE: SubtitleAppearance = {
  subtitle_size: 'medium',
  subtitle_color: 'white',
  subtitle_background: 'translucent',
}

const SIZE_FACTORS: Record<SubtitleSize, number> = { medium: 1, small: 0.8, large: 1.25, extra_large: 1.5 }

const TEXT_COLORS: Record<SubtitleColor, string> = { white: '#FFFFFF', yellow: '#FFE45C', cyan: '#7DE6F0', green: '#8BE59A' }

function oneOf<T extends string>(values: readonly T[], value: unknown, fallback: T): T {
  return values.includes(value as T) ? (value as T) : fallback
}

// Values from a newer server read as the default, as the server does with one it does not know
export function parseSubtitleAppearance(data: unknown): SubtitleAppearance {
  const source = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  return {
    subtitle_size: oneOf(SUBTITLE_SIZES, source.subtitle_size, DEFAULT_SUBTITLE_APPEARANCE.subtitle_size),
    subtitle_color: oneOf(SUBTITLE_COLORS, source.subtitle_color, DEFAULT_SUBTITLE_APPEARANCE.subtitle_color),
    subtitle_background: oneOf(SUBTITLE_BACKGROUNDS, source.subtitle_background, DEFAULT_SUBTITLE_APPEARANCE.subtitle_background),
  }
}

// The web's normal cue size, 4.5 percent of the stage height or 2.5 percent of its width, whichever is smaller, and never under the floor in points
export function normalCueSize(stageWidth: number, stageHeight: number, floor = 16): number {
  return Math.max(floor, Math.min(stageHeight * 0.045, stageWidth * 0.025))
}

export interface CueLook {
  size: number
  lineHeight: number
  color: string
  box: { color: string; paddingHorizontal: number; paddingVertical: number; radius: number } | null
  outline: boolean
  paddingHorizontal: number
}

// Box padding is 0.4 em by 0.1 em with the control corner, the outline keeps 0.2 em at the sides, and the line height is 1.375 as on the web
export function cueLook(appearance: SubtitleAppearance, normalSize: number): CueLook {
  const size = Math.round(normalSize * SIZE_FACTORS[appearance.subtitle_size] * 10) / 10
  const outline = appearance.subtitle_background === 'outline'
  return {
    size,
    lineHeight: Math.round(size * 1.375),
    color: TEXT_COLORS[appearance.subtitle_color],
    box: outline ? null : {
      color: appearance.subtitle_background === 'solid' ? '#000000' : 'rgba(0, 0, 0, 0.7)',
      paddingHorizontal: Math.round(size * 0.4),
      paddingVertical: Math.round(size * 0.1),
      radius: 8,
    },
    outline,
    paddingHorizontal: outline ? Math.round(size * 0.2) : 0,
  }
}
