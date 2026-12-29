// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Cream text stays legible on a white backdrop wherever the text column and the home top bar lie over artwork

import assert from 'node:assert/strict'
import test from 'node:test'

import { heroShare, pagePadding, safeMarginY, textColumnShare } from './layout.ts'
import { colors, gradientStops, gradients, space, textStyles } from './theme.ts'

type Rgba = [number, number, number, number]

function parse(color: string): Rgba {
  const rgba = color.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/)
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4])]
  const hex = color.replace('#', '')
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 1]
}

// The screen blends in sRGB, so a layer mixes channel values before they turn into light
function over(top: Rgba, below: [number, number, number]): [number, number, number] {
  const [r, g, b, a] = top
  return [r * a + below[0] * (1 - a), g * a + below[1] * (1 - a), b * a + below[2] * (1 - a)]
}

function luminance([r, g, b]: [number, number, number]): number {
  const linear = (value: number) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

function contrast(text: [number, number, number], ground: [number, number, number]): number {
  const [light, dark] = [luminance(text), luminance(ground)].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

function alphaAt(stops: readonly number[], colorsAt: readonly string[], position: number): number {
  for (let i = 1; i < stops.length; i++) {
    if (position <= stops[i]) {
      const share = (position - stops[i - 1]) / (stops[i] - stops[i - 1])
      return parse(colorsAt[i - 1])[3] + (parse(colorsAt[i])[3] - parse(colorsAt[i - 1])[3]) * share
    }
  }
  return parse(colorsAt[colorsAt.length - 1])[3]
}

const WHITE: [number, number, number] = [255, 255, 255]
const ESPRESSO = parse(colors.background)

function groundAt(stops: readonly number[], colorsAt: readonly string[], position: number): [number, number, number] {
  return over([ESPRESSO[0], ESPRESSO[1], ESPRESSO[2], alphaAt(stops, colorsAt, position)], WHITE)
}

test('the text column ends where the side scrim still holds its dark stop, on the Android TV and the Apple TV width', () => {
  for (const [width, padding] of [[960, pagePadding], [1920, 2 * pagePadding]]) {
    const end = (padding + width * textColumnShare) / width
    assert.ok(end <= gradientStops.heroSide[1] + 0.001, `the column ends at ${end}`)
  }
})

test('cream and muted text at the end of the text column pass 4.5 to 1 on a white backdrop', () => {
  const ground = groundAt(gradientStops.heroSide, gradients.heroSide, gradientStops.heroSide[1])
  const cream = parse(colors.text).slice(0, 3) as [number, number, number]
  const muted = over(parse(colors.textMuted), ground)
  assert.ok(contrast(cream, ground) >= 4.5, `cream reaches ${contrast(cream, ground).toFixed(2)}`)
  assert.ok(contrast(muted, ground) >= 4.5, `muted reaches ${contrast(muted, ground).toFixed(2)}`)
})

test('the home top bar reads on a white backdrop, its buttons on the panel surface and the wordmark on the top scrim', () => {
  const cream = parse(colors.text).slice(0, 3) as [number, number, number]
  const button = over(parse(colors.panel), WHITE)
  assert.ok(contrast(cream, button) >= 4.5, `a button reaches ${contrast(cream, button).toFixed(2)}`)
  const barCentre = (safeMarginY + (textStyles.body.lineHeight + 2 * space.md) / 2) / Math.round(540 * heroShare)
  const band = groundAt(gradientStops.heroTop, gradients.heroTop, barCentre)
  assert.ok(contrast(cream, band) >= 3, `the wordmark band reaches ${contrast(cream, band).toFixed(2)}`)
})
