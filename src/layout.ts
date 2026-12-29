// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Shared layout constants and poster-grid math

import { dp } from './scale'
import { space, textStyles } from './theme'

export const pagePadding = dp(48)
// The top and bottom overscan band, 5 percent of the 540 dp height like the side margins of the width
export const safeMarginY = dp(27)
export const gridCellPadding = dp(10)
// Focused cards grow over the first 9 dp below their picture
export const cardTitleGap = dp(10)

// Share of the screen width a text column over artwork may take, from the page padding on. The side scrim in theme.ts stays dark up to its end
export const textColumnShare = 0.55

// The home backdrop takes this share of the height, while the block that holds the hero text may be shorter
export const heroShare = 0.55
export const heroRailGap = space.lg

export type HeroTitleRole = 'hero' | 'display'

export interface HeroFit {
  blockHeight: number
  titleRole: HeroTitleRole
  overviewLines: number
  eyebrow: boolean
  fits: boolean
}

// Text variants from the fullest to the most compact, tried in turn
const HERO_TEXT: [HeroTitleRole, number][] = [['hero', 2], ['hero', 1], ['display', 1], ['hero', 0], ['display', 0]]

export function heroTextHeight(titleRole: HeroTitleRole, overviewLines: number, eyebrow: boolean): number {
  const eyebrowHeight = eyebrow ? textStyles.label.lineHeight + space.sm : 0
  const overview = overviewLines > 0 ? space.sm + space.xs + overviewLines * textStyles.secondary.lineHeight : 0
  return eyebrowHeight + textStyles[titleRole].lineHeight + space.sm + textStyles.secondary.lineHeight + overview
}

// Shrinks the hero until the first rail fits below it. fits is false when even the shortest text is too tall
export function heroFit({
  viewport,
  topBarBottom,
  railHeight,
  eyebrow,
}: {
  viewport: number
  topBarBottom: number
  railHeight: number
  eyebrow: boolean
}): HeroFit {
  const full = Math.round(viewport * heroShare)
  const blockHeight = Math.min(full, viewport - safeMarginY - railHeight - heroRailGap)
  const room = blockHeight - topBarBottom
  for (const [titleRole, overviewLines] of HERO_TEXT) {
    if (eyebrow && heroTextHeight(titleRole, overviewLines, true) <= room) return { blockHeight, titleRole, overviewLines, eyebrow: true, fits: true }
    if (heroTextHeight(titleRole, overviewLines, false) <= room) return { blockHeight, titleRole, overviewLines, eyebrow: false, fits: true }
  }
  return { blockHeight: full, titleRole: 'hero', overviewLines: 2, eyebrow, fits: false }
}

// Scroll position that shows the first rail whole when the hero cannot make room for it
export function firstRailScroll({
  railTop,
  railHeight,
  viewport,
  topBarBottom,
}: {
  railTop: number
  railHeight: number
  viewport: number
  topBarBottom: number
}): number {
  const needed = railTop + railHeight - viewport
  if (needed <= 0) return 0
  return Math.max(needed, topBarBottom)
}
export function gridColumns(width: number, step = 0): number {
  const avail = width - 2 * pagePadding
  const base = Math.max(2, Math.round(avail / dp(170)))
  return Math.max(3, Math.min(16, base - step))
}

// Cell padding plus poster plus title line, which getItemLayout needs for the A-Z jump to unrendered rows
export function gridRowHeight(cellWidth: number, square: boolean): number {
  const poster = (cellWidth - 2 * gridCellPadding) * (square ? 1 : 1.5)
  return Math.round(poster + 2 * gridCellPadding + textStyles.caption.lineHeight + cardTitleGap)
}

export function railPosterWidth(step: number): number {
  return dp(Math.round(150 * Math.pow(1.15, step)))
}

// Copy of thumbWidths in matinee-server/internal/api/thumbnails.go. The server snaps any other width to the nearest of these, which can be the smaller one
const ARTWORK_LADDER = [96, 160, 240, 320, 480, 960, 1280, 1920]

// Takes the image width a call asks for on a 1080p screen, which draws two pixels per design dp, and answers the first server width that covers a denser screen
export function artworkWidth(width: number, pixelsPerDp: number): number {
  const needed = width * Math.max(1, pixelsPerDp / 2)
  return ARTWORK_LADDER.find((member) => member >= needed) ?? ARTWORK_LADDER[ARTWORK_LADDER.length - 1]
}

export function isAudioType(mediaType: string): boolean {
  return mediaType === 'music' || mediaType === 'audiobook'
}
