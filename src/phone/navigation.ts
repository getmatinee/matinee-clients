// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Route names and parameters of the phone app. Every screen reads its parameters from here and nowhere else

import type { NavigatorScreenParams } from '@react-navigation/native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs'
import type { CompositeScreenProps } from '@react-navigation/native'
import type { MediaPart } from '../partTimeline'

// Pages of the user's own settings, each a row on the More tab
export type SettingsPage = 'account' | 'playback' | 'languages' | 'downloads' | 'security' | 'devices' | 'kids' | 'about'

export type TabParamList = {
  Home: NavigatorScreenParams<PageParamList> | undefined
  Libraries: NavigatorScreenParams<PageParamList> | undefined
  Search: NavigatorScreenParams<PageParamList> | undefined
  Downloads: NavigatorScreenParams<PageParamList> | undefined
  More: NavigatorScreenParams<PageParamList> | undefined
}

// Pages every tab holds in its own stack above its Start page, so the tab bar stays below them
export const pageNames = [
  'Library',
  'Detail',
  'Series',
  'Album',
  'Artist',
  'Audiobook',
  'BookSeries',
  'Person',
  'Watchlist',
  'Playlists',
  'Playlist',
  'UserList',
  'Settings',
] as const
export type PageName = (typeof pageNames)[number]

// Routes of the stack inside one tab. query belongs to the start page of the search tab
type PageParamList = {
  Start: { query?: string } | undefined
  Library: { libraryId: string; name: string; libraryType: string; square: boolean; genreId?: string }
  Detail: { mediaId: string }
  Series: { mediaId: string; title?: string; season?: number }
  Album: { mediaId: string }
  Artist: { name: string }
  Audiobook: { mediaId: string }
  BookSeries: { name: string; libraryId?: string }
  Person: { personId: string }
  Watchlist: undefined
  Playlists: undefined
  Playlist: { playlistId: string; title?: string }
  UserList: { listId: string; title?: string }
  Settings: { page: SettingsPage }
}

// serverUrl is the address the user typed or the one already resolved. ticket comes back from a redirect sign-in provider
export type RootStackParamList = PageParamList & {
  Connect: { notice?: string } | undefined
  Login: { serverUrl: string; ticket?: string; addProfile?: boolean; notice?: string }
  Register: { serverUrl: string }
  ResetPassword: { serverUrl: string; token?: string }
  ConnectTv: undefined
  Tabs: NavigatorScreenParams<TabParamList> | undefined
  Player: {
    mediaFileId: string
    title: string
    seriesMediaId?: string
    seriesTitle?: string
    filmMediaId?: string
    parts?: MediaPart[]
    startSeconds?: number
    extra?: boolean
    art?: string
  }
  NowPlaying: undefined
  Trailer: { url: string; title: string; inAppOnly: boolean }
  Profiles: { pending?: string } | undefined
}

export type RootScreenProps<Name extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, Name>

export type TabScreenProps = CompositeScreenProps<
  NativeStackScreenProps<RootStackParamList, 'Start'>,
  BottomTabScreenProps<TabParamList>
>

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}

// On Android an orientation option here would override the lock of the phone-system module. iOS needs it to rotate at all
export function playerOrientation(os: string): 'all' | undefined {
  return os === 'ios' ? 'all' : undefined
}
