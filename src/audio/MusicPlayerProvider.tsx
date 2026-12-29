// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Global music queue with its shuffle, repeat and sleep-timer policy on top of the native engine, which a car can drive as well

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { request, type MusicTrack as ApiTrack } from '../api'
import { t } from '../i18n'
import type { DownloadedItem } from '../offline/types'
import { replayGainDb, replayGainFactor } from '../replayGain'
import { showToast } from '../phone/feedback'
import { syncSessionContext } from './sessionContext'
import { ensureFavoriteTracks, favoriteTrackIds, refreshFavoriteTracks, subscribeFavoriteTracks } from './favorites'
import { getAudioEngine } from './nativeEngine'
import { clampPlaybackRate, getAudioPreferences, loadAudioPreferences, onAudioPreferencesChange, setAudioPreferences, useAudioPreferences } from './preferences'
import {
  albumToTracks,
  isAudiobookTrack,
  orderedQueueAfter,
  orderedQueueWithout,
  queueAround,
  queueWithout,
  repeatModeForTrack,
  shouldShuffleIncoming,
  shuffleAllPool,
  shuffleArray,
  shuffleModeForTrack,
  sleepTimerFromSetting,
  tracksFromApi,
} from './queuePolicy'
import type { AlbumSource, AudioError, EngineState, MusicPlayerValue, MusicTrack, RepeatMode, ShuffleMode, SleepTimer } from './types'

const SHUFFLE_PAGE = 500
const SHUFFLE_PAGES = 40

const noop = () => {}

const idle: MusicPlayerValue = {
  queue: [],
  index: -1,
  currentTrack: null,
  isPlaying: false,
  loading: false,
  positionSeconds: 0,
  durationSeconds: 0,
  repeatMode: 'off',
  shuffleMode: 'off',
  playbackRate: 1,
  sleepTimer: null,
  error: null,
  playAlbum: noop,
  playTracks: noop,
  play: noop,
  pause: noop,
  toggle: noop,
  stop: noop,
  seek: noop,
  skipTo: noop,
  next: noop,
  previous: noop,
  setRepeatMode: noop,
  setShuffleMode: noop,
  setPlaybackRate: noop,
  setSleepTimer: noop,
  removeFromQueue: noop,
}

const MusicPlayerContext = createContext<MusicPlayerValue>(idle)

// Pages until a short page, since the request helper hands back no total count header
async function libraryTracks(libraryId?: string): Promise<MusicTrack[]> {
  const all: ApiTrack[] = []
  const library = libraryId ? `&library_id=${encodeURIComponent(libraryId)}` : ''
  for (let page = 1; page <= SHUFFLE_PAGES; page++) {
    const rows = await request<ApiTrack[]>(`/music/tracks?page=${page}&limit=${SHUFFLE_PAGE}${library}`)
    const list = Array.isArray(rows) ? rows : []
    all.push(...list)
    if (list.length < SHUFFLE_PAGE) break
  }
  return tracksFromApi(all)
}

// Imported on first use, so the node tests load the player without the offline layer and its native module
async function downloadedItems(): Promise<DownloadedItem[]> {
  const { getCatalogSnapshot } = await import('../offline/catalog')
  return getCatalogSnapshot()
}

// Imported on first use like the catalog, and an offline state already known skips a request that would only wait for its timeout
async function serverKnownOffline(): Promise<boolean> {
  return import('../connectivity').then((connectivity) => !connectivity.isServerOnline(), () => false)
}

function errorMessage(error: AudioError): string | null {
  switch (error.kind) {
    case 'limit':
      return t('player.streamLimitReached', { limit: error.limit })
    case 'stream':
      return t('player.streamError')
    case 'missing':
      return t('detailCommon.fileMissing')
    case 'expired':
      if (error.reason === 'superseded' || error.reason === 'ended') return null
      return t(error.reason === 'stopped' ? 'player.stoppedByAdmin' : 'player.pausedExpired')
    default:
      return null
  }
}

