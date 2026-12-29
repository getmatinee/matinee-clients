// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Design tokens for the TV app, the palette, the two faces with their text roles, spacing, radius and focus

import { dp } from './scale'

export const colors = {
  background: '#131110',
  surface: 'rgba(242,239,234,0.06)',
  surfaceRaised: 'rgba(242,239,234,0.10)',
  surfaceStrong: 'rgba(242,239,234,0.16)',
  surfaceSolid: '#292420',
  border: 'rgba(242,239,234,0.11)',
  text: '#f2efea',
  textMuted: 'rgba(226,220,212,0.72)',
  primary: '#b5502e',
  primaryHover: '#ce7a3a',
  primaryLight: '#e7be72',
  primarySoft: 'rgba(181,80,46,0.28)',
  glow: 'rgba(231,190,114,0.30)',
  onPrimary: '#f2efea',
  textOnAccent: '#201c19',
  error: '#dd9c8c',
  success: '#a9bb90',
  scrim: 'rgba(19,17,16,0.55)',
  overlay: 'rgba(19,17,16,0.72)',
  panel: 'rgba(19,17,16,0.88)',
  video: '#000000',
}

// Ambiance and curtain fold the web's two scrim layers into one gradient that darkens the photo as much
export const gradients = {
  heroFade: ['rgba(19,17,16,0)', colors.background],
  heroSide: ['rgba(19,17,16,0.9)', 'rgba(19,17,16,0.8)', 'rgba(19,17,16,0)'],
  heroTop: ['rgba(19,17,16,0.8)', 'rgba(19,17,16,0.4)', 'rgba(19,17,16,0)'],
  ambiance: ['rgba(19,17,16,0.94)', 'rgba(19,17,16,0.91)', 'rgba(19,17,16,0.95)'],
  curtain: ['rgba(15,13,12,0.88)', 'rgba(15,13,12,0.80)', 'rgba(15,13,12,0.92)'],
  videoTop: ['rgba(0,0,0,0.85)', 'transparent'],
  videoBottom: ['transparent', 'rgba(0,0,0,0.7)', 'rgba(0,0,0,0.92)'],
} as const

// The second stop reaches the end of the text column, so light text stays readable on a white backdrop
export const gradientStops = {
  heroSide: [0, 0.6, 0.9],
  heroTop: [0, 0.25, 0.45],
} as const

// Android picks a weight by font file, so every weight is its own family name
export const fonts = {
  regular: 'SourceSans3-Regular',
  medium: 'SourceSans3-Medium',
  semibold: 'SourceSans3-Semibold',
  bold: 'SourceSans3-Bold',
}

// Subtitle cues take their size from the account setting rather than a text role, in the family the web draws them with
export function cueTextStyle(size: number, lineHeight: number, bold: boolean) {
  return { fontFamily: bold ? fonts.bold : fonts.medium, fontSize: size, lineHeight }
}

// Every visible text is one of these roles, sized to stay readable at ten feet
export const textStyles = {
  hero: { fontFamily: fonts.bold, fontSize: dp(50), lineHeight: dp(56), color: colors.text },
  display: { fontFamily: fonts.bold, fontSize: dp(34), lineHeight: dp(42), color: colors.text },
  numeral: { fontFamily: fonts.semibold, fontSize: dp(18), lineHeight: dp(24), color: colors.text },
  title: { fontFamily: fonts.semibold, fontSize: dp(30), lineHeight: dp(36), color: colors.text },
  section: { fontFamily: fonts.semibold, fontSize: dp(22), lineHeight: dp(28), color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: dp(17), lineHeight: dp(24), color: colors.text },
  secondary: { fontFamily: fonts.regular, fontSize: dp(17), lineHeight: dp(24), color: colors.textMuted },
  caption: { fontFamily: fonts.regular, fontSize: dp(15), lineHeight: dp(20), color: colors.textMuted },
  label: { fontFamily: fonts.medium, fontSize: dp(15), lineHeight: dp(20), color: colors.textMuted },
} as const

export type TextRole = keyof typeof textStyles

export const space = {
  xs: dp(4),
  sm: dp(8),
  md: dp(12),
  lg: dp(16),
  xl: dp(24),
  xxl: dp(32),
}

export const radius = {
  sm: dp(8),
  md: dp(12),
  lg: dp(16),
}

// Durations in milliseconds
export const motion = {
  focus: 160,
  glow: 150,
  picture: 300,
  hero: 600,
  kenBurns: 14000,
  pulse: 1200,
  curtain: 700,
}

export const focus = {
  scale: 1.04,
  cardScale: 1.08,
  controlScale: 1.05,
  borderWidth: dp(3),
  clearance: dp(8),
}

// tvOS clips at the outer edge of a border and Android at the inner one
export function innerRadius(outer: number): number {
  return outer - focus.borderWidth
}

export const cardSurface = {
  padding: space.xl,
  borderRadius: radius.lg,
  backgroundColor: colors.surface,
  borderWidth: dp(1),
  borderColor: colors.border,
}

// No border of its own, so the focus ring keeps its full width on a field
export const inputBase = {
  backgroundColor: colors.surfaceRaised,
  borderRadius: radius.sm,
  paddingHorizontal: space.md,
  paddingVertical: space.sm,
}
