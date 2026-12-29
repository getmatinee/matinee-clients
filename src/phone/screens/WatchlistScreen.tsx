// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Overview of the user's watchlists and those shared with them with the favourites pinned on top, and the stored ones while the server is out of reach

import { useCallback, useMemo, useState } from 'react'
import { FlatList, RefreshControl, StyleSheet } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { connectionScope } from '../../api'
import { t } from '../../i18n'
import { recallWatchlists, rememberWatchlists, useOnline, type WatchlistSnapshot } from '../../offline'
import { createCollection, getWatchlistDetail, listWatchlists, pinnedFirst, type WatchlistEntry } from '../api/collections'
import { showToast } from '../feedback'
import type { RootScreenProps } from '../navigation'
import { space } from '../theme'
import CollectionCover from '../components/account/CollectionCover'
import NameSheet from '../components/account/NameSheet'
import SortSheet from '../components/account/SortSheet'
import { useCollectionSort } from '../components/account/useCollectionSort'
import { loadRemembered, watchlistIndex } from '../components/collections/collectionRules'
import IconButton from '../components/IconButton'
import ListRow from '../components/ListRow'
import Screen, { useRefreshColors } from '../components/Screen'
import { EmptyState, ErrorState, Loading, OfflineState } from '../components/StateView'
import { countText } from '../../countText'

const isPinned = (list: WatchlistEntry) => list.is_favorites

function watchlistMeta(list: Pick<WatchlistEntry, 'item_count' | 'owner' | 'is_public'>): string {
  return [
    countText(t, 'items', list.item_count),
    list.owner ? '' : t('share.sharedTag'),
    list.is_public ? t('share.publicTag') : '',
  ].filter(Boolean).join(', ')
}

// Loads the items of every list, or a list never opened would show no downloads offline
async function storeIndex(scope: string | null, lists: WatchlistEntry[]): Promise<void> {
  const items = await Promise.all(lists.map((list) => getWatchlistDetail(list.id).then((detail) => detail.items, () => null)))
  await rememberWatchlists(scope, watchlistIndex(await recallWatchlists(scope), lists.map((list, index) => ({ id: list.id, name: list.name, items: items[index] }))))
}

// The stored lists keep the server's order, since they carry neither the sort fields nor the favourites flag
function StoredWatchlists({ onOpen, onDownloads }: { onOpen: (list: WatchlistSnapshot) => void; onDownloads: () => void }) {
  const insets = useSafeAreaInsets()
  const [stored, setStored] = useState<WatchlistSnapshot[] | null>(null)

  useFocusEffect(useCallback(() => {
    let cancelled = false
    void recallWatchlists().then((lists) => {
      if (!cancelled) setStored(lists ?? [])
    })
    return () => {
      cancelled = true
    }
  }, []))

  if (stored === null) return null
  return (
    <FlatList
      data={stored}
      keyExtractor={(list) => list.id}
      contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.xxl }]}
      ListEmptyComponent={<OfflineState onDownloads={onDownloads} />}
      renderItem={({ item }) => (
        <ListRow
          title={item.name}
          leading={<CollectionCover title={item.name} shape="poster" width={44} icon="list" />}
          chevron
          onPress={() => onOpen(item)}
        />
      )}
    />
  )
}

export default function WatchlistScreen({ navigation }: RootScreenProps<'Watchlist'>) {
  const refreshColors = useRefreshColors()
  const insets = useSafeAreaInsets()
  const online = useOnline()
  const [lists, setLists] = useState<WatchlistEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [sort, setSort] = useCollectionSort('watchlist')
  const [sortOpen, setSortOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const scope = connectionScope()
      setLists(await loadRemembered(listWatchlists, (lists) => storeIndex(scope, lists)))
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
      await createCollection('lists', name)
      await load()
      return true
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
      return false
    }
  }

  const sorted = useMemo(() => pinnedFirst(lists ?? [], isPinned, sort), [lists, sort])

  return (
    <Screen
      title={t('common.watchlists')}
      scroll={false}
      padded={false}
      actions={
        online ? (
          <>
            <IconButton icon="sliders" label={t('tv.libraryMenuSort')} onPress={() => setSortOpen(true)} />
            <IconButton icon="plus" label={t('watchlist.new')} onPress={() => setCreateOpen(true)} />
          </>
        ) : null
      }
    >
      {!online ? (
        <StoredWatchlists
          onOpen={(list) => navigation.navigate('UserList', { listId: list.id, title: list.name })}
          onDownloads={() => navigation.navigate('Tabs', { screen: 'Downloads' })}
        />
      ) : lists === null ? (
        failed ? <ErrorState message={t('watchlist.loadFailed')} onRetry={() => void load()} /> : <Loading />
      ) : (
        <FlatList
          data={sorted}
          keyExtractor={(list) => list.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.xxl }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} {...refreshColors} />}
          ListEmptyComponent={
            <EmptyState
              art="watchlistEmpty"
              title={t('addToList.empty')}
              action={{ label: t('watchlist.new'), icon: 'plus', onPress: () => setCreateOpen(true) }}
            />
          }
          renderItem={({ item }) => (
            <ListRow
              title={item.name}
              subtitle={watchlistMeta(item)}
              leading={<CollectionCover urls={item.cover_urls} title={item.name} shape="poster" width={44} icon={item.is_favorites ? 'heart' : 'list'} />}
              chevron
              onPress={() => navigation.navigate('UserList', { listId: item.id, title: item.name })}
            />
          )}
        />
      )}
      <SortSheet visible={sortOpen} value={sort} onChange={setSort} onClose={() => setSortOpen(false)} />
      <NameSheet
        visible={createOpen}
        title={t('watchlist.new')}
        label={t('watchlist.newPlaceholder')}
        actionLabel={t('common.create')}
        onSubmit={create}
        onClose={() => setCreateOpen(false)}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, paddingTop: space.xs },
})
