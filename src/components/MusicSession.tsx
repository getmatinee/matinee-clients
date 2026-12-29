// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// TV music and audiobook playback that outlives the player screen, so a queue keeps playing while the viewer browses

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import Video, { type VideoRef } from 'react-native-video'
import { startStream, stopStream } from '../api'
import { getCachedTVSettings, PLAYBACK_RATES, updateTVSettings } from '../appSettings'
import { isAudiobookTrack, queueAround, repeatModeForTrack, shuffleArray, sleepTimerFromSetting } from '../audio/queuePolicy'
import type { SleepTimer } from '../audio/types'
import { t } from '../i18n'
import { saveIntervalFor } from '../playbackProgress'
import { pausedAfter, remoteActionOf } from '../playerSeek'
import { nextQueueIndex, nextRepeatMode, type RepeatMode } from '../queueAdvance'
import { replayGainDb, replayGainFactor } from '../replayGain'
import { usePlaybackRecovery } from '../usePlaybackRecovery'
import { usePlaybackReporting } from '../usePlaybackReporting'
import { useRemoteEvents } from '../hooks/useRemoteEvents'
import type { QueueTrack } from '../queueTrack'

interface MusicSessionState {
  queue: QueueTrack[]
  index: number
  paused: boolean
  position: number
  duration: number
  buffering: boolean
  streaming: boolean
  error: string
  adminStopped: boolean
  rate: number
}

// track is null while nothing plays. Shuffle and repeat are off for an audiobook
export interface MusicSession extends MusicSessionState {
  track: QueueTrack | null
  shuffle: boolean
  repeat: RepeatMode
  sleepTimer: SleepTimer
  toggleShuffle: () => void
  cycleRepeat: () => void
  setSleepTimer: (setting: number | 'track' | null) => void
  setPaused: (paused: boolean) => void
  toggle: () => void
  seek: (seconds: number) => void
  next: () => void
  previous: () => void
  jumpTo: (index: number) => void
  cycleRate: () => void
  retry: () => void
  stop: () => void
  openPlayer: () => void
}

// settle stops as well and resolves once the engine is gone, which is after its stopped report left under the account that played
export interface MusicSessionHandle {
  play: (queue: QueueTrack[], startIndex: number) => void
  stop: () => void
  settle: () => Promise<void>
}

interface EngineControls {
  setPaused: (next: (paused: boolean) => boolean) => void
  seek: (seconds: number) => void
  skip: (next: (index: number) => number) => void
  setShuffle: (on: boolean) => void
  cycleRate: () => void
  retry: () => void
}

const IDLE: MusicSessionState = {
  queue: [],
  index: 0,
  paused: true,
  position: 0,
  duration: 0,
  buffering: false,
  streaming: false,
  error: '',
  adminStopped: false,
  rate: 1,
}

const noop = () => {}

const MusicSessionContext = createContext<MusicSession>({
  ...IDLE,
  track: null,
  shuffle: false,
  repeat: 'off',
  sleepTimer: null,
  toggleShuffle: noop,
  cycleRepeat: noop,
  setSleepTimer: noop,
  setPaused: noop,
  toggle: noop,
  seek: noop,
  next: noop,
  previous: noop,
  jumpTo: noop,
  cycleRate: noop,
  retry: noop,
  stop: noop,
  openPlayer: noop,
})

export function useMusicSession(): MusicSession {
  return useContext(MusicSessionContext)
}

type NowPlaying = Pick<MusicSession, 'track' | 'paused' | 'error' | 'openPlayer'>

const NowPlayingContext = createContext<NowPlaying>({ track: null, paused: true, error: '', openPlayer: noop })

// What a browse screen shows of the session, which changes with the track and not with every position report
export function useNowPlaying(): NowPlaying {
  return useContext(NowPlayingContext)
}

