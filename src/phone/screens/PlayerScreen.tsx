// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Full-screen video player of the phone app with touch controls, picture in picture, the kids lock and downloaded files

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, AppState, BackHandler, Platform, Pressable, StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native'
import Video, { type VideoRef } from 'react-native-video'
import { LinearGradient } from 'expo-linear-gradient'
import { CommonActions, usePreventRemove } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import PhoneSystem from '../../../modules/phone-system'
import {
  currentConnection,
  getAccount,
  getMediaDetail,
  getMediaFileTracks,
  getNextEpisode,
  getPlaybackMarkers,
  getPrevEpisode,
  getResume,
  getTrickplayManifest,
  getUserPreferences,
  saveSubtitleOffset,
  setSeriesTrackPrefs,
  setUserPreferences,
  startStream,
  stopStream,
  type MediaFileTracks,
  type NextEpisode,
  type SideloadedSubtitle,
} from '../../api'
import { apiErrorStatus } from '../../apiError'
import { chapterIndexAt, chapterThumbnailTime, chapterTitle, type Chapter, type TimelineChapter } from '../../chapters'
import { formatSubtitleOffset, stepSubtitleOffset } from '../../subtitleCues'
import { cueLook, normalCueSize, type SubtitleAppearance } from '../../subtitleAppearance'
import { parseWebVtt, type SubtitleCue } from '../../webvtt'
import Downloads from '../../../modules/downloads'
import { progressScope } from '../../progressQueueCore'
import { pauseMusicForVideo } from '../../audio'
import { formatEpisodeSubtitle, formatEpisodeTitle } from '../../episodeTitle'
import { playerHeading } from '../../playerHeading'
import { formatEndsAt, t } from '../../i18n'
import { mediaParts } from '../../mediaFiles'
import { downloadProgress, getLocalFile, rememberDownloadProgress, useOnline } from '../../offline'
import { onServerRecovered } from '../../connectivity'
import { downloadedNeighbour } from '../../offline/deviceStates'
import type { SeriesDetail } from '../api/video'
import { cachedSubtitleAppearance, rememberSubtitleAppearance } from '../player/subtitleLook'
import { topChromeHeight } from '../player/chromeLayout'
import { playerChapters } from '../player/playerChapters'
import { forgetOffset, keepOffset, pendingOffset } from '../player/subtitleOffsets'
import { cueSourceFor, readCueText } from '../player/subtitleSource'
import { fromTimeline, partAfter, toTimeline } from '../../partPlayback'
import { buildPartTimeline, type MediaPart } from '../../partTimeline'
import { resumePosition, saveIntervalFor } from '../../playbackProgress'
import { getQueuedProgress } from '../../progressQueue'
import { clampToDuration } from '../../playerSeek'
import { activeSkipPrompt, creditsSkipTarget, type PlaybackMarkers } from '../../skipPrompt'
import {
  buildAudioOptions,
  buildSubtitleOptions,
  fallbackAudioOption,
  languageKey,
  languageOfKey,
  optionForLanguage,
  type PlayerTrack,
  type TrackOption,
} from '../../trackLanguage'
import { trickplayPreview, type TrickplayManifest } from '../../trickplay'
import { pictureQuality } from '../../qualityRungs'
import { pollTrickplay } from '../../trickplayPolling'
import { trickplaySource } from '../../trickplaySource'
import { retriedRefusal } from '../../playbackRecovery'
import { usePlaybackRecovery } from '../../usePlaybackRecovery'
import type { RootScreenProps } from '../navigation'
import { leaveForPage } from '../navigationRef'
import { downloadResumeState, localStream, localTracks } from '../player/localSource'
import { giveUpKey, waitingKey } from '../player/startText'
import { cachedKidsMode } from '../player/offlineKids'
import { autoHides, CONTROLS_HIDE_MS, NO_TAP, seekZoneFor, TAP_WINDOW_MS, tapOutcome, upNextShown, type TapBurst } from '../player/touchSeek'
import { usePlaybackReporting } from '../../usePlaybackReporting'
import { space } from '../theme'
import Button from '../components/Button'
import { ChromeButton, ChromeText, useChrome } from '../components/video/PlayerChrome'
import SubtitleOverlay from '../components/video/SubtitleOverlay'
import WaitingCover from '../components/video/WaitingCover'
import { Notice, SeekFeedback, SkipButton, UnlockButton, UpNextCard } from '../components/video/PlayerOverlays'
import SeekSlider from '../components/video/SeekSlider'
import TrackSheet, { type TrackSection } from '../components/video/TrackSheet'

const HLS_BUFFER_CONFIG = {
  minBufferMs: 36000,
  maxBufferMs: 36000,
  bufferForPlaybackMs: 2500,
  bufferForPlaybackAfterRebufferMs: 5000,
  backBufferDurationMs: 30000,
}
const LOCK_HINT_MS = 3000
const FEEDBACK_LINGER_MS = 600
const SEEK_SECONDS = 10
const PIP_GRACE_MS = 1000
// The last offset of a run of presses is saved, as the web player does
const OFFSET_SAVE_MS = 600
const CHAPTER_NOTICE_MS = 2500

type StartedStream = Awaited<ReturnType<typeof startStream>>

interface PlayerStream {
  fileId: string
  url: string
  hls: boolean
  subtitles: SideloadedSubtitle[]
  subtitlePaths: string[]
  sourceHeight: number | null
  local: boolean
}

interface TrickplayInfo extends TrickplayManifest {
  fileId: string
  token: string
}

function clear(hex: string): string {
  return /^#[0-9a-f]{6}$/i.test(hex) ? `${hex}00` : hex
}

