// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// AVQueuePlayer behind the lock screen, bluetooth and CarPlay, so audio keeps going with the JS suspended and a car can start it with the app closed

import Foundation
import AVFoundation
import UIKit

final class PlaybackEngine: NSObject {

    static let shared = PlaybackEngine()

    private let listeners = PlaybackListeners()

    // Keeps a dragged scrubber from reporting every position it passes through
    private static let seekSettleSeconds: TimeInterval = 0.6

    private struct Prefetch {
        let position: Int
        let fileId: String
    }

    private let store: SessionStore
    private let api: ApiClient
    private let sources: StreamSessions
    private let resolver: QueueResolver
    private let progress: ProgressReporter
    private let audioSession = AudioSessionController()
    private let nowPlaying: NowPlayingCenter
    private let player: AVQueuePlayer
    private let ramp: VolumeRamp

    private var queue = PlaybackQueue()
    private var positions: [ObjectIdentifier: Int] = [:]
    private var sourceTracks: [ObjectIdentifier: Track] = [:]
    // Held strongly so an entry the queue player already dropped can still be unregistered from the notification centre
    private var observedItems: [ObjectIdentifier: AVPlayerItem] = [:]
    private var itemObservations: [ObjectIdentifier: NSKeyValueObservation] = [:]
    private var playerObservations: [NSKeyValueObservation] = []
    private var timeObserver: Any?
    private var prefetched: Prefetch?
    private var loadToken = 0
    private var opening = false
    private var openingTrack: Track?
    private var openingPosition: Double = 0
    // Reported as isPlaying, since the player's rate dips on every buffering edge and must never reach the app as a pause
    private var playIntent = false
    private var expired = false
    private var lastEmitted: EngineState?
    private var retry = RetryBudget()
    private var missing: Set<String> = []
    private var rate: Float = 1
    private var volume: Double = 1
    // nil when playback started without the app and the native side computes its own gain
    private var webGain: Double?
    private var nativeGain: Double = 1
    private var muted = false
    private var favorite: Bool?
    private var favoriteIds: Set<String>?
    private var displayShuffleMode = "off"
    private var sleepTimer: Timer?
    private var sleepAtTrackEnd = false
    private var seekSettle: Timer?
    // Survives a cleared queue, so the stopped report still has its track
    private var lastTrack: Track?
    private var lastPositionSeconds: Double = 0
    private var pendingSeek: Double?

    private override init() {
        let store = SessionStore.shared
        let api = ApiClient.shared
        let player = AVQueuePlayer()
        self.store = store
        self.api = api
        self.player = player
        self.sources = StreamSessions(api: api, store: store, catalog: .shared)
        self.resolver = QueueResolver(api: api)
        self.progress = ProgressReporter(api: api, memory: .shared)
        self.nowPlaying = NowPlayingCenter(artwork: ArtworkLoader.shared)
        self.ramp = VolumeRamp(player: player)
        super.init()

        updateItemEndAction()
        nowPlaying.commands = self
        nowPlaying.bind()
        progress.onExpired = { [weak self] fileId, reason in
            self?.onSessionExpired(fileId, reason)
        }
        progress.attemptId = { [weak self] fileId in
            self?.sources.attemptId(for: fileId) ?? ""
        }
        progress.onRecorded = { [weak self] track, positionSeconds, watched in
            self?.listeners.forEach { $0.playbackRecorded(track, positionSeconds: positionSeconds, watched: watched) }
        }
        audioSession.onPause = { [weak self] in
            self?.pause()
        }
        audioSession.onResume = { [weak self] in
            self?.play()
        }
        observePlayer()
        NotificationCenter.default.addObserver(
            self, selector: #selector(onWillTerminate),
            name: UIApplication.willTerminateNotification, object: nil)
        progress.flushQueued()
    }

    func addListener(_ listener: PlaybackListener) {
        onMain { self.listeners.add(listener) }
    }

    func removeListener(_ listener: PlaybackListener) {
        onMain { self.listeners.remove(listener) }
    }

    // MARK: transport

