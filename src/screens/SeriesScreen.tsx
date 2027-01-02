// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One series from its metadata down to its episodes
import { useEffect, useRef, useState } from 'react'
import { FlatList, Image, StyleSheet, useWindowDimensions, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import {
  assetUrl,
  getEpisodes,
  getMediaDetail,
  getMediaPlaybackState,
  getSeasons,
  getSeriesResume,
  setWatched,
  MediaItem,
  TVEpisode,
  TVSeason,
} from '../api'
import { useInWatchlists } from '../hooks/useInWatchlists'
import { formatEndsAt, t } from '../i18n'
import { releaseYear } from '../format'
import { episodeName, formatEpisodeCode, formatEpisodeTitle } from '../episodeTitle'
import { fileUnavailable } from '../mediaFiles'
import { retryScrollToIndex } from '../listScroll'
import { seriesPlayLabel } from '../seriesPlayLabel'
import { seriesResumeEpisode, type SeriesResume } from '../seriesResume'
import { openingSeason, seasonLabel } from '../seasons'
import { colors, focus, radius, space } from '../theme'
import ErrorView from '../components/ErrorView'
import FocusButton from '../components/FocusButton'
import FocusGuide from '../components/FocusGuide'
import FocusPressable from '../components/FocusPressable'
import FocusRow from '../components/FocusRow'
import BackdropScrim from '../components/BackdropScrim'
import CastRail from '../components/CastRail'
import ExtrasRail, { useTrailerDialog } from '../components/ExtrasRail'
import ListMenu from '../components/ListMenu'
import NowPlayingChip from '../components/NowPlayingChip'
import OverlayScreen from '../components/OverlayScreen'
import { CertificationBadge, GenreLinks, MetaRow, MetaText, RatingBadge } from '../components/MetaRow'
import OverviewBlock from '../components/OverviewBlock'
import Picture from '../components/Picture'
import RelatedRail from '../components/RelatedRail'
import { Skeleton } from '../components/Skeleton'
import { pagePadding, safeMarginY, textColumnShare } from '../layout'
import { dp } from '../scale'
import { makeScreenCache } from '../screenCache'
import { useFirstFocusClaim } from '../hooks/useFirstFocusClaim'
import { useFlashMessage } from '../hooks/useFlashMessage'
import { useFocusPulse } from '../hooks/useFocusPulse'
import Txt from '../components/Txt'
import { countText } from '../countText'

// Shorter than on the movie screen, since the season picker and the episode list share the screen
const OVERVIEW_LINES = 3

const seasonCacheStore = makeScreenCache<string, number>()

// The next visit to the series opens this season
export function rememberSeason(mediaId: string, seasonNumber: number): void {
  seasonCacheStore.scope().write(mediaId, seasonNumber)
}

export default function SeriesScreen({
  mediaId,
  title,
  onBack,
  onPlay,
  onPlayExtra,
  onOpenPerson,
  onOpenMedia,
  onOpenGenre,
}: {
  mediaId: string
  title: string
  onBack: () => void
  onPlay: (mediaFileId: string, title: string, artwork?: string) => void
  onPlayExtra: (extraId: string, title: string, artwork?: string) => void
  onOpenPerson: (personId: string) => void
  onOpenMedia: (item: Pick<MediaItem, 'id' | 'title' | 'media_type'>) => void
  onOpenGenre?: (libraryId: string, genre: string) => Promise<void>
}) {
  const trailer = useTrailerDialog()
  const [listsOpen, setListsOpen] = useState(false)
  const inLists = useInWatchlists(mediaId, listsOpen)
  const [listsRefocus, pulseListsFocus] = useFocusPulse()
  const seasonCache = useRef(seasonCacheStore.scope()).current
  const { width } = useWindowDimensions()

  const [series, setSeries] = useState<MediaItem | null>(null)
  const [resume, setResume] = useState<SeriesResume | null>(null)
  const [resumeSettled, setResumeSettled] = useState(false)
  const [seasons, setSeasons] = useState<TVSeason[]>([])
  const [activeSeason, setActiveSeason] = useState<number | null>(null)
  const [episodes, setEpisodes] = useState<TVEpisode[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingEpisodes, setLoadingEpisodes] = useState(false)
  const [episodesAnswered, setEpisodesAnswered] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [episodesError, setEpisodesError] = useState('')
  const [episodesAttempt, setEpisodesAttempt] = useState(0)
  const [stateByFile, setStateByFile] = useState<Record<string, { watched: boolean; progress: number }>>({})
  const [actionError, flashActionError] = useFlashMessage()
  const episodeListRef = useRef<FlatList<TVEpisode>>(null)
  const seasonSettledRef = useRef(false)

  const chooseSeason = (seasonNumber: number) => {
    seasonCache.write(mediaId, seasonNumber)
    seasonSettledRef.current = true
    setActiveSeason(seasonNumber)
  }

  const refreshWatched = async (isCurrent = () => true) => {
    const [states, seriesResume] = await Promise.all([
      getMediaPlaybackState(mediaId).catch(() => null),
      getSeriesResume(mediaId).catch(() => null),
    ])
    if (!isCurrent()) return
    if (states) {
      const map: Record<string, { watched: boolean; progress: number }> = {}
      for (const state of states) {
        map[state.media_file_id] = { watched: state.watched, progress: state.progress_percent || 0 }
      }
      setStateByFile(map)
    }
    setResume(seriesResume)
    setResumeSettled(true)
  }

  useEffect(() => {
    let alive = true
    setResumeSettled(false)
    void refreshWatched(() => alive)
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId, attempt])

  useEffect(() => {
    let alive = true
    getMediaDetail(mediaId)
      .then((detail) => {
        if (alive) setSeries(detail)
      })
      .catch((err: any) => {
        if (alive) setError(err?.message || t('common.error'))
      })
    return () => {
      alive = false
    }
  }, [mediaId, attempt])

  const toggle = async (watched: boolean, opts: { seasonNumber?: number; episodeId?: string }) => {
    try {
      await setWatched(mediaId, watched, opts)
      await refreshWatched()
    } catch {
      flashActionError(t('watched.updateFailed'))
    }
  }

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    getSeasons(mediaId)
      .then((data) => {
        if (alive) setSeasons(data || [])
      })
      .catch((err: any) => {
        if (alive) setError(err?.message || t('common.error'))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [mediaId, attempt])

  // The remembered season wins over the one being watched, and every input is awaited so no season is opened and then swapped
  useEffect(() => {
    if (seasonSettledRef.current || seasons.length === 0 || !resumeSettled || !series) return
    seasonSettledRef.current = true
    setActiveSeason(openingSeason({ seasons, newest_first: series.newest_first }, resume, seasonCache.read(mediaId)))
  }, [seasons, series, resume, resumeSettled, mediaId])

  useEffect(() => {
    if (activeSeason == null) return
    let alive = true
    setLoadingEpisodes(true)
    setEpisodesError('')
    getEpisodes(mediaId, activeSeason)
      .then((data) => {
        if (alive) setEpisodes(data || [])
      })
      .catch((err: any) => {
        if (!alive) return
        setEpisodes([])
        setEpisodesError(err?.message || t('common.error'))
      })
      .finally(() => {
        if (!alive) return
        setLoadingEpisodes(false)
        setEpisodesAnswered(true)
      })
    return () => {
      alive = false
    }
  }, [mediaId, activeSeason, episodesAttempt])

  const playableEpisodes = episodes.filter((episode) => episode.media_file_id)
  const seasonWatched =
    playableEpisodes.length > 0 && playableEpisodes.every((episode) => stateByFile[episode.media_file_id!]?.watched)

  // Finished series name no episode, so replaying starts from the first playable one on screen
  const fallback = playableEpisodes.find((episode) => !fileUnavailable(episode))
  const playTarget =
    seriesResumeEpisode(resume) ??
    (fallback
      ? {
          mediaFileId: fallback.media_file_id!,
          seasonNumber: activeSeason,
          episodeNumber: fallback.episode_number,
          episodeTitle: fallback.title ?? null,
        }
      : null)

  // Without an episode to play the list button takes the focus, once nothing can turn one up any more
  const nothingToPlay = series != null && resumeSettled && !loading && (seasons.length === 0 || episodesAnswered)
  const claimFocus = useFirstFocusClaim(error === '' && (playTarget != null || nothingToPlay))
  const canMarkSeason = activeSeason != null && playableEpisodes.length > 0
  const artwork = series?.backdrop_url || series?.poster_url
  const play = (mediaFileId: string, episodeTitle: string) => onPlay(mediaFileId, episodeTitle, artwork)

  const year = releaseYear(series?.release_date)
  const backdrop = assetUrl(series?.backdrop_url || undefined, 1280, series?.updated_at)

  const detailHeader = (
    <View style={{ marginBottom: space.lg }}>
      <View style={{ maxWidth: Math.round(width * textColumnShare) }}>
        <MetaRow>
          {series?.rating_average != null && <RatingBadge value={series.rating_average} />}
          {year !== '' && <MetaText>{year}</MetaText>}
          {seasons.length > 1 && <MetaText>{countText(t, series?.newest_first ? 'years' : 'seasons', seasons.length)}</MetaText>}
          <CertificationBadge age={series?.certification_age} />
          <GenreLinks
            genres={series?.genres}
            onOpenGenre={series?.library_id && onOpenGenre
              ? (genre) => void onOpenGenre(series.library_id as string, genre).catch((err: any) => flashActionError(err?.message || t('common.error')))
              : undefined}
          />
        </MetaRow>
        <OverviewBlock text={series?.overview} lines={OVERVIEW_LINES} />
      </View>

      {(playTarget || series != null) && (
        // The season tabs' guide offers Android one row-wide rectangle, so without its own guide these buttons lose the press down
        <FocusGuide autoFocus style={styles.playRow}>
          {playTarget && (
            <FocusButton
              icon="play-arrow"
              label={seriesPlayLabel(t, resume, series?.newest_first ? null : formatEpisodeCode(playTarget.seasonNumber, playTarget.episodeNumber))}
              onPress={() =>
                play(
                  playTarget.mediaFileId,
                  formatEpisodeTitle(
                    title,
                    playTarget.seasonNumber,
                    playTarget.episodeNumber,
                    playTarget.episodeTitle,
                  ),
                )
              }
              primary
              hasTVPreferredFocus={claimFocus}
            />
          )}
          {series != null && (
            <FocusButton icon={inLists ? 'playlist-add-check' : 'playlist-add'} label={t(inLists ? 'addToList.inLists' : 'addToList.add')} onPress={() => setListsOpen(true)} hasTVPreferredFocus={listsRefocus || (claimFocus && !playTarget)} />
          )}
        </FocusGuide>
      )}

      {loading && <Skeleton style={styles.skeletonPills} />}
      {(seasons.length > 1 || canMarkSeason) && (
        <FocusRow style={styles.seasonRow}>
          <FocusGuide autoFocus style={styles.seasonTabs}>
            <FlatList
              horizontal
              data={seasons.length > 1 ? seasons : []}
              keyExtractor={(season) => season.id}
              showsHorizontalScrollIndicator={false}
              renderItem={({ item: season }) => (
                <SeasonPill
                  label={seasonLabel(t, season.season_number, series?.newest_first)}
                  active={season.season_number === activeSeason}
                  onPress={() => chooseSeason(season.season_number)}
                />
              )}
            />
          </FocusGuide>
          {canMarkSeason && (
            <FocusButton
              compact
              icon={seasonWatched ? 'check-circle' : 'check'}
              label={seasonWatched ? t('watched.markSeasonUnwatched') : t('watched.markSeasonWatched')}
              // Disabled rather than unmounted while a season loads, so focus never falls out of the row
              disabled={loadingEpisodes}
              onPress={() => toggle(!seasonWatched, { seasonNumber: activeSeason as number })}
              style={styles.seasonMark}
            />
          )}
        </FocusRow>
      )}

      {(loading || loadingEpisodes) && <EpisodeSkeletons />}
    </View>
  )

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
      {backdrop && (
        <View style={styles.backdrop} pointerEvents="none">
          <Image source={{ uri: backdrop }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          <BackdropScrim fadeFrom={0.2} />
        </View>
      )}
      <FocusRow style={styles.header}>
        <Txt variant="hero" numberOfLines={1} style={styles.title}>
          {title}
        </Txt>
        <NowPlayingChip />
      </FocusRow>
      {actionError !== '' && (
        <Txt variant="caption" color="error" style={styles.actionError}>
          {actionError}
        </Txt>
      )}

      {error !== '' ? (
        <ErrorView message={error} onRetry={() => setAttempt((n) => n + 1)} onBack={onBack} />
      ) : (
        <FocusGuide autoFocus style={{ flex: 1 }}>
          <FlatList
            ref={episodeListRef}
            data={loadingEpisodes ? [] : episodes}
            keyExtractor={(episode) => episode.id}
            contentContainerStyle={{ paddingBottom: pagePadding, paddingHorizontal: pagePadding }}
            snapToAlignment="item"
            snapToItemPadding={safeMarginY}
            removeClippedSubviews={false}
            initialNumToRender={12}
            windowSize={11}
            onScrollToIndexFailed={(failure) => retryScrollToIndex(episodeListRef, failure, 0.5)}
            ListHeaderComponent={detailHeader}
            ListEmptyComponent={
              episodesError !== '' ? (
                <ErrorView
                  message={episodesError}
                  onRetry={() => setEpisodesAttempt((n) => n + 1)}
                  hasTVPreferredFocus={false}
                />
              ) : undefined
            }
            ListFooterComponent={
              <View style={{ marginTop: space.xl, marginHorizontal: -pagePadding }}>
                <View scrollSnapAlign="end">
                  <CastRail mediaId={mediaId} title={t('mediaExtra.cast')} onOpenPerson={onOpenPerson} />
                </View>
                <View scrollSnapAlign="end">
                  <ExtrasRail
                    mediaId={mediaId}
                    artwork={artwork}
                    version={series?.updated_at}
                    onPlay={(extra, label) => onPlayExtra(extra.id, label, artwork)}
                    onOpenTrailer={trailer.open}
                    focusTrailer={trailer.refocus}
                  />
                </View>
                <View scrollSnapAlign="end">
                  <RelatedRail mediaId={mediaId} onOpenMedia={onOpenMedia} />
                </View>
              </View>
            }
            renderItem={({ item: episode, index }) => (
              <EpisodeRow
                episode={episode}
                seriesTitle={title}
                seasonNumber={activeSeason}
                watched={Boolean(episode.media_file_id && stateByFile[episode.media_file_id]?.watched)}
                progress={(episode.media_file_id && stateByFile[episode.media_file_id]?.progress) || 0}
                onPlay={play}
                onToggleWatched={() =>
                  toggle(!(episode.media_file_id && stateByFile[episode.media_file_id]?.watched), {
                    episodeId: episode.id,
                  })
                }
                onFocus={() =>
                  episodeListRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true })
                }
              />
            )}
          />
        </FocusGuide>
      )}
    </OverlayScreen>
  )
}

