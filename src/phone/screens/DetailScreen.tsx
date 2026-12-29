// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Movie and documentary page with play or resume over every part, watched, watchlist and download, then cast and related titles

import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { getMediaDetail, getMediaPlaybackState, setWatched, type MediaFilePlaybackState } from '../../api'
import { apiErrorStatus } from '../../apiError'
import { releaseYear } from '../../format'
import { t } from '../../i18n'
import { anyFileUnavailable, mediaParts, partsRuntimeSeconds } from '../../mediaFiles'
import { titlePlayback } from '../../partPlayback'
import { summarizePartsPlayback } from '../../partTimeline'
import { followReplacedFiles, getLocalFile, useLocalArtwork, useOfflineItem, useOnline } from '../../offline'
import type { VideoDetail } from '../api/video'
import type { RootScreenProps } from '../navigation'
import { showToast } from '../feedback'
import { deviceProgress } from '../player/deviceProgress'
import { devicePartStates } from '../player/localSource'
import { toggleHaptic } from '../haptics'
import { space } from '../theme'
import { useReturnEffect } from '../useReturnEffect'
import ActionRow, { actionTile } from '../components/ActionRow'
import Appear from '../components/Appear'
import Button from '../components/Button'
import DownloadButton from '../components/DownloadButton'
import HeroScreen from '../components/HeroScreen'
import { filmTiles, type FilmTile } from '../components/pageActions'
import Screen from '../components/Screen'
import { DetailSkeleton } from '../components/Skeleton'
import { EmptyState, ErrorState } from '../components/StateView'
import Txt from '../components/Txt'
import DetailColumns, { useTwoColumns } from '../components/video/DetailColumns'
import DetailHero, { detailBackdrop } from '../components/video/DetailHero'
import { backdropHeight } from '../components/browse/model'
import { AgeBadge, EndsAtFact, Fact, Facts, RatingFact } from '../components/video/Facts'
import Overview from '../components/video/Overview'
import ResumeButton from '../components/video/ResumeButton'
import ExtrasRail from '../components/video/ExtrasRail'
import { CastRail, RelatedRail } from '../components/video/TitleRails'
import WatchlistButton from '../components/video/WatchlistButton'
import { movieDownloadRequest } from '../components/video/videoTitles'
import GenreLinks from '../components/video/GenreLinks'