    // paused means a saved queue coming back, loaded and seeked but silent until play and never reordered around the current entry
    func setQueue(tracks: [Track], startIndex: Int, startTimeSeconds: Double, paused: Bool = false) {
        onMain {
            self.remember()
            self.retry.reset()
            if tracks.isEmpty {
                self.stop()
                return
            }
            if paused {
                self.playIntent = false
                self.player.pause()
            }
            self.queue.replace(tracks: tracks, startIndex: startIndex)
            self.emitQueue()
            // Reordering around the entry that is already playing must not interrupt it
            if !paused && self.canReuseSource {
                self.rebindCurrentItem()
                return
            }
            self.expired = false
            self.load(position: self.queue.index, startTime: startTimeSeconds)
        }
    }

    func play() {
        onMain {
            if self.player.currentItem == nil && self.queue.isEmpty { return }
            self.playIntent = true
            // The opening source reads the latest play intent when it attaches
            if self.opening {
                self.emitState(nil)
                return
            }
            if !self.canReuseSource {
                self.retry.reset()
                self.expired = false
                self.load(position: self.queue.index, startTime: self.lastPositionSeconds)
                return
            }
            self.activateSession()
            self.player.playImmediately(atRate: self.rate)
            self.emitState(nil)
        }
    }

    func pause() {
        onMain {
            self.playIntent = false
            self.player.pause()
            self.emitState(nil)
        }
    }

    // completion runs once the stopped report is sent, so the module call resolves while the session still lives
    func stop(completion: (() -> Void)? = nil) {
        onMain {
            self.playIntent = false
            self.remember()
            self.progress.stopPausedKeepAlive()
            self.reportStopped(
                track: self.openingTrack ?? self.lastTrack,
                position: self.opening ? self.openingPosition : self.lastPositionSeconds,
                allSources: true, completion: completion)
            self.cancelSleepTimer()
            self.loadToken += 1
            self.opening = false
            self.openingTrack = nil
            self.player.pause()
            self.clearItems()
            self.queue.clear()
            self.lastTrack = nil
            self.lastPositionSeconds = 0
            self.nowPlaying.clear()
            self.audioSession.deactivate()
            self.emitQueue()
            self.emitState(nil)
        }
    }

    func seek(toSeconds seconds: Double) {
        onMain {
            if !self.canReuseSource {
                self.lastPositionSeconds = max(0, seconds)
                if self.opening { self.openingPosition = self.lastPositionSeconds }
                self.emitState(nil)
                return
            }
            guard self.player.currentItem != nil else { return }
            self.seekPlayer(toSeconds: seconds)
            self.lastPositionSeconds = max(0, seconds)
            self.scheduleSeekSettle()
            self.emitState(nil)
        }
    }

    // Read on the main thread like every other engine state, in play order with the position of the running track
    func upNext() -> (tracks: [Track], current: Int) {
        return (queue.tracks, queue.index)
    }

    var currentTrack: Track? {
        return queue.current
    }

    func skipTo(index: Int, restart: Bool) {
        onMain {
            guard index >= 0 && index < self.queue.tracks.count else { return }
            if index == self.queue.index && !restart {
                self.play()
                return
            }
            self.playIntent = true
            self.switchTo(position: index)
        }
    }

    func setRepeatMode(_ mode: QueueRepeatMode) {
        onMain {
            self.queue.repeatMode = mode
            self.updateItemEndAction()
            self.nowPlaying.setRepeat(mode)
            self.reconcilePrefetch()
            self.emitState(nil)
        }
    }

    // Display state only, since the queue arrives already shuffled and reordering it again would contradict the list on screen
    func setShuffleMode(_ mode: String) {
        onMain {
            self.displayShuffleMode = mode
            self.queue.setShuffled(EngineState.queueShuffle(afterWebMode: mode))
            self.nowPlaying.setShuffle(mode != "off")
            self.reconcilePrefetch()
            self.emitState(nil)
        }
    }

    // Head unit shuffle reorders the loaded queue, which is all shuffle can mean with the app closed
    func setShuffleEnabled(_ enabled: Bool) {
        onMain {
            self.queue.setShuffled(enabled)
            self.nowPlaying.setShuffle(enabled)
            self.reconcilePrefetch()
            self.emitState(nil)
        }
    }

    func setPlaybackRate(_ value: Double) {
        onMain {
            self.rate = value <= 0 ? 1 : Float(value)
            if self.playIntent {
                self.player.rate = self.rate
            }
        }
    }

    func setVolume(_ value: Double, muted: Bool) {
        onMain {
            self.volume = value
            self.muted = muted
            self.pushVolume()
        }
    }

