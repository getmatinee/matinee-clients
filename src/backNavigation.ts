// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Decides what the root does with a Back press on each route and platform

// Longer than the slowest page takes to show, and an end to the wait if the clock of the remote ever disagrees with ours
const PAGE_WAIT_MS = 15_000

// True for a press made on the page before this one. Times are from performance.now
export function meantForEarlierPage(pressedAt: number, now: number, page: { leftAt: number; shownAt: number }, settle = 0): boolean {
  if (page.leftAt > page.shownAt) return now - page.leftAt < PAGE_WAIT_MS
  const from = page.shownAt + settle
  return pressedAt < from && from - pressedAt < PAGE_WAIT_MS
}

type RootBack = 'exitDialog' | 'home' | 'parent' | 'pass'

// On tvOS an app cannot quit, so Back on the home route goes to the system, which shows the Apple TV Home screen
export function rootBackOf(routeName: string, os: string): RootBack {
  switch (routeName) {
    case 'home':
    case 'profiles':
      return os === 'ios' ? 'pass' : 'exitDialog'
    case 'library':
    case 'settings':
    case 'search':
    case 'playlists':
    case 'watchlist':
      return 'home'
    case 'detail':
    case 'series':
    case 'genre':
    case 'album':
    case 'actor':
    case 'artist':
    case 'artists':
    case 'bookseries':
    case 'playlist':
    case 'userlist':
    case 'addprofile':
      return 'parent'
    default:
      return 'pass'
  }
}