// Play swaps the whole queue, so starting an audiobook ends the music before it. The remote's play and pause keys reach the session on every screen
export function MusicSessionProvider({
  ref,
  onOpenPlayer,
  children,
}: {
  ref?: Ref<MusicSessionHandle>
  onOpenPlayer: () => void
  children: ReactNode
}) {
  const [current, setCurrent] = useState<{ queue: QueueTrack[]; startIndex: number; generation: number } | null>(null)
  const [state, setState] = useState<MusicSessionState>(IDLE)
  const controlsRef = useRef<EngineControls | null>(null)
  const openRef = useRef(onOpenPlayer)
  openRef.current = onOpenPlayer
  const stateRef = useRef(state)
  stateRef.current = state
  const generationRef = useRef(0)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState<RepeatMode>('off')
  const [sleepTimer, setSleepTimerState] = useState<SleepTimer>(null)
  const shuffleRef = useRef(shuffle)
  shuffleRef.current = shuffle
  const repeatRef = useRef(repeat)
  repeatRef.current = repeat

  // The settings load after this provider mounts, so the stored repeat mode is read when a queue starts
  const play = useCallback((queue: QueueTrack[], startIndex: number) => {
    if (queue.length === 0) return
    setRepeat(getCachedTVSettings().repeatMode)
    generationRef.current += 1
    setState({ ...IDLE, queue, index: startIndex, paused: false, rate: stateRef.current.rate })
    setCurrent({ queue, startIndex, generation: generationRef.current })
  }, [])

  const stop = useCallback(() => {
    setCurrent(null)
    setState(IDLE)
    setSleepTimerState(null)
  }, [])

  useEffect(() => {
    if (sleepTimer?.kind !== 'minutes') return
    const timer = setTimeout(() => {
      controlsRef.current?.setPaused(() => true)
      setSleepTimerState(null)
    }, Math.max(0, sleepTimer.endsAt - Date.now()))
    return () => clearTimeout(timer)
  }, [sleepTimer])

  const toggleShuffle = useCallback(() => {
    if (isAudiobookTrack(stateRef.current.queue[stateRef.current.index])) return
    const on = !shuffleRef.current
    controlsRef.current?.setShuffle(on)
    setShuffle(on)
  }, [])

  const cycleRepeat = useCallback(() => {
    if (isAudiobookTrack(stateRef.current.queue[stateRef.current.index])) return
    const mode = nextRepeatMode(repeatRef.current)
    setRepeat(mode)
    void updateTVSettings({ repeatMode: mode })
  }, [])

  const setSleepTimer = useCallback((setting: number | 'track' | null) => setSleepTimerState(sleepTimerFromSetting(setting, Date.now())), [])
  const clearSleepTimer = useCallback(() => setSleepTimerState(null), [])

  const settling = useRef<Array<() => void>>([])
  const playingRef = useRef(false)
  playingRef.current = current != null
  const settle = useCallback(() => new Promise<void>((resolve) => {
    if (!playingRef.current) {
      resolve()
      return
    }
    settling.current.push(resolve)
    stop()
  }), [stop])

  // Runs after the engine's own cleanup, which is where the stopped report goes out
  useEffect(() => {
    if (current) return
    const waiting = settling.current
    settling.current = []
    waiting.forEach((resolve) => resolve())
  }, [current])

  useImperativeHandle(ref, () => ({ play, stop, settle }), [play, stop, settle])

  const playing = current != null
  useRemoteEvents((event) => {
    if (!playing || stateRef.current.adminStopped) return
    const action = remoteActionOf(event?.eventType, event?.eventKeyAction)
    if (action?.kind !== 'playback') return
    controlsRef.current?.setPaused((paused) => pausedAfter(action.key, paused))
  })

  const openPlayer = useCallback(() => openRef.current(), [])
  const track = playing ? state.queue[state.index] ?? null : null
  const nowPlaying = useMemo<NowPlaying>(
    () => ({ track, paused: state.paused, error: state.error, openPlayer }),
    [track, state.paused, state.error, openPlayer],
  )

  const value = useMemo<MusicSession>(() => {
    const queueLength = state.queue.length
    const trackRepeat = repeatModeForTrack(repeat, track)
    // Repeat one holds a track only at its own end, so the skip key moves on as repeat all would
    const skipRepeat = trackRepeat === 'one' ? 'all' : trackRepeat
    return {
      ...state,
      track,
      shuffle: shuffle && !isAudiobookTrack(track),
      repeat: trackRepeat,
      sleepTimer,
      toggleShuffle,
      cycleRepeat,
      setSleepTimer,
      setPaused: (paused) => controlsRef.current?.setPaused(() => paused),
      toggle: () => controlsRef.current?.setPaused((paused) => !paused),
      seek: (seconds) => controlsRef.current?.seek(seconds),
      next: () => controlsRef.current?.skip((index) => nextQueueIndex(skipRepeat, index, queueLength) ?? index),
      previous: () => controlsRef.current?.skip((index) => (index > 0 ? index - 1 : index)),
      jumpTo: (target) => controlsRef.current?.skip(() => target),
      cycleRate: () => controlsRef.current?.cycleRate(),
      retry: () => controlsRef.current?.retry(),
      stop,
      openPlayer,
    }
  }, [state, track, shuffle, repeat, sleepTimer, toggleShuffle, cycleRepeat, setSleepTimer, stop, openPlayer])

  return (
    <MusicSessionContext.Provider value={value}>
      <NowPlayingContext.Provider value={nowPlaying}>{children}</NowPlayingContext.Provider>
      {current && (
        <MusicEngine
          key={current.generation}
          queue={current.queue}
          startIndex={current.startIndex}
          shuffle={shuffle}
          repeat={repeat}
          sleepAtTrackEnd={sleepTimer?.kind === 'track'}
          controlsRef={controlsRef}
          onState={setState}
          onExpired={stop}
          onSleepElapsed={clearSleepTimer}
        />
      )}
    </MusicSessionContext.Provider>
  )
}

