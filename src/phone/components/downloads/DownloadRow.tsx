// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One entry of the Downloads tab with its device artwork, a details line, the live transfer or failure, and its cancel, retry and remove actions

import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useNavigation, type NavigationProp } from '@react-navigation/native'
import { t } from '../../../i18n'
import {
  downloadFailureText,
  downloadProgressLabel,
  formatBytes,
  itemSizeBytes,
  useFileDownloadState,
  useItemTransfer,
  useLocalArtwork,
  type DownloadedItem,
} from '../../../offline'
import type { RootStackParamList } from '../../navigation'
import { openMedia } from '../../openMedia'
import { space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Artwork from '../Artwork'
import { hasLocalFile } from '../browse/model'
import IconButton from '../IconButton'
import ProgressBar from '../ProgressBar'
import Txt from '../Txt'
import { cancelItem, offeredActions, removeItem, retryItem } from './downloadFlows'
import { downloadDetails, hasSquareArt, isWaiting, singlePendingFile, transferLook } from './downloadText'

// Playlists open on their own page, a media type openMedia does not route
export function openDownload(navigation: NavigationProp<RootStackParamList>, item: Pick<DownloadedItem, 'mediaId' | 'mediaType' | 'title' | 'libraryId'>): void {
  if (item.mediaType === 'playlist') navigation.navigate('Playlist', { playlistId: item.mediaId, title: item.title })
  else openMedia(navigation, { id: item.mediaId, title: item.title, media_type: item.mediaType }, item.libraryId)
}

export default function DownloadRow({ item }: { item: DownloadedItem }) {
  const colors = useColors()
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  const poster = useLocalArtwork(item.artwork.poster)
  const transfer = useItemTransfer(item.mediaId)
  const single = useFileDownloadState(item.mediaId, singlePendingFile(item))
  const [retrying, setRetrying] = useState(false)
  const size = itemSizeBytes(item)
  const inProgress = item.status === 'queued' || item.status === 'downloading'
  const waiting = isWaiting(item)
  const look = inProgress && !waiting ? transferLook(t, item.status, transfer, single) : null
  const failure = item.status === 'error' ? downloadFailureText(item) : ''
  const square = hasSquareArt(item)
  const details = downloadDetails(t, item, size > 0 ? formatBytes(size) : '')
  const opens = hasLocalFile(item)
  const actions = offeredActions(item)

  const retry = async () => {
    setRetrying(true)
    await retryItem(item)
    setRetrying(false)
  }

  return (
    <View style={styles.row}>
      <Pressable
        onPress={opens ? () => openDownload(navigation, item) : undefined}
        disabled={!opens}
        accessibilityRole={opens ? 'button' : undefined}
        style={({ pressed }) => [styles.main, pressed && { backgroundColor: colors.fill }]}
      >
        <View style={styles.cover}>
          <Artwork uri={poster} title={item.title} shape={square ? 'cover' : 'poster'} width={square ? 56 : 48} />
        </View>
        <View style={styles.text}>
          <Txt variant="body" numberOfLines={2}>{item.title}</Txt>
          {details ? <Txt variant="caption" numberOfLines={1}>{details}</Txt> : null}
          {waiting ? <Txt variant="caption" color="warning" numberOfLines={1}>{downloadProgressLabel(item)}</Txt> : null}
          {look ? <Txt variant="caption" color="primaryText" numberOfLines={1}>{look.label}</Txt> : null}
          {look && look.bar !== null ? <ProgressBar value={look.bar} /> : null}
          {item.status === 'error' ? <Txt variant="caption" color="danger" numberOfLines={3}>{failure || t('downloads.failed')}</Txt> : null}
        </View>
      </Pressable>
      {actions.includes('cancel') ? <IconButton icon="x" label={t('offline.cancelDownload')} onPress={() => void cancelItem(item)} /> : null}
      {actions.includes('retry') ? <IconButton icon="refresh-cw" label={t('offline.retry')} disabled={retrying} onPress={() => void retry()} /> : null}
      {actions.includes('remove') ? <IconButton icon="trash-2" label={t('common.remove')} color="textMuted" onPress={() => void removeItem(item)} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: space.sm },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingLeft: space.lg },
  cover: { width: 56, alignItems: 'center' },
  text: { flex: 1, gap: space.xxs },
})
