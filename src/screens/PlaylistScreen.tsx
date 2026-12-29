// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One playlist and its tracks

import { useRef, useEffect, useMemo, useState } from 'react'
import { FlatList, StyleSheet, View } from 'react-native'
import { FAVORITES_ID, getFavoriteTracks, getPlaylist, removePlaylistTrack, reorderPlaylist, MusicTrack, type PlaylistDetail } from '../api'
import EntryMenu, { type EntryAction } from '../components/EntryMenu'
import ErrorView from '../components/ErrorView'
import FocusButton from '../components/FocusButton'
import FocusGuide from '../components/FocusGuide'
import FocusRow from '../components/FocusRow'
import Notice from '../components/Notice'
import NowPlayingChip from '../components/NowPlayingChip'
import OverlayScreen from '../components/OverlayScreen'
import { Skeleton } from '../components/Skeleton'
import TrackRow, { TRACK_ROW_HEIGHT } from '../components/TrackRow'
import { t } from '../i18n'
import { entryMoves } from '../entryMoves'
import { moveItem } from '../reorder'
import { makeScreenCache } from '../screenCache'
import { useFirstFocusClaim } from '../hooks/useFirstFocusClaim'
import { useFlashMessage } from '../hooks/useFlashMessage'
import { useFocusPulse } from '../hooks/useFocusPulse'
import { useOpenedRow, useSettledFocus } from '../hooks/useListFocus'
import { pagePadding } from '../layout'
import { focus, space } from '../theme'
import { queueTrackOf, type QueueTrack } from '../queueTrack'
import Txt from '../components/Txt'

const playlistCacheStore = makeScreenCache<string, PlaylistDetail>()
const openedTrackStore = makeScreenCache<string, string>()

// The favorite tracks have no playlist row, so the entry is made up around them. It belongs to nobody, which leaves out the menu that removes and moves
async function loadPlaylist(playlistId: string, title: string): Promise<PlaylistDetail> {
  if (playlistId !== FAVORITES_ID) return getPlaylist(playlistId)
  const tracks = await getFavoriteTracks()
  return { playlist: { id: FAVORITES_ID, name: title, owner: false, track_count: tracks.length, contains: false }, tracks, ghosts: [] }
}

