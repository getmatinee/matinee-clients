// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Full-screen video player

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Image, StyleSheet, useWindowDimensions, View, type PressableInstance } from 'react-native'
import Video, { VideoRef } from 'react-native-video'
import { LinearGradient } from 'expo-linear-gradient'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { pollTrickplay } from '../trickplayPolling'
import { trickplaySource } from '../trickplaySource'
import { trickplayPreview, type TrickplayManifest } from '../trickplay'
import { chapterIndexAt, chapterThumbnailTime, chapterTitle, type Chapter, type TimelineChapter } from '../chapters'
import { playerChapters } from '../phone/player/playerChapters'
import { cueSourceFor, readCueText, type CueReaders } from '../phone/player/subtitleSource'
import { cueLook, DEFAULT_SUBTITLE_APPEARANCE, normalCueSize, parseSubtitleAppearance } from '../subtitleAppearance'
import { stepSubtitleOffset } from '../subtitleCues'
import { parseWebVtt, type SubtitleCue } from '../webvtt'
import {
  assetUrl,
  getAccount,
  getMediaDetail,
  getNextEpisode,
  getPlaybackMarkers,
  getPrevEpisode,
  getResume,
  getMediaFileTracks,
  getTrickplayManifest,
  getUserPreferences,
  NextEpisode,
  saveSubtitleOffset,
  type MediaFileTracks,
  setSeriesTrackPrefs,
  setUserPreferences,
  type SideloadedSubtitle,
  startStream,
  stopStream,
  currentConnection,
} from '../api'
import { getLanguageTag, t, timeFormatOptions } from '../i18n'
import {
  buildAudioOptions,
  buildSubtitleOptions,
  fallbackAudioOption,
  languageKey,
  languageOfKey,
  optionForLanguage,
  type PlayerTrack,
  type TrackOption,
} from '../trackLanguage'
import { resumePosition, saveIntervalFor } from '../playbackProgress'
import { buildPartTimeline, type MediaPart } from '../partTimeline'
import { fromTimeline, partAfter, toTimeline } from '../partPlayback'
import { mediaParts } from '../mediaFiles'
import { activeSkipPrompt, creditsSkipTarget, type PlaybackMarkers } from '../skipPrompt'
import {
  advanceTarget,
  pausedAfter,
  remoteActionOf,
  SEEK_STEP_SECONDS,
  seekDirectionOf,
  type SeekDirection,
} from '../playerSeek'
import { isServerOnline } from '../connectivity'
import { giveUpKey, PICTURE_DUE_SECONDS, secondsHeard, waitingKey } from '../phone/player/startText'
import { retriedRefusal } from '../playbackRecovery'
import { usePlaybackRecovery } from '../usePlaybackRecovery'
import { usePlaybackReporting } from '../usePlaybackReporting'
import { formatEpisodeSubtitle, formatEpisodeTitle } from '../episodeTitle'
import { playerHeading } from '../playerHeading'
import { colors, gradients, motion, radius, space, textStyles } from '../theme'
import { useBackHandler } from '../hooks/useBackHandler'
import { useRemoteEvents } from '../hooks/useRemoteEvents'
import { useScrubFocus } from '../hooks/useScrubFocus'
import FocusButton from '../components/FocusButton'
import { Fade } from '../components/motion'
import SeekBar, { SeekBarHandle } from '../components/player/SeekBar'
import { formatDuration } from '../format'
import TransportBar from '../components/player/TransportBar'
import TrackMenu, { TrackMenuSection } from '../components/player/TrackMenu'
import ChapterMenu from '../components/player/ChapterMenu'
import SubtitleOverlay from '../components/player/SubtitleOverlay'
import Notice from '../components/Notice'
import { useFlashMessage } from '../hooks/useFlashMessage'
import SkipButton from '../components/player/SkipButton'
import UpNextCard from '../components/player/UpNextCard'
import Txt from '../components/Txt'
import { pagePadding, safeMarginY } from '../layout'
import { pictureQuality } from '../qualityRungs'
import { dp } from '../scale'

const CONTROLS_TIMEOUT = 4000
const MINI_FLASH_TIMEOUT = 1500
const MINI_BAR_BOTTOM = dp(34)
const MINI_BAR_HEIGHT = textStyles.caption.lineHeight
const HLS_BUFFER_CONFIG = {
  minBufferMs: 36000,
  maxBufferMs: 36000,
  bufferForPlaybackMs: 2500,
  bufferForPlaybackAfterRebufferMs: 5000,
  backBufferDurationMs: 30000,
}

type ControlsClaim = 'transport' | 'prompt' | 'settings' | 'chapters'
type PlayerSheet = TrackMenuSection | 'chapters'

const chapterNumber = (n: number) => t('player.chapterNumber', { number: n })

// The whole track behind a session's cue URL, asked for again while the server still extracts it
const cueReaders: CueReaders = {
  url: async (uri, signal) => {
    const response = await fetch(uri, { signal })
    return { status: response.status, retryAfter: response.headers.get('Retry-After'), text: response.status === 200 ? await response.text() : '' }
  },
  document: async () => null,
  wait: (ms, signal) => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  }),
}

const OFFSET_SAVE_DELAY_MS = 600
const DISABLED_TEXT_TRACK = { type: 'disabled' as any }

interface TrickplayInfo extends TrickplayManifest {
  fileId: string
  token: string
}

