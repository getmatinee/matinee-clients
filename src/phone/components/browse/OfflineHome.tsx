// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Home page body while the server is out of reach, the finished downloads in rows per library in the account's order with artwork read from the device

import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useFocusEffect, useNavigation, type NavigationProp } from '@react-navigation/native'
import { t } from '../../../i18n'
import { recallLibraries, useCatalogItems, useLocalArtwork, type DownloadedItem, type LibrarySnapshot } from '../../../offline'
import type { RootStackParamList } from '../../navigation'
import { cardWidth, space } from '../../theme'
import { openDownload } from '../downloads/DownloadRow'
import { hasSquareArt } from '../downloads/downloadText'
import MediaCard from '../MediaCard'
import Rail from '../Rail'
import { EmptyState, useRestingTop } from '../StateView'
import Banner from './Banner'
import { offlineRows } from './model'

export default function OfflineHome() {
  const items = useCatalogItems()
  const top = useRestingTop(space.sm)
  // Null until the stored list is read, so no download first draws under its media type and then jumps to its library
  const [libraries, setLibraries] = useState<LibrarySnapshot[] | null>(null)

  useFocusEffect(useCallback(() => {
    let cancelled = false
    void recallLibraries().then((stored) => {
      if (!cancelled) setLibraries(stored ?? [])
    })
    return () => {
      cancelled = true
    }
  }, []))

  const rows = libraries ? offlineRows(items, libraries, t) : []
  if (libraries !== null && rows.length === 0) {
    return <EmptyState top={top} art="offline" title={t('phone.browseOfflineTitle')} message={t('phone.offlineNoDownloads')} />
  }
  return (
    <View style={styles.page}>
      <View style={styles.inset}>
        <Banner tone="info" message={t('offline.banner')} />
      </View>
      {rows.map((row) => (
        <Rail
          key={row.key}
          title={row.title}
          items={row.items}
          keyOf={(item) => `${item.owner}:${item.mediaId}`}
          renderItem={(item) => <OfflineCard item={item} />}
        />
      ))}
    </View>
  )
}

function OfflineCard({ item }: { item: DownloadedItem }) {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  const poster = useLocalArtwork(item.artwork.poster)
  const square = hasSquareArt(item)
  return (
    <MediaCard
      title={item.title}
      uri={poster}
      shape={square ? 'cover' : 'poster'}
      width={square ? cardWidth.cover : cardWidth.poster}
      onPress={() => openDownload(navigation, item)}
    />
  )
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
  inset: { paddingHorizontal: space.lg },
})