    func setGain(_ factor: Double) {
        onMain {
            self.webGain = factor
            self.pushVolume()
        }
    }

    func setQuality(_ quality: String) {
        store.putQuality(quality)
    }

    func setFavorite(_ value: Bool?) {
        onMain {
            self.favorite = value
            self.nowPlaying.setFavorite(value)
        }
    }

    func setSleepTimer(kind: String, endsAt: Double) {
        onMain {
            self.cancelSleepTimer()
            if kind == "minutes" {
                let delay = max(0, endsAt / 1000 - Date().timeIntervalSince1970)
                self.sleepTimer = Timer.scheduledTimer(withTimeInterval: delay, repeats: false) { [weak self] _ in
                    self?.onSleepFired()
                }
            } else if kind == "track" {
                self.sleepAtTrackEnd = true
                self.updateItemEndAction()
                self.dropPrefetched()
            }
        }
    }

    // Taps in the car only carry a media id. One request returns the queue and start position, offline the downloads do
    func playMediaId(_ mediaId: String) {
        Task { [weak self] in
            guard let self = self else { return }
            let resolved: ResolvedQueue?
            do {
                let answer = try await ServerReachability.shared.attempt { try await self.resolver.byMediaId(mediaId) }
                resolved = answer ?? OfflineLibrary.current(store: self.store)?.resolve(mediaId)
            } catch {
                resolved = nil
            }
            self.adopt(resolved)
        }
    }

    // MARK: state the bridge reports

    func stateSnapshot(_ failure: [String: Any]? = nil) -> [String: Any] {
        var state = currentEngineState().json
        if let failure = failure {
            state["error"] = failure
        }
        return state
    }

    func queueSnapshot() -> [String: Any] {
        return ["tracks": queue.tracks.map { $0.json }, "index": max(queue.index, 0)]
    }

    // MARK: loading

    private func adopt(_ resolved: ResolvedQueue?) {
        onMain {
            guard let resolved = resolved, !resolved.tracks.isEmpty else {
                self.emitState(["kind": "stream"])
                return
            }
            // The queue is the car's, so any gain the app pushed for the previous one stops applying until the app speaks again
            self.webGain = nil
            self.playIntent = true
            self.setQueue(
                tracks: resolved.tracks, startIndex: resolved.startIndex,
                startTimeSeconds: resolved.startTimeSeconds)
        }
    }

    private func load(position: Int, startTime: Double) {
        guard let track = queue.track(at: position) else { return }
        loadToken += 1
        let token = loadToken
        if let previous = openingTrack, previous.mediaFileId != track.mediaFileId {
            reportStopped(track: previous, position: openingPosition)
        }
        reportOutgoingStopped(nextFileId: track.mediaFileId)
        if prefetched?.fileId != track.mediaFileId {
            dropPrefetched()
        }
        prefetched = nil
        queue.index = position
        opening = true
        openingTrack = track
        openingPosition = max(0, startTime)
        lastPositionSeconds = openingPosition
        player.pause()
        clearItems()
        emitQueue()
        emitState(nil)
        let source = sources.source(for: track.mediaFileId)
        Task { [weak self] in
            guard let self = self else { return }
            do {
                let url = try await source.value
                DispatchQueue.main.async {
                    self.attach(url: url, track: track, position: position, token: token)
                }
            } catch {
                DispatchQueue.main.async {
                    self.openFailed(error, token: token)
                }
            }
        }
    }

    private func attach(url: URL, track: Track, position: Int, token: Int) {
        guard token == loadToken else { return }
        let resumeAt = openingPosition
        opening = false
        openingTrack = nil
        player.pause()
        clearItems()
        let item = AVPlayerItem(url: url)
        positions[ObjectIdentifier(item)] = position
        sourceTracks[ObjectIdentifier(item)] = track
        observe(item: item)
        player.insert(item, after: nil)
        if resumeAt > 0 {
            seekPlayer(toSeconds: resumeAt)
        }
        lastTrack = track
        lastPositionSeconds = resumeAt
        progress.reset()
        refreshGain()
        refreshFavorite()
        refreshNowPlaying()
        // The intent is read now so a play or pause that arrived while opening wins, and a paused restore leaves the audio session to other apps
        if playIntent {
            activateSession()
            ramp.fadeIn(duration: VolumeRamp.fadeInSeconds)
            player.playImmediately(atRate: rate)
        }
        emitState(nil)
        prefetchSuccessor()
    }