export default function DetailScreen({ route, navigation }: RootScreenProps<'Detail'>) {
  const { mediaId } = route.params
  const { width, height: windowHeight } = useWindowDimensions()
  const wide = useTwoColumns()
  const online = useOnline()
  const offlineItem = useOfflineItem(mediaId)
  const localPoster = useLocalArtwork(online ? undefined : offlineItem?.artwork.poster)
  const localBackdrop = useLocalArtwork(online ? undefined : offlineItem?.artwork.backdrop)
  const [media, setMedia] = useState<VideoDetail | null>(null)
  const [failure, setFailure] = useState<'notFound' | 'failed' | null>(null)
  const [states, setStates] = useState<MediaFilePlaybackState[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const cached = offlineItem?.detail as VideoDetail | undefined

  useEffect(() => {
    let alive = true
    setLoading(true)
    setFailure(null)
    if (!online && cached) {
      setMedia(cached)
      setLoading(false)
      return
    }
    getMediaDetail(mediaId)
      .then((detail) => {
        if (!alive) return
        setMedia(detail as VideoDetail)
        void followReplacedFiles(mediaId, detail)
      })
      .catch((err) => {
        if (!alive) return
        if (cached) setMedia((current) => current ?? cached)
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
    if (online) {
      getMediaPlaybackState(mediaId).then(setStates).catch(() => {})
      return
    }
    const offlineParts = mediaParts(cached)
    void Promise.all(offlineParts.map((part) => deviceProgress(part.id))).then((known) => setStates(devicePartStates(offlineParts, known)))
  }, [mediaId, online, cached])

  // Coming back from the player is the moment the progress changed, so the page asks again whenever it shows
  useFocusEffect(refreshPlayback)

  const toggleWatched = async (watched: boolean) => {
    toggleHaptic(watched)
    try {
      await setWatched(mediaId, watched)
      refreshPlayback()
    } catch {
      showToast(t('watched.updateFailed'), 'error')
    }
  }

  if (loading && !media) {
    return (
      <HeroScreen title="" heroHeight={backdropHeight(width, windowHeight)}>
        <DetailSkeleton />
      </HeroScreen>
    )
  }
  if (!media) {
    return (
      <Screen title="">
        {failure === 'failed'
          ? <ErrorState message={t('detailCommon.loadFailed')} onRetry={() => setAttempt((n) => n + 1)} />
          : <EmptyState art="noResults" title={t('movieDetail.notFound')} />}
      </Screen>
    )
  }

  const parts = mediaParts(media)
  const playback = titlePlayback(parts, states)
  const summary = summarizePartsPlayback(parts, states)
  const partsSeconds = partsRuntimeSeconds(parts)
  const runtimeSeconds = partsSeconds > 0 ? partsSeconds : (media.duration_minutes ?? 0) * 60
  const unavailable = online && anyFileUnavailable(media.files)
  const playFileId = playback.fileId
  const playable = Boolean(playFileId) && !unavailable && (online || Boolean(playFileId && getLocalFile(playFileId)))
  const year = releaseYear(media.release_date)
  const downloadRequest = movieDownloadRequest(mediaId, media)

  const play = () => {
    if (!playFileId) return
    navigation.navigate('Player', { mediaFileId: playFileId, title: media.title, filmMediaId: mediaId, parts, art: localBackdrop ?? localPoster ?? media.backdrop_url ?? media.poster_url })
  }

  const hasBackdrop = Boolean(detailBackdrop(media.backdrop_url, localBackdrop, width, media.updated_at))

  const tiles: Record<FilmTile, ReactElement> = {
    watchlist: <WatchlistButton key="watchlist" mediaId={mediaId} style={actionTile} />,
    watched: (
      <Button
        key="watched"
        label={playback.watched ? t('watched.markUnwatched') : t('watched.markWatched')}
        icon={playback.watched ? 'eye-off' : 'eye'}
        kind="secondary"
        tile
        style={actionTile}
        onPress={() => void toggleWatched(!playback.watched)}
      />
    ),
    download: <DownloadButton key="download" request={downloadRequest} picker="video" tile />,
  }

  const controls = (
    <>
      {unavailable ? <Txt variant="secondary" color="warning">{t('detailCommon.filesMissing')}</Txt> : null}
      {playable ? (
        <ResumeButton
          label={playback.resuming ? t('detailCommon.resume') : playback.watched ? t('detailCommon.replay') : t('common.play')}
          progress={playback.resuming ? summary?.progress_percent ?? 0 : 0}
          remainingSeconds={summary?.remainingSeconds}
          onPress={play}
        />
      ) : null}
      <ActionRow>{filmTiles(online, parts.length).map((tile) => tiles[tile])}</ActionRow>
    </>
  )

  return (
    <HeroScreen
      title={media.title}
      heroHeight={hasBackdrop ? backdropHeight(width, windowHeight) : 0}
      refreshing={refreshing}
      onRefresh={online ? () => { setRefreshing(true); setAttempt((n) => n + 1); refreshPlayback() } : undefined}
    >
      <Appear>
        <DetailHero
          title={media.title}
          posterPath={media.poster_url}
          posterUri={localPoster}
          backdropPath={media.backdrop_url}
          backdropUri={localBackdrop}
          version={media.updated_at}
          facts={
            <Facts>
              {year ? <Fact>{year}</Fact> : null}
              {runtimeSeconds > 0 ? <Fact>{t('detailCommon.minutes', { count: Math.round(runtimeSeconds / 60) })}</Fact> : null}
              <AgeBadge age={media.certification_age} />
              <RatingFact value={media.rating_average} />
              <EndsAtFact runtimeSeconds={runtimeSeconds} started={playback.resuming} watched={Boolean(playback.watched)} />
            </Facts>
          }
        >
          {wide ? null : controls}
        </DetailHero>
        <DetailColumns lead={wide ? <View style={styles.controls}>{controls}</View> : null}>
          <View style={styles.overview}>
            <Overview text={media.overview} />
            <GenreLinks genres={media.genres} libraryId={media.library_id} />
          </View>
        </DetailColumns>
        <View style={styles.rails}>
          <CastRail mediaId={mediaId} enabled={online} />
          <ExtrasRail mediaId={mediaId} title={media.title} backdropPath={media.backdrop_url} posterPath={media.poster_url} version={media.updated_at} enabled={online} />
          <RelatedRail mediaId={mediaId} enabled={online} />
        </View>
      </Appear>
    </HeroScreen>
  )
}

const styles = StyleSheet.create({
  controls: { paddingLeft: space.lg, gap: space.lg },
  overview: { paddingHorizontal: space.lg, gap: space.md },
  rails: { gap: space.xl, paddingTop: space.xl },
})