// Unmounting ends the session. queue keeps the original order, which shuffle returns to
function MusicEngine({
  queue,
  startIndex,
  shuffle,
  repeat,
  sleepAtTrackEnd,
  controlsRef,
  onState,
  onExpired,
  onSleepElapsed,
}: {
  queue: QueueTrack[]
  startIndex: number
  shuffle: boolean
  repeat: RepeatMode
  sleepAtTrackEnd: boolean
  controlsRef: RefObject<EngineControls | null>
  onState: (state: MusicSessionState) => void
  onExpired: () => void
  onSleepElapsed: () => void
}) {
  const [place, setPlace] = useState(() =>
    shuffle && !isAudiobookTrack(queue[startIndex]) ? queueAround(shuffleArray(queue), queue[startIndex], true) : { queue, index: startIndex },
  )
  const { queue: order, index } = place
  const [replays, setReplays] = useState(0)
  const startPausedRef = useRef(false)
  const [stream, setStream] = useState<{ url: string; hls: boolean } | null>(null)
  const [paused, setPaused] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(queue[startIndex]?.durationSeconds ?? 0)
  const [error, setError] = useState('')
  const [adminStopped, setAdminStopped] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [rate, setRate] = useState(() => getCachedTVSettings().audiobookRate)
  const resumeRef = useRef(0)
  const initialResumeRef = useRef(queue[startIndex]?.resumeSeconds ?? 0)
  const videoRef = useRef<VideoRef>(null)
  const sessionRef = useRef<string | undefined>(undefined)
  const attemptRef = useRef<string | undefined>(undefined)
  const pausedRef = useRef(false)
  const positionRef = useRef(0)
  // Empty until the track effect has reset the position, so nothing reports a position from the track before
  const positionFileIdRef = useRef('')
  const bufferingRef = useRef(false)
  const streamAttachedRef = useRef(false)
  const currentTrackIdRef = useRef('')
  pausedRef.current = paused
  positionRef.current = position
  bufferingRef.current = buffering
  streamAttachedRef.current = stream != null
  const track = order[index]
  currentTrackIdRef.current = track.mediaFileId
  const isAudiobook = track.mediaType === 'audiobook'
  const volume = replayGainFactor(replayGainDb(queue, track, getCachedTVSettings().volumeLeveling))
  const expiredRef = useRef(onExpired)
  expiredRef.current = onExpired

  const releaseStream = useCallback(() => {
    stopStream(sessionRef.current)
    sessionRef.current = undefined
  }, [])

  const pausePlayback = useCallback(() => setPaused(true), [])

  const { retryNonce, scheduleRecovery, noteProgress, resetForNewFile, stopRecovery, isStopped, restartFromError, restoreStream } =
    usePlaybackRecovery({
      currentIdRef: currentTrackIdRef,
      positionRef,
      pausedRef,
      bufferingRef,
      streamAttachedRef,
      resumeRef,
      setBuffering,
      onGiveUp: (failure) => {
        releaseStream()
        if ((failure as { expired?: boolean })?.expired) {
          expiredRef.current()
        } else if ((failure as { code?: string })?.code === 'player.stoppedByAdmin') {
          setAdminStopped(true)
          setPaused(true)
          setStream(null)
          setError(t('player.stoppedByAdmin'))
        } else if ((failure as { code?: string })?.code) {
          setError((failure as Error).message)
        } else setError(t('tv.playerError'))
      },
      start: (fileId) => startStream(fileId, { quality: 'original', previousAttemptId: attemptRef.current }),
      attach: (started) => {
        releaseStream()
        sessionRef.current = started.sessionId
        attemptRef.current = started.attemptId
        setStream({ url: started.url, hls: started.hls })
      },
    })

  const { report } = usePlaybackReporting({
    fileId: track.mediaFileId,
    paused,
    positionRef,
    positionFileIdRef,
    attemptRef,
    minIntervalMs: saveIntervalFor(track.mediaType),
    pause: pausePlayback,
    releaseStream,
    restoreStream,
    onStopped: () => {
      stopRecovery()
      setAdminStopped(true)
      setStream(null)
      setBuffering(false)
      setError(t('player.stoppedByAdmin'))
    },
  })

  useEffect(() => {
    let cancelled = false
    stopRecovery()
    releaseStream()
    setStream(null)
    setError('')
    positionFileIdRef.current = track.mediaFileId
    setPosition(0)
    setDuration(track.durationSeconds || 0)
    setPaused(startPausedRef.current)
    startPausedRef.current = false
    resetForNewFile()
    setAdminStopped(false)
    resumeRef.current = initialResumeRef.current
    initialResumeRef.current = 0
    attemptRef.current = undefined
    startStream(track.mediaFileId, { quality: 'original' })
      .then((started) => {
        if (cancelled) {
          stopStream(started.sessionId)
          return
        }
        sessionRef.current = started.sessionId
        attemptRef.current = started.attemptId
        setStream({ url: started.url, hls: started.hls })
      })
      .catch((err: any) => {
        if (cancelled) return
        if (err?.code === 'player.stoppedByAdmin') setAdminStopped(true)
        setError(err?.message || t('tv.playerError'))
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track.mediaFileId])

  useEffect(
    () => () => {
      stopRecovery()
      releaseStream()
    },
    [stopRecovery, releaseStream],
  )

  useImperativeHandle(
    controlsRef,
    () => ({
      setPaused: (next) => setPaused(next),
      seek: (seconds) => {
        videoRef.current?.seek(seconds)
        setPosition(seconds)
      },
      skip: (next) => setPlace((at) => ({ ...at, index: next(at.index) })),
      setShuffle: (on) => setPlace((at) => queueAround(on ? shuffleArray(queue) : queue, at.queue[at.index], on)),
      cycleRate: () => {
        const nextRate = PLAYBACK_RATES[(PLAYBACK_RATES.indexOf(rate) + 1) % PLAYBACK_RATES.length]
        setRate(nextRate)
        void updateTVSettings({ audiobookRate: nextRate })
      },
      retry: () => {
        setError('')
        restartFromError()
      },
    }),
    [rate, restartFromError, queue],
  )

  useEffect(() => {
    onState({ queue: order, index, paused, position, duration, buffering, streaming: stream != null, error, adminStopped, rate })
  }, [onState, order, index, paused, position, duration, buffering, stream, error, adminStopped, rate])

  const onProgress = ({ currentTime }: { currentTime: number }) => {
    setPosition(currentTime)
    setBuffering(false)
    noteProgress(currentTime)
    if (currentTime > 0) report(currentTime)
  }

  const onEnd = () => {
    if (isStopped()) return
    const played = duration > 0 ? duration : track.durationSeconds
    if (played > 0) report(played, { force: true, ended: true })
    const next = nextQueueIndex(repeatModeForTrack(repeat, track), index, order.length)
    if (sleepAtTrackEnd) onSleepElapsed()
    if (next === null || (sleepAtTrackEnd && next === index)) {
      setPaused(true)
      videoRef.current?.seek(0)
      setPosition(0)
      return
    }
    // An ended player does not start again from a seek on every platform, so the same stream is mounted anew
    if (next === index) {
      setPosition(0)
      setReplays((count) => count + 1)
      return
    }
    startPausedRef.current = sleepAtTrackEnd
    setPlace((at) => ({ ...at, index: next }))
  }

  if (!stream) return null
  return (
    <Video
      ref={videoRef}
      key={stream.url + ':' + retryNonce + ':' + replays}
      source={stream.hls ? { uri: stream.url, type: 'm3u8' } : { uri: stream.url }}
      paused={paused}
      rate={isAudiobook ? rate : 1}
      volume={volume}
      playInBackground={false}
      style={{ width: 0, height: 0 }}
      onLoad={(data: any) => {
        if (data?.duration > 0) setDuration(data.duration)
        if (resumeRef.current > 0) {
          videoRef.current?.seek(resumeRef.current)
          setPosition(resumeRef.current)
          resumeRef.current = 0
        }
      }}
      onBuffer={({ isBuffering }: { isBuffering: boolean }) => setBuffering(isBuffering)}
      onProgress={onProgress}
      onEnd={onEnd}
      onError={scheduleRecovery}
    />
  )
}