    private func seekPlayer(toSeconds seconds: Double) {
        let target = max(0, seconds)
        pendingSeek = target
        player.seek(to: CMTime(seconds: target, preferredTimescale: 600)) { [weak self] _ in
            DispatchQueue.main.async {
                guard let self = self, self.pendingSeek == target else { return }
                self.pendingSeek = nil
                self.refreshNowPlaying()
                self.emitState(nil)
            }
        }
    }

    private func openFailed(_ error: Error, token: Int) {
        guard token == loadToken else { return }
        opening = false
        openingTrack = nil
        if let streamError = error as? StreamError {
            switch streamError {
            case .limitReached(let limit):
                giveUp(["kind": "limit", "limit": limit])
                return
            case .gone:
                skipMissing()
                return
            case .expired(let reason):
                if let track = queue.current { onSessionExpired(track.mediaFileId, reason) }
                return
            case .unavailable:
                break
            }
        }
        recover()
    }

    // Paused first, so no client keeps showing a play intent for a stream that is not coming
    private func giveUp(_ failure: [String: Any]) {
        playIntent = false
        player.pause()
        emitState(failure)
    }

    private func skipMissing() {
        if let track = queue.current { missing.insert(track.mediaFileId) }
        guard let next = queue.nextPlayable(after: queue.index, missing: missing) else {
            missing = []
            giveUp(["kind": "missing"])
            return
        }
        load(position: next, startTime: 0)
    }

    private func recover() {
        guard !expired else { return }
        let generation = loadToken
        let position = queue.index
        let resumeAt = lastPositionSeconds
        guard let delay = retry.nextDelay(fileId: queue.track(at: position)?.mediaFileId, position: resumeAt, now: Date()) else {
            giveUp(["kind": "stream"])
            return
        }
        if let track = queue.track(at: position) {
            sources.renew(track.mediaFileId)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            guard let self = self, !self.expired, self.loadToken == generation, self.queue.index == position else { return }
            self.load(position: position, startTime: resumeAt)
        }
    }

    // One entry ahead keeps the switch seamless without minting a whole queue of stream sessions up front
    private func prefetchSuccessor() {
        guard queue.repeatMode != .one, !sleepAtTrackEnd, prefetched == nil else { return }
        guard
            let next = queue.successor(of: queue.index), next != queue.index,
            let track = queue.track(at: next)
        else { return }
        let token = loadToken
        let source = sources.source(for: track.mediaFileId)
        Task { [weak self] in
            guard
                let self = self,
                let url = try? await source.value
            else { return }
            DispatchQueue.main.async {
                guard token == self.loadToken, self.prefetched == nil, let current = self.player.currentItem else {
                    // The queue moved on while the session was minted, so it goes back unless the file is in play after all
                    if track.mediaFileId != self.queue.current?.mediaFileId
                        && track.mediaFileId != self.prefetched?.fileId {
                        self.sources.invalidate(track.mediaFileId)
                    }
                    return
                }
                let item = AVPlayerItem(url: url)
                self.positions[ObjectIdentifier(item)] = next
                self.sourceTracks[ObjectIdentifier(item)] = track
                self.observe(item: item)
                self.player.insert(item, after: current)
                self.prefetched = Prefetch(position: next, fileId: track.mediaFileId)
            }
        }
    }

    private func dropPrefetched() {
        guard let prefetched = prefetched else { return }
        self.prefetched = nil
        // The entry never played, so its stream session goes back
        if prefetched.fileId != queue.current?.mediaFileId {
            sources.invalidate(prefetched.fileId)
        }
        for item in player.items() where positions[ObjectIdentifier(item)] == prefetched.position && item !== player.currentItem {
            forget(item: item)
            player.remove(item)
        }
    }

    // Keeps a prefetched successor the new order still lands on, since dropping it would release and re-mint the same session
    private func reconcilePrefetch() {
        if let prefetched = prefetched, prefetched.position != queue.successor(of: queue.index) {
            dropPrefetched()
        }
        prefetchSuccessor()
    }

