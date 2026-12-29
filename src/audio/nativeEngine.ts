// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The native audio engine the phone app plays music and audiobooks through, which also serves the car and the lock screen

import MediaPlayer, { type NativeQueuePayload, type NativeStatePayload, type RepeatMode, type ShuffleMode } from '../../modules/media-player'
import { expiredReason } from '../playbackProgress'
import type { AudioError, EngineState, MusicTrack, SleepTimer } from './types'

type Module = NonNullable<typeof MediaPlayer>

export function nativeErrorFrom(raw: { kind?: string; limit?: string; reason?: string }): AudioError {
  if (raw.kind === 'limit') return { kind: 'limit', limit: String(raw.limit ?? '') }
  if (raw.kind === 'expired') return { kind: 'expired', reason: expiredReason(raw.reason) }
  if (raw.kind === 'missing') return { kind: 'missing' }
  return { kind: 'stream' }
}

// The same failure object is kept so it shows one toast. The index is clamped because the queue may just have changed
export function mergeEngineState(previous: EngineState, native: NativeStatePayload, queueLength: number, trackDurationSeconds = 0): EngineState {
  const isPlaying = Boolean(native.isPlaying)
  const index = Math.min(Math.max(0, Math.floor(native.index ?? 0)), Math.max(queueLength - 1, 0))
  const positionSeconds = Math.max(0, native.positionSeconds ?? 0)
  const loading = Boolean(native.loading)
  const rolling = isPlaying && !loading && (positionSeconds !== previous.positionSeconds || index !== previous.index)
  const next: EngineState = {
    isPlaying,
    index,
    positionSeconds,
    durationSeconds: Math.max(0, native.durationSeconds || trackDurationSeconds),
    loading,
    repeatMode: native.repeatMode ?? previous.repeatMode,
    shuffleMode: native.shuffleMode ?? previous.shuffleMode,
    error: native.error ? nativeErrorFrom(native.error) : rolling ? null : previous.error,
  }
  if (
    !native.error &&
    next.isPlaying === previous.isPlaying &&
    next.index === previous.index &&
    next.positionSeconds === previous.positionSeconds &&
    next.durationSeconds === previous.durationSeconds &&
    next.loading === previous.loading &&
    next.repeatMode === previous.repeatMode &&
    next.shuffleMode === previous.shuffleMode
  ) {
    return previous
  }
  return next
}

// Minutes are a wall-clock deadline in epoch milliseconds that runs on while paused, and an empty kind clears the timer
export function sleepTimerPayload(timer: SleepTimer): { kind: string; endsAt: number } {
  if (!timer) return { kind: '', endsAt: 0 }
  if (timer.kind === 'track') return { kind: 'track', endsAt: 0 }
  return { kind: 'minutes', endsAt: timer.endsAt }
}

const IDLE: EngineState = {
  isPlaying: false,
  index: 0,
  positionSeconds: 0,
  durationSeconds: 0,
  loading: false,
  repeatMode: 'off',
  shuffleMode: 'off',
  error: null,
}

export class NativeAudioEngine {
  private state: EngineState = IDLE
  private tracks: MusicTrack[] = []
  private readonly stateListeners = new Set<(state: EngineState) => void>()
  private readonly queueListeners = new Set<(tracks: MusicTrack[], index: number) => void>()
  private readonly favoriteListeners = new Set<(mediaFileId: string, favorite: boolean) => void>()
  private onSleepElapsed: (() => void) | undefined
  private readonly module: Module | null

  constructor(module: Module | null) {
    this.module = module
    if (!module) return
    module.addListener('state', (state) => this.applyState(state))
    module.addListener('queue', (queue) => this.applyQueue(queue))
    module.addListener('sleepElapsed', () => this.onSleepElapsed?.())
    module.addListener('favorite', (event) => {
      for (const listener of this.favoriteListeners) listener(event.mediaFileId, event.favorite)
    })
    // Queues the car started while the app was not running are already playing, and the app takes them over as they are
    void module.getState().then((current) => {
      if (this.tracks.length === 0 && current.queue?.tracks?.length) this.applyQueue(current.queue)
      this.applyState(current.state ?? {})
    }).catch(() => {})
  }

