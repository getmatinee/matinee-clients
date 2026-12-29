// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Media detail screen, the title, meta line, actions and overview anchored bottom-left over the backdrop with the rails peeking below

import { useRef, useEffect, useState } from 'react'
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import {
  assetUrl,
  getMediaDetail,
  getMediaPlaybackState,
  setWatched,
  MediaItem,
  type MediaFilePlaybackState,
} from '../api'
import { useInWatchlists } from '../hooks/useInWatchlists'
import { formatEndsAt, t } from '../i18n'
import { releaseYear } from '../format'
import { anyFileUnavailable, mediaParts, partsRuntimeSeconds } from '../mediaFiles'
import type { MediaPart } from '../partTimeline'
import { titlePlayback } from '../partPlayback'
import { colors, focus, motion, space, textStyles } from '../theme'
import { dp } from '../scale'
import ErrorView from '../components/ErrorView'
import FocusButton from '../components/FocusButton'
import FocusRow from '../components/FocusRow'
import BackdropScrim from '../components/BackdropScrim'
import CastRail from '../components/CastRail'
import ExtrasRail, { useTrailerDialog } from '../components/ExtrasRail'
import ListMenu from '../components/ListMenu'
import { CertificationBadge, GenreLinks, MetaPair, MetaRow, MetaText, RatingBadge } from '../components/MetaRow'
import OverviewBlock from '../components/OverviewBlock'
import RelatedRail from '../components/RelatedRail'
import { CrossFadeImage, Fade } from '../components/motion'
import NowPlayingChip from '../components/NowPlayingChip'
import OverlayScreen from '../components/OverlayScreen'
import { SkeletonDetail } from '../components/Skeleton'
import { pagePadding, safeMarginY, textColumnShare } from '../layout'
import { makeScreenCache } from '../screenCache'
import { useFirstFocusClaim } from '../hooks/useFirstFocusClaim'
import { useFlashMessage } from '../hooks/useFlashMessage'
import { useFocusPulse } from '../hooks/useFocusPulse'
import Txt from '../components/Txt'

const detailCacheStore = makeScreenCache<string, MediaItem>()

const OVERVIEW_LINES = 3
const RAILS_DIM = 0.35

