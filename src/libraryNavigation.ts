// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Identifies the library visit behind nested detail and playback routes

interface BrowseRoute {
  name: string
  library?: { id: string }
  back?: BrowseRoute
}

export function libraryRouteId(route: BrowseRoute): string | null {
  if (route.name === 'library') return route.library?.id ?? null
  return route.back ? libraryRouteId(route.back) : null
}