export default function PlayerScreen({ route, navigation }: RootScreenProps<'Player'>) {
  const { mediaFileId, title, seriesMediaId, seriesTitle, filmMediaId, parts: givenParts, startSeconds, extra = false, art } = route.params
  const chrome = useChrome()
  const insets = useSafeAreaInsets()
  const windowSize = useWindowDimensions()
  const online = useOnline()
  const onlineRef = useRef(online)
  onlineRef.current = online

  const [current, setCurrent] = useState({ fileId: mediaFileId, title })
  const [parts, setParts] = useState<MediaPart[]>(givenParts ?? [])
  const [stream, setStream] = useState<PlayerStream | null>(null)
  const [paused, setPaused] = useState(false)
  const [buffering, setBuffering] = useState(true)
  const [pictured, setPictured] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [sheet, setSheet] = useState<TrackSection | null>(null)
  const [autoplay, setAutoplay] = useState(true)
  const [kidsMode, setKidsMode] = useState(cachedKidsMode)
  const [upNextWindow, setUpNextWindow] = useState(10)
  const [audioOptions, setAudioOptions] = useState<TrackOption[]>([])
  const [textOptions, setTextOptions] = useState<TrackOption[]>([])
  const [quality, setQuality] = useState('original')
  const [currentHeight, setCurrentHeight] = useState<number | null>(null)
  const [trackHeight, setTrackHeight] = useState<number | null>(null)
  const [selectedAudioKey, setSelectedAudioKey] = useState('')
  const [selectedTextKey, setSelectedTextKey] = useState('')
  const [upNextToast, setUpNextToast] = useState('')
  const [upNextDismissed, setUpNextDismissed] = useState(false)
  const [prevEpisode, setPrevEpisode] = useState<NextEpisode | null>(null)
  const [nextEpisode, setNextEpisode] = useState<NextEpisode | null>(null)
  const [trickplay, setTrickplay] = useState<TrickplayInfo | null>(null)
  const [trickplayRetry, setTrickplayRetry] = useState(0)
  const [markers, setMarkers] = useState<PlaybackMarkers | null>(null)
  const [autoSkipIntro, setAutoSkipIntro] = useState(false)
  const [skipNotice, setSkipNotice] = useState(false)
  const [error, setError] = useState('')
  const [adminStopped, setAdminStopped] = useState(false)
  const [held, setHeld] = useState(false)
  const [locked, setLocked] = useState(false)
  const [lockHint, setLockHint] = useState(false)
  const [pip, setPip] = useState(false)
  const [scrubbing, setScrubbing] = useState(false)
  const [feedback, setFeedback] = useState(0)
  const [chaptersByFile, setChaptersByFile] = useState<Record<string, Chapter[]>>({})
  const [chapterNotice, setChapterNotice] = useState('')
  const [subtitleOffsetMs, setSubtitleOffsetMs] = useState(0)
  const [appearance, setAppearance] = useState<SubtitleAppearance>(cachedSubtitleAppearance)
  const [cues, setCues] = useState<SubtitleCue[]>([])

  const qualityRef = useRef('original')
  const trackFileRef = useRef('')
  const fileTracksRef = useRef<MediaFileTracks | null>(null)
  const audioChoiceRef = useRef<TrackOption | null>(null)
  const subtitleChoiceRef = useRef<TrackOption | null | undefined>(undefined)
  const startGenerationRef = useRef(0)
  const serverDefaultsRef = useRef({ audioLanguage: '', subtitleLanguage: '', subtitleForced: false })
  const trackSeriesRef = useRef('')
  const audioOptionsRef = useRef<TrackOption[]>([])
  const textOptionsRef = useRef<TrackOption[]>([])
  const autoSkippedRef = useRef<Set<string>>(new Set())
  const autoSkipSeekingRef = useRef<string | null>(null)
  const videoRef = useRef<VideoRef>(null)
  const sessionRef = useRef<string | undefined>(undefined)
  // Kept until a fresh session replaces it, so the stopped report at the end still names its playback
  const attemptRef = useRef<string | undefined>(undefined)
  const resumeRef = useRef(0)
  // Carries the file it was measured on, so a quality change can only resume the file it interrupted
  const localResumeRef = useRef<{ fileId: string; time: number; paused?: boolean } | null>(startSeconds != null ? { fileId: mediaFileId, time: startSeconds } : null)
  const timers = useRef<Record<'hide' | 'lockHint' | 'skipNotice' | 'upNext' | 'tap' | 'feedback' | 'pip' | 'chapter' | 'offset', ReturnType<typeof setTimeout> | undefined>>({
    hide: undefined, lockHint: undefined, skipNotice: undefined, upNext: undefined, tap: undefined, feedback: undefined, pip: undefined, chapter: undefined, offset: undefined,
  })
  const switchingRef = useRef(false)
  const controlsRef = useRef(true)
  const lockedRef = useRef(false)
  const pipRef = useRef(false)
  const pipRequestedRef = useRef(false)
  const keepInBackgroundRef = useRef(false)
  const burstRef = useRef<TapBurst>(NO_TAP)
  const surfaceRef = useRef({ width: 0, height: 0 })
  const positionRef = useRef(0)
  const positionFileIdRef = useRef(mediaFileId)
  const timeline = useMemo(() => buildPartTimeline(parts), [parts])
  const timelineRef = useRef(timeline)
  // Position and duration on the seek bar, which for a film in parts runs over all of them
  const clock = toTimeline(timeline, current.fileId, position, duration)
  const clockRef = useRef(clock)
  const markersRef = useRef<PlaybackMarkers | null>(null)
  const pausedRef = useRef(false)
  const bufferingRef = useRef(true)
  const streamAttachedRef = useRef(false)
  const currentFileIdRef = useRef(mediaFileId)
  const hideRulesRef = useRef({ paused, sheetOpen: sheet != null, scrubbing, locked })
  controlsRef.current = controlsVisible
  positionRef.current = position
  timelineRef.current = timeline
  clockRef.current = clock
  markersRef.current = markers
  pausedRef.current = paused
  bufferingRef.current = buffering
  streamAttachedRef.current = stream != null
  currentFileIdRef.current = current.fileId
  hideRulesRef.current = { paused, sheetOpen: sheet != null, scrubbing, locked }
  const autoPip = stream != null && !paused && !locked && error === ''
  keepInBackgroundRef.current = pipRef.current || pipRequestedRef.current || autoPip

  const clearTimer = (name: keyof typeof timers.current) => {
    if (timers.current[name]) clearTimeout(timers.current[name])
    timers.current[name] = undefined
  }

  const releaseStream = useCallback(() => {
    stopStream(sessionRef.current)
    sessionRef.current = undefined
  }, [])

  // Released players still hold their old buffer, which must not play while the next session is being started
  const releaseForResume = useCallback(() => {
    releaseStream()
    setHeld(true)
  }, [releaseStream])

  const pausePlayback = useCallback(() => setPaused(true), [])
  const suspendRef = useRef(() => {})

  // Downloaded copies play from the device unless a picture subtitle has to be burnt in by the server
  const openSelectedStream = useCallback(async (fileId: string, forceHls = false): Promise<StartedStream> => {
    const burn = subtitleChoiceRef.current?.burnSubtitleIndex
    const downloaded = burn == null ? getLocalFile(fileId) : undefined
    if (downloaded) return localStream(downloaded.file, downloaded.uri)
    return startStream(fileId, {
      forceHls,
      quality: qualityRef.current,
      audioTrackIndex: audioChoiceRef.current?.isDefault ? undefined : audioChoiceRef.current?.streamIndex,
      subtitleTrackIndex: burn,
      previousAttemptId: attemptRef.current,
    })
  }, [])

  // Sessions that finish starting in the background would play unseen, so they end and the return to the app starts them again
  const attachStream = useCallback((started: StartedStream, fileId: string) => {
    if (AppState.currentState === 'background' && !pipRef.current) {
      stopStream(started.sessionId)
      setHeld(true)
      suspendRef.current()
      return
    }
    setHeld(false)
    sessionRef.current = started.sessionId
    attemptRef.current = started.attemptId
    if (started.chapters.length > 0) setChaptersByFile((known) => ({ ...known, [fileId]: started.chapters }))
    setStream({
      fileId,
      url: started.url,
      hls: started.hls,
      subtitles: started.subtitles,
      subtitlePaths: 'subtitlePaths' in started ? (started.subtitlePaths as string[]) : [],
      sourceHeight: started.sourceHeight,
      local: !started.sessionId && started.url.startsWith('file:'),
    })
  }, [])

  const exit = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack()
  }, [navigation])

  const { retryNonce, slow, scheduleRecovery, noteProgress, resetForNewFile, stopRecovery, isStopped, restartFromError, restoreStream } =
    usePlaybackRecovery({
      currentIdRef: currentFileIdRef,
      positionRef,
      pausedRef,
      bufferingRef,
      streamAttachedRef,
      resumeRef,
      setBuffering,
      onGiveUp: (failure) => {
        releaseStream()
        if ((failure as { expired?: boolean })?.expired) {
          exit()
        } else if ((failure as { code?: string })?.code === 'player.stoppedByAdmin') {
          setAdminStopped(true)
          setPaused(true)
          setStream(null)
          setError(t('player.stoppedByAdmin'))
        } else if ((failure as { code?: string })?.code) {
          setError((failure as Error).message)
        } else setError(t(giveUpKey(stream?.hls === true, onlineRef.current)))
      },
      start: openSelectedStream,
      attach: (started, fileId) => {
        releaseStream()
        attachStream(started, fileId)
      },
    })

  const { report, suspend } = usePlaybackReporting({
    fileId: current.fileId,
    paused,
    positionRef,
    positionFileIdRef,
    attemptRef,
    minIntervalMs: saveIntervalFor(),
    keepInBackgroundRef,
    pause: pausePlayback,
    releaseStream: releaseForResume,
    restoreStream,
    onReport: (snapshot) => rememberDownloadProgress(snapshot.mediaFileId, snapshot.currentTime, snapshot.watched),
    onStopped: () => {
      stopRecovery()
      setAdminStopped(true)
      setStream(null)
      setBuffering(false)
      setError(t('player.stoppedByAdmin'))
    },
  })
  suspendRef.current = suspend

  const upNextVisible = !locked && !pip && upNextShown({
    autoplay, hasNext: Boolean(nextEpisode), duration, position, window: upNextWindow, dismissed: upNextDismissed,
  })

  useEffect(() => {
    pauseMusicForVideo()
    void PhoneSystem?.lockLandscape().catch(() => {})
    // Back to portrait on a phone, while a tablet rotates freely again
    return () => { void PhoneSystem?.lockPortrait().catch(() => {}) }
  }, [])

  useLayoutEffect(() => {
    navigation.setOptions({ navigationBarHidden: true, autoHideHomeIndicator: true })
  }, [navigation])

  useEffect(() => {
    if (!online) return
    getUserPreferences()
      .then((prefs) => {
        setAutoplay(prefs.autoplay_next)
        setAutoSkipIntro(prefs.auto_skip_intro)
        if (prefs.autoplay_countdown_seconds > 0) setUpNextWindow(prefs.autoplay_countdown_seconds)
        setAppearance(rememberSubtitleAppearance(prefs))
      })
      .catch(() => {})
    getAccount()
      .then((account) => setKidsMode(Boolean(account.kids_mode_active)))
      .catch(() => {})
  }, [online])

  useEffect(() => {
    if (!filmMediaId || givenParts || extra || !onlineRef.current) return
    let alive = true
    getMediaDetail(filmMediaId)
      .then((detail) => { if (alive) setParts(mediaParts(detail)) })
      .catch(() => {})
    return () => { alive = false }
  }, [filmMediaId, givenParts])

  const toggleAutoplay = useCallback(() => {
    const next = !autoplay
    setAutoplay(next)
    setUserPreferences({ autoplay_next: next }).catch(() => setAutoplay(!next))
  }, [autoplay])

  const applyServerDefaults = useCallback(() => {
    const audio = audioOptionsRef.current
    const text = textOptionsRef.current
    if (audio.length === 0 && text.length === 0) return
    const wanted = serverDefaultsRef.current
    const audioChoice = audioChoiceRef.current
    const audioKey = audio.find((option) => option.streamIndex != null && option.streamIndex === audioChoice?.streamIndex)?.key ||
      optionForLanguage(audio, audioChoice?.language ?? wanted.audioLanguage) || fallbackAudioOption(audio)
    const subtitleChoice = subtitleChoiceRef.current
    const textKey = subtitleChoice === null ? '' :
      text.find((option) => option.key === subtitleChoice?.key && languageKey(option.language) === languageKey(subtitleChoice.language) &&
        Boolean(option.forced) === Boolean(subtitleChoice.forced))?.key ||
      optionForLanguage(text, subtitleChoice?.language ?? wanted.subtitleLanguage, subtitleChoice?.forced ?? wanted.subtitleForced)
    audioChoiceRef.current = audio.find((option) => option.key === audioKey) ?? null
    subtitleChoiceRef.current = text.find((option) => option.key === textKey) ?? subtitleChoice ?? null
    setSelectedAudioKey(audioKey)
    setSelectedTextKey(textKey || subtitleChoiceRef.current?.key || '')
  }, [])

  // The overlay draws every text track itself, so the options come from the server's renditions and never from the native player's list
  const syncTextTracks = useCallback(() => {
    if (!stream) return
    const text = buildSubtitleOptions({ renditions: stream.subtitles, fileTracks: fileTracksRef.current?.subtitleTracks })
    if (JSON.stringify(textOptionsRef.current) !== JSON.stringify(text)) {
      textOptionsRef.current = text
      setTextOptions(text)
    }
    applyServerDefaults()
  }, [stream, applyServerDefaults])

  // An offset kept on this device while offline is newer than the server's
  const applyStoredOffset = useCallback(async (fileId: string, stored: number) => {
    setSubtitleOffsetMs(stored)
    const connection = currentConnection()
    const scope = connection ? progressScope(connection.baseUrl, connection.userId) : null
    if (!scope) return
    const kept = await pendingOffset(scope, fileId)
    if (kept != null && currentFileIdRef.current === fileId) setSubtitleOffsetMs(kept)
  }, [])

  // Saved after the last press of a run. Without the server it waits on the device, and an extra keeps it for this playback only
  const changeOffset = useCallback((next: number) => {
    setSubtitleOffsetMs(next)
    clearTimer('offset')
    if (extra) return
    const fileId = currentFileIdRef.current
    timers.current.offset = setTimeout(() => {
      const connection = currentConnection()
      const scope = connection ? progressScope(connection.baseUrl, connection.userId) : null
      const keep = () => { if (scope) void keepOffset(scope, fileId, next) }
      if (!onlineRef.current) {
        keep()
        return
      }
      saveSubtitleOffset(fileId, next)
        .then(() => { if (scope) void forgetOffset(scope, fileId) })
        .catch((error) => { if (apiErrorStatus(error) !== 404) keep() })
    }, OFFSET_SAVE_MS)
  }, [extra])

  const rememberChoice = useCallback((patch: { audio_language?: string; subtitle_language?: string; subtitle_forced?: boolean }) => {
    const seriesId = trackSeriesRef.current
    if (!seriesId || !onlineRef.current) return
    void setSeriesTrackPrefs(seriesId, patch).catch(() => {})
  }, [])

  const armHide = useCallback(() => {
    clearTimer('hide')
    if (!autoHides(hideRulesRef.current)) return
    timers.current.hide = setTimeout(() => {
      if (autoHides(hideRulesRef.current)) setControlsVisible(false)
    }, CONTROLS_HIDE_MS)
  }, [])

  const showLockHint = useCallback(() => {
    clearTimer('lockHint')
    setLockHint(true)
    timers.current.lockHint = setTimeout(() => setLockHint(false), LOCK_HINT_MS)
  }, [])

  // While locked every gesture that would show the controls only shows the padlock
  const showControls = useCallback(() => {
    if (lockedRef.current) {
      showLockHint()
      return
    }
    setControlsVisible(true)
    armHide()
  }, [armHide, showLockHint])

  const hideControls = useCallback(() => {
    clearTimer('hide')
    setControlsVisible(false)
  }, [])

  useEffect(() => {
    if (controlsVisible) armHide()
  }, [controlsVisible, paused, sheet, scrubbing, armHide])

  const playPart = useCallback((fileId: string, localTime: number, stayPaused = false) => {
    if (fileId === currentFileIdRef.current) return
    currentFileIdRef.current = fileId
    localResumeRef.current = { fileId, time: localTime, paused: stayPaused }
    setCurrent((previous) => ({ fileId, title: previous.title }))
  }, [])

  // Seeking into the intro means the viewer wants it, so the automatic skip stands down for the rest of the file
  const seekTo = useCallback((seconds: number) => {
    const target = fromTimeline(timelineRef.current, currentFileIdRef.current, seconds)
    if (target.fileId !== currentFileIdRef.current) {
      playPart(target.fileId, target.localTime, pausedRef.current)
      return
    }
    const intro = markersRef.current?.intro
    if (intro && target.localTime >= intro.start && target.localTime < intro.end) autoSkippedRef.current.add(currentFileIdRef.current)
    videoRef.current?.seek(target.localTime)
    setPosition(target.localTime)
  }, [playPart])

  const seekBy = useCallback((offset: number) => {
    seekTo(clampToDuration(clockRef.current.position + offset, clockRef.current.duration))
  }, [seekTo])

  const onSurfaceTap = useCallback((x: number, y: number) => {
    if (lockedRef.current) {
      showLockHint()
      return
    }
    const { width, height } = surfaceRef.current
    const step = tapOutcome(burstRef.current, seekZoneFor(x, y, width, height), Date.now())
    burstRef.current = step.burst
    const commit = (offset: number) => {
      setFeedback(0)
      if (offset !== 0) seekBy(offset)
    }
    if (step.outcome.kind === 'toggle') {
      if (controlsRef.current) hideControls()
      else showControls()
      return
    }
    clearTimer('tap')
    clearTimer('feedback')
    if (step.outcome.kind === 'commit') {
      commit(step.outcome.offset)
      return
    }
    setFeedback(step.outcome.offset)
    // The whole burst travels as one seek, so the picture jumps once however often it was tapped
    timers.current.tap = setTimeout(() => {
      const offset = burstRef.current.offset
      burstRef.current = { ...burstRef.current, offset: 0 }
      if (offset !== 0) seekBy(offset)
      timers.current.feedback = setTimeout(() => setFeedback(0), FEEDBACK_LINGER_MS)
    }, TAP_WINDOW_MS)
  }, [seekBy, showControls, hideControls, showLockHint])

  const teardown = useCallback(() => {
    startGenerationRef.current++
    for (const name of Object.keys(timers.current) as (keyof typeof timers.current)[]) clearTimer(name)
    stopRecovery()
    releaseStream()
  }, [stopRecovery, releaseStream])

  useEffect(() => {
    setTrickplay(null)
    const source = extra ? null : trickplaySource(stream, current.fileId)
    if (!source) return
    return pollTrickplay(
      (signal) => getTrickplayManifest(source.fileId, source.token, signal),
      (manifest) => setTrickplay({ ...source, ...manifest }),
    )
  }, [stream, current.fileId, trickplayRetry])

  // Broken sheets belong to a set the server has since rebuilt, so the manifest is asked for once more per sheet
  const retriedPreviewsRef = useRef(new Set<string>())
  const onPreviewBroken = useCallback((src: string) => {
    if (retriedPreviewsRef.current.has(src)) return
    retriedPreviewsRef.current.add(src)
    setTrickplayRetry((count) => count + 1)
  }, [])

  const startFile = useCallback(async (fileId: string) => {
    const generation = ++startGenerationRef.current
    switchingRef.current = false
    const isCurrent = () => generation === startGenerationRef.current && fileId === currentFileIdRef.current
    const continuing = trackFileRef.current === fileId
    releaseStream()
    if (!continuing) attemptRef.current = undefined
    resetForNewFile()
    setAdminStopped(false)
    setError('')
    setBuffering(true)
    setPictured(false)
    setStream(null)
    positionFileIdRef.current = fileId
    if (!continuing) {
      setPosition(0)
      setDuration(0)
      setPaused(localResumeRef.current?.fileId === fileId && localResumeRef.current.paused === true)
    }
    setCurrentHeight(null)
    setTrackHeight(null)
    const local = localResumeRef.current
    localResumeRef.current = null
    resumeRef.current = local?.fileId === fileId ? local.time : 0
    try {
      if (!continuing) {
        const downloaded = getLocalFile(fileId)
        const reachable = onlineRef.current
        const tracksRequest = reachable
          ? getMediaFileTracks(fileId).catch((err) => {
            if (downloaded) return localTracks(downloaded.file)
            throw err
          })
          : Promise.resolve(downloaded ? localTracks(downloaded.file) : null)
        const savedRequest = local?.fileId === fileId || extra ? Promise.resolve(null)
          : downloaded ? downloadResumeState(fileId, { queued: getQueuedProgress, server: reachable ? getResume : null, remembered: downloadProgress })
          : reachable ? getResume(fileId).catch(() => null) : Promise.resolve(null)
        const [tracks, saved] = await Promise.all([tracksRequest, savedRequest])
        if (!isCurrent()) return
        if (!tracks) throw new Error(t('player.startFailed'))
        if (local?.fileId !== fileId) resumeRef.current = resumePosition(saved)
        if (resumeRef.current > 0) {
          positionRef.current = resumeRef.current
          setPosition(resumeRef.current)
        }
        fileTracksRef.current = tracks
        trackFileRef.current = fileId
        setChaptersByFile((known) => ({ ...known, [fileId]: tracks.chapters }))
        void applyStoredOffset(fileId, tracks.subtitleOffsetMs)
        serverDefaultsRef.current = { ...tracks.defaults }
        trackSeriesRef.current = tracks.seriesMediaId
        const previousAudio = audioChoiceRef.current
        const previousText = subtitleChoiceRef.current
        audioChoiceRef.current = null
        subtitleChoiceRef.current = previousText === null ? null : undefined
        if (previousAudio) serverDefaultsRef.current.audioLanguage = previousAudio.language
        if (previousText) {
          serverDefaultsRef.current.subtitleLanguage = previousText.language
          serverDefaultsRef.current.subtitleForced = Boolean(previousText.forced)
        }
        audioOptionsRef.current = buildAudioOptions(tracks.audioTracks.map((track, index) => ({
          index, language: track.language ?? '', title: track.title ?? '', selected: track.default_track,
        })), tracks.audioTracks)
        textOptionsRef.current = buildSubtitleOptions({ fileTracks: tracks.subtitleTracks })
        applyServerDefaults()
      }
      const started = await openSelectedStream(fileId)
      if (!isCurrent()) {
        stopStream(started.sessionId)
        return
      }
      attachStream(started, fileId)
      showControls()
    } catch (err) {
      if (!isCurrent()) return
      if (retriedRefusal(err)) {
        scheduleRecovery()
        return
      }
      setBuffering(false)
      if ((err as { code?: string })?.code === 'player.stoppedByAdmin') setAdminStopped(true)
      setError((err as Error)?.message || t('player.startFailed'))
    }
  }, [releaseStream, resetForNewFile, scheduleRecovery, showControls, applyServerDefaults, openSelectedStream, attachStream, applyStoredOffset, extra])

  const retryFromError = useCallback(() => {
    setError('')
    if (trackFileRef.current !== current.fileId) void startFile(current.fileId)
    else restartFromError()
  }, [current.fileId, startFile, restartFromError])

  // The recovery gives up after a minute and a half at the latest, so a stream that failed for want of the server starts again by itself once the server answers
  useEffect(() => (error && !adminStopped ? onServerRecovered(retryFromError) : undefined), [error, adminStopped, retryFromError])

  useEffect(() => {
    setPrevEpisode(null)
    setNextEpisode(null)
    setUpNextDismissed(false)
    setMarkers(null)
    void startFile(current.fileId)
    let cancelled = false
    if (onlineRef.current && !extra) {
      if (!filmMediaId) {
        getPrevEpisode(current.fileId).then((value) => { if (!cancelled) setPrevEpisode(value) }).catch(() => {})
        getNextEpisode(current.fileId).then((value) => { if (!cancelled) setNextEpisode(value) }).catch(() => {})
      }
      getPlaybackMarkers(current.fileId).then((value) => { if (!cancelled) setMarkers(value) }).catch(() => {})
    } else if (!extra && !filmMediaId) {
      const series = getLocalFile(current.fileId)?.item
      if (series) {
        const newestFirst = Boolean((series.detail as SeriesDetail | undefined)?.newest_first)
        setPrevEpisode(downloadedNeighbour(series.mediaId, series.files, current.fileId, -1, newestFirst))
        setNextEpisode(downloadedNeighbour(series.mediaId, series.files, current.fileId, 1, newestFirst))
      }
    }
    return () => {
      cancelled = true
      startGenerationRef.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.fileId])

  useEffect(() => teardown, [teardown])

  useEffect(() => {
    syncTextTracks()
  }, [syncTextTracks])

  // The other parts of a film answer their own chapters, from the server or from the tracks saved with their download
  useEffect(() => {
    if (!timeline.multiPart) return
    let alive = true
    for (const part of timeline.parts) {
      if (chaptersByFile[part.id] || part.id === current.fileId) continue
      const downloaded = getLocalFile(part.id)
      const request = onlineRef.current
        ? getMediaFileTracks(part.id).catch(() => (downloaded ? localTracks(downloaded.file) : null))
        : Promise.resolve(downloaded ? localTracks(downloaded.file) : null)
      void request.then((tracks) => {
        if (alive && tracks) setChaptersByFile((known) => (known[part.id] ? known : { ...known, [part.id]: tracks.chapters }))
      })
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline, current.fileId])

  const chapters = useMemo(() => playerChapters(timeline, current.fileId, chaptersByFile), [timeline, current.fileId, chaptersByFile])
  const chapterStarts = useMemo(() => chapters.map((chapter) => chapter.start), [chapters])
  const chapterName = useCallback(
    (index: number) => chapterTitle(chapters, index, (number) => t('player.chapterNumber', { number })),
    [chapters],
  )

  const selectedText = textOptions.find((option) => option.key === selectedTextKey)
  const overlayKey = selectedText && selectedText.burnSubtitleIndex == null ? selectedText.key : ''
  useEffect(() => {
    setCues([])
    if (!stream || !overlayKey) return
    const source = cueSourceFor(stream, overlayKey)
    if (!source) return
    const controller = new AbortController()
    readCueText(source, {
      url: async (uri, signal) => {
        const response = await fetch(uri, { signal })
        return { status: response.status, retryAfter: response.headers.get('Retry-After'), text: response.status === 200 ? await response.text() : '' }
      },
      document: async (path) => (Downloads ? Downloads.readDocument(path) : null),
      wait: (ms, signal) => new Promise((resolve) => {
        const timer = setTimeout(resolve, ms)
        signal.addEventListener('abort', () => { clearTimeout(timer); resolve() })
      }),
    }, controller.signal)
      .then((text) => { if (!controller.signal.aborted) setCues(parseWebVtt(text)) })
      .catch(() => {})
    return () => controller.abort()
  }, [stream, overlayKey])

  const lockControls = useCallback(() => {
    lockedRef.current = true
    setLocked(true)
    setSheet(null)
    hideControls()
    showLockHint()
  }, [hideControls, showLockHint])

  const unlockControls = useCallback(() => {
    lockedRef.current = false
    setLocked(false)
    clearTimer('lockHint')
    setLockHint(false)
    showControls()
  }, [showControls])

  // Only Android has app pinning. On iOS the user starts Guided Access, which the app cannot
  useEffect(() => {
    if (!locked || Platform.OS !== 'android') return
    void PhoneSystem?.requestPinning().catch(() => false)
    return () => { void PhoneSystem?.releasePinning().catch(() => {}) }
  }, [locked])

  usePreventRemove(locked, showLockHint)

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (lockedRef.current) {
        showLockHint()
        return true
      }
      if (sheet != null) {
        setSheet(null)
        return true
      }
      return false
    })
    return () => subscription.remove()
  }, [sheet, showLockHint])

  const thumbnailForTime = useCallback((seconds: number) => {
    const connection = currentConnection()
    if (!trickplay || !connection) return null
    const target = fromTimeline(timeline, current.fileId, seconds)
    if (target.fileId !== trickplay.fileId) return null
    return trickplayPreview(trickplay, trickplay.fileId, target.localTime, trickplay.token, connection.baseUrl)
  }, [trickplay, timeline, current.fileId])

  // Chapters often open on black, so the frame comes from a few seconds in
  const chapterThumbnail = useCallback((chapter: TimelineChapter) => {
    const connection = currentConnection()
    if (!trickplay || !connection || chapter.fileId !== trickplay.fileId) return null
    return trickplayPreview(trickplay, trickplay.fileId, chapterThumbnailTime(chapter), trickplay.token, connection.baseUrl)
  }, [trickplay])

  const onProgress = ({ currentTime }: { currentTime: number }) => {
    setPosition(currentTime)
    setBuffering(false)
    noteProgress(currentTime)
    if (currentTime > 0) report(currentTime)
  }

  // Finishing an episode opens the next at zero, while one the viewer asked for resumes where they left it
  const playEpisode = useCallback((episode: NextEpisode, fromStart = false) => {
    if (episode.media_file_id === currentFileIdRef.current) return
    currentFileIdRef.current = episode.media_file_id
    localResumeRef.current = fromStart ? { fileId: episode.media_file_id, time: 0 } : null
    setCurrent({
      fileId: episode.media_file_id,
      title: formatEpisodeTitle(seriesTitle ?? '', episode.season_number, episode.episode_number, episode.title),
    })
  }, [seriesTitle])

  const playNextNow = useCallback(() => {
    if (!nextEpisode) return
    if (duration > 0) report(duration, { force: true, ended: true })
    playEpisode(nextEpisode, true)
  }, [nextEpisode, duration, report, playEpisode])

  const skipPrompt = activeSkipPrompt(markers, position, duration)

  const onSkipSegment = useCallback(() => {
    if (skipPrompt === 'recap' && markers?.recap) {
      videoRef.current?.seek(markers.recap.end)
      return
    }
    if (skipPrompt === 'intro' && markers?.intro) {
      autoSkippedRef.current.add(current.fileId)
      videoRef.current?.seek(markers.intro.end)
      return
    }
    if (markers?.outro) {
      if (nextEpisode) playNextNow()
      else videoRef.current?.seek(creditsSkipTarget(markers.outro, duration))
    }
  }, [skipPrompt, markers, current.fileId, nextEpisode, playNextNow, duration])

  useEffect(() => {
    if (!autoSkipIntro || !markers?.intro) return
    if (position >= markers.intro.end - 1) {
      if (autoSkipSeekingRef.current === current.fileId) {
        autoSkippedRef.current.add(current.fileId)
        autoSkipSeekingRef.current = null
      }
      return
    }
    if (position < markers.intro.start || autoSkippedRef.current.has(current.fileId)) return
    videoRef.current?.seek(markers.intro.end)
    if (autoSkipSeekingRef.current !== current.fileId) {
      autoSkipSeekingRef.current = current.fileId
      setSkipNotice(true)
      clearTimer('skipNotice')
      timers.current.skipNotice = setTimeout(() => setSkipNotice(false), 2500)
    }
  }, [autoSkipIntro, markers, position, current.fileId])

  const onEnd = async () => {
    if (isStopped() || currentFileIdRef.current !== current.fileId || stream?.fileId !== current.fileId) return
    if (switchingRef.current) return
    switchingRef.current = true
    const generation = startGenerationRef.current
    if (duration > 0) report(duration, { force: true, ended: true })
    // The next part belongs to the same film, so it follows without a countdown and whatever autoplay says
    const nextPart = partAfter(timeline, current.fileId)
    if (nextPart) {
      playPart(nextPart, 0)
      return
    }
    let next = autoplay ? nextEpisode : null
    if (autoplay && !next && !filmMediaId && onlineRef.current) {
      try {
        next = await getNextEpisode(current.fileId)
      } catch {}
    }
    if (isStopped() || currentFileIdRef.current !== current.fileId || startGenerationRef.current !== generation) return
    if (next?.media_file_id) {
      setUpNextToast(t('tv.detailUpNext', { title: formatEpisodeSubtitle(next.season_number, next.episode_number, next.title) }))
      clearTimer('upNext')
      timers.current.upNext = setTimeout(() => setUpNextToast(''), 5000)
      playEpisode(next, true)
      return
    }
    teardown()
    exit()
  }

  const onPictureInPicture = useCallback(({ isActive }: { isActive: boolean }) => {
    pipRef.current = isActive
    setPip(isActive)
    clearTimer('pip')
    if (isActive) {
      setSheet(null)
      hideControls()
      return
    }
    pipRequestedRef.current = false
    // Closing the small window leaves the app in the background, while expanding it brings the app back right after this event
    timers.current.pip = setTimeout(() => {
      if (AppState.currentState === 'active') return
      setPaused(true)
      suspend()
    }, 700)
  }, [hideControls, suspend])

  // Picture in picture that was asked for but never opened, as on a locked screen, would leave the film running unseen with its session open
  const armPipGrace = useCallback(() => {
    clearTimer('pip')
    timers.current.pip = setTimeout(() => {
      if (pipRef.current || AppState.currentState === 'active') return
      pipRequestedRef.current = false
      setPaused(true)
      suspend()
    }, PIP_GRACE_MS)
  }, [suspend])

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' && keepInBackgroundRef.current && !pipRef.current) armPipGrace()
    })
    return () => subscription.remove()
  }, [armPipGrace])

  const videoKey = stream ? `${stream.url}:${retryNonce}` : ''
  // iOS ends picture in picture with the view that carried it and the exit event can go with that view. Android keeps the window across the swap
  useEffect(() => {
    if (!pipRef.current) return
    const background = AppState.currentState !== 'active'
    if (Platform.OS === 'android' && background) return
    pipRef.current = false
    pipRequestedRef.current = false
    setPip(false)
    if (background) armPipGrace()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoKey])

  const enterPip = useCallback(() => {
    pipRequestedRef.current = true
    keepInBackgroundRef.current = true
    videoRef.current?.enterPictureInPicture()
  }, [])

  const changeQuality = useCallback((next: string) => {
    if (next === qualityRef.current) return
    qualityRef.current = next
    setQuality(next)
    localResumeRef.current = { fileId: current.fileId, time: positionRef.current }
    void startFile(current.fileId)
  }, [current.fileId, startFile])

  const videoSource = useMemo(() => {
    if (!stream) return undefined
    const metadata = { title: current.title, subtitle: seriesTitle }
    if (stream.hls) return { uri: stream.url, type: 'm3u8' as const, bufferConfig: HLS_BUFFER_CONFIG, metadata }
    return { uri: stream.url, metadata }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream])

  const videoTrackSelection = useMemo(() => ({ type: 'auto' as any }), [])
  const audioTrackSelection = useMemo(
    () => (audioOptions.find((option) => option.key === selectedAudioKey)?.selection ?? { type: 'system' }) as any,
    [audioOptions, selectedAudioKey],
  )
  const textTrackSelection = useMemo(() => ({ type: 'disabled' as any }), [])

  const activeSeriesId = seriesMediaId ?? nextEpisode?.series_media_id ?? prevEpisode?.series_media_id
  const clockRemaining = Math.max(0, clock.duration - clock.position)
  const remaining = Math.max(0, duration - position)
  const sideInsets = { paddingLeft: insets.left + space.lg, paddingRight: insets.right + space.lg }

  const togglePlay = () => {
    if (adminStopped) return
    setPaused((value) => !value)
    showControls()
  }

  const heading = playerHeading(current.title, seriesTitle)
  const titleBar = locked ? null : (
    <View style={styles.titleBar} pointerEvents="box-none">
      <ChromeButton icon="arrow-left" label={t('player.closePlayer')} onPress={exit} />
      <View style={styles.titleBlock} pointerEvents="none">
        {heading.above ? <ChromeText variant="caption" muted numberOfLines={1}>{heading.above}</ChromeText> : null}
        <ChromeText variant="section" numberOfLines={heading.above ? 1 : 2}>{heading.title}</ChromeText>
      </View>
    </View>
  )

  const unlockOverlay = locked ? (
    <View pointerEvents="box-none" style={[styles.unlock, { top: insets.top + space.md, right: insets.right + space.lg }]}>
      <UnlockButton visible={lockHint || stream == null || error !== ''} onHold={showLockHint} onUnlock={unlockControls} />
    </View>
  ) : null

  if (error !== '') {
    return (
      <View style={[styles.center, { backgroundColor: chrome.video }]}>
        <StatusBar hidden />
        <View style={[styles.topLeft, sideInsets, { paddingTop: insets.top + space.sm }]} pointerEvents="box-none">{titleBar}</View>
        <ChromeText variant="body" style={styles.message}>{error}</ChromeText>
        {adminStopped ? null : <Button label={t('common.retry')} onPress={retryFromError} />}
        {unlockOverlay}
      </View>
    )
  }

  if (!stream) {
    return (
      <View style={[styles.root, { backgroundColor: chrome.video }]}>
        <StatusBar hidden />
        <WaitingCover art={art} text={t('tv.playerPreparing')} />
        <View style={[styles.topLeft, sideInsets, { paddingTop: insets.top + space.sm }]} pointerEvents="box-none">{titleBar}</View>
        {unlockOverlay}
      </View>
    )
  }

  const showChrome = controlsVisible && !locked && !pip
  const promptBottom = showChrome ? insets.bottom + 128 : insets.bottom + space.xl
  const { width: surfaceWidth, height: surfaceHeight } = windowSize
  const chapterIndex = chapterIndexAt(chapters, clock.position)
  const portrait = surfaceHeight > surfaceWidth
  // Nothing to seek in and nothing to pause before the first picture
  const started = pictured || clock.duration > 0
  const stalled = buffering && !paused

  return (
    <View
      style={[styles.root, { backgroundColor: chrome.video }]}
      onLayout={(event) => { surfaceRef.current = event.nativeEvent.layout }}
    >
      <StatusBar hidden />
      <Video
        ref={videoRef}
        key={videoKey}
        source={videoSource}
        style={StyleSheet.absoluteFill}
        paused={paused || held}
        controls={false}
        resizeMode="contain"
        progressUpdateInterval={500}
        reportBandwidth={sheet === 'quality'}
        ignoreSilentSwitch="ignore"
        playInBackground={false}
        showNotificationControls={!locked}
        enterPictureInPictureOnLeave={autoPip}
        onPictureInPictureStatusChanged={onPictureInPicture}
        selectedVideoTrack={videoTrackSelection}
        selectedAudioTrack={audioTrackSelection}
        selectedTextTrack={textTrackSelection}
        onLoad={(data: any) => {
          setDuration(data.duration || 0)
          const heights = Array.from(new Set(((data.videoTracks as any[]) || []).map((track) => pictureQuality(track)).filter((h) => h > 0)))
            .sort((a: any, b: any) => b - a) as number[]
          if (heights.length > 0) {
            setTrackHeight(heights[0])
            setCurrentHeight(heights[0])
          }
          const download = stream?.local ? { audioLang: getLocalFile(stream.fileId)?.file.audioLang } : undefined
          const audio = buildAudioOptions((data.audioTracks as PlayerTrack[]) || [], fileTracksRef.current?.audioTracks, download)
          setAudioOptions(audio)
          audioOptionsRef.current = audio
          syncTextTracks()
          if (resumeRef.current > 0 && Math.abs((data.currentTime || 0) - resumeRef.current) > 0.5) videoRef.current?.seek(resumeRef.current)
          resumeRef.current = 0
        }}
        onProgress={onProgress}
        onLoadStart={() => setBuffering(true)}
        onBuffer={({ isBuffering }: { isBuffering: boolean }) => setBuffering(isBuffering)}
        onReadyForDisplay={() => {
          setBuffering(false)
          setPictured(true)
        }}
        onBandwidthUpdate={(data: any) => { if (data?.height > 0) setCurrentHeight(pictureQuality(data)) }}
        onEnd={onEnd}
        onError={scheduleRecovery}
      />

      <SubtitleOverlay
        cues={cues}
        position={position}
        running={!paused && !held && !buffering}
        offsetMs={subtitleOffsetMs}
        look={cueLook(appearance, normalCueSize(surfaceWidth, surfaceHeight))}
        bottomInset={showChrome ? insets.bottom + 132 : insets.bottom + Math.round(surfaceHeight * 0.06)}
        topInset={insets.top + (showChrome ? topChromeHeight(portrait) : 0) + space.lg}
      />

      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={(event) => onSurfaceTap(event.nativeEvent.locationX, event.nativeEvent.locationY)}
        accessible={false}
      />

      {buffering && !pictured ? (
        <WaitingCover art={art} text={t(waitingKey({ hls: stream.hls, slow, pictured }) ?? 'tv.playerPreparing')} />
      ) : buffering && !showChrome ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <ActivityIndicator color={chrome.primaryText} size="large" />
        </View>
      ) : null}

      <SeekFeedback offset={feedback} />

      {showChrome ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          <LinearGradient
            colors={[chrome.scrim, clear(chrome.video)]}
            style={[styles.top, portrait ? styles.topStacked : styles.topRow, sideInsets, { paddingTop: insets.top + space.sm }]}
            pointerEvents="box-none"
          >
            {titleBar}
            <View style={[styles.tools, portrait && styles.toolsStacked]} pointerEvents="box-none">
              {kidsMode ? <ChromeButton icon="lock" label={t('player.lockControls')} onPress={lockControls} /> : null}
              <ChromeButton icon="minimize-2" label={t('player.pictureInPicture')} onPress={enterPip} />
              {chapters.length > 1 ? <ChromeButton icon="bookmark" label={t('player.chapters')} onPress={() => setSheet('chapters')} /> : null}
              <ChromeButton icon="headphones" label={t('common.audio')} onPress={() => setSheet('audio')} />
              <ChromeButton icon="message-square" label={t('common.subtitles')} active={selectedTextKey !== ''} onPress={() => setSheet('subtitles')} />
              <ChromeButton icon="settings" label={t('common.quality')} onPress={() => setSheet('quality')} />
            </View>
          </LinearGradient>

          {started ? <View style={styles.transport} pointerEvents="box-none">
            {filmMediaId || extra ? null : (
              <ChromeButton icon="skip-back" label={t('player.previousEpisode')} disabled={!prevEpisode} onPress={() => { if (prevEpisode) playEpisode(prevEpisode) }} />
            )}
            <ChromeButton icon="rotate-ccw" label={t('player.seekBack', { seconds: SEEK_SECONDS })} size={30} onPress={() => { seekBy(-SEEK_SECONDS); showControls() }} />
            <ChromeButton big busy={stalled} icon={paused ? 'play' : 'pause'} label={paused ? t('common.play') : t('common.pause')} onPress={togglePlay} />
            <ChromeButton icon="rotate-cw" label={t('player.seekForward', { seconds: SEEK_SECONDS })} size={30} onPress={() => { seekBy(SEEK_SECONDS); showControls() }} />
            {filmMediaId || extra ? null : (
              <ChromeButton icon="skip-forward" label={t('player.nextEpisode')} disabled={!nextEpisode} onPress={() => { if (nextEpisode) playEpisode(nextEpisode) }} />
            )}
          </View> : null}

          {started ? <LinearGradient colors={[clear(chrome.video), chrome.scrim]} style={[styles.bottom, sideInsets, { paddingBottom: insets.bottom + space.md }]} pointerEvents="box-none">
            <SeekSlider
              position={clock.position}
              duration={clock.duration}
              onScrub={(seconds) => setScrubbing(seconds != null)}
              onCommit={(seconds) => { seekTo(seconds); showControls() }}
              thumbnailForTime={thumbnailForTime}
              onPreviewBroken={onPreviewBroken}
              chapterStarts={chapterStarts}
              chapterAt={(seconds) => {
                const index = chapterIndexAt(chapters, seconds)
                return index >= 0 ? chapterName(index) : null
              }}
            />
            <View style={styles.underBar} pointerEvents="box-none">
              {activeSeriesId && !extra ? (
                <Pressable
                  onPress={() => leaveForPage(CommonActions.navigate('Series', { mediaId: activeSeriesId, title: seriesTitle }, { pop: true }))}
                  accessibilityRole="button"
                  style={styles.seriesLink}
                >
                  <ChromeText variant="label" muted>{t('player.goToSeries')}</ChromeText>
                </Pressable>
              ) : null}
              {clock.duration > 0 ? <ChromeText variant="caption" muted tabular style={styles.endsAt}>{t('detailCommon.endsAt', { time: formatEndsAt(clockRemaining) })}</ChromeText> : null}
            </View>
          </LinearGradient> : null}
        </View>
      ) : null}

      {!locked && !pip && sheet == null ? (
        <View pointerEvents="box-none" style={[styles.prompts, { bottom: promptBottom, right: insets.right + space.lg }]}>
          {skipNotice && !skipPrompt ? <Notice text={t('player.introSkipped')} /> : null}
          {chapterNotice !== '' ? <Notice text={chapterNotice} /> : null}
          {upNextVisible && nextEpisode ? (
            <UpNextCard
              label={formatEpisodeSubtitle(nextEpisode.season_number, nextEpisode.episode_number, nextEpisode.title)}
              countdown={Math.ceil(remaining)}
              onPlayNow={playNextNow}
              onDismiss={() => setUpNextDismissed(true)}
            />
          ) : skipPrompt ? (
            <SkipButton
              label={skipPrompt === 'recap' ? t('player.skipRecap') : skipPrompt === 'intro' ? t('player.skipIntro') : t('player.skipOutro')}
              onPress={onSkipSegment}
            />
          ) : null}
        </View>
      ) : null}

      {upNextToast !== '' && !pip ? (
        <View pointerEvents="none" style={[styles.toast, { top: insets.top + space.lg, right: insets.right + space.lg }]}>
          <Notice text={upNextToast} />
        </View>
      ) : null}

      {unlockOverlay}

      {sheet != null && !locked && !pip ? (
        <TrackSheet
          section={sheet}
          onSection={setSheet}
          onClose={() => { setSheet(null); showControls() }}
          quality={quality}
          serverHeight={stream.sourceHeight}
          trackHeight={trackHeight}
          playingHeight={currentHeight}
          directPlay={!stream.hls}
          local={stream.local}
          onSelectQuality={(next) => {
            setSheet(null)
            changeQuality(next)
          }}
          audioOptions={audioOptions}
          selectedAudioKey={selectedAudioKey}
          onSelectAudio={(key) => {
            audioChoiceRef.current = audioOptions.find((option) => option.key === key) ?? null
            setSelectedAudioKey(key)
            rememberChoice({ audio_language: languageOfKey(audioOptions, key) })
            setSheet(null)
          }}
          textOptions={textOptions}
          selectedTextKey={selectedTextKey}
          onSelectText={(key) => {
            const choice = textOptions.find((option) => option.key === key) ?? null
            const restart = choice?.burnSubtitleIndex !== subtitleChoiceRef.current?.burnSubtitleIndex
            subtitleChoiceRef.current = choice
            setSelectedTextKey(key)
            rememberChoice({ subtitle_language: choice?.language ?? '', subtitle_forced: Boolean(choice?.forced) })
            if (restart) {
              localResumeRef.current = { fileId: current.fileId, time: positionRef.current }
              void startFile(current.fileId)
            }
            setSheet(null)
          }}
          autoplay={autoplay}
          onToggleAutoplay={!kidsMode && online && (nextEpisode || seriesMediaId) ? toggleAutoplay : undefined}
          subtitleTiming={selectedText == null ? null : selectedText.burnSubtitleIndex != null ? 'bitmap' : formatSubtitleOffset(subtitleOffsetMs)}
          onShiftSubtitles={(steps) => changeOffset(steps === 0 ? 0 : stepSubtitleOffset(subtitleOffsetMs, steps))}
          chapters={chapters.map((chapter, index) => ({ title: chapterName(index), start: chapter.start, thumbnail: chapterThumbnail(chapter) }))}
          currentChapter={chapterIndex}
          onSelectChapter={(index) => {
            const chapter = chapters[index]
            if (!chapter) return
            setSheet(null)
            seekTo(chapter.start)
            setChapterNotice(chapterName(index))
            clearTimer('chapter')
            timers.current.chapter = setTimeout(() => setChapterNotice(''), CHAPTER_NOTICE_MS)
            showControls()
          }}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl },
  topLeft: { position: 'absolute', top: 0, left: 0, right: 0 },
  message: { textAlign: 'center' },
  top: { paddingBottom: space.xxl },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  topStacked: { gap: space.xs },
  titleBar: { flexShrink: 1, flexGrow: 1, flexDirection: 'row', alignItems: 'center' },
  titleBlock: { flex: 1, paddingHorizontal: space.sm },
  tools: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  toolsStacked: { paddingLeft: 40 },
  transport: { ...StyleSheet.absoluteFill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xl },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space.xxl, gap: space.xs },
  underBar: { flexDirection: 'row', alignItems: 'center' },
  seriesLink: { paddingVertical: space.xs },
  endsAt: { marginLeft: 'auto' },
  prompts: { position: 'absolute', alignItems: 'flex-end', gap: space.sm },
  toast: { position: 'absolute' },
  unlock: { position: 'absolute' },
})
