// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Audiobook page with cover, author, narrator and series, resume, speed, finished and download, and the chapters with their progress

import { Fragment, useState, type ReactElement } from 'react'
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { chapterName } from '../../chapterName'
import { countDiscs, startsNewDisc, trackTitleFromFile } from '../../albumFiles'
import { setWatched } from '../../api'
import { AUDIO_QUALITY_KBPS, setAudioPreferences, useAudioPreferences, useMusicPlayer, type AlbumSource } from '../../audio'
import { formatDuration, releaseYear } from '../../format'
import { t } from '../../i18n'
import type { AudioFile } from '../api/audio'
import { showToast } from '../feedback'
import { toggleHaptic } from '../haptics'
import type { RootScreenProps } from '../navigation'
import { lineSlop, space } from '../theme'
import ActionRow, { actionTile } from '../components/ActionRow'
import Button from '../components/Button'
import DownloadButton from '../components/DownloadButton'
import Appear from '../components/Appear'
import HeroScreen, { useHeroBar } from '../components/HeroScreen'
import IconButton from '../components/IconButton'
import Screen from '../components/Screen'
import { AlbumSkeleton } from '../components/Skeleton'
import { EmptyState, ErrorState } from '../components/StateView'
import Txt from '../components/Txt'
import AudioHero, { ExpandableText, HeroActions, HeroFacts, HeroLine, audioHeroHeight } from '../components/audio/AudioHero'
import { audioDownloadRequest, audiobookResumePoint, chapterStartTime, seriesLabel, trackProgressPercent } from '../components/audio/audioRules'
import { isAudiobookTrack } from '../../audio/queuePolicy'
import { rateLabel, SpeedSheet } from '../components/audio/ChoiceSheet'
import TrackRow, { DiscHeader } from '../components/audio/TrackRow'
import { useAlbumDetail } from '../components/audio/useAlbumDetail'
import { useStartPlayback } from '../components/audio/useStartPlayback'
import Divider from '../components/Divider'
import { audiobookTiles, type AudiobookTile } from '../components/pageActions'
import { countText } from '../../countText'

