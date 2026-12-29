// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Reports progress at the same interval as lib/playbackProgress.ts. Main queue only

import Foundation

final class ProgressReporter {

    static let musicIntervalSeconds: TimeInterval = 8
    static let audiobookIntervalSeconds: TimeInterval = 2
    static let pausedKeepAliveSeconds: TimeInterval = 10

    static func shouldSend(mediaType: String, lastSaveAt: TimeInterval, now: TimeInterval, force: Bool) -> Bool {
        if force {
            return true
        }
        let interval = mediaType == "audiobook" ? audiobookIntervalSeconds : musicIntervalSeconds
        return now - lastSaveAt >= interval
    }

    // Plain reports after a stop would revive the row the server just retired, while a second stopped report is harmless
    static func shouldReport(fileId: String, retiredFileId: String?, stopped: Bool) -> Bool {
        return stopped || fileId != retiredFileId
    }

    // The track a sleep timer ends is finished on purpose, so it reports the same row a natural end writes
    static func sleepEndReport() -> (watched: Bool, paused: Bool, stopped: Bool) {
        return (watched: true, paused: true, stopped: true)
    }

    static func body(
        fileId: String, positionSeconds: Double, watched: Bool, paused: Bool, stopped: Bool, attemptId: String
    ) -> [String: Any] {
        var report: [String: Any] = [
            "media_file_id": fileId,
            "current_time_seconds": positionSeconds,
            "watched": watched,
            "paused": paused,
            "stopped": stopped,
        ]
        // Downloaded files play without a session, and a report naming no attempt still applies
        if !attemptId.isEmpty {
            report["attempt_id"] = attemptId
        }
        return report
    }

    var onExpired: ((String, String) -> Void)?
    // The playback the file is streaming under, asked for at the moment the report is made
    var attemptId: ((String) -> String)?
    // Runs on the main queue for each report the server took, and an expired answer took none
    var onRecorded: ((Track, Double, Bool) -> Void)?

    private let api: ApiClient
    private let queue: ProgressQueue
    private let memory: PositionMemory
    private var lastSaveAt: TimeInterval = 0
    private var retiredFileId: String?
    private var generation = 0
    private var keepAlive: Timer?

    init(api: ApiClient, queue: ProgressQueue = ProgressQueue(), memory: PositionMemory) {
        self.api = api
        self.queue = queue
        self.memory = memory
    }

    func reset() {
        generation += 1
        lastSaveAt = 0
        retiredFileId = nil
    }

    func retire(_ mediaFileId: String) {
        retiredFileId = mediaFileId
    }

    // Also runs after every successful live report, so the backlog drains once connectivity is back
    func flushQueued() {
        guard let session = api.credentials, !queue.isEmpty(scope: session.scope) else { return }
        let queue = self.queue
        let api = self.api
        Task {
            await queue.flush(via: api)
        }
    }

    @discardableResult
    func save(
        track: Track?, positionSeconds: Double, watched: Bool = false,
        paused: Bool, stopped: Bool, force: Bool, attemptId: String? = nil,
        session: SessionStore.Credentials? = nil, completion: (() -> Void)? = nil
    ) -> Task<Void, Never>? {
        let done = {
            if let completion = completion {
                DispatchQueue.main.async(execute: completion)
            }
        }
        guard let track = track, !track.mediaFileId.isEmpty, positionSeconds > 0 || stopped else {
            done()
            return nil
        }
        let fileId = track.mediaFileId
        guard ProgressReporter.shouldReport(fileId: fileId, retiredFileId: retiredFileId, stopped: stopped) else {
            done()
            return nil
        }
        let now = Date().timeIntervalSince1970
        guard ProgressReporter.shouldSend(mediaType: track.mediaType, lastSaveAt: lastSaveAt, now: now, force: force) else {
            done()
            return nil
        }
        lastSaveAt = now
        if stopped {
            retiredFileId = fileId
        }
        let attempt = attemptId ?? self.attemptId?(fileId) ?? ""
        let reportGeneration = generation
        // The server derives watched from the file's duration on the way in, so the field only carries the sleep-at-track-end verdict
        let body = ProgressReporter.body(
            fileId: fileId, positionSeconds: positionSeconds, watched: watched, paused: paused, stopped: stopped,
            attemptId: attempt)
        guard
            let data = try? JSONSerialization.data(withJSONObject: body),
            let json = String(data: data, encoding: .utf8)
        else {
            done()
            return nil
        }

        guard let session = session ?? api.credentials else {
            done()
            return nil
        }
        if track.isAudiobook, !track.albumId.isEmpty, positionSeconds > 0 {
            memory.record(
                RememberedPosition(mediaFileId: fileId, positionSeconds: positionSeconds, watched: watched, at: (now * 1000).rounded()),
                albumId: track.albumId, scope: session.scope)
        }
        return Task { [weak self] in
            guard let self = self else {
                done()
                return
            }
            do {
                let response = try await self.api.json("/api/playback/state", method: "PUT", jsonBody: json, session: session)
                self.flushQueued()
                let expired = response["status"] as? String == "expired"
                let reason = response["reason"] as? String ?? ""
                DispatchQueue.main.async {
                    guard expired else {
                        self.onRecorded?(track, positionSeconds, watched)
                        return
                    }
                    guard !stopped, self.generation == reportGeneration, fileId != self.retiredFileId,
                          attempt == (self.attemptId?(fileId) ?? "") else { return }
                    self.onExpired?(fileId, reason)
                }
            } catch {
                self.queue.enqueue(QueuedProgress(
                    mediaFileId: fileId, currentTimeSeconds: positionSeconds,
                    watched: watched, paused: paused, attemptId: attempt,
                    clientTimestamp: ProgressQueue.timestamp(Date(timeIntervalSince1970: now))), scope: session.scope)
            }
            done()
        }
    }

    // Nothing ticks while paused, so this keeps the row from ageing out of the active-streams window
    func startPausedKeepAlive(mediaFileId: String, tick: @escaping () -> Void) {
        stopPausedKeepAlive()
        keepAlive = Timer.scheduledTimer(withTimeInterval: ProgressReporter.pausedKeepAliveSeconds, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            if mediaFileId == self.retiredFileId {
                self.stopPausedKeepAlive()
                return
            }
            tick()
        }
    }

    func stopPausedKeepAlive() {
        keepAlive?.invalidate()
        keepAlive = nil
    }
}
