// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One list and its items in the library grid. On a list the viewer owns, a long press opens the menu that moves an item or takes it out

import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { getUserList, removeUserListItem, reorderUserList, MediaItem } from '../api'
import EntryMenu, { type EntryAction } from '../components/EntryMenu'
import ErrorView from '../components/ErrorView'
import FocusButton from '../components/FocusButton'
import FocusRow from '../components/FocusRow'
import Notice from '../components/Notice'
import NowPlayingChip from '../components/NowPlayingChip'
import OverlayScreen from '../components/OverlayScreen'
import PosterGrid from '../components/PosterGrid'
import { SkeletonGrid } from '../components/Skeleton'
import { t } from '../i18n'
import { entryMoves } from '../entryMoves'
import { moveItem } from '../reorder'
import { useFlashMessage } from '../hooks/useFlashMessage'
import { useGridLayout, useGridRestore } from '../hooks/useGridScreen'
import { useSettledFocus } from '../hooks/useListFocus'
import { hasSquareCover } from '../coverShape'
import { pagePadding } from '../layout'
import { makeScreenCache } from '../screenCache'
import { space } from '../theme'
import Txt from '../components/Txt'

const listCacheStore = makeScreenCache<string, { items: MediaItem[]; owner: boolean; focusIndex: number }>()

export default function UserListScreen({
  listId,
  title,
  onOpenMedia,
  onBack,
}: {
  listId: string
  title: string
  onOpenMedia: (item: MediaItem) => void
  onBack: () => void
}) {
  // Lists mix films with albums, so the cells keep the poster shape rather than one library's type
  const { columns, rowHeight } = useGridLayout(false)
  const { restored, initialIndex, focusedIndex, onFocusIndexChange, remember } = useGridRestore(listCacheStore, listId)
  const [items, setItems] = useState<MediaItem[]>(restored?.items ?? [])
  const [owner, setOwner] = useState(restored?.owner ?? false)
  const [menuFor, setMenuFor] = useState<MediaItem | null>(null)
  const [focusAt, setFocusAt] = useState<{ index: number; turn: number } | null>(null)
  const [loading, setLoading] = useState(restored == null)
  const [error, setError] = useState('')
  const [notice, flash] = useFlashMessage()
  const request = useRef(0)
  const shown = useRef(items)
  shown.current = items

  // The grid is mounted again with the cell that takes the focus, which is the way a grid places its first focus
  const placeFocus = (index: number) => {
    onFocusIndexChange(index)
    setFocusAt((previous) => ({ index, turn: (previous?.turn ?? 0) + 1 }))
  }

  // Grid rows are keyed by the items in them, so another order mounts other cells and the focused item has to ask for the focus again
  const show = (next: MediaItem[]) => {
    const before = shown.current
    setItems(next)
    if (before.length === 0 || (before.length === next.length && before.every((item, index) => item.id === next[index].id))) return
    const at = focusedIndex()
    const kept = next.findIndex((item) => item.id === before[at]?.id)
    placeFocus(kept >= 0 ? kept : Math.max(0, Math.min(at, next.length - 1)))
  }

  const load = async () => {
    const ticket = ++request.current
    setLoading(shown.current.length === 0)
    setError('')
    try {
      const data = await getUserList(listId)
      if (ticket !== request.current) return
      show(data.items)
      setOwner(data.list.owner)
    } catch {
      // The items on screen are worth more than the error that failed to refresh them
      if (ticket === request.current && shown.current.length === 0) setError(t('watchlist.loadFailed'))
    } finally {
      if (ticket === request.current) setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    return () => {
      request.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listId])

  // Answers still under way do not know the change, so none of them may replace what it puts on screen
  const change = async (next: MediaItem[], save: Promise<unknown>) => {
    request.current++
    setItems(next)
    try {
      await save
    } catch {
      flash(t('common.changeSaveFailed'))
      show(items)
      void load()
    }
  }

  const remove = (id: string) => change(items.filter((item) => item.id !== id), removeUserListItem(listId, id))

  const move = (from: number, to: number) => {
    const next = moveItem(items, from, to)
    return change(next, reorderUserList(listId, next.map((item) => item.id)))
  }

  const [settling, focusItem] = useSettledFocus((id: string | undefined) => placeFocus(Math.max(0, items.findIndex((item) => item.id === id))))

  const closeMenu = (focusOn: MediaItem | undefined) => {
    setMenuFor(null)
    focusItem(focusOn?.id)
  }

  const menuIndex = menuFor ? items.findIndex((item) => item.id === menuFor.id) : -1
  const menuActions: EntryAction[] = !menuFor || menuIndex < 0 ? [] : [
    ...entryMoves(menuIndex, items.length).map((entry) => ({
      label: t(entry.label),
      onPress: () => {
        closeMenu(menuFor)
        void move(menuIndex, entry.to)
      },
    })),
    {
      label: t('common.remove'),
      onPress: () => {
        closeMenu(items[menuIndex + 1] ?? items[menuIndex - 1])
        void remove(menuFor.id)
      },
    },
  ]

  return (
    <OverlayScreen
      style={styles.root}
      overlay={menuFor && menuIndex >= 0 && <EntryMenu title={menuFor.title} actions={menuActions} onClose={() => closeMenu(menuFor)} />}
    >
      <FocusRow style={styles.header}>
        <Txt variant="display" numberOfLines={1} style={styles.title}>
          {title}
        </Txt>
        <NowPlayingChip />
      </FocusRow>
      {error !== '' && <ErrorView message={error} onRetry={load} onBack={onBack} />}
      {loading ? (
        <SkeletonGrid columns={columns} />
      ) : items.length === 0 ? (
        error === '' && (
          <View style={styles.empty}>
            <Txt variant="secondary">{t('watchlist.emptyList')}</Txt>
            <FocusButton label={t('common.back')} onPress={onBack} hasTVPreferredFocus={!settling} style={styles.onColumn} />
          </View>
        )
      ) : (
        <PosterGrid
          key={focusAt?.turn ?? 0}
          items={items}
          columns={columns}
          rowHeight={rowHeight}
          square={hasSquareCover}
          initialIndex={focusAt?.index ?? initialIndex}
          initialFocus={!menuFor && !settling}
          onFocusIndexChange={onFocusIndexChange}
          onOpenMedia={(item) => {
            remember({ items, owner })
            onOpenMedia(item)
          }}
          onLongPressMedia={owner ? setMenuFor : undefined}
        />
      )}
      <Notice message={notice} tone="error" />
    </OverlayScreen>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: pagePadding, paddingVertical: space.xxl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  title: { flexShrink: 1, marginRight: space.xl },
  empty: { alignItems: 'flex-start', gap: space.lg },
  onColumn: { marginLeft: 0 },
})
