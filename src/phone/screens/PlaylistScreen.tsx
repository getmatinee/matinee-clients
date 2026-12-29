// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One playlist or the favourite tracks, offline from the downloaded copy

import { useCallback, useMemo, useState } from 'react'
import { FlatList, Pressable, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { FAVORITES_ID, getFavoriteTracks, removePlaylistTrack, reorderPlaylist } from '../../api'
import { AUDIO_QUALITY_KBPS, useAudioPreferences, useMusicPlayer } from '../../audio'
import { formatDuration } from '../../format'
import { t } from '../../i18n'
import {
  estimateDownloadBytes,
  filesToFetch,
  formatBytes,
  getCoverSnapshot,
  playlistDownloadRequest,
  requestPlaylistSync,
  totalBytes,
  useCatalogItems,
  useLocalArtwork,
  useOfflineItem,
  useOnline,
  type DownloadedItem,
  type DownloadRequest,
} from '../../offline'
import {
  coverChoices,
  deleteCollection,
  getPlaylistDetail,
  playableTracks,
  removeGhostTrack,
  renameCollection,
  setCollectionPublic,
  setPlaylistCover,
  toMusicTrack,
  type GhostTrack,
  type PlaylistEntry,
  type PlaylistRow,
  type RawTrack,
} from '../api/collections'
import { countText } from '../../countText'
import { mergePlaylistRows, playlistOrderEntries, withRowPositions } from '../../playlistRows'
import { moveItem } from '../../reorder'
import { confirm, showToast } from '../feedback'
import type { RootScreenProps } from '../navigation'
import { radius, space } from '../theme'
import { useColors } from '../ThemeContext'
import ActionRow, { actionTile } from '../components/ActionRow'
import Artwork from '../components/Artwork'
import Button from '../components/Button'
import DownloadButton from '../components/DownloadButton'
import CollectionCover from '../components/account/CollectionCover'
import MenuSheet, { type MenuAction } from '../components/account/MenuSheet'
import NameSheet from '../components/account/NameSheet'
import ShareSheet from '../components/account/ShareSheet'
import DragList, { type DragRow } from '../components/collections/DragList'
import IconButton from '../components/IconButton'
import ListRow from '../components/ListRow'
import Screen, { useRefreshColors } from '../components/Screen'
import Sheet from '../components/Sheet'
import { ErrorState, Loading, OfflineState } from '../components/StateView'
import Txt from '../components/Txt'
import { HeroActions } from '../components/audio/AudioHero'
import NowPlayingBars from '../components/audio/NowPlayingBars'
import { useStartPlayback } from '../components/audio/useStartPlayback'
import { asksBeforeStart, offlinePlaylistRows, tracksConfirmText, type OfflineTrackRow } from '../components/collections/collectionRules'
import { startDownload } from '../components/downloads/EpisodeDownloadRow'

function rowKey(row: PlaylistRow): string {
  return row.kind === 'ghost' ? `ghost-${row.ghost.id}` : row.track.media_file_id
}

function trackTrailing(current: boolean, playing: boolean, seconds?: number) {
  return (
    <View style={styles.trailing}>
      {current ? <NowPlayingBars playing={playing} /> : null}
      {seconds ? <Txt variant="caption" tabular>{formatDuration(seconds)}</Txt> : null}
    </View>
  )
}

// Favorites can run to thousands of tracks, so a tap that fetches them names the count and the size first
function AskingDownloadTile({ download }: { download: DownloadRequest }) {
  const downloads = useCatalogItems()
  const item = downloads.find((entry) => entry.mediaId === download.mediaId)
  const fetching = useMemo(() => filesToFetch(download, downloads), [download, downloads])
  const [estimating, setEstimating] = useState(false)
  if (!asksBeforeStart(item, fetching)) return <DownloadButton request={download} tile />

  const start = async () => {
    setEstimating(true)
    const sizes = await estimateDownloadBytes(fetching)
    setEstimating(false)
    const text = tracksConfirmText(fetching.length, sizes === null ? null : formatBytes(totalBytes(sizes)))
    if (text && !(await confirm({ title: download.title, message: t(text.key, text.vars), confirmLabel: t('common.download') }))) return
    startDownload(download)
  }

  return <Button label={t('common.download')} icon="download" kind="secondary" tile busy={estimating} style={actionTile} onPress={() => void start()} />
}

function PlaylistActions({ onPlay, canPlay, download, asks, synced }: {
  onPlay: () => void
  canPlay: boolean
  download: DownloadRequest | null
  asks: boolean
  synced: boolean
}) {
  return (
    <HeroActions>
      <Button label={t('common.play')} icon="play" onPress={onPlay} disabled={!canPlay} />
      {download ? (
        <ActionRow>
          {asks ? <AskingDownloadTile download={download} /> : <DownloadButton request={download} tile />}
        </ActionRow>
      ) : null}
      {synced ? <Txt variant="caption" style={styles.center}>{t('offline.playlistHint')}</Txt> : null}
    </HeroActions>
  )
}

function DeviceTrack({ row, current, playing, onPress }: { row: OfflineTrackRow; current: boolean; playing: boolean; onPress?: () => void }) {
  const cover = useLocalArtwork(getCoverSnapshot(row.track.album_id))
  return (
    <ListRow
      title={row.track.track_title}
      subtitle={[row.track.artist, row.track.album_title].filter(Boolean).join(', ')}
      leading={<Artwork uri={cover} title={row.track.track_title} shape="cover" width={44} />}
      trailing={trackTrailing(current, playing, row.track.duration_seconds)}
      onPress={onPress}
      disabled={!onPress}
    />
  )
}

// Downloaded copy played from the device, without the actions that need the server
function DevicePlaylist({ item, isFavorites, audioKbps }: { item: DownloadedItem; isFavorites: boolean; audioKbps: number }) {
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const { currentTrack, isPlaying } = useMusicPlayer()
  const { playTracks } = useStartPlayback()
  const cover = useLocalArtwork(item.artwork.poster)
  const name = isFavorites ? t('favorites.title') : item.title
  const rows = useMemo(() => offlinePlaylistRows(item), [item])
  const queue = useMemo(() => rows.flatMap((row) => (row.queueIndex === null ? [] : [toMusicTrack(row.track)])), [rows])
  const download = useMemo(
    () => playlistDownloadRequest({ id: item.mediaId, name }, rows.map((row) => row.track), { audioKbps }),
    [item.mediaId, name, rows, audioKbps],
  )
  const coverWidth = Math.min(200, Math.round(width * 0.5))

  const play = (startIndex = 0) => {
    if (queue.length > 0) playTracks(queue, startIndex)
  }

  return (
    <Screen title="" scroll={false} padded={false}>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.track.media_file_id}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
        ListHeaderComponent={
          <View style={styles.header}>
            {cover ? (
              <Artwork uri={cover} title={name} shape="cover" width={coverWidth} />
            ) : (
              <CollectionCover title={name} shape="cover" width={coverWidth} icon={isFavorites ? 'heart' : 'music'} />
            )}
            <Txt variant="pageTitle" accessibilityRole="header" style={styles.center}>{name}</Txt>
            <Txt variant="caption" style={styles.center}>{countText(t, 'tracks', rows.length)}</Txt>
            <PlaylistActions onPlay={() => play(0)} canPlay={queue.length > 0} download={download} asks={isFavorites} synced />
          </View>
        }
        ListEmptyComponent={
          <Txt variant="secondary" style={styles.empty}>
            {isFavorites ? t('favorites.empty') : t('playlists.noTracks')}
          </Txt>
        }
        renderItem={({ item: row }) => {
          const index = row.queueIndex
          return (
            <DeviceTrack
              row={row}
              current={currentTrack?.mediaFileId === row.track.media_file_id}
              playing={isPlaying}
              onPress={index === null ? undefined : () => play(index)}
            />
          )
        }}
      />
    </Screen>
  )
}

