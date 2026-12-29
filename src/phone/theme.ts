// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Design tokens of the phone app, the three web palettes with their text roles, spacing and radius

import { fonts } from '../theme'

export type ThemeName = 'dark' | 'light' | 'classic'

export interface Palette {
  scheme: 'dark' | 'light'
  background: string
  surface: string
  surface2: string
  border: string
  borderStrong: string
  text: string
  textMuted: string
  textSubtle: string
  primary: string
  primaryPressed: string
  primaryText: string
  primarySoft: string
  onPrimary: string
  accent: string
  danger: string
  dangerFill: string
  onDanger: string
  success: string
  warning: string
  dangerSoft: string
  dangerLine: string
  successSoft: string
  successLine: string
  primaryLine: string
  thumbOn: string
  thumbOff: string
  fill: string
  fill2: string
  fill3: string
  line: string
  scrim: string
  overlay: string
  video: string
}

// Values follow matinee-web/app/themes.css, so a user switching between browser and phone sees one palette
export const palettes: Record<ThemeName, Palette> = {
  dark: {
    scheme: 'dark',
    background: '#131110',
    surface: '#1D1A17',
    surface2: '#292420',
    border: '#3B3530',
    borderStrong: '#4E463F',
    text: '#F2EFEA',
    textMuted: 'rgba(242, 239, 234, 0.7)',
    textSubtle: 'rgba(242, 239, 234, 0.5)',
    primary: '#B5502E',
    primaryPressed: '#9A4327',
    primaryText: '#E7BE72',
    primarySoft: 'rgba(181, 80, 46, 0.2)',
    onPrimary: '#F2EFEA',
    accent: '#E7BE72',
    danger: '#DD9C8C',
    dangerFill: '#A04B41',
    onDanger: '#F2EFEA',
    success: '#A9BB90',
    warning: '#E7BE72',
    dangerSoft: 'rgba(160, 75, 65, 0.1)',
    dangerLine: 'rgba(160, 75, 65, 0.3)',
    successSoft: 'rgba(90, 107, 78, 0.1)',
    successLine: 'rgba(90, 107, 78, 0.3)',
    primaryLine: 'rgba(181, 80, 46, 0.3)',
    thumbOn: '#F2EFEA',
    thumbOff: '#CFC9C2',
    fill: 'rgba(242, 239, 234, 0.06)',
    fill2: 'rgba(242, 239, 234, 0.11)',
    fill3: 'rgba(242, 239, 234, 0.18)',
    line: 'rgba(242, 239, 234, 0.11)',
    scrim: 'rgba(15, 13, 12, 0.7)',
    overlay: 'rgba(19, 17, 16, 0.95)',
    video: '#000000',
  },
  light: {
    scheme: 'light',
    background: '#F5ECDD',
    surface: '#FFFFFF',
    surface2: '#FBEAD2',
    border: '#E1D2B8',
    borderStrong: '#C9B393',
    text: '#2A1E16',
    textMuted: '#473D35',
    textSubtle: '#615953',
    primary: '#B5502E',
    primaryPressed: '#9A4327',
    primaryText: '#96421F',
    primarySoft: 'rgba(181, 80, 46, 0.15)',
    onPrimary: '#F5ECDD',
    accent: '#B5502E',
    danger: '#7C3B3B',
    dangerFill: '#A04B41',
    onDanger: '#F5ECDD',
    success: '#49573F',
    warning: '#9C6E28',
    dangerSoft: 'rgba(160, 75, 65, 0.1)',
    dangerLine: 'rgba(160, 75, 65, 0.3)',
    successSoft: 'rgba(90, 107, 78, 0.1)',
    successLine: 'rgba(90, 107, 78, 0.3)',
    primaryLine: 'rgba(181, 80, 46, 0.3)',
    thumbOn: '#F5ECDD',
    thumbOff: '#3D322B',
    fill: 'rgba(231, 190, 114, 0.08)',
    fill2: 'rgba(181, 80, 46, 0.09)',
    fill3: 'rgba(181, 80, 46, 0.15)',
    line: 'rgba(231, 190, 114, 0.15)',
    scrim: 'rgba(20, 16, 11, 0.7)',
    overlay: 'rgba(245, 236, 221, 0.95)',
    video: '#000000',
  },
  classic: {
    scheme: 'dark',
    background: '#121621',
    surface: '#0F1117',
    surface2: '#0A1018',
    border: 'rgba(255, 255, 255, 0.1)',
    borderStrong: 'rgba(255, 255, 255, 0.18)',
    text: '#FFFFFF',
    textMuted: 'rgba(255, 255, 255, 0.7)',
    textSubtle: 'rgba(255, 255, 255, 0.5)',
    primary: '#0EA5E9',
    primaryPressed: '#0284C7',
    primaryText: '#7DD3FC',
    primarySoft: 'rgba(14, 165, 233, 0.2)',
    onPrimary: '#000000',
    accent: '#0EA5E9',
    danger: '#FCA5A5',
    dangerFill: '#EF4444',
    onDanger: '#FFFFFF',
    success: '#6EE7B7',
    warning: '#FCD34D',
    dangerSoft: 'rgba(239, 68, 68, 0.1)',
    dangerLine: 'rgba(239, 68, 68, 0.3)',
    successSoft: 'rgba(16, 185, 129, 0.1)',
    successLine: 'rgba(16, 185, 129, 0.3)',
    primaryLine: 'rgba(14, 165, 233, 0.3)',
    thumbOn: '#000000',
    thumbOff: '#CCCCCC',
    fill: 'rgba(255, 255, 255, 0.05)',
    fill2: 'rgba(255, 255, 255, 0.1)',
    fill3: 'rgba(255, 255, 255, 0.18)',
    line: 'rgba(255, 255, 255, 0.1)',
    scrim: 'rgba(3, 7, 18, 0.7)',
    overlay: 'rgba(18, 22, 33, 0.95)',
    video: '#000000',
  },
}

