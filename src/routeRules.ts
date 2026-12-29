// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the TV root lays behind each route and whether entering a route ends the music

// Only the profile choice stands on the photo. Every other page is plain or brings its own picture
const AMBIANCE_ROUTES = new Set(['profiles'])

export function showsAmbiance(routeName: string): boolean {
  return AMBIANCE_ROUTES.has(routeName)
}

// Video takes the screen and the sound, and the sign-in screen starts over with another account
export function stopsMusic(routeName: string): boolean {
  return routeName === 'player' || routeName === 'connect'
}