function EpisodeSkeletons() {
  return (
    <View style={{ gap: space.sm }}>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} style={styles.skeletonEpisode} />
      ))}
    </View>
  )
}

function SeasonPill({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <FocusPressable
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={styles.season}
      focusedStyle={styles.seasonFocused}
    >
      {(focused) => (
        <>
          <Txt weight="semibold" color={active || focused ? 'primaryLight' : 'textMuted'}>
            {label}
          </Txt>
          <View style={[styles.seasonRule, active && styles.seasonRuleActive]} />
        </>
      )}
    </FocusPressable>
  )
}

function EpisodeRow({
  episode,
  seriesTitle,
  seasonNumber,
  watched,
  progress,
  onPlay,
  onToggleWatched,
  onFocus,
}: {
  episode: TVEpisode
  seriesTitle: string
  seasonNumber?: number | null
  watched: boolean
  progress: number
  onPlay: (mediaFileId: string, title: string) => void
  onToggleWatched: () => void
  onFocus?: () => void
}) {
  const durationMinutes = episode.duration_minutes || 0
  const unavailable = fileUnavailable(episode)
  const playable = Boolean(episode.media_file_id) && !unavailable
  const name = episodeName(episode.title)
  const episodeLabel = t('seriesDetail.episodeNumber', { number: episode.episode_number ?? 0 })
  const still = assetUrl(episode.still_url || undefined, 480)

  return (
    <FocusPressable
      disabled={!playable}
      onPress={() => {
        if (!episode.media_file_id) return
        onPlay(
          episode.media_file_id,
          formatEpisodeTitle(seriesTitle, seasonNumber, episode.episode_number, episode.title),
        )
      }}
      onLongPress={playable ? onToggleWatched : undefined}
      onFocus={onFocus}
      style={[styles.episode, !playable && { opacity: 0.4 }]}
      focusedStyle={styles.episodeFocused}
    >
      {(focused) => (
        <>
          <View style={styles.still}>
            <Picture uri={still} />
            {watched && (
              <View style={styles.watched}>
                <MaterialIcons name="check" size={dp(14)} color={colors.text} />
              </View>
            )}
            {!watched && progress > 0 && (
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${Math.min(progress, 100)}%` }]} />
              </View>
            )}
          </View>
          <View style={{ flex: 1, marginLeft: space.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.md }}>
              <Txt weight="semibold" color={focused ? 'primaryLight' : undefined} style={{ flexShrink: 1 }} numberOfLines={1}>
                {name && episode.episode_number ? `${episode.episode_number}. ${name}` : name ?? episodeLabel}
              </Txt>
              {unavailable && (
                <Txt variant="secondary" color="error">
                  {t('detailCommon.fileUnavailable')}
                </Txt>
              )}
            </View>
            <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.xs }}>
              {durationMinutes > 0 && (
                <Txt variant="caption">{t('detailCommon.minutes', { count: durationMinutes })}</Txt>
              )}
              {durationMinutes > 0 && focused && (
                <Txt variant="caption" weight="medium" color="primaryLight">
                  {t('detailCommon.endsAt', { time: formatEndsAt(durationMinutes * 60) })}
                </Txt>
              )}
            </View>
            {episode.overview ? (
              <Txt variant="caption" numberOfLines={2} style={styles.episodeOverview}>
                {episode.overview}
              </Txt>
            ) : null}
          </View>
        </>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: safeMarginY },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, height: '62%' },
  seasonRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.xl },
  // The first tab's text stands on the text column, and the row ends at the page margin
  seasonTabs: { flex: 1, marginLeft: -space.lg },
  seasonMark: { marginRight: 0 },
  watched: {
    position: 'absolute',
    bottom: dp(6),
    left: dp(6),
    width: dp(20),
    height: dp(20),
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: space.md,
    paddingHorizontal: pagePadding,
  },
  title: { flex: 1, marginRight: space.xl },
  // The first button sits on the text column, since every grown control keeps its clearance on both sides
  playRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.xl, marginLeft: -focus.clearance },
  actionError: { marginTop: space.sm, paddingHorizontal: pagePadding },
  skeletonPills: { width: dp(420), height: dp(38), borderRadius: radius.sm, marginBottom: space.md },
  skeletonEpisode: { height: dp(126), borderRadius: radius.md },
  season: {
    alignItems: 'center',
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    borderRadius: radius.sm,
    marginRight: space.sm,
  },
  seasonFocused: { backgroundColor: colors.surfaceRaised },
  seasonRule: { height: dp(3), alignSelf: 'stretch', marginTop: space.xs, marginBottom: space.xs, borderRadius: dp(2) },
  seasonRuleActive: { backgroundColor: colors.primaryLight },
  episode: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    padding: space.md - focus.borderWidth,
    marginHorizontal: -space.md,
    marginBottom: space.xs,
  },
  episodeFocused: { backgroundColor: colors.surface },
  still: {
    width: dp(180),
    aspectRatio: 16 / 9,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: dp(4),
    backgroundColor: colors.scrim,
  },
  progressFill: { height: '100%', backgroundColor: colors.primary },
  episodeOverview: { marginTop: space.xs },
})
