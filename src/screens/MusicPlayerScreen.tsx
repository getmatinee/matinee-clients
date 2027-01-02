// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Full-screen audio player, a view on the music session that keeps playing once the viewer leaves it

import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Image, StyleSheet, useWindowDimensions, View } from 'react-native'
import { addFavoriteTrack, assetUrl, getFavoriteTrackIds, removeFavoriteTrack } from '../api'
import { t } from '../i18n'
import { colors, radius, space } from '../theme'
import { useBackHandler } from '../hooks/useBackHandler'
import { useFocusPulse } from '../hooks/useFocusPulse'
import { useLyrics } from '../hooks/useLyrics'
import { useRemoteEvents } from '../hooks/useRemoteEvents'
import FocusButton from '../components/FocusButton'
import FocusPressable from '../components/FocusPressable'
import FocusRow from '../components/FocusRow'
import IconButton from '../components/IconButton'
import { Fade } from '../components/motion'
import { useMusicSession } from '../components/MusicSession'
import OverlayScreen from '../components/OverlayScreen'
import Picture from '../components/Picture'
import SeekBar, { SeekBarHandle } from '../components/player/SeekBar'
import { advanceTarget, remoteActionOf, SEEK_STEP_SECONDS } from '../playerSeek'
import { useScrubFocus } from '../hooks/useScrubFocus'
import PlaylistMenu from '../components/player/PlaylistMenu'
import LyricsPanel from '../components/music/LyricsPanel'
import QueuePanel from '../components/music/QueuePanel'
import SleepMenu from '../components/music/SleepMenu'
import Txt from '../components/Txt'
import { pagePadding } from '../layout'
import { dp } from '../scale'

const IDLE_TIMEOUT = 15000
const REPEAT_LABELS = { off: 'player.repeatOff', all: 'player.repeatAll', one: 'player.repeatOne' }

// Nine of these and the larger play button fit the stage beside the queue
const CONTROL = dp(48)

