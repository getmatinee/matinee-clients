// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for sizes on Android TV and Apple TV

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

interface Build {
  scale: typeof import('./scale.ts')
  theme: typeof import('./theme.ts')
  layout: typeof import('./layout.ts')
}

// Evaluates private copies of the three modules with EXPO_OS set the way the bundle for that platform inlines it
async function build(os?: string): Promise<Build> {
  const before = process.env.EXPO_OS
  if (os) process.env.EXPO_OS = os
  else delete process.env.EXPO_OS
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const found = next(specifier, context)
      return /\/src\/(scale|theme|layout)\.ts$/.test(found.url) ? { ...found, url: `${found.url}?os=${os ?? 'unset'}` } : found
    },
  })
  try {
    return { scale: await import('./scale.ts'), theme: await import('./theme.ts'), layout: await import('./layout.ts') }
  } finally {
    hooks.deregister()
    if (before === undefined) delete process.env.EXPO_OS
    else process.env.EXPO_OS = before
  }
}

function lengths({ theme, layout }: Build): Record<string, number> {
  const out: Record<string, number> = {
    pagePadding: layout.pagePadding,
    gridCellPadding: layout.gridCellPadding,
    ring: theme.focus.borderWidth,
    clearance: theme.focus.clearance,
    cardBorder: theme.cardSurface.borderWidth,
    cardPadding: theme.cardSurface.padding,
  }
  for (const [key, value] of Object.entries(theme.space)) out[`space.${key}`] = value
  for (const [key, value] of Object.entries(theme.radius)) out[`radius.${key}`] = value
  for (const [role, style] of Object.entries(theme.textStyles)) {
    out[`${role}.fontSize`] = style.fontSize
    out[`${role}.lineHeight`] = style.lineHeight
  }
  return out
}

const STEPS = [-3, -2, -1, 0, 1, 2, 3]
const ALPHABET_BAR = 36

test('Android TV keeps every design size', async () => {
  for (const os of ['android', undefined]) {
    const { scale, theme, layout } = await build(os)
    assert.equal(scale.dp(1), 1)
    assert.equal(scale.dp(17), 17)
    assert.deepEqual(theme.space, { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 })
    assert.deepEqual(theme.radius, { sm: 8, md: 12, lg: 16 })
    assert.equal(theme.textStyles.hero.fontSize, 50)
    assert.equal(theme.textStyles.hero.lineHeight, 56)
    assert.equal(theme.textStyles.display.fontSize, 34)
    assert.equal(theme.textStyles.display.lineHeight, 42)
    assert.equal(theme.textStyles.body.fontSize, 17)
    assert.equal(theme.textStyles.caption.lineHeight, 20)
    assert.equal(theme.focus.borderWidth, 3)
    assert.equal(theme.focus.clearance, 8)
    assert.equal(theme.cardSurface.borderWidth, 1)
    assert.equal(layout.pagePadding, 48)
    assert.equal(layout.gridCellPadding, 10)
    assert.deepEqual(STEPS.map((step) => layout.gridColumns(960, step)), [8, 7, 6, 5, 4, 3, 3])
    assert.deepEqual(STEPS.map((step) => layout.railPosterWidth(step)), [99, 113, 130, 150, 173, 198, 228])
    assert.equal(layout.gridRowHeight(172, false), 278)
  }
})

test('the title under a card keeps clear of the picture while the card has the focus', async () => {
  const { layout, theme } = await build('android')
  for (const step of STEPS.filter((size) => size <= 0)) {
    const grown = (layout.railPosterWidth(step) * 1.5 * (theme.focus.cardScale - 1)) / 2
    assert.ok(grown < layout.cardTitleGap, `the poster at step ${step} grows by ${grown}`)
  }
})

test('Apple TV shows the Android TV picture at twice the size', async () => {
  const android = await build('android')
  const tv = await build('ios')
  assert.equal(tv.scale.dp(1), 2)
  const tvLengths = lengths(tv)
  for (const [name, size] of Object.entries(lengths(android))) assert.equal(tvLengths[name], 2 * size, name)
  assert.equal(tv.theme.focus.scale, android.theme.focus.scale)
  assert.equal(tv.theme.focus.controlScale, android.theme.focus.controlScale)
  assert.equal(tv.theme.motion.hero, android.theme.motion.hero)
  for (const step of STEPS) {
    assert.equal(tv.layout.railPosterWidth(step), 2 * android.layout.railPosterWidth(step), `rail poster at step ${step}`)
    for (const reserved of [0, ALPHABET_BAR]) {
      const columns = android.layout.gridColumns(960 - reserved, step)
      assert.equal(tv.layout.gridColumns(1920 - 2 * reserved, step), columns, `columns at step ${step}`)
      const cell = (960 - 2 * android.layout.pagePadding - reserved) / columns
      for (const square of [false, true]) {
        const drift = tv.layout.gridRowHeight(2 * cell, square) - 2 * android.layout.gridRowHeight(cell, square)
        assert.ok(Math.abs(drift) <= 1, `row height at step ${step} is off by ${drift}`)
      }
    }
  }
})