    // The item in flight keeps its source and only its position is corrected
    private func rebindCurrentItem() {
        guard let item = player.currentItem else { return }
        let key = ObjectIdentifier(item)
        let next = queue.successor(of: queue.index)
        if let prefetched = prefetched, let next = next, queue.track(at: next)?.mediaFileId == prefetched.fileId {
            for queued in player.items() where queued !== item {
                positions[ObjectIdentifier(queued)] = next
            }
            self.prefetched = Prefetch(position: next, fileId: prefetched.fileId)
        } else {
            dropPrefetched()
        }
        positions[key] = queue.index
        refreshGain()
        refreshNowPlaying()
        prefetchSuccessor()
    }

    // Ducks first when something is audible so the cut does not click
    private func switchTo(position: Int) {
        guard isPlaying else {
            load(position: position, startTime: 0)
            return
        }
        ramp.duck(duration: VolumeRamp.duckSeconds) { [weak self] in
            self?.load(position: position, startTime: 0)
        }
    }

    private func clearItems() {
        for item in Array(observedItems.values) {
            forget(item: item)
        }
        player.removeAllItems()
        prefetched = nil
        pendingSeek = nil
    }

    // Finished entries are gone from the queue player's list, so their observations are dropped rather than left to accumulate
    private func pruneItems() {
        let live = Set(player.items().map { ObjectIdentifier($0) })
        for (key, item) in Array(observedItems) where !live.contains(key) {
            forget(item: item)
        }
    }

    private func forget(item: AVPlayerItem) {
        let key = ObjectIdentifier(item)
        itemObservations.removeValue(forKey: key)
        positions.removeValue(forKey: key)
        sourceTracks.removeValue(forKey: key)
        observedItems.removeValue(forKey: key)
        NotificationCenter.default.removeObserver(self, name: .AVPlayerItemDidPlayToEndTime, object: item)
        NotificationCenter.default.removeObserver(self, name: .AVPlayerItemFailedToPlayToEndTime, object: item)
    }

    // MARK: observation

