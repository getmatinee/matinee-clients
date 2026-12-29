// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Album and audiobook page, the cover, facts and actions beside the track list over a blurred copy of the cover

import { useRef, useEffect, useMemo, useState } from 'react'
import { FlatList, Image, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { assetUrl, getMediaDetail, getMediaPlaybackState, setWatched, MediaFilePlaybackState, MediaItem } from '../api'
import { t } from '../i18n'
import { allFilesUnavailable, fileUnavailable } from '../mediaFiles'
import { resumePosition } from '../playbackProgress'
import { countDiscs, sortAlbumFiles, startsNewDisc, trackTitleFromFile } from '../albumFiles'
import { colors, focus, radius, space, textStyles } from '../theme'
import ErrorView from '../components/ErrorView'
import { formatDuration, releaseYear } from '../format'
import FocusButton from '../components/FocusButton'
import FocusGuide from '../components/FocusGuide'
import FocusRow from '../components/FocusRow'
import { Fade } from '../components/motion'
import NowPlayingChip from '../components/NowPlayingChip'
import Picture from '../components/Picture'
import { Skeleton } from '../components/Skeleton'
import type { QueueTrack } from '../queueTrack'
import TrackRow, { TRACK_ROW_HEIGHT } from '../components/TrackRow'
import { pagePadding, safeMarginY } from '../layout'
import { dp } from '../scale'
import { makeScreenCache } from '../screenCache'
import { useFirstFocusClaim } from '../hooks/useFirstFocusClaim'
import { useFlashMessage } from '../hooks/useFlashMessage'
import TextLink from '../components/TextLink'
import Txt from '../components/Txt'
import { countText } from '../countText'

const ROW_HEIGHT = TRACK_ROW_HEIGHT
const COVER_FLOOR = dp(180)
const COVER_MAX = dp(300)
const OVERVIEW_RESERVE = space.lg + 3 * textStyles.caption.lineHeight
const HEADER_HEIGHT = dp(40)
const LIST_PAD = dp(8)

type ListRow = { kind: 'header'; disc: number } | { kind: 'track'; track: QueueTrack; position: number }

const albumCacheStore = makeScreenCache<string, MediaItem>()

export default function AlbumScreen({
  mediaId,
  onBack,
  onPlay,
  onOpenArtist,
}: {
  mediaId: string
  onBack: () => void
  onPlay: (queue: QueueTrack[], startIndex: number) => void
  onOpenArtist: (name: string) => void
}) {
  const albumCache = useRef(albumCacheStore.scope()).current

  const { height } = useWindowDimensions()
  const [album, setAlbum] = useState<MediaItem | null>(() => albumCache.read(mediaId))
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [stateByFile, setStateByFile] = useState<Record<string, MediaFilePlaybackState>>({})
  const [actionError, flashActionError] = useFlashMessage()
  const claimFocus = useFirstFocusClaim(album != null)

  const isAudiobook = album?.media_type === 'audiobook'
  const [factsHeight, setFactsHeight] = useState<number | null>(null)
  const [column, setColumn] = useState({ viewport: 0, content: 0 })
  // The column ends inside the overscan band, so the cover gets what the facts and actions leave and the overview stays out when its three lines do not fit
  const room = height - 2 * safeMarginY - (factsHeight ?? (isAudiobook ? dp(300) : dp(220)))
  const showOverview = Boolean(album?.overview) && room - OVERVIEW_RESERVE >= COVER_FLOOR
  const coverSize = Math.max(COVER_FLOOR, Math.min(COVER_MAX, showOverview ? room - OVERVIEW_RESERVE : room))
  const coverStyle = { width: coverSize, height: coverSize }

  useEffect(() => {
    let alive = true
    getMediaDetail(mediaId)
      .then((detail) => {
        if (!alive) return
        albumCache.write(mediaId, detail)
        setAlbum(detail)
      })
      .catch((err: any) => {
        // The cached copy on screen is worth more than the error that failed to refresh it
        if (alive && !albumCache.read(mediaId)) setError(err?.message || t('common.error'))
      })
    return () => {
      alive = false
    }
  }, [mediaId, attempt])

  const statesRequest = useRef(0)
  const refreshStates = () => {
    const request = ++statesRequest.current
    return getMediaPlaybackState(mediaId)
      .then((states) => {
        if (request !== statesRequest.current) return
        const map: Record<string, MediaFilePlaybackState> = {}
        for (const state of states) map[state.media_file_id] = state
        setStateByFile(map)
      })
      .catch(() => {})
  }

  useEffect(() => {
    refreshStates()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId, attempt])

  const retry = () => {
    setError('')
    setAttempt((n) => n + 1)
  }

  const files = useMemo(() => sortAlbumFiles(album?.files), [album])

  const tracks: QueueTrack[] = useMemo(
    () =>
      files.map((file) => ({
        mediaFileId: file.id,
        title: trackTitleFromFile(file),
        album: album?.title || '',
        albumId: mediaId,
        artist: file.artist,
        mediaType: album?.media_type,
        trackNumber: file.track_number ?? 0,
        discNumber: file.disc_number ?? 1,
        durationSeconds: file.duration_seconds ?? 0,
        posterUrl: album?.poster_url,
        backdropUrl: album?.backdrop_url,
        replaygainTrackGain: file.replaygain_track_gain,
        replaygainAlbumGain: file.replaygain_album_gain,
      })),
    [files, album],
  )

  const unavailableIds = useMemo(
    () => new Set(files.filter(fileUnavailable).map((file) => file.id)),
    [files],
  )

  const rows: ListRow[] = useMemo(() => {
    const multiDisc = countDiscs(files) > 1
    const result: ListRow[] = []
    tracks.forEach((track, position) => {
      if (multiDisc && startsNewDisc(files, position)) {
        result.push({ kind: 'header', disc: files[position].disc_number ?? 1 })
      }
      result.push({ kind: 'track', track, position })
    })
    return result
  }, [files, tracks])

  const rowOffsets = useMemo(() => {
    const offsets: number[] = []
    let offset = LIST_PAD
    for (const row of rows) {
      offsets.push(offset)
      offset += row.kind === 'header' ? HEADER_HEIGHT : ROW_HEIGHT
    }
    return offsets
  }, [rows])

  if (error !== '') {
    return <ErrorView message={error} onRetry={retry} onBack={onBack} fill />
  }

  if (!album) {
    return (
      <View style={styles.container}>
        <View style={styles.sidebar}>
          <Skeleton style={[styles.cover, coverStyle]} />
          <Skeleton style={{ width: dp(220), height: textStyles.section.lineHeight, marginTop: space.md }} />
          <Skeleton style={{ width: dp(120), height: textStyles.caption.lineHeight, marginTop: space.sm }} />
        </View>
        <View style={{ flex: 1, paddingRight: pagePadding, paddingVertical: space.sm, gap: space.sm }}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} style={{ height: ROW_HEIGHT - space.sm }} />
          ))}
        </View>
      </View>
    )
  }

  const cover = assetUrl(album.poster_url, 480, album.updated_at)
  const year = releaseYear(album.release_date)
  const totalSeconds = tracks.reduce((sum, track) => sum + (track.durationSeconds || 0), 0)
  const metaLine = [
    year,
    countText(t, isAudiobook ? 'chapters' : 'tracks', tracks.length),
    totalSeconds > 0 ? formatDuration(totalSeconds) : '',
  ]
    .filter(Boolean)
    .join(', ')

  const queue = tracks.filter((track) => !unavailableIds.has(track.mediaFileId))
  const startIndex = Math.max(0, queue.findIndex((track) => !stateByFile[track.mediaFileId]?.watched))
  const canResume = startIndex > 0 || resumePosition(stateByFile[queue[startIndex]?.mediaFileId]) > 0

  const playAt = (index: number) => {
    if (!queue[index]) return
    const resume = resumePosition(stateByFile[queue[index].mediaFileId])
    onPlay(
      queue.map((track, i) => (i === index ? { ...track, resumeSeconds: resume } : track)),
      index,
    )
  }

  const finished = tracks.length > 0 && tracks.every((track) => stateByFile[track.mediaFileId]?.watched)
  const toggleFinished = async () => {
    try {
      await setWatched(mediaId, !finished)
      await refreshStates()
    } catch {
      flashActionError(t('watched.updateFailed'))
    }
  }
  const toggleFileWatched = async (mediaFileId: string) => {
    try {
      await setWatched(mediaId, !stateByFile[mediaFileId]?.watched, { mediaFileId })
      await refreshStates()
    } catch {
      flashActionError(t('watched.updateFailed'))
    }
  }

  return (
    <View style={styles.container}>
      {cover && (
        <Fade visible appear pointerEvents="none" style={styles.ambiance}>
          <Image source={{ uri: cover }} style={[StyleSheet.absoluteFill, styles.ambianceCover]} resizeMode="cover" blurRadius={18} />
        </Fade>
      )}
      <FocusGuide autoFocus style={styles.sidebar}>
        {/* The column only scrolls when it is too tall. tvOS would otherwise lift the focused button and cut the cover */}
        <ScrollView
          style={styles.sidebarScroll}
          contentContainerStyle={styles.sidebarContent}
          showsVerticalScrollIndicator={false}
          scrollEnabled={column.content > column.viewport}
          onLayout={(event) => {
            const viewport = event.nativeEvent.layout.height
            setColumn((current) => (current.viewport === viewport ? current : { ...current, viewport }))
          }}
          onContentSizeChange={(_, content) => setColumn((current) => (current.content === content ? current : { ...current, content }))}
          snapToAlignment="item"
          snapToItemPadding={space.sm}
        >
          <View style={[styles.cover, coverStyle, styles.coverFrame]}>
            <Picture uri={cover} />
          </View>
          <View
            onLayout={(event) => {
              const measured = event.nativeEvent.layout.height
              setFactsHeight((current) => (current === measured ? current : measured))
            }}
          >
            <Txt variant="secondary" style={styles.preheading}>
              {t(isAudiobook ? 'mediaType.audiobook' : 'mediaType.album')}
            </Txt>
            <Txt variant="display" numberOfLines={2} style={styles.albumTitle}>
              {album.title}
            </Txt>
            {album.album_artist && !isAudiobook ? (
              <TextLink label={album.album_artist} onPress={() => onOpenArtist(album.album_artist!)} />
            ) : album.album_artist ? (
              <Txt variant="secondary" numberOfLines={1} style={styles.albumArtist}>
                {album.album_artist}
              </Txt>
            ) : null}
            {isAudiobook && album.book_series && album.book_series !== album.album_artist ? (
              <Txt variant="caption" tabular numberOfLines={1} style={styles.albumMeta}>
                {album.book_number ? `#${album.book_number} ` : ''}
                {album.book_series}
              </Txt>
            ) : null}
            {isAudiobook && album.narrator ? (
              <Txt variant="caption" tabular numberOfLines={1} style={styles.albumMeta}>
                {t('audiobook.narratedBy', { name: album.narrator })}
              </Txt>
            ) : null}
            <Txt variant="caption" tabular style={styles.albumMeta}>
              {metaLine}
            </Txt>
            {allFilesUnavailable(files) && (
              <Txt variant="caption" color="error" style={styles.albumUnavailable}>
                {t('detailCommon.filesMissing')}
              </Txt>
            )}
            <View style={styles.sidebarActions}>
              <View scrollSnapAlign="end">
                <FocusButton
                  label={
                    canResume ? t('detailCommon.resume') : t(isAudiobook ? 'audiobook.playAudiobook' : 'musicAlbum.playAlbum')
                  }
                  onPress={() => playAt(startIndex)}
                  primary
                  disabled={allFilesUnavailable(files)}
                  hasTVPreferredFocus={claimFocus}
                />
              </View>
              {isAudiobook && tracks.length > 0 && (
                <View scrollSnapAlign="end">
                  <FocusButton
                    icon={finished ? 'check-circle' : 'check'}
                    label={finished ? t('watched.markUnfinished') : t('watched.markFinished')}
                    onPress={toggleFinished}
                  />
                </View>
              )}
            </View>
          </View>
          {actionError !== '' && (
            <Txt variant="caption" color="error" style={styles.actionError}>
              {actionError}
            </Txt>
          )}
          {showOverview && (
            <Txt variant="caption" numberOfLines={3} style={styles.albumOverview}>
              {album.overview}
            </Txt>
          )}
        </ScrollView>
      </FocusGuide>
      <View style={{ flex: 1, alignSelf: 'stretch', minHeight: 0 }}>
        <FocusRow style={styles.topRow}>
          <NowPlayingChip />
        </FocusRow>
        {tracks.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Txt variant="secondary">{t('tv.musicNoTracks')}</Txt>
          </View>
        ) : (
          <FocusGuide autoFocus trapFocusRight style={{ flex: 1 }}>
            <FlatList
              data={rows}
              keyExtractor={(row) => (row.kind === 'header' ? `disc-${row.disc}` : row.track.mediaFileId)}
              contentContainerStyle={{ paddingVertical: LIST_PAD, paddingRight: pagePadding }}
              getItemLayout={(_, index) => ({
                length: rows[index]?.kind === 'header' ? HEADER_HEIGHT : ROW_HEIGHT,
                offset: rowOffsets[index] ?? 0,
                index,
              })}
              extraData={stateByFile}
              renderItem={({ item: row }) =>
                row.kind === 'header' ? (
                  <View style={styles.discHeader}>
                    <Txt variant="label">{t('musicAlbum.discN', { n: row.disc })}</Txt>
                  </View>
                ) : (
                  <TrackRow
                    track={row.track}
                    number={row.track.trackNumber || row.position + 1}
                    state={stateByFile[row.track.mediaFileId]}
                    albumArtist={album.album_artist}
                    book={isAudiobook}
                    unavailable={unavailableIds.has(row.track.mediaFileId)}
                    onPress={() => playAt(queue.indexOf(row.track))}
                    secondary={
                      isAudiobook
                        ? {
                            label: stateByFile[row.track.mediaFileId]?.watched ? t('watched.markUnwatched') : t('watched.markWatched'),
                            onPress: () => toggleFileWatched(row.track.mediaFileId),
                          }
                        : undefined
                    }
                  />
                )
              }
            />
          </FocusGuide>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, flexDirection: 'row', paddingLeft: pagePadding, paddingRight: 0, paddingTop: safeMarginY, gap: space.xxl },
  sidebar: { width: dp(300) },
  sidebarScroll: { overflow: 'visible' },
  sidebarContent: { alignItems: 'flex-start', paddingBottom: space.xl },
  ambiance: { ...StyleSheet.absoluteFill },
  ambianceCover: { opacity: 0.25 },
  // The first button sits on the text column, since every grown control keeps its clearance on both sides
  sidebarActions: { marginTop: space.lg, gap: space.md, alignItems: 'flex-start', marginLeft: -focus.clearance },
  topRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingRight: pagePadding },
  cover: { borderRadius: radius.lg },
  coverFrame: { backgroundColor: colors.surface, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  preheading: { marginTop: space.lg },
  albumTitle: { marginTop: space.xs },
  albumArtist: { marginTop: space.xs },
  albumMeta: { marginTop: space.xs },
  albumOverview: { marginTop: space.lg },
  albumUnavailable: { marginTop: space.sm },
  actionError: { marginTop: space.sm },
  discHeader: { height: HEADER_HEIGHT, justifyContent: 'flex-end', paddingBottom: space.xs, paddingHorizontal: space.lg },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingRight: pagePadding },
})
