// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Full-screen player with the cover, the queue or the lyrics, the seek bar, the transport, sleep timer, speed and heart

import { useEffect, useState } from 'react'
import { Animated, Image, Platform, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StackActions } from '@react-navigation/native'
import { assetUrl } from '../../api'
import { chapterName } from '../../chapterName'
import { useMusicPlayer, type MusicTrack, type SleepTimer } from '../../audio'
import { useAssetTokenEpoch } from '../../hooks/useAssetTokenEpoch'
import { useLyrics } from '../../hooks/useLyrics'
import { t } from '../../i18n'
import { useOnline } from '../../offline'
import { confirm } from '../feedback'
import type { RootScreenProps } from '../navigation'
import { leaveForPage } from '../navigationRef'
import { lineSlop, space } from '../theme'
import { useColors } from '../ThemeContext'
import Artwork from '../components/Artwork'
import Button from '../components/Button'
import IconButton from '../components/IconButton'
import Txt from '../components/Txt'
import { nextShuffleMode, nudgeTarget, playerErrorText } from '../components/audio/audioRules'
import { isAudiobookTrack, sleepMinutesLeft } from '../../audio/queuePolicy'
import { nextRepeatMode } from '../../queueAdvance'
import { rateLabel, SleepSheet, SpeedSheet } from '../components/audio/ChoiceSheet'
import FavoriteButton from '../components/audio/FavoriteButton'
import LyricsView from '../components/audio/LyricsView'
import PlaylistSheet from '../components/audio/PlaylistSheet'
import QueueView from '../components/audio/QueueView'
import SeekBar from '../components/audio/SeekBar'
import Transport from '../components/audio/Transport'
import { useSwipeDown } from '../components/audio/useSwipeDown'
import { useTrackCover } from '../components/audio/useTrackCover'

type Pane = 'cover' | 'queue' | 'lyrics'

type Navigation = RootScreenProps<'NowPlaying'>['navigation']

export default function NowPlayingScreen({ navigation }: RootScreenProps<'NowPlaying'>) {
  const { currentTrack } = useMusicPlayer()

  // Once the queue runs out there is nothing to show. The focus test keeps a close that already went back from going back twice
  useEffect(() => {
    if (!currentTrack && navigation.isFocused() && navigation.canGoBack()) navigation.goBack()
  }, [currentTrack, navigation])

  if (!currentTrack) return null
  return <NowPlaying track={currentTrack} navigation={navigation} />
}

function useSleepMinutes(timer: SleepTimer): number | null {
  const [now, setNow] = useState(() => Date.now())
  const endsAt = timer?.kind === 'minutes' ? timer.endsAt : null
  useEffect(() => {
    if (endsAt == null) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(id)
  }, [endsAt])
  return endsAt == null ? null : sleepMinutesLeft(endsAt, now)
}