    private func observePlayer() {
        playerObservations.append(player.observe(\.currentItem, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async {
                self?.onCurrentItemChanged()
            }
        })
        playerObservations.append(player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async {
                self?.onPlayingChanged()
            }
        })
        timeObserver = player.addPeriodicTimeObserver(
            forInterval: CMTime(seconds: 1, preferredTimescale: 1), queue: .main
        ) { [weak self] _ in
            self?.tick()
        }
    }

    private func observe(item: AVPlayerItem) {
        observedItems[ObjectIdentifier(item)] = item
        itemObservations[ObjectIdentifier(item)] = item.observe(\.status, options: [.new]) { [weak self] observed, _ in
            if observed.status == .readyToPlay {
                DispatchQueue.main.async { self?.onPlayingChanged() }
            }
            guard observed.status == .failed else { return }
            DispatchQueue.main.async {
                self?.itemFailed(observed)
            }
        }
        NotificationCenter.default.addObserver(
            self, selector: #selector(itemDidPlayToEnd(_:)),
            name: .AVPlayerItemDidPlayToEndTime, object: item)
        NotificationCenter.default.addObserver(
            self, selector: #selector(itemStalled(_:)),
            name: .AVPlayerItemFailedToPlayToEndTime, object: item)
    }

    private func tick() {
        guard isPlaying, !opening, !expired, let item = player.currentItem,
              sourceTracks[ObjectIdentifier(item)]?.mediaFileId == queue.current?.mediaFileId else { return }
        missing = []
        remember()
        retry.played(fileId: queue.current?.mediaFileId, position: lastPositionSeconds)
        progress.save(track: lastTrack, positionSeconds: lastPositionSeconds, paused: false, stopped: false, force: false)
        refreshNowPlaying()
        emitState(nil)
    }

    private func onPlayingChanged() {
        let item = player.currentItem
        let track = item.flatMap { sourceTracks[ObjectIdentifier($0)] }
        guard let track = track, let paused = EngineState.progressPaused(
            sourceFileId: track.mediaFileId, currentFileId: queue.current?.mediaFileId, opening: opening, expired: expired,
            ready: item?.status == .readyToPlay, playing: isPlaying, playIntent: playIntent) else {
            progress.stopPausedKeepAlive()
            refreshNowPlaying()
            emitState(nil)
            return
        }
        remember()
        if !paused {
            progress.stopPausedKeepAlive()
            progress.reset()
            progress.save(track: track, positionSeconds: lastPositionSeconds, paused: false, stopped: false, force: true)
        } else {
            progress.save(track: track, positionSeconds: lastPositionSeconds, paused: true, stopped: false, force: true)
            progress.startPausedKeepAlive(mediaFileId: track.mediaFileId) { [weak self] in
                guard let self = self, !self.opening, !self.playIntent,
                      self.lastTrack?.mediaFileId == track.mediaFileId else { return }
                self.progress.save(
                    track: track, positionSeconds: self.currentPosition,
                    paused: true, stopped: false, force: true)
            }
        }
        refreshNowPlaying()
        emitState(nil)
    }

    private func onCurrentItemChanged() {
        guard
            !opening,
            let item = player.currentItem,
            let position = positions[ObjectIdentifier(item)],
            position != queue.index
        else { return }
        pruneItems()
        reportOutgoingStopped(nextFileId: queue.track(at: position)?.mediaFileId ?? "")
        queue.index = position
        prefetched = nil
        lastTrack = queue.current
        lastPositionSeconds = 0
        progress.reset()
        ramp.fadeIn(duration: VolumeRamp.fadeInSeconds)
        refreshGain()
        refreshFavorite()
        refreshNowPlaying()
        emitQueue()
        emitState(nil)
        prefetchSuccessor()
    }

    @objc private func itemDidPlayToEnd(_ notification: Notification) {
        guard
            let item = notification.object as? AVPlayerItem,
            positions[ObjectIdentifier(item)] == queue.index
        else { return }
        remember()
        if sleepAtTrackEnd {
            // The track a sleep timer ends reports like a natural end, the rule shared across the three players
            let report = ProgressReporter.sleepEndReport()
            progress.stopPausedKeepAlive()
            reportStopped(track: queue.current, position: lastPositionSeconds, watched: report.watched)
            lastTrack = nil
            expired = true
            lastPositionSeconds = 0
            clearItems()
            onSleepFired()
            return
        }
        if queue.repeatMode == .one {
            seekPlayer(toSeconds: 0)
            lastPositionSeconds = 0
            player.playImmediately(atRate: rate)
            return
        }
        // With a successor already loaded the queue player moves on by itself and the current-item change carries the transition
        guard prefetched == nil else { return }
        if let next = queue.successor(of: queue.index) {
            load(position: next, startTime: 0)
            return
        }
        finishQueue()
    }

    @objc private func itemStalled(_ notification: Notification) {
        guard
            let item = notification.object as? AVPlayerItem,
            positions[ObjectIdentifier(item)] == queue.index
        else { return }
        recover()
    }

    private func itemFailed(_ item: AVPlayerItem) {
        guard positions[ObjectIdentifier(item)] == queue.index else { return }
        recover()
    }

    private func finishQueue() {
        playIntent = false
        progress.stopPausedKeepAlive()
        reportStopped(track: lastTrack, position: lastPositionSeconds)
        lastTrack = nil
        expired = true
        lastPositionSeconds = 0
        clearItems()
        audioSession.deactivate()
        refreshNowPlaying()
        emitState(nil)
        listeners.forEach { $0.playbackEnded() }
    }

    @objc private func onWillTerminate() {
        remember()
        progress.stopPausedKeepAlive()
        progress.save(track: lastTrack, positionSeconds: lastPositionSeconds, paused: true, stopped: true, force: true)
        sources.retireAll()()
        audioSession.deactivate()
    }

    // The server retired the paused session, so the next play mints a fresh one at the same position
    private func onSessionExpired(_ mediaFileId: String, _ reason: String) {
        guard queue.current?.mediaFileId == mediaFileId else { return }
        loadToken += 1
        opening = false
        openingTrack = nil
        progress.stopPausedKeepAlive()
        progress.retire(mediaFileId)
        sources.invalidate(mediaFileId)
        playIntent = false
        expired = true
        player.pause()
        clearItems()
        emitState(reason.isEmpty ? ["kind": "expired"] : ["kind": "expired", "reason": reason])
    }

    // MARK: favorites

    // Held natively too, or with the app closed the car's heart would start out lying about the playing track
    private func refreshFavorite() {
        guard let track = queue.current, !track.isAudiobook else {
            setFavorite(nil)
            return
        }
        if let ids = favoriteIds {
            setFavorite(ids.contains(track.mediaFileId))
            return
        }
        guard api.isReady else { return }
        Task { [weak self] in
            guard
                let self = self,
                let raw = try? await self.api.jsonArray("/api/music/favorites/ids")
            else { return }
            let ids = Set(raw.compactMap { $0 as? String })
            DispatchQueue.main.async {
                self.favoriteIds = ids
                self.refreshFavorite()
            }
        }
    }

    private func toggleFavorite() {
        guard let track = queue.current, !track.isAudiobook, api.isReady else { return }
        let fileId = track.mediaFileId
        let next = favorite != true
        setFavorite(next)
        Task { [weak self] in
            guard let self = self else { return }
            do {
                try await self.api.send("/api/music/favorites/" + fileId, method: next ? "PUT" : "DELETE")
            } catch {
                DispatchQueue.main.async {
                    self.setFavorite(!next)
                }
                return
            }
            DispatchQueue.main.async {
                if next {
                    self.favoriteIds?.insert(fileId)
                } else {
                    self.favoriteIds?.remove(fileId)
                }
                self.listeners.forEach { $0.playbackFavoriteChanged(fileId, favorite: next) }
            }
        }
    }

    // MARK: helpers

    private var isPlaying: Bool {
        return player.timeControlStatus == .playing
    }

    private var canReuseSource: Bool {
        let sourceFileId = player.currentItem.flatMap { sourceTracks[ObjectIdentifier($0)]?.mediaFileId }
        return EngineState.canReuseSource(
            sourceFileId: sourceFileId, currentFileId: queue.current?.mediaFileId,
            opening: opening, expired: expired, failed: player.currentItem?.status == .failed)
    }

    private var currentPosition: Double {
        if opening { return openingPosition }
        if !canReuseSource { return lastPositionSeconds }
        return PlaybackQueue.reportedPosition(player: player.currentTime().seconds, pendingSeek: pendingSeek)
    }

    private var currentDuration: Double {
        if !canReuseSource { return queue.current?.durationSeconds ?? 0 }
        guard let seconds = player.currentItem?.duration.seconds, seconds.isFinite, seconds > 0 else {
            return queue.current?.durationSeconds ?? 0
        }
        return seconds
    }

    // The system pauses the player before the interruption arrives, so the intent is what says a resume is owed
    private func activateSession() {
        guard let track = queue.current else { return }
        audioSession.activate(for: track.mediaType) { [weak self] in
            return self?.playIntent ?? false
        }
        nowPlaying.bind()
    }

    private func remember() {
        guard !opening, !expired, let item = player.currentItem,
              let track = sourceTracks[ObjectIdentifier(item)], track.mediaFileId == queue.current?.mediaFileId else { return }
        lastTrack = track
        lastPositionSeconds = currentPosition
    }

    private func reportOutgoingStopped(nextFileId: String) {
        progress.stopPausedKeepAlive()
        // Reset first, so the retire mark the stopped report leaves survives it and no straggler report can revive the row
        progress.reset()
        guard let outgoing = lastTrack, outgoing.mediaFileId != nextFileId else { return }
        reportStopped(track: outgoing, position: lastPositionSeconds)
        lastTrack = nil
    }

    private func reportStopped(track: Track?, position: Double, watched: Bool = false, allSources: Bool = false, completion: (() -> Void)? = nil) {
        let attempt = track.map { sources.attemptWhenReady(for: $0.mediaFileId) }
        let release: () -> Void = allSources ? sources.retireAll() : track.map { sources.retire($0.mediaFileId) } ?? {}
        if let track = track { progress.retire(track.mediaFileId) }
        let progress = self.progress
        let credentials = api.credentials
        let stopped = Task {
            do {
                let value = try await attempt?.value ?? ""
                let report = await MainActor.run { () -> Task<Void, Never>? in
                    guard let credentials = credentials else { return nil }
                    return progress.save(
                        track: track, positionSeconds: position, watched: watched,
                        paused: true, stopped: true, force: true, attemptId: value, session: credentials)
                }
                await report?.value
            } catch {}
            await MainActor.run {
                release()
                completion?()
            }
        }
        sources.waitForStop(stopped)
    }

    private func scheduleSeekSettle() {
        seekSettle?.invalidate()
        seekSettle = Timer.scheduledTimer(withTimeInterval: PlaybackEngine.seekSettleSeconds, repeats: false) { [weak self] _ in
            guard let self = self else { return }
            guard !self.opening, let item = self.player.currentItem,
                  let track = self.sourceTracks[ObjectIdentifier(item)], track.mediaFileId == self.queue.current?.mediaFileId else { return }
            self.remember()
            self.progress.save(
                track: track, positionSeconds: self.currentPosition,
                paused: !self.playIntent, stopped: false, force: true)
        }
    }

    private func refreshGain() {
        nativeGain = store.volumeLeveling
            ? ReplayGain.factor(db: ReplayGain.gainDb(queue: queue.tracks, current: queue.current))
            : 1
        pushVolume()
    }

    private func pushVolume() {
        ramp.setTarget(ReplayGain.playerVolume(volume: volume, muted: muted, webGain: webGain, nativeFactor: nativeGain))
    }

    private func cancelSleepTimer() {
        sleepTimer?.invalidate()
        sleepTimer = nil
        sleepAtTrackEnd = false
        updateItemEndAction()
    }

    private func updateItemEndAction() {
        player.actionAtItemEnd = PlaybackQueue.holdsCurrentAtEnd(
            repeatMode: queue.repeatMode, sleepAtTrackEnd: sleepAtTrackEnd) ? .pause : .advance
    }

    private func onSleepFired() {
        cancelSleepTimer()
        playIntent = false
        player.pause()
        emitState(nil)
        listeners.forEach { $0.playbackSleepElapsed() }
    }

    private func refreshNowPlaying() {
        nowPlaying.update(
            track: queue.current, positionSeconds: currentPosition, durationSeconds: currentDuration,
            isPlaying: isPlaying, rate: Double(rate))
    }

    private func currentEngineState() -> EngineState {
        return EngineState.derive(
            playIntent: playIntent,
            opening: opening,
            waitingToPlay: player.timeControlStatus == .waitingToPlayAtSpecifiedRate,
            index: queue.index,
            positionSeconds: currentPosition,
            durationSeconds: currentDuration,
            repeatMode: queue.repeatMode,
            displayShuffleMode: displayShuffleMode,
            queueShuffled: queue.shuffled)
    }

    private func emitState(_ failure: [String: Any]?) {
        let next = currentEngineState()
        guard EngineState.shouldEmit(previous: lastEmitted, next: next, failed: failure != nil) else { return }
        lastEmitted = next
        var payload = next.json
        if let failure = failure {
            payload["error"] = failure
        }
        listeners.forEach { $0.playbackStateChanged(payload) }
    }

    private func emitQueue() {
        let snapshot = queueSnapshot()
        listeners.forEach { $0.playbackQueueChanged(snapshot) }
    }

    private func onMain(_ work: @escaping () -> Void) {
        if Thread.isMainThread {
            work()
        } else {
            DispatchQueue.main.async(execute: work)
        }
    }
}

