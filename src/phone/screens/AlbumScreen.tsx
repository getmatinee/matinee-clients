// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Music album page with cover, artist, the disc-grouped track list, hearts, playlists and the download

import { Fragment, useState, type ReactElement } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { countDiscs, startsNewDisc, trackTitleFromFile } from '../../albumFiles'
import { AUDIO_QUALITY_KBPS, useAudioPreferences, useMusicPlayer, type AlbumSource } from '../../audio'
import { formatDuration, releaseYear } from '../../format'
import { t } from '../../i18n'
import type { AudioFile } from '../api/audio'
import type { RootScreenProps } from '../navigation'
import { space } from '../theme'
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
import { audioDownloadRequest, chapterStartTime, trackArtistNote, trackProgressPercent } from '../components/audio/audioRules'
import FavoriteButton from '../components/audio/FavoriteButton'
import PlaylistSheet from '../components/audio/PlaylistSheet'
import TrackRow, { DiscHeader } from '../components/audio/TrackRow'
import { useAlbumDetail } from '../components/audio/useAlbumDetail'
import { useStartPlayback } from '../components/audio/useStartPlayback'
import Divider from '../components/Divider'
import { albumTiles, type AlbumTile } from '../components/pageActions'
import { countText } from '../../countText'

export default function AlbumScreen({ route, navigation }: RootScreenProps<'Album'>) {
  const { mediaId } = route.params
  const detail = useAlbumDetail(mediaId)
  const { downloadQuality } = useAudioPreferences()
  const { setShuffleMode, currentTrack, isPlaying } = useMusicPlayer()
  const { playAlbum } = useStartPlayback()
  const [playlistFor, setPlaylistFor] = useState<string | null>(null)
  const { album, files, fileStates, online } = detail
  const { width } = useWindowDimensions()
  const bar = useHeroBar()

  if (detail.status === 'loading') {
    return (
      <HeroScreen title="" heroHeight={audioHeroHeight(width, bar)}>
        <AlbumSkeleton top={bar + space.sm} />
      </HeroScreen>
    )
  }
  if (detail.status !== 'ready' || !album) {
    return (
      <Screen scroll={false}>
        {detail.status === 'missing' ? (
          <EmptyState art="noResults" title={t('musicAlbum.notFound')} />
        ) : (
          <ErrorState message={t('musicAlbum.loadFailed')} onRetry={detail.reload} />
        )}
      </Screen>
    )
  }

  const playableFiles = files.filter((file) => detail.playable(file.id))
  // Only playable files go into the queue, so a skip never lands on a file that is gone or not downloaded
  const source: AlbumSource = { ...album, files: playableFiles }
  const discs = countDiscs(files)
  const totalSeconds = files.reduce((sum, file) => sum + (file.duration_seconds ?? 0), 0)
  const hearts = online && album.media_type === 'music'

  const playFrom = (file: AudioFile) => playAlbum(source, file.id, chapterStartTime(fileStates[file.id]))
  const shuffle = () => {
    if (playableFiles.length === 0) return
    const start = playableFiles[Math.floor(Math.random() * playableFiles.length)]
    setShuffleMode('album')
    playAlbum(source, start.id)
  }

  const tiles: Record<AlbumTile, ReactElement> = {
    shuffle: <Button key="shuffle" label={t('musicAlbum.shuffle')} icon="shuffle" kind="secondary" tile style={actionTile} onPress={shuffle} />,
    download: <DownloadButton key="download" request={audioDownloadRequest(mediaId, album, files, AUDIO_QUALITY_KBPS[downloadQuality])} tile />,
  }

  return (
    <View style={styles.root}>
      <HeroScreen title={album.title} heroHeight={audioHeroHeight(width, bar)} refreshing={detail.refreshing} onRefresh={detail.refresh}>
        <Appear>
          <AudioHero title={album.title} coverPath={album.poster_url} coverUri={detail.coverUri} coverVersion={album.updated_at}>
            {album.album_artist ? (
              <HeroLine onPress={online ? () => navigation.navigate('Artist', { name: album.album_artist! }) : undefined}>{album.album_artist}</HeroLine>
            ) : null}
            <HeroFacts
              facts={[
                releaseYear(album.release_date),
                countText(t, 'tracks', files.length),
                totalSeconds > 0 && formatDuration(totalSeconds),
              ]}
            />
            {detail.allUnavailable ? <Txt variant="caption" color="warning" style={styles.center}>{t('detailCommon.filesMissing')}</Txt> : null}
            <HeroActions>
              {playableFiles.length > 0 ? <Button label={t('musicAlbum.playAlbum')} icon="play" onPress={() => playAlbum(source)} /> : null}
              <ActionRow>{albumTiles(playableFiles.length).map((tile) => tiles[tile])}</ActionRow>
            </HeroActions>
          </AudioHero>
          {album.overview ? <ExpandableText text={album.overview} /> : null}
          <View style={styles.list}>
            {files.length === 0 ? <Txt variant="secondary" style={styles.empty}>{t('tv.musicNoTracks')}</Txt> : null}
            {files.map((file, index) => (
              <Fragment key={file.id}>
                {discs > 1 && startsNewDisc(files, index) ? <DiscHeader label={t('musicAlbum.discN', { n: file.disc_number ?? 1 })} /> : index > 0 ? <Divider /> : null}
                <TrackRow
                  number={file.track_number ?? index + 1}
                  title={trackTitleFromFile(file)}
                  subtitle={trackArtistNote(file.artist, album.album_artist)}
                  note={detail.unavailable(file.id) ? t('detailCommon.fileUnavailable') : undefined}
                  durationSeconds={file.duration_seconds}
                  current={currentTrack?.mediaFileId === file.id}
                  playing={isPlaying}
                  disabled={!detail.playable(file.id)}
                  progress={trackProgressPercent(fileStates[file.id])}
                  onPress={() => playFrom(file)}
                  actions={
                    online ? (
                      <>
                        {hearts ? <FavoriteButton mediaFileId={file.id} size={20} /> : null}
                        <IconButton icon="plus" label={t('player.addToPlaylist')} color="textMuted" size={20} onPress={() => setPlaylistFor(file.id)} />
                      </>
                    ) : null
                  }
                />
              </Fragment>
            ))}
          </View>
        </Appear>
      </HeroScreen>
      <PlaylistSheet mediaFileId={playlistFor} onClose={() => setPlaylistFor(null)} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { textAlign: 'center' },
  list: { marginTop: space.lg },
  empty: { paddingHorizontal: space.lg, paddingVertical: space.md },
})
