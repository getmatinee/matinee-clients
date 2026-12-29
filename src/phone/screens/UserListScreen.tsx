// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One watchlist as a poster grid, as rows while its owner sorts and removes titles, and its downloaded titles while the server is out of reach

import { useCallback, useMemo, useRef, useState } from 'react'
import { FlatList, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useFocusEffect, type NavigationProp } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { connectionScope, removeUserListItem, reorderUserList, type MediaItem } from '../../api'
import { t } from '../../i18n'
import {
  recallWatchlists,
  rememberWatchlists,
  useCatalogItems,
  useLocalArtwork,
  useOnline,
  type DownloadedItem,
  type WatchlistSnapshot,
} from '../../offline'
import {
  deleteCollection,
  getWatchlistDetail,
  renameCollection,
  setCollectionPublic,
  type WatchlistEntry,
} from '../api/collections'
import { confirm, showToast } from '../feedback'
import type { RootScreenProps, RootStackParamList } from '../navigation'
import { openMedia } from '../openMedia'
import { space } from '../theme'
import { GRID_GAP, GRID_GUTTER, gridCellWidth, gridColumns, mediaTypeLabelKey } from '../components/browse/model'
import MenuSheet, { type MenuAction } from '../components/account/MenuSheet'
import NameSheet from '../components/account/NameSheet'
import ShareSheet from '../components/account/ShareSheet'
import DragList from '../components/collections/DragList'
import { loadRemembered, offlineWatchlistTitles, withWatchlistItems } from '../components/collections/collectionRules'
import IconButton from '../components/IconButton'
import Artwork from '../components/Artwork'
import MediaCard from '../components/MediaCard'
import Screen, { useRefreshColors } from '../components/Screen'
import { EmptyState, ErrorState, Loading, OfflineState } from '../components/StateView'
import Txt from '../components/Txt'
import { countText } from '../../countText'
import { moveItem } from '../../reorder'

// Scope is the account the list was asked under, which a profile switch while the answer is on its way does not change
async function storeItems(scope: string | null, detail: { list: WatchlistEntry; items: MediaItem[] }): Promise<void> {
  await rememberWatchlists(scope, withWatchlistItems(await recallWatchlists(scope), detail.list, detail.items))
}

function DeviceTitle({ title, download, width, onPress }: { title: string; download: DownloadedItem; width: number; onPress: () => void }) {
  const poster = useLocalArtwork(download.artwork.poster)
  return <MediaCard title={title} uri={poster} width={width} onPress={onPress} />
}