extension PlaybackEngine {

    func remotePlay() {
        play()
    }

    func remotePause() {
        pause()
    }

    func remoteTogglePlayPause() {
        onMain {
            if self.playIntent {
                self.pause()
            } else {
                self.play()
            }
        }
    }

    func remoteStop() {
        stop()
    }

    func remoteNext() {
        onMain {
            guard let target = self.queue.skipForwardTarget(from: self.queue.index) else { return }
            self.switchTo(position: target)
        }
    }

    func remotePrevious() {
        onMain {
            switch self.queue.skipBackTarget(from: self.queue.index, positionSeconds: self.currentPosition) {
            case .some(.restart):
                self.seek(toSeconds: 0)
            case .some(.move(let target)):
                self.switchTo(position: target)
            case .none:
                break
            }
        }
    }

    func remoteSeek(toSeconds seconds: Double) {
        seek(toSeconds: seconds)
    }

    func remoteSetShuffle(_ enabled: Bool) {
        setShuffleEnabled(enabled)
    }

    func remoteSetRepeat(_ mode: QueueRepeatMode) {
        setRepeatMode(mode)
    }

    func remoteToggleFavorite() {
        onMain {
            self.toggleFavorite()
        }
    }
}

// Called at launch, so a car that connects before any window finds the remote commands bound and queued progress goes out
public enum MediaPlayerLaunch {

    public static func start() {
        _ = PlaybackEngine.shared
    }
}