export type ColorRole = Exclude<keyof Palette, 'scheme'>

// The three display roles follow the web's hero titles, 31 on video pages, 28 on audio pages and 25 for a page's own name
export const textStyles = {
  display: { fontFamily: fonts.bold, fontSize: 31, lineHeight: 36 },
  displayCompact: { fontFamily: fonts.bold, fontSize: 28, lineHeight: 33 },
  pageTitle: { fontFamily: fonts.bold, fontSize: 25, lineHeight: 31 },
  title: { fontFamily: fonts.semibold, fontSize: 22, lineHeight: 28 },
  heading: { fontFamily: fonts.semibold, fontSize: 20, lineHeight: 26 },
  section: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22 },
  secondary: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 20 },
  caption: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17 },
  label: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 17 },
  button: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  numeral: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22 },
} as const

export type TextRole = keyof typeof textStyles

// Large text stops growing at this multiple of the system text size, so a title still fits its band
export const DISPLAY_SCALE_LIMIT = 1.3

export function capsFontScale(role: TextRole): boolean {
  return role === 'display' || role === 'displayCompact' || role === 'pageTitle' || role === 'title'
}

// Inputs take only family and size, since a line height on a text input clips the caret on iOS
export const inputText = { fontFamily: fonts.regular, fontSize: 16 }

export const tabLabel = { fontFamily: fonts.medium }

export const roleColor: Record<TextRole, ColorRole> = {
  display: 'text',
  displayCompact: 'text',
  pageTitle: 'text',
  title: 'text',
  heading: 'text',
  section: 'text',
  body: 'text',
  secondary: 'textMuted',
  caption: 'textSubtle',
  label: 'textMuted',
  button: 'text',
  numeral: 'text',
}

export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
}

// The web's three corners, 8 for controls, 12 for cards and 16 for dialogs and sheets
export const radius = {
  badge: 4,
  control: 8,
  card: 12,
  dialog: 16,
  pill: 999,
}

// Card widths in points for the horizontal rails, posters at 2:3, stills at 16:9 and covers square
export const cardWidth = {
  poster: 116,
  still: 220,
  cover: 140,
  person: 92,
}

export const hitSlop = { top: 8, bottom: 8, left: 8, right: 8 }

// Smallest side of anything a finger has to hit, in points
export const touchTarget = 44

// Gives a link of one text line the full touch height while the lines around it stay where they are
export function lineSlop(role: TextRole) {
  const edge = Math.ceil((touchTarget - textStyles[role].lineHeight) / 2)
  return { ...hitSlop, top: edge, bottom: edge }
}

// Eight-digit hex with a zero alpha, so a fade runs from the colour itself instead of a grey transparent
export function transparent(hex: string): string {
  return /^#[0-9a-f]{6}$/i.test(hex) ? `${hex}00` : hex
}

// The colour's ink at the given opacity, as the web's scrim-60 or accent-tint-15 take their solid colour to a share
export function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
  if (hex) return `rgba(${parseInt(hex[1], 16)}, ${parseInt(hex[2], 16)}, ${parseInt(hex[3], 16)}, ${alpha})`
  const rgba = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*[\d.]+)?\)$/.exec(color)
  return rgba ? `rgba(${rgba[1]}, ${rgba[2]}, ${rgba[3]}, ${alpha})` : color
}

// Logo variant for the palette in front. Classic keeps its own mark even on a dark band, as the web's sign-in page does
export function wordmarkVariant(name: ThemeName, colors: Palette): ThemeName {
  if (name === 'classic') return 'classic'
  return colors.scheme === 'dark' ? 'dark' : 'light'
}

// Subtitle cues of the player's own overlay at the size the account chose, with bold for the file's own b tags
export function cueTextStyle(size: number, lineHeight: number, bold: boolean) {
  return { fontFamily: bold ? fonts.bold : fonts.medium, fontSize: size, lineHeight }
}
