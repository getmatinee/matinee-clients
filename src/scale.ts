// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Converts the 960 dp wide Android TV design to the layout units of the running platform

// Expo inlines EXPO_OS at bundle time. The only iOS build of this app is tvOS, which lays out at 1920 points
const factor = process.env.EXPO_OS === 'ios' ? 2 : 1

// Takes a design size written as a number. Tokens and measured values are in layout units already
export function dp(size: number): number {
  return size * factor
}
