// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Overview of the music playlists or the watch lists, a focusable row per entry plus the empty and error states

import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { FAVORITES_ID, getFavoriteTrackIds, getPlaylists, getUserLists } from '../api'
import ErrorView from '../components/ErrorView'
import FocusPressable from '../components/FocusPressable'
import FocusRow from '../components/FocusRow'
import CollectionCard from '../components/CollectionCard'
import NowPlayingChip from '../components/NowPlayingChip'
import { Skeleton } from '../components/Skeleton'
import { t } from '../i18n'
import { useOpenedRow } from '../hooks/useListFocus'
import { pagePadding } from '../layout'
import { makeScreenCache } from '../screenCache'
import { countText } from '../countText'
import { dp } from '../scale'
import { colors, radius, space, textStyles } from '../theme'
import Txt from '../components/Txt'

interface CollectionEntry {
  id: string
  name: string
  count: number
  shared: boolean
  covers?: string[]
}

// The favorite tracks stand first as on the web, once there are any
async function loadPlaylists(): Promise<CollectionEntry[]> {
  const [playlists, favorites] = await Promise.all([getPlaylists(), getFavoriteTrackIds().catch(() => [])])
  return [
    ...(favorites.length > 0 ? [{ id: FAVORITES_ID, name: t('favorites.title'), count: favorites.length, shared: false }] : []),
    ...playlists.map((playlist) => ({ id: playlist.id, name: playlist.name, count: playlist.track_count, shared: !playlist.owner, covers: playlist.cover_url ? [playlist.cover_url] : playlist.cover_urls })),
  ]
}

// Both keep the order the server sends, which is the order the web shows, with what other accounts share after the own entries
const KINDS = {
  playlists: {
    title: 'common.playlists',
    count: 'tracks',
    icon: 'queue-music',
    none: 'playlists.none',
    empty: 'tv.playlistsHint',
    failed: 'playlists.loadFailed',
    load: loadPlaylists,
  },
  watchlist: {
    title: 'common.watchlists',
    count: 'titles',
    icon: 'bookmark-border',
    none: 'addToList.empty',
    empty: 'tv.watchlistsHint',
    failed: 'watchlist.loadFailed',
    load: async (): Promise<CollectionEntry[]> =>
      (await getUserLists()).map((list) => ({ id: list.id, name: list.name, count: list.item_count, shared: !list.owner, covers: list.cover_urls })),
  },
} as const

const GAP = space.lg
const CARD_WIDTH = dp(150)

const openedEntryStore = makeScreenCache<keyof typeof KINDS, string>()

export default function CollectionScreen({
  kind,
  onOpen,
  onBack,
}: {
  kind: keyof typeof KINDS
  onOpen: (id: string, name: string) => void
  onBack: () => void
}) {
  const [entries, setEntries] = useState<CollectionEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [opened, rememberEntry] = useOpenedRow(openedEntryStore, kind)
  const collection = KINDS[kind]
  const focusAt = Math.max(0, entries.findIndex((entry) => entry.id === opened))

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    collection
      .load()
      .then((list) => {
        if (alive) setEntries(list)
      })
      .catch(() => {
        if (alive) setError(t(collection.failed))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [collection, attempt])

  return (
    <View style={styles.root}>
      <FocusRow style={styles.header}>
        <Txt variant="display" numberOfLines={1} style={styles.title}>
          {t(collection.title)}
        </Txt>
        <NowPlayingChip />
      </FocusRow>
      {error !== '' ? (
        <ErrorView message={error} onRetry={() => setAttempt((n) => n + 1)} onBack={onBack} />
      ) : loading ? (
        <View style={styles.list}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} style={styles.skeletonRow} />
          ))}
        </View>
      ) : (
        <View style={styles.scroll}>
          <ScrollView contentContainerStyle={styles.grid}>
            {entries.map((entry, index) => (
              <CollectionCard
                key={entry.id}
                name={entry.name}
                detail={[countText(t, collection.count, entry.count), entry.shared ? t('share.sharedTag') : ''].filter(Boolean).join(', ')}
                covers={entry.covers}
                icon={entry.id === FAVORITES_ID ? 'favorite' : collection.icon}
                width={CARD_WIDTH}
                hasTVPreferredFocus={index === focusAt}
                onPress={() => {
                  rememberEntry(entry.id)
                  onOpen(entry.id, entry.name)
                }}
              />
            ))}
          </ScrollView>
          {entries.every((entry) => entry.id === FAVORITES_ID) && (
            <View pointerEvents="box-none" style={styles.emptyArea}>
              {/* Holds the focus of the remote, which needs a place on a page without a single card */}
              <FocusPressable ring={false} focusable={entries.length === 0} hasTVPreferredFocus={entries.length === 0} style={styles.empty}>
                <MaterialIcons name={collection.icon} size={dp(40)} color={colors.textMuted} />
                <Txt variant="section">{t(collection.none)}</Txt>
                <Txt variant="secondary" style={styles.emptyText}>{t(collection.empty)}</Txt>
              </FocusPressable>
            </View>
          )}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: pagePadding, paddingVertical: space.xxl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.xl },
  title: { flexShrink: 1, marginRight: space.xl },
  list: { gap: space.sm, paddingBottom: space.xl },
  skeletonRow: { height: textStyles.body.lineHeight + 2 * space.sm, borderRadius: radius.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingTop: space.md, paddingBottom: space.xl, paddingHorizontal: pagePadding },
  // Reaches the screen edge, so the frame of the first card is not cut
  scroll: { flex: 1, marginHorizontal: -pagePadding },
  emptyArea: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', gap: space.sm },
  emptyText: { maxWidth: dp(460), textAlign: 'center' },
})