export default function PlayerScreen({
  mediaFileId,
  title,
  artwork,
  seriesMediaId,
  seriesTitle,
  filmMediaId,
  fromStart = false,
  parts: givenParts,
  extra = false,
  onExit,
  onGoToSeries,
}: {
  mediaFileId: string
  title: string
  artwork?: string
  seriesMediaId?: string
  seriesTitle?: string
  filmMediaId?: string
  fromStart?: boolean
  parts?: MediaPart[]
  extra?: boolean
  onExit: () => void
  onGoToSeries?: (seriesMediaId: string, seriesTitle: string) => void
}) {
  const [current, setCurrent] = useState({ fileId: mediaFileId, title })
  // Kept by title, so the parts of one film share a cover and every episode gets its own
  const [pictureTitle, setPictureTitle] = useState('')
  const [uncoveredTitle, setUncoveredTitle] = useState('')
  const heardRef = useRef(0)
  const coverArt = assetUrl(artwork, 480)
  const [parts, setParts] = useState<MediaPart[]>(givenParts ?? [])
  const [stream, setStream] = useState<{
    fileId: string
    url: string
    hls: boolean
    subtitles: SideloadedSubtitle[]
    sourceHeight: number | null
  } | null>(null)
  const [paused, setPaused] = useState(false)
  const [buffering, setBuffering] = useState(true)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [miniFlash, setMiniFlash] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuSection, setMenuSection] = useState<PlayerSheet>('audio')
  const [chaptersByFile, setChaptersByFile] = useState<Record<string, Chapter[]>>({})
  const askedChaptersRef = useRef(new Set<string>())
  const [chapterNotice, flashChapter] = useFlashMessage()
  const [cues, setCues] = useState<SubtitleCue[]>([])
  const [subtitleOffsetMs, setSubtitleOffsetMs] = useState(0)
  const [appearance, setAppearance] = useState(DEFAULT_SUBTITLE_APPEARANCE)
  const [controlsHeight, setControlsHeight] = useState(dp(150))
  const offsetRef = useRef(0)
  const offsetSaveRef = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null)
  const { width: screenWidth, height: screenHeight } = useWindowDimensions()
  const [autoplay, setAutoplay] = useState(true)
  const [kidsMode, setKidsMode] = useState(false)
  const [upNextWindow, setUpNextWindow] = useState(10)
  const [audioOptions, setAudioOptions] = useState<TrackOption[]>([])
  const [textOptions, setTextOptions] = useState<TrackOption[]>([])
  const [quality, setQuality] = useState('original')
  const qualityRef = useRef('original')
  const [currentHeight, setCurrentHeight] = useState<number | null>(null)
  const [trackHeight, setTrackHeight] = useState<number | null>(null)
  const [selectedAudioKey, setSelectedAudioKey] = useState('')
  const [selectedTextKey, setSelectedTextKey] = useState('')
  const [upNext, setUpNext] = useState('')
  const [upNextDismissed, setUpNextDismissed] = useState(false)
  const [prevEpisode, setPrevEpisode] = useState<NextEpisode | null>(null)
  const [nextEpisode, setNextEpisode] = useState<NextEpisode | null>(null)
  const [trickplay, setTrickplay] = useState<TrickplayInfo | null>(null)
  const [trickplayRetry, setTrickplayRetry] = useState(0)
  const [markers, setMarkers] = useState<PlaybackMarkers | null>(null)
  const [autoSkipIntro, setAutoSkipIntro] = useState(false)
  const [skipNotice, setSkipNotice] = useState(false)
  const [promptArmed, setPromptArmed] = useState(true)
  const [controlsClaim, setControlsClaim] = useState<{ focusable: boolean; menu: boolean; claim: ControlsClaim }>({
    focusable: true,
    menu: false,
    claim: 'transport',
  })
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
  const skipNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [error, setError] = useState('')
  const [adminStopped, setAdminStopped] = useState(false)
  const videoRef = useRef<VideoRef>(null)
  const seekBarRef = useRef<SeekBarHandle>(null)
  const sessionRef = useRef<string | undefined>(undefined)
  // Kept until a fresh session replaces it, so the stopped report at the end still names its playback
  const attemptRef = useRef<string | undefined>(undefined)
  const resumeRef = useRef(0)
  // Carries the file it was measured on, so a quality change can only resume the file it interrupted
  const localResumeRef = useRef<{ fileId: string; time: number; paused?: boolean } | null>(fromStart ? { fileId: mediaFileId, time: 0 } : null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const miniFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const upNextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const switchingRef = useRef(false)
  const controlsRef = useRef(true)
  // False while the controls are only up because a file started, which Back then walks straight past
  const controlsRaisedRef = useRef(false)
  const menuRef = useRef(false)
  const upNextRef = useRef(false)
  const transportFocusedRef = useRef(true)
  const transportFocusAtRef = useRef(0)
  // react-native-tvos attaches requestTVFocus to every view instance, but the strict types leave it out
  const playPauseRef = useRef<PressableInstance & { requestTVFocus: () => void }>(null)
  const promptShownRef = useRef(false)
  const promptFocusedRef = useRef(false)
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
  controlsRef.current = controlsVisible
  menuRef.current = menuOpen
  positionRef.current = position
  timelineRef.current = timeline
  clockRef.current = clock
  markersRef.current = markers
  pausedRef.current = paused
  bufferingRef.current = buffering
  streamAttachedRef.current = stream != null
  currentFileIdRef.current = current.fileId

  const showControlsRef = useRef(() => {})
  const {
    preferSeekBar,
    scrubbingRef,
    requestSeekBar,
    onGhostChange: onScrubGhostChange,
  } = useScrubFocus({ visible: controlsVisible, onActivity: () => showControlsRef.current() })

  const releaseStream = useCallback(() => {
    stopStream(sessionRef.current)
    sessionRef.current = undefined
  }, [])

  // Released players still hold their old buffer, which must not play while the next session is being started
  const [held, setHeld] = useState(false)
  const releaseForResume = useCallback(() => {
    releaseStream()
    setHeld(true)
  }, [releaseStream])

  // The server pauses a running video only when another player of the account took the file, so the viewer sees why and Play takes it back
  const [elsewhere, setElsewhere] = useState(false)
  const elsewhereRef = useRef(false)
  const pausePlayback = useCallback(() => {
    if (!pausedRef.current) {
      elsewhereRef.current = true
      setElsewhere(true)
      showControlsRef.current()
    }
    setPaused(true)
  }, [])
  useEffect(() => {
    if (paused) return
    elsewhereRef.current = false
    setElsewhere(false)
  }, [paused])

  const openSelectedStream = useCallback((fileId: string, forceHls = false) => startStream(fileId, {
    forceHls,
    quality: qualityRef.current,
    audioTrackIndex: audioChoiceRef.current?.isDefault ? undefined : audioChoiceRef.current?.streamIndex,
    subtitleTrackIndex: subtitleChoiceRef.current?.burnSubtitleIndex,
    previousAttemptId: attemptRef.current,
  }), [])

  const { retryNonce, slow, scheduleRecovery, noteProgress, resetForNewFile, stopRecovery, isStopped, restartFromError, restoreStream } =
    usePlaybackRecovery({
      currentIdRef: currentFileIdRef,
      positionRef,
      pausedRef,
      bufferingRef,
      streamAttachedRef,
      resumeRef,
      setBuffering,
      onGiveUp: (error) => {
        releaseStream()
        if ((error as { expired?: boolean })?.expired) {
          onExit()
        } else if ((error as { code?: string })?.code === 'player.stoppedByAdmin') {
          setAdminStopped(true)
          setPaused(true)
          setStream(null)
          setError(t('player.stoppedByAdmin'))
        } else if ((error as { code?: string })?.code) {
          setError((error as Error).message)
        } else setError(t(giveUpKey(stream?.hls === true, isServerOnline())))
      },
      start: openSelectedStream,
      attach: (started, fileId) => {
        releaseStream()
        setHeld(false)
        sessionRef.current = started.sessionId
        attemptRef.current = started.attemptId
        setStream({
          fileId,
          url: started.url,
          hls: started.hls,
          subtitles: started.subtitles,
          sourceHeight: started.sourceHeight,
        })
      },
    })

  const { report } = usePlaybackReporting({
    fileId: current.fileId,
    paused,
    positionRef,
    positionFileIdRef,
    attemptRef,
    minIntervalMs: saveIntervalFor(),
    pause: pausePlayback,
    releaseStream: releaseForResume,
    restoreStream,
    onStopped: () => {
      stopRecovery()
      setAdminStopped(true)
      setStream(null)
      setBuffering(false)
      setError(t('player.stoppedByAdmin'))
    },
  })

  const remaining = Math.max(0, duration - position)
  const clockRemaining = Math.max(0, clock.duration - clock.position)
  const upNextVisible =
    autoplay && Boolean(nextEpisode) && duration > 0 && remaining > 0 && remaining < upNextWindow && !upNextDismissed
  upNextRef.current = upNextVisible

  useEffect(() => {
    getUserPreferences()
      .then((prefs) => {
        setAutoplay(prefs.autoplay_next)
        setAutoSkipIntro(prefs.auto_skip_intro)
        setAppearance(parseSubtitleAppearance(prefs))
        if (prefs.autoplay_countdown_seconds > 0) setUpNextWindow(prefs.autoplay_countdown_seconds)
      })
      .catch(() => {})
    getAccount()
      .then((account) => setKidsMode(Boolean(account.kids_mode_active)))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!filmMediaId || givenParts) return
    let alive = true
    getMediaDetail(filmMediaId)
      .then((detail) => {
        if (alive) setParts(mediaParts(detail))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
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

  // The player draws text subtitles itself for direct play and HLS alike, so the session's list is the menu and the native tracks never are
  const syncTextTracks = useCallback(() => {
    if (!stream) return
    const text = buildSubtitleOptions({ renditions: stream.subtitles, fileTracks: fileTracksRef.current?.subtitleTracks })
    if (JSON.stringify(textOptionsRef.current) !== JSON.stringify(text)) {
      textOptionsRef.current = text
      setTextOptions(text)
    }
    applyServerDefaults()
  }, [stream, applyServerDefaults])

  useEffect(() => {
    syncTextTracks()
  }, [syncTextTracks])

  // The offset belongs to the file, so a run of presses is saved once for the file it was made on
  const flushOffset = useCallback(() => {
    const pending = offsetSaveRef.current
    if (!pending) return
    clearTimeout(pending.timer)
    offsetSaveRef.current = null
    pending.save()
  }, [])

  const changeOffset = useCallback((next: number) => {
    if (next === offsetRef.current) return
    offsetRef.current = next
    setSubtitleOffsetMs(next)
    const fileId = currentFileIdRef.current
    const save = () => void saveSubtitleOffset(fileId, next).catch(() => {})
    if (offsetSaveRef.current) clearTimeout(offsetSaveRef.current.timer)
    offsetSaveRef.current = { timer: setTimeout(flushOffset, OFFSET_SAVE_DELAY_MS), save }
  }, [flushOffset])

  useEffect(() => flushOffset, [flushOffset])

  const rememberChoice = useCallback((patch: { audio_language?: string; subtitle_language?: string; subtitle_forced?: boolean }) => {
    const seriesId = trackSeriesRef.current
    if (!seriesId) return
    void setSeriesTrackPrefs(seriesId, patch).catch(() => {})
  }, [])

  const showControls = useCallback(() => {
    controlsRaisedRef.current = true
    setControlsVisible(true)
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => {
      if (menuRef.current || scrubbingRef.current || elsewhereRef.current) return
      setControlsVisible(false)
    }, CONTROLS_TIMEOUT)
  }, [scrubbingRef])

  showControlsRef.current = showControls

  const hideControls = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    setControlsVisible(false)
  }, [])

  const flashSeekBar = useCallback(() => {
    setMiniFlash(true)
    if (miniFlashTimerRef.current) clearTimeout(miniFlashTimerRef.current)
    miniFlashTimerRef.current = setTimeout(() => setMiniFlash(false), MINI_FLASH_TIMEOUT)
  }, [])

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
    const markerWindow = markersRef.current?.intro
    if (markerWindow && target.localTime >= markerWindow.start && target.localTime < markerWindow.end) {
      autoSkippedRef.current.add(currentFileIdRef.current)
    }
    videoRef.current?.seek(target.localTime)
    setPosition(target.localTime)
  }, [playPart])

  const seekBy = useCallback(
    (direction: SeekDirection) => {
      seekTo(advanceTarget(clockRef.current.position, direction, SEEK_STEP_SECONDS, clockRef.current.duration))
    },
    [seekTo],
  )

  const handleSeekCommit = useCallback(
    (seconds: number) => {
      seekTo(seconds)
      showControls()
    },
    [seekTo, showControls],
  )

  // Opening the sheet moves the viewer away from any prompt, which then waits for the controls to hide before it claims focus again
  const openMenu = useCallback(
    (section: PlayerSheet) => {
      setMenuSection(section)
      setMenuOpen(true)
      setPromptArmed(false)
      showControls()
    },
    [showControls],
  )

  const closeMenu = useCallback(() => {
    setMenuOpen(false)
    showControls()
  }, [showControls])

  useRemoteEvents((event) => {
    const action = remoteActionOf(event?.eventType, event?.eventKeyAction)
    if (!action) return
    if (action.kind === 'playback') {
      if (adminStopped) return
      setPaused((p) => pausedAfter(action.key, p))
      showControls()
      return
    }
    if (menuRef.current) return
    if (action.kind === 'mediaSeek') {
      seekBy(action.direction)
      if (controlsRef.current) showControls()
      else flashSeekBar()
      return
    }
    // Held directions scrub, so the seek bar comes up and takes the hold, even during the up-next window
    if (action.kind === 'hold') {
      if (!controlsRef.current && action.start) {
        requestSeekBar()
        showControls()
        seekBarRef.current?.beginHold(action.direction)
      }
      return
    }
    const type = action.key
    if (!controlsRef.current) {
      if (upNextRef.current) {
        if (type === 'up' || type === 'down') showControls()
        return
      }
      const direction = seekDirectionOf(type)
      if (direction) {
        seekBy(direction)
        flashSeekBar()
        return
      }
      if (type === 'select' || type === 'up' || type === 'down') {
        showControls()
      }
      return
    }
    if (
      type === 'down' &&
      transportFocusedRef.current &&
      Date.now() - transportFocusAtRef.current > 150
    ) {
      hideControls()
      return
    }
    if (type === 'select' || type === 'left' || type === 'right' || type === 'up' || type === 'down') {
      showControls()
    }
  })

  const teardown = useCallback(() => {
    startGenerationRef.current++
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    if (miniFlashTimerRef.current) clearTimeout(miniFlashTimerRef.current)
    if (upNextTimerRef.current) clearTimeout(upNextTimerRef.current)
    stopRecovery()
    releaseStream()
  }, [stopRecovery, releaseStream])

  useEffect(() => {
    setTrickplay(null)
    const source = trickplaySource(stream, current.fileId)
    if (!source) return
    return pollTrickplay(
      (signal) => getTrickplayManifest(source.fileId, source.token, signal),
      (manifest) => setTrickplay({ ...source, ...manifest }),
    )
  }, [stream, current.fileId, trickplayRetry])

  // The bar of a film in parts carries the chapters of every part, so each part is asked once for its own
  useEffect(() => {
    if (!timeline.multiPart) return
    for (const part of timeline.parts) {
      if (askedChaptersRef.current.has(part.id)) continue
      askedChaptersRef.current.add(part.id)
      getMediaFileTracks(part.id)
        .then((tracks) => setChaptersByFile((known) => (known[part.id] ? known : { ...known, [part.id]: tracks.chapters })))
        .catch(() => {})
    }
  }, [timeline])

  const chapters = useMemo(() => playerChapters(timeline, current.fileId, chaptersByFile), [timeline, current.fileId, chaptersByFile])
  const chapterStarts = useMemo(() => chapters.map((chapter) => chapter.start), [chapters])
  const chapterName = useCallback((index: number) => chapterTitle(chapters, index, chapterNumber), [chapters])
  const chapterAt = useCallback(
    (seconds: number) => {
      const index = chapterIndexAt(chapters, seconds)
      return index >= 0 ? chapterName(index) : null
    },
    [chapters, chapterName],
  )

  // Broken sheets belong to a set the server has since rebuilt, so the manifest is asked for once more per sheet
  const retriedPreviewsRef = useRef(new Set<string>())
  const onPreviewBroken = useCallback((src: string) => {
    if (retriedPreviewsRef.current.has(src)) return
    retriedPreviewsRef.current.add(src)
    setTrickplayRetry((count) => count + 1)
  }, [])

  const selectedText = textOptions.find((option) => option.key === selectedTextKey)
  const cueSource = stream && selectedText && selectedText.burnSubtitleIndex == null
    ? cueSourceFor({ local: false, subtitles: stream.subtitles, subtitlePaths: [] }, selectedText.key)
    : null
  const cueUri = cueSource?.kind === 'url' ? cueSource.uri : null
  useEffect(() => {
    setCues([])
    if (!cueUri) return
    const controller = new AbortController()
    readCueText({ kind: 'url', uri: cueUri }, cueReaders, controller.signal)
      .then((text) => {
        if (!controller.signal.aborted) setCues(parseWebVtt(text))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [cueUri])
  const cueStyle = useMemo(() => cueLook(appearance, normalCueSize(screenWidth, screenHeight, dp(26))), [appearance, screenWidth, screenHeight])
  const timing = !selectedText ? null : selectedText.burnSubtitleIndex == null ? 'text' : 'bitmap'

  // Only the playing part has its sheets loaded, so the chapters of the other parts keep a plain frame
  const chapterFrame = useCallback(
    (chapter: TimelineChapter) => {
      const connection = currentConnection()
      if (!trickplay || !connection || chapter.fileId !== trickplay.fileId) return null
      return trickplayPreview(trickplay, trickplay.fileId, chapterThumbnailTime(chapter), trickplay.token, connection.baseUrl)
    },
    [trickplay],
  )

  const startFile = useCallback(
    async (fileId: string) => {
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
      setStream(null)
      hideControls()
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
          askedChaptersRef.current.add(fileId)
          const [tracks, saved] = await Promise.all([
            getMediaFileTracks(fileId),
            local?.fileId === fileId || extra ? Promise.resolve(null) : getResume(fileId).catch(() => null),
          ])
          if (!isCurrent()) return
          if (local?.fileId !== fileId) resumeRef.current = resumePosition(saved)
          if (resumeRef.current > 0) {
            positionRef.current = resumeRef.current
            setPosition(resumeRef.current)
          }
          fileTracksRef.current = tracks
          setChaptersByFile((known) => ({ ...known, [fileId]: tracks.chapters }))
          flushOffset()
          offsetRef.current = tracks.subtitleOffsetMs
          setSubtitleOffsetMs(tracks.subtitleOffsetMs)
          trackFileRef.current = fileId
          serverDefaultsRef.current = tracks.defaults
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
        sessionRef.current = started.sessionId
        attemptRef.current = started.attemptId
        setStream({
          fileId,
          url: started.url,
          hls: started.hls,
          subtitles: started.subtitles,
          sourceHeight: started.sourceHeight,
        })
        showControls()
        controlsRaisedRef.current = false
      } catch (err: any) {
        if (!isCurrent()) return
        if (retriedRefusal(err)) {
          scheduleRecovery()
          return
        }
        setBuffering(false)
        if (err?.code === 'player.stoppedByAdmin') setAdminStopped(true)
        setError(err?.message || t('tv.playerError'))
      }
    },
    [releaseStream, resetForNewFile, scheduleRecovery, showControls, hideControls, applyServerDefaults, openSelectedStream, extra, flushOffset],
  )

  const retryFromError = useCallback(() => {
    setError('')
    if (trackFileRef.current !== current.fileId) void startFile(current.fileId)
    else restartFromError()
  }, [current.fileId, startFile, restartFromError])

  useEffect(() => {
    setPrevEpisode(null)
    setNextEpisode(null)
    setUpNextDismissed(false)
    setMarkers(null)
    startFile(current.fileId)
    let cancelled = false
    if (!filmMediaId && !extra) {
      getPrevEpisode(current.fileId).then((value) => { if (!cancelled) setPrevEpisode(value) }).catch(() => { if (!cancelled) setPrevEpisode(null) })
      getNextEpisode(current.fileId).then((value) => { if (!cancelled) setNextEpisode(value) }).catch(() => { if (!cancelled) setNextEpisode(null) })
    }
    if (!extra) getPlaybackMarkers(current.fileId).then((value) => { if (!cancelled) setMarkers(value) }).catch(() => {})
    return () => { cancelled = true; startGenerationRef.current++ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.fileId])

  // The error view draws neither the sheet nor the controls, and Retry must not bring the sheet back
  useEffect(() => {
    if (error !== '') setMenuOpen(false)
  }, [error])

  // Every press has to change something on screen, so controls the player raised by itself are no rung
  useBackHandler(() => {
    if (error !== '') {
      teardown()
      onExit()
      return true
    }
    if (menuRef.current) {
      closeMenu()
      controlsRaisedRef.current = false
      return true
    }
    if (seekBarRef.current?.cancelGhost()) {
      hideControls()
      return true
    }
    if (upNextRef.current) {
      setUpNextDismissed(true)
      return true
    }
    if (controlsRef.current && controlsRaisedRef.current) {
      hideControls()
      return true
    }
    teardown()
    onExit()
    return true
  })

  useEffect(() => teardown, [teardown])

  const thumbnailForTime = useCallback(
    (seconds: number) => {
      const connection = currentConnection()
      if (!trickplay || !connection) return null
      const target = fromTimeline(timeline, current.fileId, seconds)
      if (target.fileId !== trickplay.fileId) return null
      return trickplayPreview(trickplay, trickplay.fileId, target.localTime, trickplay.token, connection.baseUrl)
    },
    [trickplay, timeline, current.fileId],
  )

  const onProgress = ({ currentTime }: { currentTime: number }) => {
    heardRef.current = pictureTitle === current.title ? 0 : secondsHeard(heardRef.current, position, currentTime)
    if (heardRef.current >= PICTURE_DUE_SECONDS) setPictureTitle(current.title)
    setPosition(currentTime)
    setBuffering(false)
    noteProgress(currentTime)
    if (currentTime > 0) report(currentTime)
  }

  // Finishing an episode opens the next at zero, while one the viewer asked for resumes where they left it
  const playEpisode = useCallback(
    (episode: NextEpisode, fromStart = false) => {
      if (episode.media_file_id === currentFileIdRef.current) return
      currentFileIdRef.current = episode.media_file_id
      localResumeRef.current = fromStart ? { fileId: episode.media_file_id, time: 0 } : null
      setCurrent({
        fileId: episode.media_file_id,
        title: formatEpisodeTitle(seriesTitle ?? '', episode.season_number, episode.episode_number, episode.title),
      })
    },
    [seriesTitle],
  )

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
    if (position < markers.intro.start) return
    if (autoSkippedRef.current.has(current.fileId)) return
    videoRef.current?.seek(markers.intro.end)
    if (autoSkipSeekingRef.current !== current.fileId) {
      autoSkipSeekingRef.current = current.fileId
      setSkipNotice(true)
      if (skipNoticeTimerRef.current) clearTimeout(skipNoticeTimerRef.current)
      skipNoticeTimerRef.current = setTimeout(() => setSkipNotice(false), 2500)
    }
  }, [autoSkipIntro, markers, position, current.fileId])

  useEffect(() => {
    return () => {
      if (skipNoticeTimerRef.current) clearTimeout(skipNoticeTimerRef.current)
    }
  }, [])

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
    const goesOn = autoplay && !upNextDismissed
    let next = goesOn ? nextEpisode : null
    if (goesOn && !next && !filmMediaId && !extra) {
      try {
        next = await getNextEpisode(current.fileId)
      } catch {}
    }
    if (isStopped() || currentFileIdRef.current !== current.fileId || startGenerationRef.current !== generation) return
    if (next?.media_file_id) {
      const label = formatEpisodeSubtitle(next.season_number, next.episode_number, next.title)
      setUpNext(t('tv.detailUpNext', { title: label }))
      if (upNextTimerRef.current) clearTimeout(upNextTimerRef.current)
      upNextTimerRef.current = setTimeout(() => setUpNext(''), 5000)
      playEpisode(next, true)
      return
    }
    teardown()
    onExit()
  }

  const controlsFocusable = controlsVisible && !menuOpen
  const promptShown = !menuOpen && (upNextVisible || skipPrompt != null)
  promptShownRef.current = promptShown
  // Controls that come up beside an armed prompt leave it the focus, a closed sheet hands it back to its button, and hiding arms the prompt again
  if (controlsClaim.focusable !== controlsFocusable) {
    if (!controlsVisible) setPromptArmed(true)
    setControlsClaim({
      focusable: controlsFocusable,
      menu: menuOpen,
      claim: controlsClaim.menu && !menuOpen ? (menuSection === 'chapters' ? 'chapters' : 'settings') : promptArmed && promptShown ? 'prompt' : 'transport',
    })
  }
  // Android stops delivering remote events when no view inside the player can hold focus
  const surfaceTakesFocus = !controlsVisible && !menuOpen && !promptShown

  useEffect(() => {
    if (promptShown || !promptFocusedRef.current) return
    promptFocusedRef.current = false
    if (controlsRef.current && !menuRef.current) playPauseRef.current?.requestTVFocus()
  }, [promptShown])

  const activeSeriesId = seriesMediaId ?? nextEpisode?.series_media_id ?? prevEpisode?.series_media_id
  const canGoToSeries = Boolean(activeSeriesId && onGoToSeries)
  const endsAtMinute = Math.round((Date.now() + clockRemaining * 1000) / 60000)
  const endsAt = useMemo(
    () => new Date(endsAtMinute * 60000).toLocaleTimeString(getLanguageTag(), timeFormatOptions()),
    [endsAtMinute],
  )
  const progressPercent = clock.duration > 0 ? Math.min(100, (clock.position / clock.duration) * 100) : 0

  const videoSource = useMemo(
    () => (stream && stream.hls ? { uri: stream.url, type: 'm3u8' as const, bufferConfig: HLS_BUFFER_CONFIG } : { uri: stream?.url ?? '' }),
    [stream],
  )

  const videoTrackSelection = useMemo(() => ({ type: 'auto' as any }), [])
  const changeQuality = useCallback(
    (next: string) => {
      if (next === qualityRef.current) return
      qualityRef.current = next
      setQuality(next)
      localResumeRef.current = { fileId: current.fileId, time: positionRef.current }
      void startFile(current.fileId)
    },
    [current.fileId, startFile],
  )
  const audioTrackSelection = useMemo(
    () =>
      (audioOptions.find((option) => option.key === selectedAudioKey)?.selection ?? {
        type: 'system',
      }) as any,
    [audioOptions, selectedAudioKey],
  )

  const onPrevPress = useCallback(() => {
    if (prevEpisode) playEpisode(prevEpisode)
  }, [prevEpisode, playEpisode])
  const onNextPress = useCallback(() => {
    if (nextEpisode) playEpisode(nextEpisode)
  }, [nextEpisode, playEpisode])
  const onPlayPausePress = useCallback(() => {
    setPaused((p) => !p)
    showControls()
  }, [showControls])
  const onSeekBackPress = useCallback(() => {
    seekBy('back')
    showControls()
  }, [seekBy, showControls])
  const onSeekForwardPress = useCallback(() => {
    seekBy('forward')
    showControls()
  }, [seekBy, showControls])
  const onOpenQuality = useCallback(() => openMenu('quality'), [openMenu])
  const onOpenSubtitles = useCallback(() => openMenu('subtitles'), [openMenu])
  const onOpenChapters = useCallback(() => openMenu('chapters'), [openMenu])
  const onGoToSeriesPress = useCallback(() => {
    if (activeSeriesId) onGoToSeries?.(activeSeriesId, seriesTitle ?? title)
  }, [activeSeriesId, onGoToSeries, seriesTitle, title])
  const leavePrompt = useCallback(() => {
    promptFocusedRef.current = false
    if (promptShownRef.current) setPromptArmed(false)
  }, [])
  const onTransportFocus = useCallback(() => {
    transportFocusedRef.current = true
    transportFocusAtRef.current = Date.now()
    leavePrompt()
  }, [leavePrompt])
  const onSeekBarFocus = useCallback(() => {
    transportFocusedRef.current = false
    leavePrompt()
  }, [leavePrompt])
  const onPromptFocus = useCallback(() => {
    transportFocusedRef.current = false
    promptFocusedRef.current = true
  }, [])
  const onPromptBlur = useCallback(() => {
    promptFocusedRef.current = false
  }, [])
  const onGhostChange = useCallback((seconds: number | null) => {
    if (seconds != null) setPromptArmed(false)
    onScrubGhostChange(seconds)
  }, [onScrubGhostChange])

  const shownTitle = playerHeading(current.title, seriesTitle)
  const heading = (
    <LinearGradient colors={gradients.videoTop} style={styles.topScrim}>
      <View style={[styles.topRow, shownTitle.above !== '' && styles.twoLines]}>
        <View style={styles.title}>
          {shownTitle.above !== '' && <Txt variant="secondary" numberOfLines={1}>{shownTitle.above}</Txt>}
          <Txt variant="title" numberOfLines={1}>{shownTitle.title}</Txt>
        </View>
        {clock.duration > 0 && (
          <Txt variant="secondary" tabular>
            {t('detailCommon.endsAt', { time: endsAt })}
          </Txt>
        )}
      </View>
    </LinearGradient>
  )
  const leaveFromError = () => {
    teardown()
    onExit()
  }

  if (error !== '') {
    return (
      <View style={styles.root}>
        <View style={styles.cover}>
          {coverArt ? <Image source={{ uri: coverArt }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={18} /> : null}
          <View style={styles.coverScrim} />
          <MaterialIcons name="error-outline" size={dp(40)} color={colors.error} />
          <Txt variant="section" style={styles.hint}>{error}</Txt>
          <View style={styles.errorActions}>
            {!adminStopped && <FocusButton icon="refresh" label={t('common.retry')} onPress={retryFromError} primary hasTVPreferredFocus />}
            <FocusButton label={t('common.back')} onPress={leaveFromError} hasTVPreferredFocus={adminStopped} />
          </View>
        </View>
        {heading}
      </View>
    )
  }

  const pictureShown = pictureTitle === current.title
  const cover = uncoveredTitle !== current.title && (
    <Fade
      visible={!pictureShown}
      duration={motion.picture}
      onHidden={() => setUncoveredTitle(current.title)}
      pointerEvents="none"
      style={styles.cover}
    >
      {coverArt ? <Image source={{ uri: coverArt }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={18} /> : null}
      <View style={styles.coverScrim} />
      <ActivityIndicator color={colors.primaryLight} size="large" />
      <Txt variant="secondary" style={styles.hint}>
        {t(waitingKey({ hls: stream?.hls === true, slow, pictured: pictureShown }) ?? 'tv.playerPreparing')}
      </Txt>
    </Fade>
  )
  if (!stream) {
    return (
      <View style={styles.root}>
        {cover}
        {heading}
      </View>
    )
  }

  return (
    <View style={styles.root} focusable={surfaceTakesFocus} hasTVPreferredFocus={surfaceTakesFocus}>
      <Video
        ref={videoRef}
        key={stream.url + ':' + retryNonce}
        source={videoSource}
        style={StyleSheet.absoluteFill}
        paused={paused || held}
        controls={false}
        focusable={false}
        resizeMode="contain"
        progressUpdateInterval={cues.length > 0 ? 500 : 1000}
        reportBandwidth={menuOpen}
        selectedVideoTrack={videoTrackSelection}
        selectedAudioTrack={audioTrackSelection}
        selectedTextTrack={DISABLED_TEXT_TRACK}
        onLoad={(data: any) => {
          setDuration(data.duration || 0)
          const heights = Array.from(
            new Set(((data.videoTracks as any[]) || []).map((track) => pictureQuality(track)).filter((h) => h > 0)),
          ).sort((a: any, b: any) => b - a) as number[]

          if (heights.length > 0) {
            setTrackHeight(heights[0])
            setCurrentHeight(heights[0])
          }
          const audio = buildAudioOptions((data.audioTracks as PlayerTrack[]) || [], fileTracksRef.current?.audioTracks)
          setAudioOptions(audio)
          audioOptionsRef.current = audio
          if (resumeRef.current > 0 && Math.abs((data.currentTime || 0) - resumeRef.current) > 0.5) {
            videoRef.current?.seek(resumeRef.current)
          }
          resumeRef.current = 0
        }}
        onProgress={onProgress}
        onLoadStart={() => setBuffering(true)}
        onBuffer={({ isBuffering }: { isBuffering: boolean }) => setBuffering(isBuffering)}
        onReadyForDisplay={() => {
          setBuffering(false)
          setPictureTitle(current.title)
        }}
        onBandwidthUpdate={(data: any) => {
          if (data?.height > 0) setCurrentHeight(pictureQuality(data))
        }}
        onEnd={onEnd}
        onError={scheduleRecovery}
      />

      {cover}


      {buffering && !error && pictureShown ? (
        <View pointerEvents="none" style={styles.bufferOverlay}>
          <ActivityIndicator color={colors.primaryLight} size="large" />
          <Txt variant="secondary" style={styles.hint}>
            {t('tv.playerBuffering')}
          </Txt>
        </View>
      ) : null}

      <View
        style={[StyleSheet.absoluteFill, { opacity: controlsVisible ? 1 : 0 }]}
        pointerEvents={controlsVisible ? 'box-none' : 'none'}
      >
        {heading}

        <LinearGradient
          colors={gradients.videoBottom}
          // The time labels start a third of the way down, so the fade has to be dark there for them to read over a bright picture
          locations={[0, 0.3, 1]}
          style={styles.bottomScrim}
          onLayout={(event) => setControlsHeight(event.nativeEvent.layout.height - styles.bottomScrim.paddingTop + space.md)}
        >
          <SeekBar
            ref={seekBarRef}
            position={clock.position}
            duration={clock.duration}
            focusable={controlsFocusable}
            onCommit={handleSeekCommit}
            preferFocus={preferSeekBar && controlsClaim.claim === 'transport'}
            onGhostChange={onGhostChange}
            thumbnailForTime={thumbnailForTime}
            onPreviewBroken={onPreviewBroken}
            onFocus={onSeekBarFocus}
            chapterStarts={chapterStarts}
            chapterAt={chapterAt}
          />
          <TransportBar
            paused={paused}
            focusable={controlsFocusable}
            focusClaim={controlsClaim.claim === 'settings' || controlsClaim.claim === 'chapters' ? controlsClaim.claim : !preferSeekBar && controlsClaim.claim === 'transport' ? 'playPause' : null}
            playPauseRef={playPauseRef}
            hasPrev={Boolean(prevEpisode)}
            hasNext={Boolean(nextEpisode)}
            onPrev={onPrevPress}
            onNext={onNextPress}
            onPlayPause={onPlayPausePress}
            onSeekBack={onSeekBackPress}
            onSeekForward={onSeekForwardPress}
            onOpenSettings={onOpenQuality}
            onOpenSubtitles={onOpenSubtitles}
            onOpenChapters={chapters.length > 1 ? onOpenChapters : undefined}
            canGoToSeries={canGoToSeries}
            onGoToSeries={onGoToSeriesPress}
            onFocusAny={onTransportFocus}
          />
        </LinearGradient>
      </View>

      {/* Drawn over the controls' fade, which would otherwise dim the cue lifted above the seek bar */}
      {pictureShown && cues.length > 0 && (
        <SubtitleOverlay
          cues={cues}
          position={position}
          running={!paused && !held && !buffering}
          offsetMs={subtitleOffsetMs}
          look={cueStyle}
          topInset={controlsVisible ? dp(96) : safeMarginY}
          bottomInset={controlsVisible ? controlsHeight : miniFlash ? MINI_BAR_BOTTOM + MINI_BAR_HEIGHT + space.sm : safeMarginY + space.lg}
          sideInset={pagePadding}
        />
      )}

      {miniFlash && !controlsVisible && (
        <View style={styles.miniFlash} pointerEvents="none">
          <Txt variant="caption" color="text" tabular>
            {formatDuration(clock.position)}
          </Txt>
          <View style={styles.miniTrack}>
            <View style={[styles.miniFill, { width: `${progressPercent}%` }]} />
          </View>
          <Txt variant="caption" color="text" tabular>
            {formatDuration(clock.duration)}
          </Txt>
        </View>
      )}

      {!menuOpen && upNextVisible && nextEpisode && (
        <UpNextCard
          label={formatEpisodeSubtitle(nextEpisode.season_number, nextEpisode.episode_number, nextEpisode.title)}
          countdown={Math.ceil(remaining)}
          takeFocus={promptArmed}
          onPlayNow={playNextNow}
          onDismiss={() => setUpNextDismissed(true)}
          onFocusAny={onPromptFocus}
          onBlurAny={onPromptBlur}
        />
      )}

      {!menuOpen && skipPrompt && !upNextVisible && (
        <SkipButton
          label={skipPrompt === 'recap' ? t('player.skipRecap') : skipPrompt === 'intro' ? t('player.skipIntro') : t('player.skipOutro')}
          takeFocus={promptArmed}
          onPress={onSkipSegment}
          onFocusAny={onPromptFocus}
          onBlurAny={onPromptBlur}
        />
      )}
      <Notice
        message={chapterNotice || (elsewhere ? t('tv.playbackElsewhere') : '') || (skipNotice && !skipPrompt ? t('player.introSkipped') : '')}
        style={styles.notice}
      />

      {menuOpen && menuSection === 'chapters' && (
        <ChapterMenu
          chapters={chapters}
          current={chapterIndexAt(chapters, clock.position)}
          nameOf={chapterName}
          frameFor={chapterFrame}
          onPreviewBroken={onPreviewBroken}
          onSelect={(chapter, index) => {
            seekTo(chapter.start)
            closeMenu()
            flashChapter(chapterName(index))
          }}
          onClose={closeMenu}
        />
      )}

      {menuOpen && menuSection !== 'chapters' && (
        <TrackMenu
          initialSection={menuSection}
          quality={quality}
          serverHeight={stream.sourceHeight ?? null}
          trackHeight={trackHeight}
          playingHeight={currentHeight}
          directPlay={!stream.hls}
          onSelectQuality={(next) => {
            changeQuality(next)
            closeMenu()
          }}
          audioOptions={audioOptions}
          selectedAudioKey={selectedAudioKey}
          onSelectAudio={(key) => {
            audioChoiceRef.current = audioOptions.find((option) => option.key === key) ?? null
            setSelectedAudioKey(key)
            rememberChoice({ audio_language: languageOfKey(audioOptions, key) })
            closeMenu()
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
            closeMenu()
          }}
          timing={timing}
          subtitleOffsetMs={subtitleOffsetMs}
          onStepOffset={(steps) => changeOffset(stepSubtitleOffset(offsetRef.current, steps))}
          onResetOffset={() => changeOffset(0)}
          autoplay={autoplay}
          onToggleAutoplay={!kidsMode && (nextEpisode || seriesMediaId) ? toggleAutoplay : undefined}
        />
      )}

      {upNext !== '' && (
        <View style={styles.upNextToast}>
          <Txt weight="semibold">{upNext}</Txt>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.video },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.video },
  cover: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: pagePadding, backgroundColor: colors.video },
  coverScrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.overlay },
  bufferOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  hint: { marginTop: space.md },
  topScrim: {
    paddingHorizontal: pagePadding,
    paddingTop: dp(28),
    paddingBottom: dp(56),
  },
  errorActions: { flexDirection: 'row', gap: space.md, marginTop: space.xl },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.xl },
  twoLines: { alignItems: 'flex-start' },
  title: { flex: 1 },
  bottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: pagePadding,
    paddingTop: dp(64),
    paddingBottom: dp(26),
  },
  miniFlash: {
    position: 'absolute',
    left: pagePadding,
    right: pagePadding,
    bottom: MINI_BAR_BOTTOM,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
  },
  notice: { bottom: dp(170) },
  miniTrack: {
    flex: 1,
    height: dp(5),
    borderRadius: dp(3),
    backgroundColor: colors.surfaceStrong,
    overflow: 'hidden',
  },
  miniFill: { height: '100%', backgroundColor: colors.primary },
  upNextToast: {
    position: 'absolute',
    top: space.xxl,
    right: space.xxl,
    backgroundColor: colors.panel,
    borderRadius: radius.md,
    borderWidth: dp(1),
    borderColor: colors.border,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
})