  setQueue(tracks: MusicTrack[], startIndex: number, startTimeSeconds = 0, paused = false): void {
    const index = Math.min(Math.max(startIndex, 0), Math.max(tracks.length - 1, 0))
    this.state = { ...this.state, error: null }
    this.tracks = tracks
    this.emitQueue(index)
    this.send(this.module?.setQueue(tracks, index, Math.max(0, startTimeSeconds), paused))
  }

  play(): void {
    this.send(this.module?.play())
  }

  pause(): void {
    this.send(this.module?.pause())
  }

  stop(): Promise<void> {
    this.tracks = []
    this.state = { ...this.state, isPlaying: false, positionSeconds: 0, durationSeconds: 0, loading: false, error: null }
    this.emitQueue(0)
    this.emitState()
    return this.module ? this.module.stop().catch(() => {}) : Promise.resolve()
  }

  seek(seconds: number): void {
    this.state = { ...this.state, positionSeconds: Math.max(0, seconds) }
    this.emitState()
    this.send(this.module?.seek(seconds))
  }

  skipTo(index: number, restart = false): void {
    this.send(this.module?.skipTo(index, restart))
  }

  setRepeatMode(mode: RepeatMode): void {
    this.send(this.module?.setRepeatMode(mode))
  }

  setShuffleMode(mode: ShuffleMode): void {
    this.send(this.module?.setShuffleMode(mode))
  }

  setPlaybackRate(rate: number): void {
    this.send(this.module?.setPlaybackRate(rate))
  }

  setGain(factor: number): void {
    this.send(this.module?.setGain(factor))
  }

  setFavorite(favorite: boolean | null): void {
    this.send(this.module?.setFavorite(favorite))
  }

  setQuality(quality: string): void {
    this.send(this.module?.setQuality(quality))
  }

  setSleepTimer(timer: SleepTimer, onElapsed?: () => void): void {
    this.onSleepElapsed = onElapsed
    const payload = sleepTimerPayload(timer)
    this.send(this.module?.setSleepTimer(payload.kind, payload.endsAt))
  }

  currentState(): EngineState {
    return this.state
  }

  currentTracks(): MusicTrack[] {
    return this.tracks
  }

  onState(listener: (state: EngineState) => void): () => void {
    this.stateListeners.add(listener)
    listener(this.state)
    return () => {
      this.stateListeners.delete(listener)
    }
  }

  onQueue(listener: (tracks: MusicTrack[], index: number) => void): () => void {
    this.queueListeners.add(listener)
    if (this.tracks.length > 0) listener(this.tracks, this.state.index)
    return () => {
      this.queueListeners.delete(listener)
    }
  }

  // The car's heart button, which the screens follow by reloading the favourites
  onFavorite(listener: (mediaFileId: string, favorite: boolean) => void): () => void {
    this.favoriteListeners.add(listener)
    return () => {
      this.favoriteListeners.delete(listener)
    }
  }

  private applyQueue(queue: NativeQueuePayload): void {
    this.tracks = (queue.tracks ?? []) as MusicTrack[]
    this.emitQueue(Math.max(0, Math.floor(queue.index ?? 0)))
  }

  private applyState(native: NativeStatePayload): void {
    const track = this.tracks[Math.floor(native.index ?? this.state.index)]
    const merged = mergeEngineState(this.state, native, this.tracks.length, track?.durationSeconds ?? 0)
    if (merged === this.state) return
    this.state = merged
    this.emitState()
  }

  private emitState(): void {
    for (const listener of this.stateListeners) listener(this.state)
  }

  private emitQueue(index: number): void {
    this.state = { ...this.state, index }
    for (const listener of this.queueListeners) listener(this.tracks, index)
  }

  private send(call: Promise<void> | undefined): void {
    call?.catch(() => {})
  }
}

let engine: NativeAudioEngine | null = null

// One engine for the whole app, created on first use so a module import alone attaches nothing
export function getAudioEngine(): NativeAudioEngine {
  if (!engine) engine = new NativeAudioEngine(MediaPlayer)
  return engine
}