function NowPlaying({ track, navigation }: { track: MusicTrack; navigation: Navigation }) {
  const player = useMusicPlayer()
  const online = useOnline()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const [pane, setPane] = useState<Pane>('cover')
  const [sheet, setSheet] = useState<'sleep' | 'speed' | null>(null)
  const [playlistFor, setPlaylistFor] = useState<string | null>(null)
  const [stage, setStage] = useState({ width: 0, height: 0 })
  const lyrics = useLyrics(track.mediaFileId)
  const sleepLeft = useSleepMinutes(player.sleepTimer)
  useAssetTokenEpoch()

  const book = isAudiobookTrack(track)
  const number = track.trackNumber ?? player.index + 1
  const title = book ? chapterName(track.trackTitle, number) : track.trackTitle
  // Books often name several chapters alike, so the number stays beside the author
  const artist = [book && player.queue.length > 1 ? t('player.chapterNumber', { number }) : '', track.artist ?? track.albumArtist].filter(Boolean).join(', ')
  const duration = player.durationSeconds || track.durationSeconds || 0
  const error = playerErrorText(player.error)
  const cover = useTrackCover(track)
  const backdrop = cover.uri ?? assetUrl(cover.path, 480)
  const lyricsReady = !lyrics.loading && Boolean(lyrics.lyrics.trim())
  const lyricsMissing = !lyrics.loading && !lyricsReady
  const coverSize = Math.max(0, Math.min(stage.width - space.xl * 2, stage.height - space.md))
  // An iOS modal is a sheet below the status bar, while Android draws it edge to edge
  const top = Platform.OS === 'ios' ? space.sm : insets.top

  const togglePane = (next: Pane) => setPane((current) => (current === next ? 'cover' : next))
  // The lyrics button only exists for a track with lyrics, so the pane falls back to the cover when the next track has none
  useEffect(() => {
    if (lyricsMissing) setPane((current) => (current === 'lyrics' ? 'cover' : current))
  }, [lyricsMissing])
  // iOS presents the player as a sheet that the system already lets the user swipe down
  const swipe = useSwipeDown(() => navigation.goBack(), Platform.OS === 'android')
  const openSource = () => leaveForPage(StackActions.push(book ? 'Audiobook' : 'Album', { mediaId: track.albumId }))
  const close = async () => {
    if (!(await confirm({ title: t('player.closePlayer'), message: t('phone.musicClosePlayerConfirm'), confirmLabel: t('player.closePlayer'), destructive: true }))) return
    player.stop()
    // The queue can run out while the dialog is open, and then the screen has already gone back
    if (navigation.isFocused()) navigation.goBack()
  }

  return (
    <Animated.View style={[styles.root, { backgroundColor: colors.background, paddingTop: top, paddingBottom: insets.bottom + space.sm, transform: [{ translateY: swipe.translateY }] }]}>
      {backdrop ? <Image source={{ uri: backdrop }} blurRadius={40} style={[StyleSheet.absoluteFill, styles.backdrop]} accessibilityIgnoresInvertColors /> : null}
      <View style={styles.header} {...swipe.panHandlers}>
        <IconButton icon="chevron-down" label={t('player.minimize')} size={28} onPress={() => navigation.goBack()} />
        <Pressable onPress={openSource} accessibilityRole="link" hitSlop={lineSlop('secondary')} style={styles.source}>
          <Txt variant="secondary" color="primaryText" weight="semibold" numberOfLines={1}>{track.albumTitle || t('player.nowPlaying')}</Txt>
        </Pressable>
        <IconButton icon="x" label={t('player.closePlayer')} onPress={() => void close()} />
      </View>

      <View style={styles.stage} onLayout={(event) => setStage(event.nativeEvent.layout)} {...(pane === 'cover' ? swipe.panHandlers : undefined)}>
        {pane === 'queue' ? (
          <QueueView queue={player.queue} index={player.index} playing={player.isPlaying} onJump={player.skipTo} onRemove={player.removeFromQueue} />
        ) : pane === 'lyrics' ? (
          <LyricsView key={track.mediaFileId} lyrics={lyrics.lyrics} loading={lyrics.loading} position={player.positionSeconds} onSeek={player.seek} />
        ) : coverSize > 0 ? (
          <View style={styles.coverWrap}>
            <Artwork {...cover} title={track.albumTitle} shape="cover" width={coverSize} />
          </View>
        ) : null}
      </View>

      <View style={styles.info} {...swipe.panHandlers}>
        <View style={styles.titles}>
          <Txt variant="heading" numberOfLines={2}>{title}</Txt>
          {artist ? <Txt variant="secondary" numberOfLines={1}>{artist}</Txt> : null}
        </View>
        {book || !online ? null : <FavoriteButton mediaFileId={track.mediaFileId} size={26} />}
      </View>

      {error ? <Txt variant="caption" color="danger" style={styles.error}>{t(error.key, error.vars)}</Txt> : null}

      <View style={styles.seek}>
        <SeekBar position={player.positionSeconds} duration={duration} onSeek={player.seek} />
      </View>

      <Transport
        book={book}
        playing={player.isPlaying}
        loading={player.loading && player.isPlaying}
        shuffleMode={player.shuffleMode}
        repeatMode={player.repeatMode}
        onToggle={player.toggle}
        onPrevious={player.previous}
        onNext={player.next}
        onNudge={(delta) => player.seek(nudgeTarget(player.positionSeconds, delta, duration))}
        onShuffle={() => player.setShuffleMode(nextShuffleMode(player.shuffleMode))}
        onRepeat={() => player.setRepeatMode(nextRepeatMode(player.repeatMode))}
      />

      <View style={styles.tools}>
        <View style={[styles.toolGroup, styles.toolStart]}>
          <IconButton icon="list" label={t('player.upNext')} color={pane === 'queue' ? 'primaryText' : 'textMuted'} onPress={() => togglePane('queue')} />
        </View>
        <View style={styles.toolGroup}>
          {!book && lyricsReady ? (
            <IconButton icon="file-text" label={t('player.lyrics')} color={pane === 'lyrics' ? 'primaryText' : 'textMuted'} onPress={() => togglePane('lyrics')} />
          ) : null}
          <View style={styles.sleep}>
            <IconButton icon="moon" label={t('player.sleepTimer')} color={player.sleepTimer ? 'primaryText' : 'textMuted'} onPress={() => setSheet('sleep')} />
            {sleepLeft != null ? <Txt variant="caption" color="primaryText" tabular>{t('detailCommon.remaining', { minutes: sleepLeft })}</Txt> : null}
          </View>
        </View>
        <View style={[styles.toolGroup, styles.toolEnd]}>
          {book ? (
            <Button label={rateLabel(player.playbackRate)} kind="secondary" compact onPress={() => setSheet('speed')} accessibilityLabel={`${t('player.playbackSpeed')}, ${rateLabel(player.playbackRate)}`} />
          ) : online ? (
            <IconButton icon="plus" label={t('player.addToPlaylist')} color="textMuted" onPress={() => setPlaylistFor(track.mediaFileId)} />
          ) : null}
        </View>
      </View>

      <SleepSheet visible={sheet === 'sleep'} timer={player.sleepTimer} onSelect={player.setSleepTimer} onClose={() => setSheet(null)} />
      <SpeedSheet visible={sheet === 'speed'} rate={player.playbackRate} onSelect={player.setPlaybackRate} onClose={() => setSheet(null)} />
      <PlaylistSheet mediaFileId={playlistFor} onClose={() => setPlaylistFor(null)} />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  backdrop: { opacity: 0.25, transform: [{ scale: 1.2 }] },
  header: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm },
  source: { flex: 1, alignItems: 'center', paddingHorizontal: space.sm },
  stage: { flex: 1, minHeight: 120 },
  coverWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  info: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xl, paddingTop: space.lg },
  titles: { flex: 1, gap: space.xxs },
  error: { paddingHorizontal: space.xl, paddingTop: space.sm },
  seek: { paddingHorizontal: space.xl, paddingTop: space.md },
  tools: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, paddingTop: space.md },
  toolGroup: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs },
  toolStart: { justifyContent: 'flex-start' },
  toolEnd: { justifyContent: 'flex-end' },
  sleep: { flexDirection: 'row', alignItems: 'center' },
})
