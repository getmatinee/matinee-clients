// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Own and shared music playlists with the favourite tracks on top

import { useCallback, useMemo, useState } from 'react'
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getFavoriteTrackIds } from '../../api'
import { t } from '../../i18n'
import { useCatalogItems, useLocalArtwork, useOnline, type DownloadedItem } from '../../offline'
import { createCollection, listPlaylists, pinnedFirst, type PlaylistEntry } from '../api/collections'
import { FAVORITES_ID } from '../../api'
import { countText } from '../../countText'
import { showToast } from '../feedback'
import type { RootScreenProps } from '../navigation'
import { space } from '../theme'
import Artwork from '../components/Artwork'
import CollectionCover from '../components/account/CollectionCover'
import NameSheet from '../components/account/NameSheet'
import SortSheet from '../components/account/SortSheet'
import { useCollectionSort } from '../components/account/useCollectionSort'
import { offlinePlaylists } from '../components/collections/collectionRules'
import IconButton from '../components/IconButton'
import ListRow from '../components/ListRow'
import Screen, { useRefreshColors } from '../components/Screen'
import { EmptyState, ErrorState, Loading } from '../components/StateView'

const isPinned = (playlist: PlaylistEntry) => playlist.id === FAVORITES_ID

function playlistMeta(playlist: Pick<PlaylistEntry, 'id' | 'track_count' | 'owner' | 'is_public'>): string {
  return [
    countText(t, 'tracks', playlist.track_count),
    playlist.owner || playlist.id === FAVORITES_ID ? '' : t('share.sharedTag'),
    playlist.is_public ? t('share.publicTag') : '',
  ].filter(Boolean).join(', ')
}

function DownloadedPlaylistRow({ item, onPress }: { item: DownloadedItem; onPress: () => void }) {
  const cover = useLocalArtwork(item.artwork.poster)
  const favorites = item.mediaId === FAVORITES_ID
  const name = favorites ? t('favorites.title') : item.title
  return (
    <ListRow
      title={name}
      subtitle={countText(t, 'tracks', item.files.filter((file) => file.localPath).length)}
      leading={
        cover ? (
          <Artwork uri={cover} title={name} shape="cover" width={52} />
        ) : (
          <CollectionCover title={name} shape="cover" width={52} icon={favorites ? 'heart' : 'music'} />
        )
      }
      chevron
      onPress={onPress}
    />
  )
}

export default function PlaylistsScreen({ navigation }: RootScreenProps<'Playlists'>) {
  const refreshColors = useRefreshColors()
  const insets = useSafeAreaInsets()
  const online = useOnline()
  const downloads = useCatalogItems()
  const [playlists, setPlaylists] = useState<PlaylistEntry[] | null>(null)
  const [favoriteCount, setFavoriteCount] = useState(0)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [sort, setSort] = useCollectionSort('playlists')
  const [sortOpen, setSortOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [rowHeight, setRowHeight] = useState(0)

  const load = useCallback(async () => {
    try {
      const [fetched, favorites] = await Promise.all([listPlaylists(), getFavoriteTrackIds().catch(() => null)])
      setPlaylists(fetched)
      if (favorites) setFavoriteCount(favorites.length)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useFocusEffect(useCallback(() => {
    if (online) void load()
  }, [load, online]))

  const refresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  const create = async (name: string) => {
    try {
      await createCollection('playlists', name)
      await load()
      return true
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
      return false
    }
  }

  const sorted = useMemo(() => {
    if (!playlists) return []
    const favorites: PlaylistEntry = { id: FAVORITES_ID, name: t('favorites.title'), is_public: false, owner: false, track_count: favoriteCount }
    return pinnedFirst([favorites, ...playlists], isPinned, sort)
  }, [playlists, favoriteCount, sort])

  const downloaded = useMemo(() => offlinePlaylists(downloads, sort), [downloads, sort])

  const open = (playlistId: string, name: string) => navigation.navigate('Playlist', { playlistId, title: name })

  return (
    <Screen
      title={t('common.playlists')}
      scroll={false}
      padded={false}
      actions={
        <>
          <IconButton icon="sliders" label={t('tv.libraryMenuSort')} onPress={() => setSortOpen(true)} />
          {online ? <IconButton icon="plus" label={t('playlists.new')} onPress={() => setCreateOpen(true)} /> : null}
        </>
      }
    >
      {!online ? (
        <FlatList
          data={downloaded}
          keyExtractor={(item) => item.mediaId}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.xxl }]}
          ListEmptyComponent={<EmptyState art="offline" title={t('phone.browseOfflineTitle')} message={t('offline.playlistsEmpty')} />}
          renderItem={({ item }) => <DownloadedPlaylistRow item={item} onPress={() => open(item.mediaId, item.title)} />}
        />
      ) : playlists === null ? (
        failed ? <ErrorState message={t('playlists.loadFailed')} onRetry={() => void load()} /> : <Loading />
      ) : (
        <FlatList
          data={sorted}
          keyExtractor={(playlist) => playlist.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.xxl }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} {...refreshColors} />}
          ListFooterComponentStyle={styles.footer}
          ListFooterComponent={
            playlists.length === 0 ? (
              <EmptyState
                above={rowHeight}
                art="playlistsEmpty"
                title={t('playlists.none')}
                action={{ label: t('playlists.new'), icon: 'plus', onPress: () => setCreateOpen(true) }}
              />
            ) : undefined
          }
          renderItem={({ item }) => (
            <View onLayout={(event) => setRowHeight(event.nativeEvent.layout.height)}>
              <ListRow
                title={item.name}
                subtitle={playlistMeta(item)}
                leading={
                  <CollectionCover
                    urls={item.cover_urls}
                    override={item.cover_url}
                    title={item.name}
                    shape="cover"
                    width={52}
                    icon={item.id === FAVORITES_ID ? 'heart' : 'music'}
                  />
                }
                chevron
                onPress={() => open(item.id, item.name)}
              />
            </View>
          )}
        />
      )}
      <SortSheet visible={sortOpen} value={sort} onChange={setSort} onClose={() => setSortOpen(false)} />
      <NameSheet
        visible={createOpen}
        title={t('playlists.new')}
        label={t('playlists.newPlaceholder')}
        actionLabel={t('common.create')}
        onSubmit={create}
        onClose={() => setCreateOpen(false)}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, paddingTop: space.xs },
  footer: { flexGrow: 1 },
})