export default function PlaylistScreen({ navigation, route }: RootScreenProps<'Playlist'>) {
  const { playlistId, title } = route.params
  const isFavorites = playlistId === FAVORITES_ID
  const colors = useColors()
  const refreshColors = useRefreshColors()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const online = useOnline()
  const stored = useOfflineItem(playlistId)
  const held = stored?.mediaType === 'playlist' ? stored : undefined
  const { downloadQuality } = useAudioPreferences()
  const audioKbps = AUDIO_QUALITY_KBPS[downloadQuality]
  const { currentTrack, isPlaying } = useMusicPlayer()
  const { playTracks } = useStartPlayback()
  const [playlist, setPlaylist] = useState<PlaylistEntry | null>(null)
  const [tracks, setTracks] = useState<RawTrack[]>([])
  const [ghosts, setGhosts] = useState<GhostTrack[]>([])
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [coverOpen, setCoverOpen] = useState(false)
  const [coverBusy, setCoverBusy] = useState(false)
  const [removing, setRemoving] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      if (isFavorites) {
        const favorites = await getFavoriteTracks()
        setPlaylist({ id: FAVORITES_ID, name: t('favorites.title'), is_public: false, owner: false, track_count: favorites.length })
        setTracks(favorites)
        setGhosts([])
      } else {
        const detail = await getPlaylistDetail(playlistId)
        setPlaylist(detail.playlist)
        setTracks(detail.tracks)
        setGhosts(detail.ghosts)
      }
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [playlistId, isFavorites])

  useFocusEffect(useCallback(() => {
    if (online) void load()
  }, [load, online]))

  const refresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  const rows = useMemo(() => mergePlaylistRows(tracks, ghosts), [tracks, ghosts])
  const playable = useMemo(() => playableTracks(tracks), [tracks])
  const choices = useMemo(() => coverChoices(tracks), [tracks])
  const download = useMemo(() => (playlist ? playlistDownloadRequest(playlist, tracks, { audioKbps }) : null), [playlist, tracks, audioKbps])

  const play = (startIndex = 0) => {
    if (playable.length === 0) return
    playTracks(playable.map(toMusicTrack), startIndex)
  }

  const busyWhile = async (id: string, work: () => Promise<void>) => {
    if (removing.has(id)) return
    setRemoving((prev) => new Set(prev).add(id))
    try {
      await work()
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
    } finally {
      setRemoving((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }

  const removeTrack = (fileId: string) => busyWhile(fileId, async () => {
    await removePlaylistTrack(playlistId, fileId)
    setTracks((prev) => prev.filter((track) => track.media_file_id !== fileId))
    void requestPlaylistSync(playlistId)
  })

  const removeGhost = (ghostId: string) => busyWhile(ghostId, async () => {
    await removeGhostTrack(playlistId, ghostId)
    setGhosts((prev) => prev.filter((ghost) => ghost.id !== ghostId))
  })

  // Shown at once and stored behind it. A refused order is replaced by what the server holds
  const move = (from: number, to: number) => {
    const next = moveItem(rows, from, to)
    const ordered = withRowPositions(next)
    setTracks(ordered.tracks)
    setGhosts(ordered.ghosts)
    void (async () => {
      try {
        await reorderPlaylist(playlistId, playlistOrderEntries(next))
        void requestPlaylistSync(playlistId)
      } catch {
        showToast(t('common.changeSaveFailed'), 'error')
        void load()
      }
    })()
  }

  const rename = async (name: string) => {
    if (!playlist) return false
    try {
      await renameCollection('playlists', playlist, name)
      setPlaylist({ ...playlist, name })
      void requestPlaylistSync(playlist.id)
      return true
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
      return false
    }
  }

  const togglePublic = async () => {
    if (!playlist) return
    try {
      await setCollectionPublic('playlists', playlist, !playlist.is_public)
      setPlaylist({ ...playlist, is_public: !playlist.is_public })
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
    }
  }

  const chooseCover = async (url: string) => {
    if (!playlist || coverBusy) return
    setCoverBusy(true)
    try {
      await setPlaylistCover(playlist, url)
      setPlaylist({ ...playlist, cover_url: url || null })
      setCoverOpen(false)
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
    } finally {
      setCoverBusy(false)
    }
  }

  const remove = async () => {
    if (!playlist) return
    const ok = await confirm({
      title: t('playlists.deleteConfirm', { name: playlist.name }),
      confirmLabel: t('common.delete'),
      destructive: true,
    })
    if (!ok) return
    try {
      await deleteCollection('playlists', playlist.id)
      void requestPlaylistSync(playlist.id)
      navigation.goBack()
    } catch {
      showToast(t('common.changeSaveFailed'), 'error')
    }
  }

  if (held && (!online || (playlist === null && failed))) {
    return <DevicePlaylist item={held} isFavorites={isFavorites} audioKbps={audioKbps} />
  }

  const owner = Boolean(playlist?.owner)
  const actions: MenuAction[] = playlist && owner ? [
    { label: t('common.edit'), icon: 'edit-2', onPress: () => setEditing(true) },
    { label: t('common.rename'), icon: 'type', onPress: () => setRenameOpen(true) },
    { label: t('playlists.setCover'), icon: 'image', onPress: () => setCoverOpen(true) },
    { label: t('share.share'), icon: 'share-2', onPress: () => setShareOpen(true) },
    { label: playlist.is_public ? t('share.makePrivate') : t('share.makePublic'), icon: 'globe', onPress: () => void togglePublic() },
    { label: t('playlists.deletePlaylist'), icon: 'trash-2', danger: true, onPress: () => void remove() },
  ] : []

  const coverWidth = Math.min(200, Math.round(width * 0.5))
  const choiceWidth = Math.floor((width - space.lg * 2 - space.md * 2) / 3) - 4
  const count = tracks.length + ghosts.length

  // Synced playlists follow the order of their source, and the favorites are ordered by the day they were added
  const canReorder = owner && !isFavorites && !playlist?.synced

  const editRow = (row: PlaylistRow): DragRow => {
    const entry = row.kind === 'ghost'
      ? { id: row.ghost.id, title: row.ghost.title, artist: row.ghost.artist, cover: null, state: t('playlists.unavailable') }
      : {
          id: row.track.media_file_id,
          title: row.track.track_title,
          artist: row.track.artist,
          cover: row.track.poster_url,
          state: row.kind === 'gone' ? t('playlists.unavailable') : row.track.album_title,
        }
    return {
      id: entry.id,
      title: entry.title,
      subtitle: [entry.artist, entry.state].filter(Boolean).join(', '),
      art: <Artwork path={entry.cover} title={entry.title} shape="cover" width={44} />,
    }
  }

  const removeRow = (id: string) => void (ghosts.some((ghost) => ghost.id === id) ? removeGhost(id) : removeTrack(id))

  const renderRow = (row: PlaylistRow, index: number) => {
    if (row.kind === 'ghost') {
      return (
        <ListRow
          title={row.ghost.title}
          subtitle={[row.ghost.artist, t('playlists.unavailable'), row.ghost.source].filter(Boolean).join(', ')}
          leading={<Txt variant="caption" tabular style={styles.index}>{index + 1}</Txt>}
          disabled
        />
      )
    }
    const track = row.track
    const gone = row.kind === 'gone'
    return (
      <ListRow
        title={track.track_title}
        subtitle={[track.artist, gone ? t('playlists.unavailable') : track.album_title].filter(Boolean).join(', ')}
        leading={<Artwork path={track.poster_url} title={track.track_title} shape="cover" width={44} />}
        trailing={trackTrailing(currentTrack?.mediaFileId === track.media_file_id, isPlaying, track.duration_seconds)}
        onPress={row.kind === 'track' ? () => play(row.queueIndex) : undefined}
        disabled={gone}
      />
    )
  }

  return (
    <Screen
      title={playlist ? (editing ? playlist.name : '') : title ?? t('common.playlists')}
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
      {playlist === null ? (
        !online ? (
          <OfflineState onDownloads={() => navigation.navigate('Tabs', { screen: 'Downloads' })} />
        ) : failed ? (
          <ErrorState message={t('playlists.loadFailed')} onRetry={() => void load()} />
        ) : (
          <Loading />
        )
      ) : editing ? (
        <DragList
          rows={rows.map(editRow)}
          busy={removing}
          onMove={canReorder ? move : undefined}
          onRemove={removeRow}
          empty={<Txt variant="secondary" style={styles.empty}>{t('playlists.noTracks')}</Txt>}
        />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={rowKey}
          contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} {...refreshColors} />}
          ListHeaderComponent={
            <View style={styles.header}>
              <CollectionCover
                urls={tracks.map((track) => track.poster_url)}
                override={playlist.cover_url}
                title={playlist.name}
                shape="cover"
                width={coverWidth}
                icon={isFavorites ? 'heart' : 'music'}
              />
              <Txt variant="pageTitle" accessibilityRole="header" style={styles.center}>{playlist.name}</Txt>
              {playlist.description ? <Txt variant="secondary" style={styles.center}>{playlist.description}</Txt> : null}
              <Txt variant="caption" style={styles.center}>
                {[
                  countText(t, 'tracks', count),
                  playlist.owner || isFavorites ? '' : t('share.sharedTag'),
                  playlist.is_public ? t('share.publicTag') : '',
                ].filter(Boolean).join(', ')}
              </Txt>
              <PlaylistActions onPlay={() => play(0)} canPlay={playable.length > 0} download={download} asks={isFavorites} synced={Boolean(held)} />
            </View>
          }
          ListEmptyComponent={
            <Txt variant="secondary" style={styles.empty}>
              {isFavorites ? t('favorites.empty') : t('playlists.noTracks')}
            </Txt>
          }
          renderItem={({ item, index }) => renderRow(item, index)}
        />
      )}
      <MenuSheet visible={menuOpen} title={playlist?.name} actions={actions} onClose={() => setMenuOpen(false)} />
      {playlist && owner ? (
        <>
          <NameSheet
            visible={renameOpen}
            title={t('common.rename')}
            label={t('playlists.renamePlaceholder')}
            initial={playlist.name}
            actionLabel={t('common.save')}
            onSubmit={rename}
            onClose={() => setRenameOpen(false)}
          />
          <ShareSheet visible={shareOpen} kind="playlists" targetId={playlist.id} onClose={() => setShareOpen(false)} />
          <Sheet visible={coverOpen} onClose={() => setCoverOpen(false)} title={t('playlists.setCover')}>
            {choices.length === 0 ? (
              <Txt variant="secondary" style={styles.empty}>{t('playlists.coverEmpty')}</Txt>
            ) : (
              <View style={styles.choices}>
                {choices.map((choice) => (
                  <Pressable
                    key={choice.url}
                    onPress={() => void chooseCover(choice.url)}
                    disabled={coverBusy}
                    accessibilityRole="button"
                    accessibilityLabel={choice.title}
                    accessibilityState={{ selected: playlist.cover_url === choice.url }}
                    style={[styles.choice, { borderColor: playlist.cover_url === choice.url ? colors.primary : 'transparent' }]}
                  >
                    <Artwork path={choice.url} title={choice.title} shape="cover" width={choiceWidth} />
                  </Pressable>
                ))}
              </View>
            )}
            {playlist.cover_url ? (
              <Button label={t('playlists.clearCover')} kind="secondary" busy={coverBusy} onPress={() => void chooseCover('')} style={styles.clear} />
            ) : null}
          </Sheet>
        </>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.lg },
  center: { textAlign: 'center' },
  empty: { paddingHorizontal: space.lg, paddingVertical: space.md },
  index: { width: 44, textAlign: 'center' },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: space.sm },

  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.md },
  choice: { borderWidth: 2, borderRadius: radius.card + 2 },
  clear: { marginHorizontal: space.lg, marginBottom: space.md },
})