export default function AudiobookScreen({ route, navigation }: RootScreenProps<'Audiobook'>) {
  const { mediaId } = route.params
  const detail = useAlbumDetail(mediaId)
  const { downloadQuality, audiobookRate } = useAudioPreferences()
  const { currentTrack, isPlaying, setPlaybackRate } = useMusicPlayer()
  const { playAlbum } = useStartPlayback()
  const [speedOpen, setSpeedOpen] = useState(false)
  const [marking, setMarking] = useState(false)
  const { album: book, files, fileStates, online } = detail
  const { width } = useWindowDimensions()
  const bar = useHeroBar()

  if (detail.status === 'loading') {
    return (
      <HeroScreen title="" heroHeight={audioHeroHeight(width, bar)}>
        <AlbumSkeleton top={bar + space.sm} />
      </HeroScreen>
    )
  }
  if (detail.status !== 'ready' || !book) {
    return (
      <Screen scroll={false}>
        {detail.status === 'missing' ? (
          <EmptyState art="noResults" title={t('audiobook.notFound')} />
        ) : (
          <ErrorState message={t('audiobook.loadFailed')} onRetry={detail.reload} />
        )}
      </Screen>
    )
  }

  const playableFiles = files.filter((file) => detail.playable(file.id))
  // Only playable chapters go into the queue, so the next chapter never lands on a file that is gone or not downloaded
  const source: AlbumSource = { ...book, files: playableFiles }
  const discs = countDiscs(files)
  const totalSeconds = files.reduce((sum, file) => sum + (file.duration_seconds ?? 0), 0)
  const finished = files.length > 0 && files.every((file) => fileStates[file.id]?.watched)
  const resume = audiobookResumePoint(playableFiles, fileStates)
  const series = book.book_series?.trim()

  const playFrom = (file: AudioFile) => playAlbum(source, file.id, chapterStartTime(fileStates[file.id]))
  // Music keeps its own speed, so the book speed reaches the player only while a book plays
  const chooseRate = (rate: number) => {
    if (isAudiobookTrack(currentTrack)) setPlaybackRate(rate)
    else setAudioPreferences({ audiobookRate: rate })
  }

  const toggleFinished = async () => {
    toggleHaptic(!finished)
    setMarking(true)
    try {
      await setWatched(mediaId, !finished)
      await detail.refreshStates()
    } catch {
      showToast(t('watched.updateFailed'), 'error')
    } finally {
      setMarking(false)
    }
  }

  const toggleChapter = async (fileId: string) => {
    toggleHaptic(!fileStates[fileId]?.watched)
    try {
      await setWatched(mediaId, !fileStates[fileId]?.watched, { mediaFileId: fileId })
      await detail.refreshStates()
    } catch {
      showToast(t('watched.updateFailed'), 'error')
    }
  }

  const tiles: Record<AudiobookTile, ReactElement> = {
    speed: (
      <Button
        key="speed"
        label={rateLabel(audiobookRate)}
        icon="fast-forward"
        kind="secondary"
        tile
        style={actionTile}
        onPress={() => setSpeedOpen(true)}
        accessibilityLabel={`${t('player.playbackSpeed')}, ${rateLabel(audiobookRate)}`}
      />
    ),
    finished: (
      <Button
        key="finished"
        label={finished ? t('watched.markUnfinished') : t('watched.markFinished')}
        icon={finished ? 'rotate-ccw' : 'check'}
        kind="secondary"
        tile
        busy={marking}
        style={actionTile}
        onPress={() => void toggleFinished()}
      />
    ),
    download: <DownloadButton key="download" request={audioDownloadRequest(mediaId, book, files, AUDIO_QUALITY_KBPS[downloadQuality])} tile />,
  }

  return (
    <View style={styles.root}>
      <HeroScreen title={book.title} heroHeight={audioHeroHeight(width, bar)} refreshing={detail.refreshing} onRefresh={detail.refresh}>
        <Appear>
          <AudioHero title={book.title} coverPath={book.poster_url} coverUri={detail.coverUri} coverVersion={book.updated_at}>
            {book.album_artist ? <HeroLine>{book.album_artist}</HeroLine> : null}
            {book.narrator ? <Txt variant="caption" style={styles.center}>{t('audiobook.narratedBy', { name: book.narrator })}</Txt> : null}
            {series ? (
              <Pressable
                onPress={online ? () => navigation.navigate('BookSeries', { name: series, libraryId: book.library_id }) : undefined}
                accessibilityRole={online ? 'link' : undefined}
                hitSlop={lineSlop('caption')}
                style={styles.series}
              >
                <Txt variant="caption">{t('credits.series')}</Txt>
                <Txt variant="caption" color={online ? 'primaryText' : 'textMuted'} weight="semibold" numberOfLines={1}>{seriesLabel(series, book.book_number)}</Txt>
              </Pressable>
            ) : null}
            <HeroFacts
              facts={[
                releaseYear(book.release_date),
                countText(t, 'chapters', files.length),
                totalSeconds > 0 && formatDuration(totalSeconds),
              ]}
            />
            {detail.allUnavailable ? <Txt variant="caption" color="warning" style={styles.center}>{t('detailCommon.filesMissing')}</Txt> : null}
            <HeroActions>
              {playableFiles.length > 0 ? (
                <Button
                  label={resume.resuming ? t('detailCommon.resume') : t('audiobook.playAudiobook')}
                  icon="play"
                  onPress={() => playAlbum(source, resume.fileId ?? undefined, resume.startTime)}
                />
              ) : null}
              <ActionRow>{audiobookTiles(online, files.length).map((tile) => tiles[tile])}</ActionRow>
            </HeroActions>
          </AudioHero>
          {book.overview ? <ExpandableText text={book.overview} /> : null}
          <View style={styles.list}>
            {files.map((file, index) => {
              const state = fileStates[file.id]
              const number = file.track_number ?? index + 1
              return (
                <Fragment key={file.id}>
                  {discs > 1 && startsNewDisc(files, index) ? <DiscHeader label={t('musicAlbum.discN', { n: file.disc_number ?? 1 })} /> : index > 0 ? <Divider /> : null}
                  <TrackRow
                    number={number}
                    title={chapterName(trackTitleFromFile(file), number)}
                    note={detail.unavailable(file.id) ? t('detailCommon.fileUnavailable') : undefined}
                    durationSeconds={file.duration_seconds}
                    current={currentTrack?.mediaFileId === file.id}
                    playing={isPlaying}
                    disabled={!detail.playable(file.id)}
                    progress={trackProgressPercent(state)}
                    onPress={() => playFrom(file)}
                    actions={
                      online ? (
                        <IconButton
                          icon={state?.watched ? 'check-circle' : 'circle'}
                          label={state?.watched ? t('watched.markUnwatched') : t('watched.markWatched')}
                          color={state?.watched ? 'success' : 'textSubtle'}
                          size={20}
                          onPress={() => void toggleChapter(file.id)}
                        />
                      ) : null
                    }
                  />
                </Fragment>
              )
            })}
          </View>
        </Appear>
      </HeroScreen>
      <SpeedSheet visible={speedOpen} rate={audiobookRate} onSelect={chooseRate} onClose={() => setSpeedOpen(false)} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { textAlign: 'center' },
  series: { flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%' },
  list: { marginTop: space.lg },
})