export default function MusicPlayerScreen({ onExit }: { onExit: () => void }) {
  const { width, height } = useWindowDimensions()
  const music = useMusicSession()
  const { track, queue, index, paused, position, duration, buffering, error, adminStopped, rate, streaming, shuffle, repeat, sleepTimer } = music
  const [faded, setFaded] = useState(false)
  const wakeRef = useRef(() => {})
  const {
    preferSeekBar,
    scrubbingRef,
    requestSeekBar,
    onGhostChange: onScrubGhostChange,
  } = useScrubFocus({ visible: !faded, onActivity: () => wakeRef.current() })
  const [favoriteIds, setFavoriteIds] = useState<Set<string> | null>(null)
  const [playlistFile, setPlaylistFile] = useState('')
  const [sleepOpen, setSleepOpen] = useState(false)
  const [playlistRefocus, pulsePlaylistFocus] = useFocusPulse()
  const [sleepRefocus, pulseSleepFocus] = useFocusPulse()
  const [rightPane, setRightPane] = useState<'queue' | 'lyrics'>('queue')
  const seekBarRef = useRef<SeekBarHandle>(null)
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fadedRef = useRef(false)
  const pausedRef = useRef(false)
  const sheetOpenRef = useRef(false)
  const positionRef = useRef(0)
  fadedRef.current = faded
  pausedRef.current = paused
  sheetOpenRef.current = playlistFile !== '' || sleepOpen
  positionRef.current = position
  const exitRef = useRef(onExit)
  exitRef.current = onExit
  const trackId = track?.mediaFileId ?? ''

  useEffect(() => {
    if (!queue.some((entry) => entry.mediaType === 'music')) return
    getFavoriteTrackIds()
      .then((ids) => setFavoriteIds(new Set(ids)))
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Once the session ends under the screen, such as one the server expired, there is nothing left to show
  useEffect(() => {
    if (!track) exitRef.current()
  }, [track])

  const armIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
    idleTimerRef.current = setTimeout(() => {
      if (scrubbingRef.current || sheetOpenRef.current) return
      setFaded(true)
    }, IDLE_TIMEOUT)
  }, [scrubbingRef])

  const wake = useCallback(() => {
    setFaded(false)
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
    if (!pausedRef.current) armIdleTimer()
  }, [armIdleTimer])
  wakeRef.current = wake

  useEffect(() => {
    if (paused) {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
      setFaded(false)
    } else {
      armIdleTimer()
    }
  }, [paused, armIdleTimer])

  // Track changes keep the idle timer, and the fade counts from the moment the new stream attaches
  useEffect(() => {
    if (streaming && !pausedRef.current) armIdleTimer()
  }, [streaming, trackId, armIdleTimer])

  useEffect(
    () => () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
    },
    [],
  )

  const handleSeekCommit = music.seek

  // The session answers the play and pause keys on every screen, so this screen leaves them alone
  useRemoteEvents((event) => {
    const action = remoteActionOf(event?.eventType, event?.eventKeyAction)
    if (!action || action.kind === 'playback') return
    if (action.kind === 'mediaSeek') {
      wake()
      handleSeekCommit(advanceTarget(positionRef.current, action.direction, SEEK_STEP_SECONDS, duration))
      return
    }
    if (action.kind === 'hold') {
      wake()
      // The screen was asleep when the hold started, so the bar has to take the hold and the focus for the OK that commits
      if (action.start) {
        requestSeekBar()
        seekBarRef.current?.beginHold(action.direction)
      }
      return
    }
    if (['select', 'up', 'down', 'left', 'right'].includes(action.key)) wake()
  })

  // Leaving the player ends a session that cannot play, so no browse screen keeps a chip that leads nowhere
  const exit = () => {
    if (error !== '') music.stop()
    onExit()
  }

  useBackHandler(() => {
    if (fadedRef.current) {
      wake()
      return true
    }
    if (seekBarRef.current?.cancelGhost()) {
      return true
    }
    if (rightPane === 'lyrics') {
      setRightPane('queue')
      return true
    }
    exit()
    return true
  })

  const closePlaylist = () => {
    setPlaylistFile('')
    pulsePlaylistFocus()
    wake()
  }

  const closeSleep = () => {
    setSleepOpen(false)
    pulseSleepFocus()
    wake()
  }

  const { lyrics, loading: lyricsLoading } = useLyrics(trackId)
  if (!track) return null

  const cover = assetUrl(track.posterUrl, 960)
  const backdrop = assetUrl(track.backdropUrl, 1280) || cover
  const coverSize = Math.min(dp(300), Math.round(height - dp(290)))
  const queueWidth = Math.min(dp(300), Math.round(width * 0.24))
  const controlsFocusable = !faded
  // Android hands keys only to a view with the focus, so the faded screen holds it for the press that wakes it
  const surfaceTakesFocus = faded && error === ''
  const isAudiobook = track.mediaType === 'audiobook'
  const isMusic = track.mediaType === 'music'
  const isFavorite = favoriteIds?.has(track.mediaFileId) ?? false

  const toggleFavorite = () => {
    const wasFavorite = isFavorite
    const id = track.mediaFileId
    setFavoriteIds((prev) => {
      const next = new Set(prev ?? [])
      if (wasFavorite) next.delete(id)
      else next.add(id)
      return next
    })
    const call = wasFavorite ? removeFavoriteTrack(id) : addFavoriteTrack(id)
    call.catch(() =>
      setFavoriteIds((prev) => {
        const next = new Set(prev ?? [])
        if (wasFavorite) next.add(id)
        else next.delete(id)
        return next
      }),
    )
  }

  const overlay = playlistFile !== '' ? (
    <PlaylistMenu mediaFileId={playlistFile} onClose={closePlaylist} />
  ) : sleepOpen ? (
    <SleepMenu timer={sleepTimer} onSelect={music.setSleepTimer} onClose={closeSleep} />
  ) : null

  return (
    <OverlayScreen overlay={overlay} style={styles.container}>
      <View style={StyleSheet.absoluteFill} focusable={surfaceTakesFocus} hasTVPreferredFocus={surfaceTakesFocus} />
      {backdrop && (
        <>
          <Image source={{ uri: backdrop }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={0} />
          <Fade visible={!faded} duration={400} style={StyleSheet.absoluteFill}>
            <Image source={{ uri: backdrop }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={18} />
          </Fade>
        </>
      )}
      <Fade visible={!faded} floor={0.25} duration={400} style={styles.scrim} />

      <Fade visible={!faded} duration={450} style={styles.panes}>
        <FocusRow style={styles.stage}>
          <View style={[styles.cover, { width: coverSize, height: coverSize }]}>
            <Picture uri={cover} />
          </View>
          <Txt variant="title" numberOfLines={1} style={styles.title}>
            {track.title}
          </Txt>
          <Txt variant="secondary" numberOfLines={1} style={styles.album}>
            {track.album}, {t('tv.musicTrackOf', { number: index + 1, total: queue.length })}
          </Txt>

          <View style={styles.seekRow}>
            <SeekBar
              ref={seekBarRef}
              position={position}
              duration={duration}
              focusable={controlsFocusable}
              preferFocus={preferSeekBar}
              onCommit={handleSeekCommit}
              onGhostChange={onScrubGhostChange}
            />
          </View>

          <View style={styles.controls}>
            {isMusic && (
              <IconButton
                diameter={CONTROL}
                icon="shuffle"
                activeColor={shuffle ? colors.primaryLight : undefined}
                onPress={music.toggleShuffle}
                focusable={controlsFocusable}
                accessibilityLabel={t(shuffle ? 'player.shuffleAlbum' : 'player.shuffleOff')}
              />
            )}
            <IconButton
              diameter={CONTROL}
              icon="skip-previous"
              onPress={music.previous}
              focusable={controlsFocusable}
              accessibilityLabel={t('player.previousTrack')}
            />
            <IconButton
              key={controlsFocusable && !preferSeekBar ? 'playpause-focusable' : 'playpause-faded'}
              icon={paused ? 'play-arrow' : 'pause'}
              size={dp(34)}
              diameter={dp(64)}
              onPress={music.toggle}
              hasTVPreferredFocus={controlsFocusable && !preferSeekBar}
              focusable={controlsFocusable}
              accessibilityLabel={paused ? t('common.play') : t('common.pause')}
            />
            <IconButton
              diameter={CONTROL}
              icon="skip-next"
              onPress={music.next}
              focusable={controlsFocusable}
              accessibilityLabel={t('player.nextTrack')}
            />
            {isMusic && (
              <>
                <IconButton
                  diameter={CONTROL}
                  icon={repeat === 'one' ? 'repeat-one' : 'repeat'}
                  activeColor={repeat === 'off' ? undefined : colors.primaryLight}
                  onPress={music.cycleRepeat}
                  focusable={controlsFocusable}
                  accessibilityLabel={t(REPEAT_LABELS[repeat])}
                />
                <IconButton
                  diameter={CONTROL}
                  icon={isFavorite ? 'favorite' : 'favorite-border'}
                  activeColor={isFavorite ? colors.primaryLight : undefined}
                  onPress={toggleFavorite}
                  focusable={controlsFocusable}
                  accessibilityLabel={isFavorite ? t('favorites.remove') : t('favorites.add')}
                />
                <IconButton
                  diameter={CONTROL}
                  icon="playlist-add"
                  onPress={() => setPlaylistFile(track.mediaFileId)}
                  focusable={controlsFocusable}
                  hasTVPreferredFocus={playlistRefocus}
                  accessibilityLabel={t('player.addToPlaylist')}
                />
                {lyrics !== '' && (
                  <IconButton
                    diameter={CONTROL}
                    icon="lyrics"
                    onPress={() => setRightPane((pane) => (pane === 'lyrics' ? 'queue' : 'lyrics'))}
                    focusable={controlsFocusable}
                    accessibilityLabel={t('player.lyrics')}
                  />
                )}
              </>
            )}
            {isAudiobook && (
              <>
                <View style={{ width: dp(16) }} />
                <RatePill rate={rate} focusable={controlsFocusable} onPress={music.cycleRate} />
              </>
            )}
            <IconButton
              diameter={CONTROL}
              icon="bedtime"
              activeColor={sleepTimer ? colors.primaryLight : undefined}
              onPress={() => setSleepOpen(true)}
              focusable={controlsFocusable}
              hasTVPreferredFocus={sleepRefocus}
              accessibilityLabel={t('player.sleepTimer')}
            />
          </View>
        </FocusRow>

        <View style={{ width: queueWidth, alignSelf: 'stretch' }}>
          {rightPane === 'lyrics' ? (
            <LyricsPanel
              lyrics={lyrics}
              loading={lyricsLoading}
              position={position}
              focusable={controlsFocusable}
              onSeek={handleSeekCommit}
            />
          ) : (
            <QueuePanel queue={queue} currentIndex={index} focusable={controlsFocusable} onSelect={music.jumpTo} />
          )}
        </View>
      </Fade>

      {error !== '' && (
        <View style={styles.errorRow}>
          <Txt variant="caption" color="error">
            {error}
          </Txt>
          <FocusButton label={t(adminStopped ? 'common.back' : 'common.retry')} onPress={adminStopped ? exit : music.retry} hasTVPreferredFocus />
        </View>
      )}
      {buffering && error === '' && (
        <ActivityIndicator size="large" color={colors.primaryLight} style={styles.buffering} />
      )}
    </OverlayScreen>
  )
}

function RatePill({ rate, focusable, onPress }: { rate: number; focusable: boolean; onPress: () => void }) {
  return (
    <FocusPressable
      onPress={onPress}
      focusable={focusable}
      accessibilityLabel={t('player.playbackSpeed')}
      style={styles.ratePill}
      focusedStyle={styles.ratePillFocused}
    >
      {(focused) => (
        <Txt weight="semibold" tabular color={focused ? 'textOnAccent' : 'text'}>
          {`${rate}x`}
        </Txt>
      )}
    </FocusPressable>
  )
}


const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.overlay },
  panes: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: pagePadding,
    gap: space.xxl,
  },
  // Stretched to the height of the queue, so Apple TV reaches the controls from every row beside them
  stage: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  cover: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: space.lg, textAlign: 'center' },
  album: { marginTop: space.xs, textAlign: 'center' },
  seekRow: { alignSelf: 'stretch', marginTop: space.lg },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: space.lg,
  },
  ratePill: {
    paddingVertical: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceRaised,
  },
  ratePillFocused: { backgroundColor: colors.text },
  errorRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: space.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
  },
  buffering: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: dp(24),
  },
})