export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const engine = useMemo(() => getAudioEngine(), [])
  const prefs = useAudioPreferences()
  const favorites = useSyncExternalStore(subscribeFavoriteTracks, favoriteTrackIds)
  const [queue, setQueue] = useState<MusicTrack[]>(() => engine.currentTracks())
  const [index, setIndex] = useState(() => engine.currentState().index)
  const [engineState, setEngineState] = useState<EngineState>(() => engine.currentState())
  const [orderedQueue, setOrderedQueue] = useState<MusicTrack[]>(() => engine.currentTracks())
  const [shuffleMode, setShuffleModeState] = useState<ShuffleMode>('off')
  const [playbackRate, setPlaybackRateState] = useState(1)
  const [sleepTimer, setSleepTimerState] = useState<SleepTimer>(null)
  const currentTrack = queue[index] ?? null
  const bookMode = isAudiobookTrack(currentTrack)
  const effectiveShuffle = shuffleModeForTrack(shuffleMode, currentTrack)
  const effectiveRepeat = repeatModeForTrack(prefs.repeatMode, currentTrack)

  const queueRef = useRef(queue)
  queueRef.current = queue
  const indexRef = useRef(index)
  indexRef.current = index
  const positionRef = useRef(engineState.positionSeconds)
  positionRef.current = engineState.positionSeconds
  const playingRef = useRef(engineState.isPlaying)
  playingRef.current = engineState.isPlaying
  const libraryIdRef = useRef<string | undefined>(undefined)
  // Every user action takes a newer ticket, so a slow shuffle pool cannot land on top of a skip made meanwhile
  const ticketRef = useRef(0)
  // Counts shuffle mode changes alone, since a skip must not stop an empty pool from handing the previous mode back
  const modeChangeRef = useRef(0)
  const pushedRef = useRef<MusicTrack[]>([])

  const pushQueue = useCallback((tracks: MusicTrack[], startIndex: number, startTimeSeconds?: number, paused?: boolean) => {
    pushedRef.current = tracks
    engine.setQueue(tracks, startIndex, startTimeSeconds, paused)
  }, [engine])

  useEffect(() => {
    void loadAudioPreferences()
    return onAudioPreferencesChange(() => {
      engine.setQuality(getAudioPreferences().streamQuality)
      void syncSessionContext().catch(() => {})
    })
  }, [engine])

  const applyShuffleMode = useCallback(async (mode: ShuffleMode, current: MusicTrack | null, ordered: MusicTrack[], previous: ShuffleMode) => {
    if (!current) return
    const ticket = ++ticketRef.current
    const change = modeChangeRef.current
    let rebuilt: { queue: MusicTrack[]; index: number }
    if (mode === 'off') {
      rebuilt = queueAround(ordered, current, false)
    } else if (mode === 'album') {
      rebuilt = queueAround(shuffleArray(ordered.filter((track) => track.albumId === current.albumId)), current, true)
    } else {
      const libraryId = libraryIdRef.current || current.libraryId
      const served = await serverKnownOffline() ? null : await libraryTracks(libraryId).catch(() => null)
      const downloads = served ? [] : await downloadedItems().catch(() => [])
      const settled = shuffleAllPool(served, downloads, libraryId, previous)
      if (settled.mode !== 'all') {
        if (change === modeChangeRef.current) {
          shuffleRef.current = settled.mode
          setShuffleModeState(settled.mode)
        }
        return
      }
      rebuilt = queueAround(shuffleArray(settled.pool), current, true)
    }
    if (ticket !== ticketRef.current) return
    pushQueue(rebuilt.queue, rebuilt.index, positionRef.current, !playingRef.current)
  }, [pushQueue])

  const orderedRef = useRef(orderedQueue)
  orderedRef.current = orderedQueue
  const shuffleRef = useRef(shuffleMode)
  shuffleRef.current = shuffleMode
  const currentRef = useRef(currentTrack)
  currentRef.current = currentTrack

  // Books never shuffle, so a mode chosen while one plays waits for the next music queue
  const setShuffleMode = useCallback((mode: ShuffleMode) => {
    const previous = shuffleRef.current
    if (mode === previous) return
    // Set ahead of the render, so a playAlbum in the same handler already starts shuffled
    shuffleRef.current = mode
    modeChangeRef.current++
    setShuffleModeState(mode)
    if (!isAudiobookTrack(currentRef.current)) void applyShuffleMode(mode, currentRef.current, orderedRef.current, previous)
  }, [applyShuffleMode])

  const setRepeatMode = useCallback((mode: RepeatMode) => {
    if (isAudiobookTrack(currentRef.current)) return
    setAudioPreferences({ repeatMode: mode })
  }, [])

  // Modes the native side reports that this app did not push came from the car, and the app adopts them
  const pushedModes = useRef<{ shuffle: ShuffleMode; repeat: RepeatMode } | null>(null)
  const reportedModes = useRef<{ shuffle: ShuffleMode; repeat: RepeatMode } | null>(null)
  const adoptRef = useRef({ setShuffleMode, setRepeatMode })
  adoptRef.current = { setShuffleMode, setRepeatMode }

  useEffect(() => {
    let lastError: AudioError | null = null
    const offState = engine.onState((state) => {
      setEngineState(state)
      setIndex(state.index)
      const previous = reportedModes.current
      reportedModes.current = { shuffle: state.shuffleMode, repeat: state.repeatMode }
      const pushed = pushedModes.current
      if (previous && pushed) {
        if (state.shuffleMode !== previous.shuffle && state.shuffleMode !== pushed.shuffle) adoptRef.current.setShuffleMode(state.shuffleMode)
        if (state.repeatMode !== previous.repeat && state.repeatMode !== pushed.repeat) adoptRef.current.setRepeatMode(state.repeatMode)
      }
      if (state.error === lastError) return
      lastError = state.error
      const message = state.error ? errorMessage(state.error) : null
      if (message) showToast(message, 'error')
    })
    const offQueue = engine.onQueue((tracks, nextIndex) => {
      setQueue(tracks)
      setIndex(nextIndex)
      setOrderedQueue((previous) => orderedQueueAfter(previous, pushedRef.current, tracks))
      if (tracks.length === 0) setSleepTimerState(null)
    })
    const offFavorite = engine.onFavorite(() => {
      void refreshFavoriteTracks()
    })
    return () => {
      offState()
      offQueue()
      offFavorite()
    }
  }, [engine])

  const gainFactor = useMemo(
    () => replayGainFactor(replayGainDb(queue, currentTrack, prefs.volumeLeveling)),
    [queue, currentTrack, prefs.volumeLeveling],
  )

  useEffect(() => {
    engine.setGain(gainFactor)
  }, [engine, gainFactor])

  useEffect(() => {
    pushedModes.current = { shuffle: effectiveShuffle, repeat: effectiveRepeat }
    engine.setShuffleMode(effectiveShuffle)
    engine.setRepeatMode(effectiveRepeat)
  }, [engine, effectiveShuffle, effectiveRepeat])

  const mediaType = currentTrack?.mediaType
  useEffect(() => {
    const target = mediaType === 'audiobook' ? getAudioPreferences().audiobookRate : 1
    setPlaybackRateState(target)
    engine.setPlaybackRate(target)
  }, [engine, mediaType])

  // The car shows a heart for music only, and null hides it for a book or an empty queue
  const currentId = currentTrack?.mediaFileId
  const favorite = currentTrack && !bookMode ? favorites.has(currentTrack.mediaFileId) : null
  useEffect(() => {
    if (currentId && !bookMode) void ensureFavoriteTracks()
  }, [currentId, bookMode])
  useEffect(() => {
    engine.setFavorite(favorite)
  }, [engine, favorite])

  const playTracks = useCallback((tracks: MusicTrack[], startIndex = 0, startTime = 0) => {
    if (tracks.length === 0) return
    const firstIndex = Math.min(Math.max(startIndex, 0), tracks.length - 1)
    const incoming = tracks[firstIndex]
    ticketRef.current++
    setOrderedQueue(tracks)
    libraryIdRef.current = tracks[0]?.libraryId
    const built = shouldShuffleIncoming(shuffleRef.current, incoming)
      ? queueAround(shuffleArray(tracks), incoming, true)
      : { queue: tracks, index: firstIndex }
    engine.setQuality(getAudioPreferences().streamQuality)
    pushQueue(built.queue, built.index, startTime)
    engine.play()
  }, [engine, pushQueue])

  const playAlbum = useCallback((album: AlbumSource, startFileId?: string, startTime = 0) => {
    const tracks = albumToTracks(album)
    const found = startFileId ? tracks.findIndex((track) => track.mediaFileId === startFileId) : -1
    playTracks(tracks, Math.max(found, 0), startTime)
  }, [playTracks])

  const play = useCallback(() => engine.play(), [engine])
  const pause = useCallback(() => engine.pause(), [engine])
  const toggle = useCallback(() => {
    if (playingRef.current) engine.pause()
    else engine.play()
  }, [engine])
  const seek = useCallback((seconds: number) => engine.seek(seconds), [engine])

  const skipTo = useCallback((target: number) => {
    if (target < 0 || target >= queueRef.current.length) return
    ticketRef.current++
    engine.skipTo(target)
  }, [engine])

  const next = useCallback(() => {
    const length = queueRef.current.length
    if (length === 0) return
    ticketRef.current++
    if (length === 1) engine.skipTo(indexRef.current, true)
    else engine.skipTo((indexRef.current + 1) % length)
  }, [engine])

  // Three seconds into a track, previous starts it over instead of going back
  const previous = useCallback(() => {
    const length = queueRef.current.length
    if (length === 0) return
    ticketRef.current++
    if (positionRef.current > 3 || length === 1) engine.skipTo(indexRef.current, true)
    else engine.skipTo((indexRef.current - 1 + length) % length)
  }, [engine])

  const stop = useCallback(() => {
    ticketRef.current++
    setSleepTimerState(null)
    engine.setSleepTimer(null)
    void engine.stop()
  }, [engine])

  const setPlaybackRate = useCallback((rate: number) => {
    const clamped = clampPlaybackRate(rate)
    setPlaybackRateState(clamped)
    if (isAudiobookTrack(currentRef.current)) setAudioPreferences({ audiobookRate: clamped })
    engine.setPlaybackRate(clamped)
  }, [engine])

  const setSleepTimer = useCallback((setting: number | 'track' | null) => {
    const timer = sleepTimerFromSetting(setting, Date.now())
    setSleepTimerState(timer)
    engine.setSleepTimer(timer, () => setSleepTimerState(null))
  }, [engine])

  const removeFromQueue = useCallback((position: number) => {
    const current = queueRef.current
    if (!current[position]) return
    const rebuilt = queueWithout(current, indexRef.current, position)
    if (!rebuilt) {
      stop()
      return
    }
    ticketRef.current++
    setOrderedQueue((ordered) => orderedQueueWithout(ordered, current, position))
    const keepsPosition = position !== indexRef.current
    pushQueue(rebuilt.queue, rebuilt.index, keepsPosition ? positionRef.current : 0, !playingRef.current)
  }, [pushQueue, stop])

  const value = useMemo<MusicPlayerValue>(() => ({
    queue,
    index: queue.length > 0 ? index : -1,
    currentTrack,
    isPlaying: engineState.isPlaying,
    loading: engineState.loading,
    positionSeconds: engineState.positionSeconds,
    durationSeconds: engineState.durationSeconds,
    repeatMode: effectiveRepeat,
    shuffleMode: effectiveShuffle,
    playbackRate,
    sleepTimer,
    error: engineState.error,
    playAlbum,
    playTracks,
    play,
    pause,
    toggle,
    stop,
    seek,
    skipTo,
    next,
    previous,
    setRepeatMode,
    setShuffleMode,
    setPlaybackRate,
    setSleepTimer,
    removeFromQueue,
  }), [
    queue, index, currentTrack, engineState, effectiveRepeat, effectiveShuffle, playbackRate, sleepTimer,
    playAlbum, playTracks, play, pause, toggle, stop, seek, skipTo, next, previous,
    setRepeatMode, setShuffleMode, setPlaybackRate, setSleepTimer, removeFromQueue,
  ])

  return <MusicPlayerContext.Provider value={value}>{children}</MusicPlayerContext.Provider>
}

export function useMusicPlayer(): MusicPlayerValue {
  return useContext(MusicPlayerContext)
}