export default function PlaylistScreen({
  playlistId,
  title,
  onPlay,
  onBack,
}: {
  playlistId: string
  title: string
  onPlay: (queue: QueueTrack[], startIndex: number) => void
  onBack: () => void
}) {
  const playlistCache = useRef(playlistCacheStore.scope()).current

  const [tracks, setTracks] = useState<MusicTrack[]>(() => playlistCache.read(playlistId)?.tracks ?? [])
  const [ghosts, setGhosts] = useState<{ id: string; title: string }[]>(
    () => playlistCache.read(playlistId)?.ghosts ?? [],
  )
  const [loading, setLoading] = useState(() => playlistCache.read(playlistId) == null)
  const [error, setError] = useState('')
  const [owner, setOwner] = useState(() => Boolean(playlistCache.read(playlistId)?.playlist.owner))
  const [synced, setSynced] = useState(() => Boolean(playlistCache.read(playlistId)?.playlist.synced))
  const [notice, flash] = useFlashMessage()
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [focusing, pulseFocus] = useFocusPulse()
  const [opened, rememberTrack] = useOpenedRow(openedTrackStore, playlistId)
  const listRef = useRef<FlatList>(null)
  const request = useRef(0)

  const claimFocus = useFirstFocusClaim(tracks.length > 0)

  const load = async () => {
    const ticket = ++request.current
    setLoading(playlistCache.read(playlistId) == null)
    setError('')
    try {
      const detail = await loadPlaylist(playlistId, title)
      if (ticket !== request.current) return
      playlistCache.write(playlistId, detail)
      setTracks(detail.tracks)
      setGhosts(detail.ghosts)
      setOwner(detail.playlist.owner)
      setSynced(Boolean(detail.playlist.synced))
    } catch {
      // The cached tracks on screen are worth more than the error that failed to refresh them
      if (ticket === request.current && !playlistCache.read(playlistId)) setError(t('playlists.loadFailed'))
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
  }, [playlistId, title])

  // Gone files keep their row but lose their place in the queue, so nothing can jump to them
  const rows = useMemo(() => {
    let queueIndex = 0
    return tracks.map((track) => ({
      queueTrack: queueTrackOf(track),
      unavailable: Boolean(track.unavailable),
      queueIndex: track.unavailable ? -1 : queueIndex++,
    }))
  }, [tracks])

  const queue: QueueTrack[] = useMemo(
    () => rows.filter((row) => !row.unavailable).map((row) => row.queueTrack),
    [rows],
  )

  const [settling, focusTrack] = useSettledFocus(({ id, scroll }: { id?: string; scroll: boolean }) => {
    const index = tracks.findIndex((track) => track.media_file_id === id)
    if (id == null || index < 0) return
    if (scroll) listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
    setFocusId(id)
    pulseFocus()
  })

  useEffect(() => {
    if (opened) focusTrack({ id: opened, scroll: true })
  }, [opened, focusTrack])

  const show = (next: MusicTrack[]) => {
    setTracks(next)
    const cached = playlistCache.read(playlistId)
    if (cached) playlistCache.write(playlistId, { ...cached, tracks: next })
  }

  // Answers still under way do not know the change, so none of them may replace what it puts on screen
  const change = async (id: string, next: MusicTrack[], save: Promise<unknown>) => {
    request.current++
    show(next)
    try {
      await save
    } catch {
      flash(t('common.changeSaveFailed'))
      show(tracks)
      focusTrack({ id, scroll: true })
      void load()
    }
  }

  const remove = (id: string) => change(id, tracks.filter((track) => track.media_file_id !== id), removePlaylistTrack(playlistId, id))

  // Ghost tracks are not rows here, and the server leaves every entry the order does not name on its place
  const move = (id: string, from: number, to: number) => {
    const next = moveItem(tracks, from, to)
    return change(id, next, reorderPlaylist(playlistId, next.map((track) => ({ track_id: track.media_file_id }))))
  }

  const closeMenu = (focusOn: string | undefined, scroll = false) => {
    setMenuFor(null)
    focusTrack({ id: focusOn, scroll })
  }

  const menuAt = tracks.findIndex((track) => track.media_file_id === menuFor)
  const menuTrack = menuAt < 0 ? undefined : tracks[menuAt]
  // Synced playlists follow the order of their source, so they offer no moves
  const menuActions: EntryAction[] = !menuTrack ? [] : [
    ...(synced ? [] : entryMoves(menuAt, tracks.length)).map((entry) => ({
      label: t(entry.label),
      onPress: () => {
        closeMenu(menuTrack.media_file_id, true)
        void move(menuTrack.media_file_id, menuAt, entry.to)
      },
    })),
    {
      label: t('common.remove'),
      onPress: () => {
        closeMenu(tracks[menuAt + 1]?.media_file_id ?? tracks[menuAt - 1]?.media_file_id)
        void remove(menuTrack.media_file_id)
      },
    },
  ]

  return (
    <OverlayScreen
      style={styles.root}
      overlay={menuTrack && <EntryMenu title={menuTrack.track_title} actions={menuActions} onClose={() => closeMenu(menuTrack.media_file_id)} />}
    >
      <FocusRow style={styles.header}>
        <Txt variant="display" numberOfLines={1} style={styles.title}>
          {title}
        </Txt>
        <NowPlayingChip />
      </FocusRow>
      {error !== '' && <ErrorView message={error} onRetry={load} onBack={onBack} />}
      {loading ? (
        <View style={styles.skeletons}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} style={styles.skeletonRow} />
          ))}
        </View>
      ) : queue.length === 0 ? (
        error === '' && (
          <View style={styles.empty}>
            <Txt variant="secondary">{t(playlistId === FAVORITES_ID ? 'tv.favoritesEmpty' : 'playlists.noTracks')}</Txt>
            <FocusButton label={t('common.back')} onPress={onBack} hasTVPreferredFocus={!settling} style={styles.onColumn} />
          </View>
        )
      ) : (
        <>
          <View style={styles.actions}>
            <FocusButton
              icon="play-arrow"
              label={t('common.play')}
              primary
              hasTVPreferredFocus={claimFocus && !opened}
              onPress={() => onPlay(queue, 0)}
            />
          </View>
          <FocusGuide style={styles.listWrap}>
            <FlatList
              ref={listRef}
              data={rows}
              keyExtractor={(row) => row.queueTrack.mediaFileId}
              getItemLayout={(_, index) => ({
                length: TRACK_ROW_HEIGHT,
                offset: TRACK_ROW_HEIGHT * index,
                index,
              })}
              renderItem={({ item, index }) => (
                <TrackRow
                  track={item.queueTrack}
                  number={index + 1}
                  unavailable={item.unavailable}
                  hasTVPreferredFocus={focusing && focusId === item.queueTrack.mediaFileId}
                  onPress={() => {
                    rememberTrack(item.queueTrack.mediaFileId)
                    onPlay(queue, item.queueIndex)
                  }}
                  secondary={owner ? { label: t('common.moreActions'), onPress: () => setMenuFor(item.queueTrack.mediaFileId) } : undefined}
                />
              )}
            />
          </FocusGuide>
        </>
      )}
      {ghosts.length > 0 && (
        <Txt variant="caption" style={styles.ghosts}>
          {t('playlists.ghostTracks', { count: String(ghosts.length) })}
        </Txt>
      )}
      <Notice message={notice} tone="error" />
    </OverlayScreen>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: pagePadding, paddingVertical: space.xxl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  title: { flexShrink: 1, marginRight: space.xl },
  // The Play button sits on the text column, since every grown control keeps its clearance on both sides
  actions: { flexDirection: 'row', marginBottom: space.md, marginLeft: -focus.clearance },
  listWrap: { flex: 1 },
  skeletons: { gap: space.sm },
  skeletonRow: { height: TRACK_ROW_HEIGHT - space.sm },
  empty: { alignItems: 'flex-start', gap: space.lg },
  onColumn: { marginLeft: 0 },
  ghosts: { marginTop: space.sm },
})