export default function DetailScreen({
  mediaId,
  onBack,
  onPlay,
  onPlayExtra,
  onOpenPerson,
  onOpenMedia,
  onOpenGenre,
}: {
  mediaId: string
  onBack: () => void
  onPlay: (mediaFileId: string, title: string, parts: MediaPart[], artwork?: string) => void
  onPlayExtra: (extraId: string, title: string, artwork?: string) => void
  onOpenPerson: (personId: string) => void
  onOpenMedia: (item: Pick<MediaItem, 'id' | 'title' | 'media_type'>) => void
  onOpenGenre?: (libraryId: string, genre: string) => Promise<void>
}) {
  const detailCache = useRef(detailCacheStore.scope()).current

  const { width, height } = useWindowDimensions()
  const [inRails, setInRails] = useState(false)
  const [item, setItem] = useState<MediaItem | null>(() => detailCache.read(mediaId))
  const [playbackStates, setPlaybackStates] = useState<MediaFilePlaybackState[]>([])
  const [actionError, flashActionError] = useFlashMessage()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  const claimFocus = useFirstFocusClaim(item != null)
  const trailer = useTrailerDialog()
  const [listsOpen, setListsOpen] = useState(false)
  const inLists = useInWatchlists(mediaId, listsOpen)
  const [listsRefocus, pulseListsFocus] = useFocusPulse()

  // The two requests race, so the part being offered is picked once both are in rather than when either lands
  const parts = mediaParts(item)
  const playback = titlePlayback(parts, playbackStates)
  const isWatched = playback.watched

  const refreshPlayback = async () => {
    setPlaybackStates(await getMediaPlaybackState(mediaId))
  }

  useEffect(() => {
    let alive = true
    // Decoration only, so a failed lookup leaves the plain Play button
    getMediaPlaybackState(mediaId)
      .then((states) => {
        if (alive) setPlaybackStates(states)
      })
      .catch(() => {})
    getMediaDetail(mediaId)
      .then((detail) => {
        if (!alive) return
        detailCache.write(mediaId, detail)
        setItem(detail)
      })
      .catch((err: any) => {
        // The cached copy on screen is worth more than the error that failed to refresh it
        if (alive && !detailCache.read(mediaId)) setError(err?.message || t('common.error'))
      })
    return () => {
      alive = false
    }
  }, [mediaId, attempt])

  const toggleWatched = async () => {
    try {
      await setWatched(mediaId, !isWatched)
      await refreshPlayback()
    } catch {
      flashActionError(t('watched.updateFailed'))
    }
  }

  const retry = () => {
    setError('')
    setAttempt((n) => n + 1)
  }

  const openGenre = (libraryId: string, genre: string) => {
    onOpenGenre?.(libraryId, genre).catch((err: any) => flashActionError(err?.message || t('common.error')))
  }

  if (error !== '') {
    return <ErrorView message={error} onRetry={retry} onBack={onBack} fill />
  }

  if (!item) {
    return <SkeletonDetail />
  }

  const playFileId = playback.fileId
  const unavailable = anyFileUnavailable(item.files)
  const durationSeconds = partsRuntimeSeconds(parts) || (item.duration_minutes ? item.duration_minutes * 60 : 0)
  const remaining = playback.remainingSeconds ?? durationSeconds
  const year = releaseYear(item.release_date)
  const backdrop = assetUrl(item.backdrop_url, 1280, item.updated_at) || assetUrl(item.poster_url, 1280, item.updated_at)
  const leaveRails = () => setInRails(false)
  const enterRails = () => setInRails(true)
  const overlay = trailer.dialog || (listsOpen && (
    <ListMenu
      mediaId={mediaId}
      onClose={() => {
        setListsOpen(false)
        pulseListsFocus()
      }}
    />
  ))

  return (
    <OverlayScreen overlay={overlay} style={styles.container}>
      <Fade visible={!inRails} floor={RAILS_DIM} layered pointerEvents="none" style={StyleSheet.absoluteFill}>
        {backdrop && <CrossFadeImage uri={backdrop} duration={motion.picture} />}
        <BackdropScrim fadeFrom={0.35} />
      </Fade>

      {/* Focused rails scroll up only until they end inside the bottom safe margin, so their captions show and the overview above stays */}
      <ScrollView style={styles.container} contentContainerStyle={styles.content} snapToAlignment="item" snapToItemPadding={safeMarginY}>
        <View style={[styles.firstScreen, { minHeight: height - dp(236) }]}>
          <FocusRow style={styles.topRow}>
            <NowPlayingChip onFocus={leaveRails} />
          </FocusRow>
          <View style={{ maxWidth: Math.round(width * textColumnShare) }}>
            <Txt variant="hero" numberOfLines={2}>
              {item.title}
            </Txt>
            <MetaRow style={styles.metaRow}>
              {item.rating_average != null && <RatingBadge value={item.rating_average} />}
              <CertificationBadge age={item.certification_age} />
              {year !== '' && <MetaText>{year}</MetaText>}
              {durationSeconds > 0 && (
                <MetaText>{t('detailCommon.minutes', { count: Math.round(durationSeconds / 60) })}</MetaText>
              )}
              {durationSeconds > 0 && !isWatched && !playback.resuming && (
                <Txt variant="secondary" weight="medium" color="primaryLight">
                  {t('detailCommon.endsAt', { time: formatEndsAt(remaining) })}
                </Txt>
              )}
              {playback.resuming && (
                <MetaText>{t('detailCommon.remaining', { minutes: Math.max(1, Math.round(remaining / 60)) })}</MetaText>
              )}
              <GenreLinks
                genres={item.genres}
                onFocus={leaveRails}
                onOpenGenre={item.library_id && onOpenGenre ? (genre) => openGenre(item.library_id as string, genre) : undefined}
              />
              {isWatched && (
                <MetaPair>
                  <MaterialIcons name="check-circle" size={textStyles.secondary.fontSize} color={colors.primaryLight} />
                  <Txt variant="secondary" weight="medium" color="primaryLight">
                    {t('detailCommon.watched')}
                  </Txt>
                </MetaPair>
              )}
            </MetaRow>

            {unavailable && (
              <Txt variant="secondary" color="error" style={styles.unavailable}>
                {t('detailCommon.filesMissing')}
              </Txt>
            )}

            <OverviewBlock text={item.overview} lines={OVERVIEW_LINES} onFocus={leaveRails} />

            <FocusRow style={styles.buttons}>
              {playFileId && !unavailable && (
                <FocusButton
                  icon="play-arrow"
                  label={playback.resuming ? t('detailCommon.resume') : t('common.play')}
                  onPress={() => onPlay(playFileId, item.title, parts, item.backdrop_url || item.poster_url)}
                  onFocus={leaveRails}
                  primary
                  hasTVPreferredFocus={claimFocus}
                />
              )}
              {parts.length > 0 && (
                <FocusButton
                  icon={isWatched ? 'check-circle' : 'check'}
                  label={isWatched ? t('watched.markUnwatched') : t('watched.markWatched')}
                  onPress={() => toggleWatched()}
                  onFocus={leaveRails}
                  hasTVPreferredFocus={claimFocus && unavailable}
                />
              )}
              <FocusButton
                icon={inLists ? 'playlist-add-check' : 'playlist-add'}
                label={t(inLists ? 'addToList.inLists' : 'addToList.add')}
                onPress={() => setListsOpen(true)}
                onFocus={leaveRails}
                hasTVPreferredFocus={listsRefocus || (claimFocus && parts.length === 0)}
              />
            </FocusRow>
            {actionError !== '' && (
              <Txt variant="caption" color="error" style={styles.actionError}>
                {actionError}
              </Txt>
            )}
          </View>
        </View>

        <View style={styles.rails}>
          <View scrollSnapAlign="end">
            <CastRail mediaId={mediaId} title={t('mediaExtra.cast')} onOpenPerson={onOpenPerson} onItemFocus={enterRails} />
          </View>
          <View scrollSnapAlign="end">
            <ExtrasRail
              mediaId={mediaId}
              artwork={item.backdrop_url || item.poster_url}
              version={item.updated_at}
              onPlay={(extra, label) => onPlayExtra(extra.id, label, item.backdrop_url || item.poster_url)}
              onOpenTrailer={trailer.open}
              onItemFocus={enterRails}
              focusTrailer={trailer.refocus}
            />
          </View>
          <View scrollSnapAlign="end">
            <RelatedRail mediaId={mediaId} onOpenMedia={onOpenMedia} onItemFocus={enterRails} />
          </View>
        </View>
      </ScrollView>
    </OverlayScreen>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: pagePadding, paddingBottom: pagePadding },
  firstScreen: { justifyContent: 'space-between', paddingTop: space.xxl, paddingBottom: space.lg },
  topRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  metaRow: { marginTop: space.md },
  unavailable: { marginTop: space.md },
  // The first button sits on the text column, since every grown control keeps its clearance on both sides
  buttons: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.xl, marginLeft: -focus.clearance },
  actionError: { marginTop: space.sm },
  rails: { marginHorizontal: -pagePadding },
})
