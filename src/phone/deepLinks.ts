// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Turns a matinee:// link into the navigation state it opens, with the start page of a tab always underneath, and hands out the link that launched the app

import type { RootStackParamList, TabParamList } from './navigation'

interface LinkRoute {
  name: string
  params?: object
  state?: LinkState
}

export interface LinkState {
  routes: LinkRoute[]
}

const detailRoutes: Record<string, keyof RootStackParamList> = {
  'media/detail': 'Detail',
  'movies/detail': 'Detail',
  'documentaries/detail': 'Detail',
  'tv/detail': 'Series',
  'music/detail': 'Album',
  'audiobooks/detail': 'Audiobook',
  'people/detail': 'Person',
}

const start: LinkRoute = { name: 'Start' }

function inTab(screen: keyof TabParamList, ...pages: LinkRoute[]): LinkState {
  return { routes: [{ name: 'Tabs', state: { routes: [{ name: screen, state: { routes: pages } }] } }] }
}

// Links keep the web route names, such as matinee://music/detail?id=1, so a notification or a shared link needs no second scheme. Undefined drops the link
export function stateFromPath(path: string): LinkState | undefined {
  const [route, query = ''] = path.replace(/^\/+/, '').split('?')
  const params = Object.fromEntries(new URLSearchParams(query))
  if (route === 'downloads') return inTab('Downloads', start)
  if (route === 'search') return inTab('Search', { name: 'Start', params: params.q ? { query: params.q } : undefined })
  const detail = detailRoutes[route]
  if (!detail || !params.id) return undefined
  return inTab('Home', start, { name: detail, params: detail === 'Person' ? { personId: params.id } : { mediaId: params.id } })
}

// The navigator is built anew for every profile, and only the first one opens the link the app was launched with
export function launchLink<T>(read: () => Promise<T>): () => Promise<T> | null {
  let used = false
  return () => {
    if (used) return null
    used = true
    return read()
  }
}
