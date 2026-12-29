// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Picks the detail page a media type opens on, the same split the web routes make

import type { NavigationProp } from '@react-navigation/native'
import type { RootStackParamList } from './navigation'

export interface Openable {
  id: string
  title: string
  media_type: string
}

export function openMedia(navigation: NavigationProp<RootStackParamList>, item: Openable, libraryId?: string): void {
  switch (item.media_type) {
    case 'tv_series':
    case 'documentary_series':
      navigation.navigate('Series', { mediaId: item.id, title: item.title })
      return
    case 'book_series':
      navigation.navigate('BookSeries', { name: item.title, libraryId })
      return
    case 'audiobook':
      navigation.navigate('Audiobook', { mediaId: item.id })
      return
    case 'music':
      navigation.navigate('Album', { mediaId: item.id })
      return
    case 'playlist':
      navigation.navigate('Playlist', { playlistId: item.id, title: item.title })
      return
    default:
      navigation.navigate('Detail', { mediaId: item.id })
  }
}
