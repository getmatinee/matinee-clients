// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Series page with seasons, episodes, cast and related titles

import { Fragment, useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { getMediaPlaybackState, getSeriesResume, setWatched } from '../../api'
import { apiErrorStatus } from '../../apiError'
import { episodeName, formatEpisodeCode, formatEpisodeSubtitle, formatEpisodeTitle } from '../../episodeTitle'
import { releaseYear } from '../../format'
import { t } from '../../i18n'
import { fileUnavailable } from '../../mediaFiles'
import { followReplacedFiles, useLocalArtwork, useOfflineItem, useOnline } from '../../offline'
import { deviceEpisodeStates, deviceSeriesResume } from '../../offline/deviceStates'
import { seriesPlayLabel } from '../../seriesPlayLabel'
import { seriesResumeEpisode, type SeriesResume } from '../../seriesResume'
import { openingSeason, seasonLabel } from '../../seasons'
import { getSeriesDetail, type SeriesDetail, type SeriesEpisode, type SeriesSeason } from '../api/video'
import { countText } from '../../countText'
import type { RootScreenProps } from '../navigation'
import { deviceProgressOf } from '../player/deviceProgress'
import { showToast } from '../feedback'
import { toggleHaptic } from '../haptics'
import { space } from '../theme'
import { useReturnEffect } from '../useReturnEffect'
import { afterClose } from '../components/account/MenuSheet'
import ActionRow, { actionTile } from '../components/ActionRow'
import Appear from '../components/Appear'
import Button from '../components/Button'
import DownloadButton from '../components/DownloadButton'
import { episodeStart, heldFiles, rowDownloads, seriesEpisodes, storedVariant } from '../components/downloads/episodePicker'
import EpisodeDownloadRow from '../components/downloads/EpisodeDownloadRow'
import SeriesDownloadSheet from '../components/downloads/SeriesDownloadSheet'
import { filmTiles, type FilmTile } from '../components/pageActions'
import GenreLinks from '../components/video/GenreLinks'
import HeroScreen from '../components/HeroScreen'
import ListRow from '../components/ListRow'
import Screen from '../components/Screen'
import Sheet from '../components/Sheet'
import { DetailSkeleton } from '../components/Skeleton'
import { EmptyState, ErrorState } from '../components/StateView'
import Txt from '../components/Txt'
import DetailColumns, { useTwoColumns } from '../components/video/DetailColumns'
import DetailHero, { detailBackdrop } from '../components/video/DetailHero'
import { backdropHeight } from '../components/browse/model'
import { EpisodeRow, SeasonBar, type EpisodeState } from '../components/video/Episodes'
import { AgeBadge, Fact, Facts, RatingFact } from '../components/video/Facts'
import Overview from '../components/video/Overview'
import ResumeButton from '../components/video/ResumeButton'
import ExtrasRail from '../components/video/ExtrasRail'
import { CastRail, RelatedRail } from '../components/video/TitleRails'
import WatchlistButton from '../components/video/WatchlistButton'
import Divider from '../components/Divider'
import {
  episodeDownloadRequest,
  findEpisode,
  seasonHeading,
  seasonWatched,
  seriesBaseRequest,
  seriesDownloadRequest,
  type EpisodeRef,
} from '../components/video/videoTitles'

// Offline copies keep the seasons and their episodes apart, and the page reads them back in the shape /tv/:id answers
function fromCatalog(detail: unknown, seasons: unknown[] | undefined, episodesBySeason: Record<string, unknown[]> | undefined): SeriesDetail | null {
  if (!detail || typeof detail !== 'object') return null
  const series = detail as SeriesDetail
  const list = (series.seasons ?? (seasons as SeriesSeason[] | undefined) ?? []).map((season) => ({
    ...season,
    episodes: season.episodes ?? (episodesBySeason?.[String(season.season_number)] as SeriesEpisode[] | undefined) ?? [],
  }))
  return { ...series, seasons: list }
}

export default function SeriesScreen({ route, navigation }: RootScreenProps<'Series'>) {
  const { mediaId, title: givenTitle } = route.params
  const { width, height: windowHeight } = useWindowDimensions()
  const wide = useTwoColumns()
  const online = useOnline()
  const offlineItem = useOfflineItem(mediaId)
  const localPoster = useLocalArtwork(online ? undefined : offlineItem?.artwork.poster)
  const localBackdrop = useLocalArtwork(online ? undefined : offlineItem?.artwork.backdrop)
  const [series, setSeries] = useState<SeriesDetail | null>(null)
  const [failure, setFailure] = useState<'notFound' | 'failed' | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [states, setStates] = useState<Record<string, EpisodeState>>({})
  const [resume, setResume] = useState<SeriesResume | null>(null)
  const [resumeSettled, setResumeSettled] = useState(false)
  const [activeSeason, setActiveSeason] = useState<number | null>(null)
  const [seasonOpen, setSeasonOpen] = useState(false)
  const [menu, setMenu] = useState<EpisodeRef | null>(null)
  const [picker, setPicker] = useState<{ episodeFileId?: string } | null>(null)
  const cached = useMemo(
    () => fromCatalog(offlineItem?.detail, offlineItem?.seasons, offlineItem?.episodesBySeason),
    [offlineItem?.detail, offlineItem?.seasons, offlineItem?.episodesBySeason],
  )

  useEffect(() => {
    let alive = true
    setLoading(true)
    setFailure(null)
    if (!online && cached) {
      setSeries(cached)
      setLoading(false)
      return
    }
    getSeriesDetail(mediaId)
      .then((detail) => {
        if (!alive) return
        setSeries(detail)
        void followReplacedFiles(mediaId, detail)
      })
      .catch((err) => {
        if (!alive) return
        if (cached) setSeries((current) => current ?? cached)
        else setFailure(apiErrorStatus(err) === 404 ? 'notFound' : 'failed')
      })
      .finally(() => {
        if (!alive) return
        setLoading(false)
        setRefreshing(false)
      })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId, online, attempt, Boolean(cached)])

  useReturnEffect(useCallback(() => setAttempt((n) => n + 1), []))

  const refreshPlayback = useCallback(() => {
    let alive = true
    if (!online) {
      const files = (offlineItem?.files ?? []).filter((file) => file.localPath)
      void deviceProgressOf(files.map((file) => file.mediaFileId)).then((known) => {
        if (!alive) return
        setStates(deviceEpisodeStates(files, known))
        setResume(deviceSeriesResume(mediaId, files, known, Boolean(cached?.newest_first)))
        setResumeSettled(true)
      })
      return () => { alive = false }
    }
    Promise.all([
      getMediaPlaybackState(mediaId).catch(() => null),
      getSeriesResume(mediaId).catch(() => null),
    ]).then(([rows, seriesResume]) => {
      if (!alive) return
      if (rows) {
        const next: Record<string, EpisodeState> = {}
        for (const row of rows) next[row.media_file_id] = { watched: row.watched, progress: row.progress_percent || 0 }
        setStates(next)
      }
      setResume(seriesResume)
      setResumeSettled(true)
    })
    return () => { alive = false }
  }, [mediaId, online, offlineItem?.files, cached?.newest_first])

  useFocusEffect(refreshPlayback)

  const seasons = useMemo(() => series?.seasons ?? [], [series])
  const downloadedFiles = useMemo(() => new Set((offlineItem?.files ?? []).map((file) => file.mediaFileId)), [offlineItem?.files])
  const downloadedSeasons = useMemo(
    () => new Set((offlineItem?.files ?? []).map((file) => file.seasonNumber).filter((n): n is number => n != null)),
    [offlineItem?.files],
  )
  const variant = useMemo(() => storedVariant(offlineItem), [offlineItem])
  const held = useMemo(() => heldFiles(offlineItem), [offlineItem])

  // Waits for the resume answer, so the page never opens one season and then jumps to another
  useEffect(() => {
    if (activeSeason != null || seasons.length === 0 || !resumeSettled) return
    const offlineSeasons = online ? seasons : seasons.filter((season) => downloadedSeasons.has(season.season_number))
    const offered = offlineSeasons.length > 0 ? offlineSeasons : seasons
    setActiveSeason(openingSeason({ seasons: offered, newest_first: series?.newest_first }, resume, route.params.season))
  }, [activeSeason, seasons, series?.newest_first, resumeSettled, resume, online, downloadedSeasons, route.params.season])

  const toggleWatched = async (watched: boolean, opts?: { seasonNumber?: number; episodeId?: string }) => {
    toggleHaptic(watched)
    try {
      await setWatched(mediaId, watched, opts)
      refreshPlayback()
    } catch {
      showToast(t('watched.updateFailed'), 'error')
    }
  }

  if (loading && !series) {
    return (
      <HeroScreen title={givenTitle ?? ''} heroHeight={backdropHeight(width, windowHeight)}>
        <DetailSkeleton />
      </HeroScreen>
    )
  }
  if (!series) {
    return (
      <Screen title={givenTitle ?? ''}>
        {failure === 'failed'
          ? <ErrorState message={t('seriesDetail.loadFailed')} onRetry={() => setAttempt((n) => n + 1)} />
          : <EmptyState art="noResults" title={t('seriesDetail.notFound')} />}
      </Screen>
    )
  }

  const season = seasons.find((item) => item.season_number === activeSeason) ?? seasons[0]
  const episodes = season?.episodes ?? []
  const base = seriesBaseRequest(mediaId, series)
  const watchedRows = Object.values(states)
  const seriesWatched = watchedRows.length > 0 && watchedRows.every((row) => row.watched)
  const watchedCount = watchedRows.filter((row) => row.watched).length
  const totalEpisodes = series.series?.total_episodes ?? 0
  const started = online && watchedCount > 0 && totalEpisodes > 0
  const totalSeasons = series.series?.total_seasons ?? seasons.length
  const year = releaseYear(series.release_date)
  const heading = seasonHeading(season?.title)
  const thisSeasonWatched = seasonWatched(season, (id) => Boolean(states[id]?.watched))
  const opening = findEpisode(seasons, (episode) => !fileUnavailable(episode))
  const target = seriesResumeEpisode(resume)
  const resumeRef = (target && findEpisode(seasons, (episode) => episode.id === target.episodeId)) || opening

  const play = (ref: EpisodeRef, startSeconds?: number) => {
    const { season: from, episode } = ref
    if (!episode.media_file_id) return
    navigation.navigate('Player', {
      mediaFileId: episode.media_file_id,
      title: formatEpisodeTitle(series.title, from.season_number, episode.episode_number, episode.title),
      seriesMediaId: mediaId,
      seriesTitle: series.title,
      startSeconds,
      art: localBackdrop ?? localPoster ?? series.backdrop_url ?? series.poster_url ?? undefined,
    })
  }

  // Libraries that put the newest video on top count by date, so the video the button starts goes by its title below it
  const playCode = series.newest_first || !resumeRef ? null : formatEpisodeCode(resumeRef.season.season_number, resumeRef.episode.episode_number)
  const playName = series.newest_first ? episodeName(resumeRef?.episode.title) : null

  const menuState = menu?.episode.media_file_id ? states[menu.episode.media_file_id] : undefined

  // The first download of a series asks for quality and language in the picker, and the ones after it follow that choice
  const menuRequest = menu && rowDownloads(menu.episode, held) ? episodeDownloadRequest(base, menu.season, menu.episode) : null
  const menuStart = menuRequest ? episodeStart(variant, menuRequest) : null
  const closeMenu = () => setMenu(null)
  const menuDownload = menuStart ? (
    <EpisodeDownloadRow request={menuStart} mediaFileId={menuStart.files[0].mediaFileId} onClose={closeMenu} />
  ) : menuRequest ? (
    <ListRow
      icon="download"
      title={t('common.download')}
      onPress={() => {
        closeMenu()
        afterClose(() => setPicker({ episodeFileId: menuRequest.files[0].mediaFileId }))
      }}
    />
  ) : null

  const hasBackdrop = Boolean(detailBackdrop(series.backdrop_url, localBackdrop, width, series.updated_at))

  const tiles: Record<FilmTile, ReactElement> = {
    watchlist: <WatchlistButton key="watchlist" mediaId={mediaId} style={actionTile} />,
    watched: (
      <Button
        key="watched"
        label={seriesWatched ? t('watched.markUnwatched') : t('watched.markWatched')}
        icon={seriesWatched ? 'eye-off' : 'eye'}
        kind="secondary"
        tile
        style={actionTile}
        onPress={() => void toggleWatched(!seriesWatched)}
      />
    ),
    download: (
      <DownloadButton
        key="download"
        request={seriesDownloadRequest(base, seriesEpisodes(seasons))}
        picker="series"
        onOpenPicker={() => setPicker({})}
        tile
      />
    ),
  }

  const controls = (
    <>
      {(online || target) && resumeRef ? (
        <View style={styles.play}>
          <ResumeButton
            label={seriesPlayLabel(t, resume, playCode)}
            progress={resume?.duration_seconds ? resume.progress_percent : 0}
            remainingSeconds={(resume?.duration_seconds ?? 0) - (resume?.position_seconds ?? 0)}
            onPress={() => play(resumeRef)}
          />
          {playName ? <Txt variant="caption" numberOfLines={1}>{playName}</Txt> : null}
        </View>
      ) : null}
      <ActionRow>{filmTiles(online, watchedRows.length).map((tile) => tiles[tile])}</ActionRow>
    </>
  )

  return (
    <HeroScreen
      title={series.title}
      heroHeight={hasBackdrop ? backdropHeight(width, windowHeight) : 0}
      refreshing={refreshing}
      onRefresh={online ? () => { setRefreshing(true); setAttempt((n) => n + 1); refreshPlayback() } : undefined}
    >
      <Appear>
        <DetailHero
          title={series.title}
          posterPath={series.poster_url}
          posterUri={localPoster}
          shape={series.square_poster ? 'cover' : 'poster'}
          backdropPath={series.backdrop_url}
          backdropUri={localBackdrop}
          version={series.updated_at}
          facts={
            <Facts>
              {year ? <Fact>{year}</Fact> : null}
              {totalSeasons > 1 ? <Fact>{countText(t, series.newest_first ? 'years' : 'seasons', totalSeasons)}</Fact> : null}
              {totalEpisodes > 0 && !started ? <Fact>{countText(t, 'episodes', totalEpisodes)}</Fact> : null}
              <AgeBadge age={series.certification_age} />
              <RatingFact value={series.rating_average} />
              {started ? <Fact highlight>{t('seriesDetail.watchedOfTotal', { watched: watchedCount, total: totalEpisodes })}</Fact> : null}
            </Facts>
          }
        >
          {wide ? null : controls}
        </DetailHero>
        <DetailColumns
          lead={
            <>
              {wide ? <View style={styles.controls}>{controls}</View> : null}
              <View style={styles.overview}>
                <Overview text={series.overview} lines={wide ? 8 : 3} />
                <GenreLinks genres={series.genres} libraryId={series.library_id} />
              </View>
            </>
          }
        >
          {season ? (
            <View style={[styles.seasons, wide && styles.beside]}>
              <SeasonBar
                seasons={seasons}
                newestFirst={series.newest_first}
                season={season}
                enabled={(item) => online || downloadedSeasons.has(item.season_number)}
                onSelect={setActiveSeason}
                onMenu={season.overview || (online && episodes.some((episode) => episode.media_file_id)) ? () => setSeasonOpen(true) : undefined}
              />
              {heading ? <Txt variant="section" accessibilityRole="header" style={styles.inset}>{heading}</Txt> : null}
              {episodes.length === 0 ? <Txt variant="secondary" style={styles.inset}>{t('seriesDetail.noEpisodes')}</Txt> : null}
              {episodes.map((episode, index) => {
                const fileId = episode.media_file_id ?? ''
                return (
                  <Fragment key={episode.id}>
                    {index > 0 ? <Divider /> : null}
                    <EpisodeRow
                      seriesId={mediaId}
                      episode={episode}
                      state={fileId ? states[fileId] : undefined}
                      online={online}
                      downloaded={Boolean(fileId) && downloadedFiles.has(fileId)}
                      localStill={fileId ? offlineItem?.stills?.[fileId] : undefined}
                      onPlay={() => play({ season, episode })}
                      onMenu={() => setMenu({ season, episode })}
                    />
                  </Fragment>
                )
              })}
            </View>
          ) : null}
        </DetailColumns>

        <View style={styles.rails}>
          <CastRail mediaId={mediaId} enabled={online} />
          <ExtrasRail mediaId={mediaId} title={series.title} backdropPath={series.backdrop_url} posterPath={series.poster_url} version={series.updated_at} enabled={online} />
          <RelatedRail mediaId={mediaId} enabled={online} />
        </View>

        <SeriesDownloadSheet
          visible={picker != null}
          onClose={() => setPicker(null)}
          base={base}
          seasons={seasons}
          newestFirst={series.newest_first}
          activeSeason={season?.season_number ?? null}
          episodeFileId={picker?.episodeFileId}
          watched={(id) => Boolean(states[id]?.watched)}
        />

        {season ? (
          <Sheet visible={seasonOpen} onClose={() => setSeasonOpen(false)} title={seasonLabel(t, season.season_number, series.newest_first)}>
            {season.overview ? (
              <View style={styles.menuOverview}>
                <Overview text={season.overview} lines={8} variant="secondary" />
              </View>
            ) : null}
            {online && episodes.some((episode) => episode.media_file_id) ? (
              <ListRow
                icon={thisSeasonWatched ? 'eye-off' : 'eye'}
                title={thisSeasonWatched ? t('watched.markSeasonUnwatched') : t('watched.markSeasonWatched')}
                onPress={() => {
                  setSeasonOpen(false)
                  void toggleWatched(!thisSeasonWatched, { seasonNumber: season.season_number })
                }}
              />
            ) : null}
          </Sheet>
        ) : null}

        <Sheet
          visible={menu != null}
          onClose={() => setMenu(null)}
          title={menu ? formatEpisodeSubtitle(menu.season.season_number, menu.episode.episode_number, menu.episode.title) : undefined}
        >
          {menu ? (
            <EpisodeMenu
              overview={menu.episode.overview}
              inProgress={!menuState?.watched && (menuState?.progress ?? 0) > 0}
              watched={Boolean(menuState?.watched)}
              playable={(online && !fileUnavailable(menu.episode)) || downloadedFiles.has(menu.episode.media_file_id ?? '')}
              online={online}
              onPlay={(fromStart) => {
                setMenu(null)
                play(menu, fromStart ? 0 : undefined)
              }}
              onToggleWatched={() => {
                setMenu(null)
                void toggleWatched(!menuState?.watched, { episodeId: menu.episode.id })
              }}
              download={menuDownload}
            />
          ) : null}
        </Sheet>
      </Appear>
    </HeroScreen>
  )
}

function EpisodeMenu({ overview, inProgress, watched, playable, online, onPlay, onToggleWatched, download }: {
  overview?: string | null
  inProgress: boolean
  watched: boolean
  playable: boolean
  online: boolean
  onPlay: (fromStart: boolean) => void
  onToggleWatched: () => void
  download: ReactNode
}) {
  return (
    <>
      {overview?.trim() ? (
        <View style={styles.menuOverview}>
          <Overview text={overview} lines={8} variant="secondary" />
        </View>
      ) : null}
      {playable ? (
        <ListRow icon="play" title={inProgress ? t('detailCommon.resume') : watched ? t('detailCommon.replay') : t('common.play')} onPress={() => onPlay(false)} />
      ) : null}
      {playable && inProgress ? <ListRow icon="rotate-ccw" title={t('phone.videoPlayFromStart')} onPress={() => onPlay(true)} /> : null}
      {online ? (
        <ListRow icon={watched ? 'eye-off' : 'eye'} title={watched ? t('watched.markUnwatched') : t('watched.markWatched')} onPress={onToggleWatched} />
      ) : null}
      {download}
    </>
  )
}

const styles = StyleSheet.create({
  controls: { paddingLeft: space.lg, gap: space.lg },
  play: { gap: space.xs },
  seasons: { gap: space.xs, paddingTop: space.lg },
  beside: { paddingTop: 0 },
  inset: { paddingHorizontal: space.lg },
  rails: { gap: space.xl, paddingTop: space.xl },
  overview: { paddingHorizontal: space.lg, gap: space.md },
  menuOverview: { paddingHorizontal: space.lg, paddingBottom: space.sm },
})
