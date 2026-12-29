// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Starts a queue and opens the full player over the page, the way every play button in the app begins music or a book

import { useMemo } from 'react'
import { useNavigation, type NavigationProp } from '@react-navigation/native'
import { useMusicPlayer, type AlbumSource, type MusicTrack } from '../../../audio'
import type { RootStackParamList } from '../../navigation'

export function useStartPlayback() {
  const player = useMusicPlayer()
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  const { playAlbum, playTracks } = player
  return useMemo(() => ({
    playAlbum: (album: AlbumSource, startFileId?: string, startTime?: number) => {
      playAlbum(album, startFileId, startTime)
      navigation.navigate('NowPlaying')
    },
    playTracks: (tracks: MusicTrack[], startIndex?: number, startTime?: number) => {
      playTracks(tracks, startIndex, startTime)
      navigation.navigate('NowPlaying')
    },
  }), [playAlbum, playTracks, navigation])
}