function StoredWatchlist({ listId, title, navigation }: { listId: string; title?: string; navigation: NavigationProp<RootStackParamList> }) {
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const downloads = useCatalogItems()
  const [stored, setStored] = useState<WatchlistSnapshot | null | undefined>(undefined)

  useFocusEffect(useCallback(() => {
    let cancelled = false
    void recallWatchlists().then((lists) => {
      if (!cancelled) setStored(lists?.find((list) => list.id === listId) ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [listId]))

  const titles = useMemo(() => (stored ? offlineWatchlistTitles(stored.items, downloads) : []), [stored, downloads])
  const columns = gridColumns(width, 'poster')
  const cardWidth = gridCellWidth(width, columns)

  return (
    <Screen title={stored?.name ?? title ?? t('common.watchlists')} scroll={false} padded={false}>
      {stored === undefined ? null : stored === null ? (
        <OfflineState onDownloads={() => navigation.navigate('Tabs', { screen: 'Downloads' })} />
      ) : (
        <FlatList
          key={columns}
          data={titles}
          numColumns={columns}
          keyExtractor={(entry) => entry.entry.media_id}
          columnWrapperStyle={styles.row}
          contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + space.xxl }]}
          ListHeaderComponent={<Txt variant="caption" style={styles.facts}>{t('offline.watchlistHint')}</Txt>}
          ListEmptyComponent={<EmptyState art="watchlistEmpty" title={t('offline.watchlistEmpty')} />}
          renderItem={({ item }) => (
            <View style={{ width: cardWidth }}>
              <DeviceTitle
                title={item.entry.title}
                download={item.download}
                width={cardWidth}
                onPress={() => openMedia(navigation, { id: item.download.mediaId, title: item.download.title, media_type: item.download.mediaType }, item.download.libraryId)}
              />
            </View>
          )}
        />
      )}
    </Screen>
  )
}

export default function UserListScreen({ navigation, route }: RootScreenProps<'UserList'>) {
  const { listId, title } = route.params
  const refreshColors = useRefreshColors()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const online = useOnline()
  const [list, setList] = useState<WatchlistEntry | null>(null)
  const [items, setItems] = useState<MediaItem[]>([])
  const latest = useRef<MediaItem[]>([])
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [removing, setRemoving] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      const scope = connectionScope()
      const detail = await loadRemembered(() => getWatchlistDetail(listId), (loaded) => storeItems(scope, loaded))
      setList(detail.list)
      latest.current = detail.items
      setItems(detail.items)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [listId])

  useFocusEffect(useCallback(() => {
    if (online) void load()
  }, [load, online]))

  const refresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  const columns = gridColumns(width, 'poster')
  const cardWidth = gridCellWidth(width, columns)

  const removeItem = async (mediaId: string) => {
    if (removing.has(mediaId)) return
    setRemoving((prev) => new Set(prev).add(mediaId))
    const scope = connectionScope()
    try {
      await removeUserListItem(listId, mediaId)
      // Removals that overlap each start from the last one's result, or the stored list would take back an earlier removed title
      latest.current = latest.current.filter((item) => item.id !== mediaId)
      setItems(latest.current)
      if (list) void storeItems(scope, { list, items: latest.current })
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
    } finally {
      setRemoving((prev) => {
        const next = new Set(prev)
        next.delete(mediaId)
        return next
      })
    }
  }

  // Shown at once and stored behind it. A refused order is replaced by what the server holds
  const move = (from: number, to: number) => {
    const next = moveItem(latest.current, from, to)
    latest.current = next
    setItems(next)
    const scope = connectionScope()
    void (async () => {
      try {
        await reorderUserList(listId, next.map((item) => item.id))
        if (list) void storeItems(scope, { list, items: next })
      } catch {
        showToast(t('common.changeSaveFailed'), 'error')
        void load()
      }
    })()
  }

  const rename = async (name: string) => {
    if (!list) return false
    try {
      await renameCollection('lists', list, name)
      setList({ ...list, name })
      return true
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
      return false
    }
  }

  const togglePublic = async () => {
    if (!list) return
    try {
      await setCollectionPublic('lists', list, !list.is_public)
      setList({ ...list, is_public: !list.is_public })
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
    }
  }

  const remove = async () => {
    if (!list) return
    const ok = await confirm({
      title: t('watchlist.deleteConfirm', { name: list.name }),
      confirmLabel: t('common.delete'),
      destructive: true,
    })
    if (!ok) return
    try {
      await deleteCollection('lists', list.id)
      navigation.goBack()
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
    }
  }

  if (!online) return <StoredWatchlist listId={listId} title={title} navigation={navigation} />

  const canManage = Boolean(list?.owner && !list.is_favorites)
  const showEdit = Boolean(list?.owner && (canManage || items.length > 0))
  const actions: MenuAction[] = []
  if (showEdit) actions.push({ label: t('common.edit'), icon: 'edit-2', onPress: () => setEditing(true) })
  if (canManage && list) {
    actions.push(
      { label: t('common.rename'), icon: 'type', onPress: () => setRenameOpen(true) },
      { label: t('share.share'), icon: 'share-2', onPress: () => setShareOpen(true) },
      { label: list.is_public ? t('share.makePrivate') : t('share.makePublic'), icon: 'globe', onPress: () => void togglePublic() },
      { label: t('watchlist.deleteList'), icon: 'trash-2', danger: true, onPress: () => void remove() },
    )
  }

  return (
    <Screen
      title={list?.name ?? title ?? t('common.watchlists')}
      scroll={false}
      padded={false}
      actions={
        editing ? (
          <IconButton icon="check" label={t('common.done')} color="primaryText" onPress={() => setEditing(false)} />
        ) : actions.length > 0 ? (
          <IconButton icon="more-vertical" label={t('common.options')} onPress={() => setMenuOpen(true)} />
        ) : null
      }
    >
      {list === null ? (
        failed ? <ErrorState message={t('watchlist.loadFailed')} onRetry={() => void load()} /> : <Loading />
      ) : editing ? (
        <DragList
          rows={items.map((item) => ({
            id: item.id,
            title: item.title,
            subtitle: [t(mediaTypeLabelKey(item.media_type)), item.release_date?.slice(0, 4)].filter(Boolean).join(', '),
            art: (
              <View style={styles.art}>
                <Artwork path={item.poster_url} version={item.updated_at} title={item.title} shape={item.square_poster ? 'cover' : 'poster'} width={40} />
              </View>
            ),
          }))}
          busy={removing}
          onMove={move}
          onRemove={(id) => void removeItem(id)}
          empty={<EmptyState art="watchlistEmpty" title={t('watchlist.emptyList')} />}
        />
      ) : (
        <FlatList
          key={columns}
          data={items}
          numColumns={columns}
          keyExtractor={(item) => item.id}
          columnWrapperStyle={styles.row}
          contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + space.xxl }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} {...refreshColors} />}
          ListHeaderComponent={
            <Txt variant="caption" style={styles.facts}>
              {[
                countText(t, 'items', items.length),
                list.owner ? '' : t('share.sharedTag'),
                list.is_public ? t('share.publicTag') : '',
              ].filter(Boolean).join(', ')}
            </Txt>
          }
          ListEmptyComponent={
            <EmptyState
              art="watchlistEmpty"
              title={t('watchlist.emptyList')}
              action={{ label: t('phone.browseBrowseLibraries'), onPress: () => navigation.navigate('Tabs', { screen: 'Libraries' }) }}
            />
          }
          renderItem={({ item }) => (
            <MediaCard
              title={item.title}
              path={item.poster_url}
              version={item.updated_at}
              shape={item.square_poster ? 'cover' : 'poster'}
              width={cardWidth}
              onPress={() => openMedia(navigation, item)}
            />
          )}
        />
      )}
      <MenuSheet visible={menuOpen} title={list?.name} actions={actions} onClose={() => setMenuOpen(false)} />
      {list ? (
        <>
          <NameSheet
            visible={renameOpen}
            title={t('common.rename')}
            label={t('watchlist.renamePlaceholder')}
            initial={list.name}
            actionLabel={t('common.save')}
            onSubmit={rename}
            onClose={() => setRenameOpen(false)}
          />
          <ShareSheet visible={shareOpen} kind="lists" targetId={list.id} onClose={() => setShareOpen(false)} />
        </>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  grid: { flexGrow: 1, paddingHorizontal: GRID_GUTTER, gap: space.lg },
  row: { gap: GRID_GAP },
  facts: { paddingTop: space.xs },
  art: { width: 40, height: 60, justifyContent: 'center' },
})
