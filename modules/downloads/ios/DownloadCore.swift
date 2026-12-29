// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Background download engine that queues transfers, polls server renders and drives the background URLSession to completion

import Foundation
import MatineeMediaPlayer
import Network
import UIKit
import UserNotifications

protocol DownloadCoreListener: AnyObject {
    func onProgress(_ job: DownloadJob)
    func onTerminal(_ job: DownloadJob)
    func onParked(_ job: DownloadJob)
    func onResumed(_ job: DownloadJob)
}

final class DownloadCore: NSObject {

    static let shared = DownloadCore()
    static let sessionIdentifier = "ch.matinee.mobile.downloads"
    static let stringsDefaultsKey = "matinee.downloads.strings"
    static let unmeteredOnlyDefaultsKey = "matinee.downloads.unmeteredOnly"
    static let wakeTaskPrefix = "wake:"

    static var resumeDataDir: String {
        let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
        return library.appendingPathComponent("matinee-downloads").path
    }

    private static let pollIntervalSeconds: TimeInterval = 1
    private static let readyScanEveryPolls = 10
    private static let wakeDelaySeconds: TimeInterval = 60
    private static let renderWaitMaxSeconds: TimeInterval = 4 * 60 * 60
    private static let retryBackoffSeconds: [TimeInterval] = [5, 15, 30, 60]
    private static let emitThrottleSeconds: TimeInterval = 0.5
    private static let emitProgressDelta: Double = 0.01
    private static let prepareMaxCycles = 2
    private static let renderMissingSentinel = "__render_missing__"
    private static let errorBodyLimit = 64 * 1024

    var backgroundCompletionHandler: (() -> Void)?

    private let stateQueue = DispatchQueue(label: "ch.matinee.mobile.downloads.state")
    private var jobs: [DownloadJob] = []
    private var pendingIds: [String] = []
    private var activeJob: DownloadJob?
    private var activeTask: URLSessionDownloadTask?
    private var resumeDataPending = false
    private var running = false
    private var restored = false
    private var pollTask: Task<Void, Never>?
    private var pollGeneration = 0
    private var holdsBackgroundTime = false
    private var eventsFinishedWhileBusy = false
    private var wakeTask: URLSessionTask?
    private var backgroundTimeOnMain = UIBackgroundTaskIdentifier.invalid
    private let pathMonitor = NWPathMonitor()
    private var networkUp = true
    private var networkPath: (satisfied: Bool, unmetered: Bool)?
    private var unmeteredOnly = DownloadCore.storedUnmeteredOnly(UserDefaults.standard)
    private var runCompleted = 0
    private var runFailed = 0
    private let listeners = NSHashTable<AnyObject>.weakObjects()
    private let listenersLock = NSLock()
    private var attemptCount = 0
    private var bytesAtLastFailure: Int64 = 0
    private var lastEmitAt: TimeInterval = 0
    private var lastEmittedProgress: Double = -1
    private var preparedAhead = Set<String>()

    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.background(withIdentifier: DownloadCore.sessionIdentifier)
        config.isDiscretionary = false
        config.sessionSendsLaunchEvents = true
        config.waitsForConnectivity = true
        config.timeoutIntervalForRequest = 30
        let delegateQueue = OperationQueue()
        delegateQueue.maxConcurrentOperationCount = 1
        delegateQueue.underlyingQueue = stateQueue
        return URLSession(configuration: config, delegate: self, delegateQueue: delegateQueue)
    }()

    private override init() {
        super.init()
        try? FileManager.default.createDirectory(
            atPath: DownloadCore.resumeDataDir, withIntermediateDirectories: true)
        NotificationCenter.default.addObserver(self, selector: #selector(sessionChanged), name: SessionStore.changed, object: nil)
        restorePersistedJobs()
        session.getAllTasks { [weak self] tasks in
            guard let self = self else { return }
            self.stateQueue.async { self.reattach(tasks) }
        }
        NotificationCenter.default.addObserver(
            self, selector: #selector(appDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification, object: nil)
        pathMonitor.pathUpdateHandler = { [weak self] path in
            self?.networkChanged(satisfied: path.status == .satisfied, unmetered: !path.isExpensive && !path.isConstrained)
        }
        pathMonitor.start(queue: stateQueue)
    }

    func addListener(_ listener: DownloadCoreListener) {
        listenersLock.lock()
        listeners.add(listener)
        listenersLock.unlock()
    }

    @objc private func sessionChanged() {
        stateQueue.async {
            for job in self.jobs where !job.isTerminal && !SessionStore.shared.ownsAccount(job.owner) {
                self.cancel(id: job.id, keepPartial: true)
            }
        }
    }

    func refreshHeaders(owner: String, headers: [String: String]) {
        stateQueue.async {
            for job in self.jobs where !job.isTerminal && job.owner == owner {
                job.headers = headers
                job.storedHeadersRejected = false
            }
        }
    }

    func enqueue(_ newJobs: [DownloadJob]) {
        stateQueue.async {
            for job in newJobs {
                if let existing = self.jobs.first(where: { $0.id == job.id }) {
                    if !existing.isTerminal { continue }
                    self.jobs.removeAll { $0 === existing }
                }
                self.jobs.append(job)
                self.pendingIds.append(job.id)
                self.preparedAhead.remove(job.id)
            }
            self.reportWifiWait()
            self.persist()
            self.advanceIfIdle()
            self.prepareAhead()
        }
    }

    // Stored at once, since a background relaunch with no JS has to follow it too
    func setUnmeteredOnly(_ enabled: Bool) {
        DownloadCore.storeUnmeteredOnly(enabled, in: UserDefaults.standard)
        stateQueue.async {
            self.unmeteredOnly = enabled
            self.applyNetworkRule()
        }
    }

    func cancel(id: String, keepPartial: Bool) {
        stateQueue.async {
            guard let job = self.jobs.first(where: { $0.id == id }), !job.isTerminal else { return }
            if job.cancelRequested {
                job.keepPartialOnCancel = job.keepPartialOnCancel && keepPartial
                return
            }
            job.keepPartialOnCancel = keepPartial
            job.cancelRequested = true
            self.pendingIds.removeAll { $0 == id }

            if self.activeJob === job, let task = self.activeTask {
                if keepPartial {
                    self.resumeDataPending = true
                    task.cancel { resumeData in
                        self.stateQueue.async {
                            guard self.activeJob === job else { return }
                            if job.keepPartialOnCancel, let data = resumeData {
                                try? data.write(to: URL(fileURLWithPath: job.resumeDataPath), options: .atomic)
                            }
                            self.resumeDataPending = false
                            if self.activeTask === task { return }
                            self.finalizeCancel(job)
                            self.clearActiveAndAdvance(job)
                        }
                    }
                } else {
                    task.cancel()
                }
                return
            }
            if self.activeJob === job {
                self.stopPolling()
                self.finalizeCancel(job)
                self.clearActiveAndAdvance(job)
                return
            }
            self.finalizeCancel(job)
            self.persist()
        }
    }

    func acknowledge(ids: [String]) {
        stateQueue.async {
            for job in self.jobs where ids.contains(job.id) && job.isTerminal {
                if !job.retryable { self.removeResumeData(job) }
            }
            self.jobs.removeAll { job in ids.contains(job.id) && job.isTerminal }
            self.persist()
        }
    }

    func snapshot(_ completion: @escaping (Bool, [[String: Any]]) -> Void) {
        stateQueue.async {
            completion(self.running, self.jobs.map { $0.toDictionary() })
        }
    }

    // Headers never reach jobs.json, so a job restored after a relaunch, or one whose web token was refused, runs on the device token
    static func requestHeaders(
        stored: [String: String], storedRejected: Bool, owner: String, credentials: SessionStore.Credentials?
    ) -> [String: String] {
        if !storedRejected, !(stored["Authorization"] ?? "").isEmpty {
            return stored
        }
        guard let credentials = credentials, credentials.owns(owner) else { return stored }
        return MediaHttp.headers(token: credentials.token, deviceId: credentials.deviceId, accept: nil)
    }

    private func requestHeaders(_ job: DownloadJob) -> [String: String] {
        return DownloadCore.requestHeaders(
            stored: job.headers, storedRejected: job.storedHeadersRejected, owner: job.owner,
            credentials: SessionStore.shared.credentials)
    }

    static let prepareAheadLimit = 1

    // The server prunes finished renders oldest first, so starting the whole queue would evict files before the phone fetches them
    static func prepareAheadTargets(_ pending: [DownloadJob]) -> [DownloadJob] {
        let renders = pending.filter { $0.needsPolling && !$0.prepareUrl.isEmpty && !$0.isTerminal && !$0.cancelRequested }
        return Array(renders.prefix(prepareAheadLimit))
    }

    // The next render starts while the current file transfers, so it is usually ready by the time a locked phone reaches it
    private func prepareAhead() {
        guard networkPath != nil, !waitsForWifi else { return }
        let pending = pendingIds.compactMap { id in jobs.first { $0.id == id } }
        for job in DownloadCore.prepareAheadTargets(pending) where !preparedAhead.contains(job.id) {
            preparedAhead.insert(job.id)
            MediaHttp.postQuiet(job.prepareUrl, body: job.prepareBody, headers: requestHeaders(job))
        }
    }

    // The first path report decides whether a render may be polled, so nothing starts before it
    private func advanceIfIdle() {
        guard restored, networkPath != nil, activeJob == nil else { return }
        while let id = pendingIds.first {
            pendingIds.removeFirst()
            guard let job = jobs.first(where: { $0.id == id }), !job.isTerminal else { continue }
            if !SessionStore.shared.ownsAccount(job.owner) {
                job.keepPartialOnCancel = true
                job.cancelRequested = true
            }
            if job.cancelRequested {
                finalizeCancel(job)
                continue
            }
            if !running {
                runCompleted = 0
                runFailed = 0
            }
            running = true
            activeJob = job
            preparedAhead.remove(job.id)
            attemptCount = 0
            bytesAtLastFailure = job.bytesDownloaded
            if job.needsPolling {
                startPolling(job)
            } else {
                beginTransfer(job)
            }
            prepareAhead()
            return
        }
        let wasRunning = running
        running = false
        persist()
        if wasRunning {
            maybePostDoneNotification()
        }
        updateBackgroundTime()
        flushBackgroundCompletionHandler()
    }

    private func clearActiveAndAdvance(_ job: DownloadJob) {
        if activeJob === job {
            activeJob = nil
            activeTask = nil
            stopPolling()
        }
        persist()
        advanceIfIdle()
    }

    // Polling runs in this process without the request flags, so on a metered network a wake request that waits for Wi-Fi takes its place
    private func startPolling(_ job: DownloadJob) {
        job.state = DownloadJob.statePreparing
        job.phase = "preparing"
        persist()
        emitProgress(job)
        if waitsForWifi {
            waitOnWake(job)
            return
        }
        stopPolling()
        let generation = pollGeneration
        pollTask = Task { [weak self] in
            await self?.pollUntilReady(job, generation: generation)
        }
        updateBackgroundTime()
    }

    private func stopPolling() {
        pollGeneration += 1
        pollTask?.cancel()
        pollTask = nil
    }

    private func waitOnWake(_ job: DownloadJob) {
        stopPolling()
        scheduleWake(job)
        updateBackgroundTime()
    }

    // Mutable job fields are only touched on the state queue, the loop itself only waits and talks to the server
    private func pollUntilReady(_ job: DownloadJob, generation: Int) async {
        let started = Date()
        var authFailures = 0
        var polls = 0
        var unreachableSince: Date?
        while true {
            guard !Task.isCancelled, let headers = await pollHeaders(job, generation: generation) else { return }
            if Date().timeIntervalSince(started) > DownloadCore.renderWaitMaxSeconds {
                await onStateQueue {
                    self.failPolled(
                        job, generation: generation,
                        message: DownloadCore.localizedString("renderTimeout", fallback: "The server render timed out"),
                        retryable: true, reason: DownloadJob.reasonRenderFailed)
                }
                return
            }
            let status: [String: Any]
            do {
                let current = try await MediaHttp.requestJson(job.statusUrl, headers: headers)
                if (current["status"] as? String ?? "none") == "none" && !job.prepareUrl.isEmpty {
                    status = try await MediaHttp.requestJson(job.prepareUrl, headers: headers, body: job.prepareBody)
                } else {
                    status = current
                }
                authFailures = 0
                unreachableSince = nil
            } catch MediaHttp.RequestError.rejected(let code) {
                await onStateQueue {
                    self.failPolled(
                        job, generation: generation, message: DownloadCore.statusEndpointMessage(code),
                        retryable: false, reason: DownloadCore.reason(forStatus: code))
                }
                return
            } catch MediaHttp.RequestError.unauthorized(let code) {
                unreachableSince = nil
                authFailures += 1
                await onStateQueue { job.storedHeadersRejected = true }
                if DownloadCore.authRetryExhausted(authFailures) {
                    await onStateQueue {
                        self.failPolled(
                            job, generation: generation, message: DownloadCore.statusEndpointMessage(code),
                            retryable: true, reason: DownloadJob.reasonAuth)
                    }
                    return
                }
                await sleepPollInterval()
                continue
            } catch {
                guard DownloadCore.failureReason(error) == DownloadJob.reasonNetwork else {
                    unreachableSince = nil
                    await sleepPollInterval()
                    continue
                }
                let now = Date()
                let since = unreachableSince ?? now
                unreachableSince = since
                if DownloadCore.pollGivesUpOnServer(now.timeIntervalSince(since)) {
                    let message = error.localizedDescription
                    await onStateQueue {
                        self.failPolled(job, generation: generation, message: message, retryable: true, reason: DownloadJob.reasonNetwork)
                    }
                    return
                }
                await sleepPollInterval()
                continue
            }
            guard await onStateQueue({ self.applyStatus(status, to: job, generation: generation) }) else { return }
            polls += 1
            if polls % DownloadCore.readyScanEveryPolls == 1, await switchedToReadyJob(from: job, generation: generation) {
                return
            }
            await sleepPollInterval()
        }
    }

    static let readyScanLimit = 3

    // Files a still rendering one could hand the transfer to, in queue order and only from the same account
    static func readyCandidates(_ pending: [DownloadJob], owner: String) -> [DownloadJob] {
        let open = pending.filter { $0.owner == owner && !$0.isTerminal && !$0.cancelRequested }
        return Array(open.prefix(readyScanLimit))
    }

    // Later files whose render finished first transfer while the active one still renders, so a locked phone keeps the queue moving
    private func switchedToReadyJob(from job: DownloadJob, generation: Int) async -> Bool {
        let candidates = await onStateQueue { () -> [(DownloadJob, [String: String])] in
            guard self.pollGeneration == generation else { return [] }
            let pending = self.pendingIds.compactMap { id in self.jobs.first { $0.id == id } }
            return DownloadCore.readyCandidates(pending, owner: job.owner).map { ($0, self.requestHeaders($0)) }
        }
        for (candidate, headers) in candidates {
            var container = ""
            if candidate.needsPolling {
                guard !candidate.statusUrl.isEmpty,
                      let status = try? await MediaHttp.requestJson(candidate.statusUrl, headers: headers),
                      status["status"] as? String == "ready" else { continue }
                container = status["container"] as? String ?? ""
            }
            return await onStateQueue {
                self.switchToReadyJob(candidate, from: job, generation: generation, container: container)
            }
        }
        return false
    }

    private func switchToReadyJob(_ ready: DownloadJob, from job: DownloadJob, generation: Int, container: String) -> Bool {
        guard pollGeneration == generation, activeJob === job, activeTask == nil, !job.isTerminal, !job.cancelRequested,
              !ready.isTerminal, !ready.cancelRequested, let index = pendingIds.firstIndex(of: ready.id) else { return false }
        stopPolling()
        pendingIds.remove(at: index)
        pendingIds.insert(job.id, at: 0)
        job.state = DownloadJob.stateQueued
        job.phase = "preparing"
        emitProgress(job)
        if !container.isEmpty {
            ready.container = container
        }
        activeJob = ready
        preparedAhead.remove(ready.id)
        attemptCount = 0
        bytesAtLastFailure = ready.bytesDownloaded
        beginTransfer(ready)
        prepareAhead()
        return true
    }

    private func onStateQueue<T>(_ body: @escaping () -> T) async -> T {
        return await withCheckedContinuation { continuation in
            stateQueue.async { continuation.resume(returning: body()) }
        }
    }

    private func pollHeaders(_ job: DownloadJob, generation: Int) async -> [String: String]? {
        return await onStateQueue {
            guard self.pollGeneration == generation, !job.cancelRequested, !job.isTerminal, !self.waitsForWifi else { return nil }
            return self.requestHeaders(job)
        }
    }

    // False once polling for this job is over
    private func applyStatus(_ status: [String: Any], to job: DownloadJob, generation: Int) -> Bool {
        guard pollGeneration == generation, activeJob === job, !job.cancelRequested, !job.isTerminal else { return false }
        if let container = status["container"] as? String, !container.isEmpty {
            job.container = container
        }
        let state = status["status"] as? String ?? "none"
        if state == "ready" || DownloadCore.transfersOriginal(state: state, prepareUrl: job.prepareUrl) {
            beginTransfer(job)
            return false
        }
        switch state {
        case "none":
            return true
        case "failed":
            let reason = status["reason"] as? String ?? ""
            fail(
                job,
                message: reason.isEmpty
                    ? DownloadCore.localizedString("renderFailed", fallback: "The server could not prepare the download")
                    : reason,
                retryable: false, reason: DownloadJob.reasonRenderFailed)
            return false
        default:
            let percent = (status["progress"] as? NSNumber)?.doubleValue ?? 0
            job.progress = min(percent, 99) / 100.0
            emitProgress(job)
            return true
        }
    }

    static let authAttemptLimit = 2

    // Past this limit only a token from the app moves the job again
    static let unreachableMaxSeconds: TimeInterval = 120

    // Mirrors DownloadCore.pollGivesUpOnServer on Android, so a server out of reach parks the job instead of polling for the whole render budget
    static func pollGivesUpOnServer(_ unreachableSeconds: TimeInterval) -> Bool {
        return unreachableSeconds >= unreachableMaxSeconds
    }

    static func authRetryExhausted(_ consecutiveFailures: Int) -> Bool {
        return consecutiveFailures >= authAttemptLimit
    }

    // Without a prepare URL the server does not render, and the original file transfers as is
    static func transfersOriginal(state: String, prepareUrl: String) -> Bool {
        return state == "none" && prepareUrl.isEmpty
    }

    // Matinee answers 403 for a refused permission such as revoked access, which signing in again does not fix
    static func reason(forStatus code: Int) -> String {
        return MediaHttp.authFailure(code) ? DownloadJob.reasonAuth : DownloadJob.reasonServer
    }

    static let networkErrorCodes: Set<Int> = [
        NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorTimedOut,
        NSURLErrorCannotFindHost, NSURLErrorCannotConnectToHost, NSURLErrorDNSLookupFailed,
        NSURLErrorInternationalRoamingOff, NSURLErrorDataNotAllowed, NSURLErrorCallIsActive,
    ]

    static func failureReason(_ error: Error) -> String {
        if storageFull(error) {
            return DownloadJob.reasonStorageFull
        }
        let nsError = error as NSError
        if nsError.domain == NSURLErrorDomain && networkErrorCodes.contains(nsError.code) {
            return DownloadJob.reasonNetwork
        }
        return DownloadJob.reasonInterrupted
    }

    // The transfer reports a full disk as a file it cannot write, the final move as a Cocoa or POSIX out-of-space error
    static func storageFull(_ error: Error) -> Bool {
        let nsError = error as NSError
        let outOfSpace: [(String, Int)] = [
            (NSCocoaErrorDomain, NSFileWriteOutOfSpaceError),
            (NSPOSIXErrorDomain, Int(ENOSPC)),
            (NSURLErrorDomain, NSURLErrorCannotWriteToFile),
        ]
        if outOfSpace.contains(where: { $0.0 == nsError.domain && $0.1 == nsError.code }) {
            return true
        }
        guard let underlying = nsError.userInfo[NSUnderlyingErrorKey] as? Error else { return false }
        return storageFull(underlying)
    }

    // Bytes the finished file must hold, which a resumed transfer only states in Content-Range, or nil when unknown
    static func expectedFileSize(status: Int, contentLength: Int64, contentRange: String?, contentEncoding: String?) -> Int64? {
        if let encoding = contentEncoding?.trimmingCharacters(in: .whitespaces).lowercased(),
           !encoding.isEmpty, encoding != "identity" {
            return nil
        }
        if status == 206 {
            guard let range = contentRange, let slash = range.lastIndex(of: "/") else { return nil }
            return Int64(range[range.index(after: slash)...].trimmingCharacters(in: .whitespaces))
        }
        return status == 200 && contentLength > 0 ? contentLength : nil
    }

    private func sleepPollInterval() async {
        try? await Task.sleep(nanoseconds: UInt64(DownloadCore.pollIntervalSeconds * 1_000_000_000))
    }

    private func failPolled(_ job: DownloadJob, generation: Int, message: String, retryable: Bool, reason: String) {
        guard pollGeneration == generation, activeJob === job else { return }
        fail(job, message: message, retryable: retryable, reason: reason)
    }

    private func fail(_ job: DownloadJob, message: String, retryable: Bool, reason: String) {
        guard !job.isTerminal else { return }
        job.state = DownloadJob.stateFailed
        job.error = message
        job.retryable = retryable
        job.reason = reason
        emitTerminal(job)
        if activeJob === job {
            clearActiveAndAdvance(job)
        } else {
            persist()
        }
    }

    // Every queued file would hit the same full disk, so the whole queue stops with the reason and keeps its resume data
    private func failForStorage(_ job: DownloadJob) {
        let message = DownloadCore.localizedString(
            "storageFull", fallback: "There is not enough free storage for this download")
        let waiting = pendingIds
        pendingIds.removeAll()
        for id in waiting {
            guard let queued = jobs.first(where: { $0.id == id }), queued !== job else { continue }
            fail(queued, message: message, retryable: true, reason: DownloadJob.reasonStorageFull)
        }
        fail(job, message: message, retryable: true, reason: DownloadJob.reasonStorageFull)
    }

    private func beginTransfer(_ job: DownloadJob) {
        guard activeJob === job, !job.isTerminal else { return }
        if job.cancelRequested {
            finalizeCancel(job)
            clearActiveAndAdvance(job)
            return
        }
        stopPolling()
        job.state = DownloadJob.stateTransferring
        job.phase = "transferring"
        job.progress = 0
        lastEmitAt = 0
        lastEmittedProgress = -1
        emitProgress(job)
        startTransferTask(job)
    }

    // Resume data keeps the request it began with, so one taken under the other setting starts the file over
    private func startTransferTask(_ job: DownloadJob) {
        var resumed: URLSessionDownloadTask?
        let resumeURL = URL(fileURLWithPath: job.resumeDataPath)
        if let resumeData = try? Data(contentsOf: resumeURL) {
            try? FileManager.default.removeItem(at: resumeURL)
            let candidate = session.downloadTask(withResumeData: resumeData)
            if !followsSetting(candidate) {
                candidate.cancel()
            } else {
                resumed = candidate
            }
        }
        let task: URLSessionDownloadTask
        if let resumed = resumed {
            task = resumed
        } else if let url = URL(string: job.downloadUrl) {
            var request = URLRequest(url: url)
            for (key, value) in requestHeaders(job) {
                request.setValue(value, forHTTPHeaderField: key)
            }
            DownloadCore.applySetting(to: &request, unmeteredOnly: unmeteredOnly)
            task = session.downloadTask(with: request)
        } else {
            fail(job, message: "invalid download URL", retryable: false, reason: DownloadJob.reasonServer)
            return
        }
        task.taskDescription = job.id
        activeTask = task
        persist()
        task.resume()
        updateBackgroundTime()
    }

    private func finalizeTransfer(_ job: DownloadJob, task: URLSessionTask, error: Error?) {
        guard activeTask === task else {
            keepStaleResumeData(job, error: error)
            return
        }
        activeTask = nil
        // cancel may have finalized the job already
        if job.isTerminal {
            clearActiveAndAdvance(job)
            return
        }
        // Cancellation becomes terminal after both task completion and resume-data persistence
        if job.cancelRequested && resumeDataPending { return }

        if let nsError = error as NSError? {
            if let resumeData = nsError.userInfo[NSURLSessionDownloadTaskResumeData] as? Data {
                try? resumeData.write(to: URL(fileURLWithPath: job.resumeDataPath), options: .atomic)
            }
            if job.cancelRequested {
                finalizeCancel(job)
                clearActiveAndAdvance(job)
                return
            }
            let reason = DownloadCore.failureReason(nsError)
            if reason == DownloadJob.reasonStorageFull {
                failForStorage(job)
                return
            }
            scheduleRetryOrFail(job, message: nsError.localizedDescription, reason: reason)
            return
        }

        if job.cancelRequested {
            finalizeCancel(job)
            clearActiveAndAdvance(job)
            return
        }
        if job.finalPath != nil && job.error == nil {
            job.state = DownloadJob.stateCompleted
            job.progress = 1
            removeResumeData(job)
            emitTerminal(job)
            clearActiveAndAdvance(job)
            return
        }
        if job.error == DownloadCore.renderMissingSentinel {
            job.error = nil
            if job.prepareCycles < DownloadCore.prepareMaxCycles && !job.prepareUrl.isEmpty {
                job.prepareCycles += 1
                job.needsPolling = true
                job.state = DownloadJob.stateQueued
                pendingIds.append(job.id)
                clearActiveAndAdvance(job)
                return
            }
            removeResumeData(job)
            fail(
                job,
                message: DownloadCore.localizedString(
                    "renderGone", fallback: "The server render is gone and could not be restarted"),
                retryable: false, reason: DownloadJob.reasonRenderFailed)
            return
        }
        if job.reason == DownloadJob.reasonStorageFull {
            failForStorage(job)
            return
        }
        if let message = job.error, !job.retryable {
            removeResumeData(job)
            fail(job, message: message, retryable: false, reason: job.reason ?? DownloadJob.reasonServer)
            return
        }
        scheduleRetryOrFail(job, message: job.error ?? "download failed", reason: job.reason ?? DownloadJob.reasonServer)
    }

    private func scheduleRetryOrFail(_ job: DownloadJob, message: String, reason: String) {
        if job.bytesDownloaded > bytesAtLastFailure {
            attemptCount = 0
            bytesAtLastFailure = job.bytesDownloaded
        }
        if attemptCount >= DownloadCore.retryBackoffSeconds.count {
            fail(job, message: message, retryable: true, reason: reason)
            return
        }
        let backoff = DownloadCore.retryBackoffSeconds[attemptCount]
        attemptCount += 1
        job.error = nil
        job.reason = nil
        job.retryable = false
        persist()
        stateQueue.asyncAfter(deadline: .now() + backoff) { [weak self] in
            guard let self = self, self.activeJob === job, self.activeTask == nil, !job.isTerminal else { return }
            if job.cancelRequested {
                self.finalizeCancel(job)
                self.clearActiveAndAdvance(job)
                return
            }
            self.startTransferTask(job)
        }
        updateBackgroundTime()
    }

    // Tasks from before a relaunch can end after reattach gave up on them, and their resume data lets the next attempt continue
    private func keepStaleResumeData(_ job: DownloadJob, error: Error?) {
        guard job.state != DownloadJob.stateCompleted,
              let data = (error as NSError?)?.userInfo[NSURLSessionDownloadTaskResumeData] as? Data else { return }
        try? data.write(to: URL(fileURLWithPath: job.resumeDataPath), options: .atomic)
    }

    // Files that finish while the app is gone can arrive after reattach or a requeue, and a complete file is kept either way
    private func publishLateFile(_ job: DownloadJob, response: HTTPURLResponse?, location: URL) {
        let parked = job.state == DownloadJob.stateFailed && job.retryable
        guard !job.isTerminal || parked, let response = response,
              response.statusCode == 200 || response.statusCode == 206 else { return }
        guard case .moved = move(location, into: job, response: response) else { return }
        job.state = DownloadJob.stateCompleted
        job.error = nil
        job.reason = nil
        job.retryable = false
        pendingIds.removeAll { $0 == job.id }
        removeResumeData(job)
        emitTerminal(job)
        if activeJob === job {
            activeTask?.cancel()
            clearActiveAndAdvance(job)
        } else {
            persist()
        }
    }

    enum MoveOutcome {
        case moved
        case incomplete(written: Int64, expected: Int64)
        case failed(Error)
    }

    private func move(_ location: URL, into job: DownloadJob, response: HTTPURLResponse?) -> MoveOutcome {
        let fm = FileManager.default
        if let header = response?.value(forHTTPHeaderField: "X-Matinee-Container"), !header.isEmpty {
            job.container = header
        }
        let written = ((try? fm.attributesOfItem(atPath: location.path))?[.size] as? NSNumber)?.int64Value ?? 0
        if let response = response,
           let expected = DownloadCore.expectedFileSize(
            status: response.statusCode, contentLength: response.expectedContentLength,
            contentRange: response.value(forHTTPHeaderField: "Content-Range"),
            contentEncoding: response.value(forHTTPHeaderField: "Content-Encoding")),
           written != expected {
            return .incomplete(written: written, expected: expected)
        }
        prepareOfflineDir(DownloadJob.resolvedPath(job.destDir, documents: DownloadJob.documentsPath))
        let target = URL(fileURLWithPath: job.targetPath)
        do {
            if fm.fileExists(atPath: target.path) {
                _ = try fm.replaceItemAt(target, withItemAt: location)
            } else {
                try fm.moveItem(at: location, to: target)
            }
        } catch {
            return .failed(error)
        }
        job.finalPath = DownloadJob.storedPath(target.path, documents: DownloadJob.documentsPath)
        job.sizeBytes = written
        job.progress = 1
        return .moved
    }

    private func removeResumeData(_ job: DownloadJob) {
        try? FileManager.default.removeItem(atPath: job.resumeDataPath)
    }

    private func finalizeCancel(_ job: DownloadJob) {
        guard !job.isTerminal else { return }
        job.state = DownloadJob.stateCancelled
        job.retryable = job.keepPartialOnCancel
        if !job.keepPartialOnCancel {
            try? FileManager.default.removeItem(atPath: job.resumeDataPath)
        }
        if !job.cancelUrl.isEmpty {
            MediaHttp.postQuiet(job.cancelUrl, body: job.cancelBody, headers: requestHeaders(job))
        }
        emitTerminal(job)
    }

    private var jobsFileURL: URL {
        return URL(fileURLWithPath: DownloadCore.resumeDataDir).appendingPathComponent("jobs.json")
    }

    private func persist() {
        let snapshot = jobs.map { $0.toDictionary(forDisk: true) }
        if let data = try? JSONSerialization.data(withJSONObject: snapshot) {
            try? data.write(to: jobsFileURL, options: .atomic)
        }
    }

    private func restorePersistedJobs() {
        guard
            let data = try? Data(contentsOf: jobsFileURL),
            let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
        else { return }
        for dict in array {
            if let job = DownloadJob.from(dict) {
                jobs.append(job)
            }
        }
    }

    // Unfinished jobs go back into the queue in their old order, behind the one transfer the system kept alive
    private func reattach(_ tasks: [URLSessionTask]) {
        for task in tasks {
            if (task.taskDescription ?? "").hasPrefix(DownloadCore.wakeTaskPrefix) {
                if wakeTask == nil {
                    wakeTask = task
                } else {
                    task.cancel()
                }
                continue
            }
            guard
                let downloadTask = task as? URLSessionDownloadTask,
                let id = task.taskDescription,
                activeJob == nil,
                let job = jobs.first(where: { $0.id == id }),
                !job.isTerminal,
                !job.cancelRequested,
                SessionStore.shared.ownsAccount(job.owner)
            else {
                task.cancel()
                continue
            }
            activeJob = job
            activeTask = downloadTask
            running = true
            attemptCount = 0
            bytesAtLastFailure = job.bytesDownloaded
            job.state = DownloadJob.stateTransferring
            job.phase = "transferring"
        }
        let waiting = jobs.filter { !$0.isTerminal && $0 !== activeJob && !pendingIds.contains($0.id) }
        for job in waiting {
            job.state = DownloadJob.stateQueued
            job.phase = "preparing"
        }
        pendingIds = waiting.map { $0.id } + pendingIds
        restored = true
        persist()
        if activeJob == nil {
            advanceIfIdle()
        } else {
            updateBackgroundTime()
        }
        prepareAhead()
        applyNetworkRule()
    }

    @objc private func appDidBecomeActive() {
        stateQueue.async {
            if let job = self.activeJob, job.state == DownloadJob.statePreparing,
               !job.cancelRequested, self.pollTask == nil || self.pollTask!.isCancelled {
                self.startPolling(job)
            }
            self.advanceIfIdle()
        }
    }

    private func networkChanged(satisfied: Bool, unmetered: Bool) {
        let returned = satisfied && !networkUp
        let first = networkPath == nil
        let waited = waitsForWifi
        networkUp = satisfied
        networkPath = (satisfied, unmetered)
        var revived = false
        for job in jobs where returned && job.state == DownloadJob.stateFailed && job.retryable
            && job.reason == DownloadJob.reasonNetwork && SessionStore.shared.ownsAccount(job.owner) {
            job.state = DownloadJob.stateQueued
            job.phase = "preparing"
            job.error = nil
            job.reason = nil
            job.retryable = false
            if !pendingIds.contains(job.id) {
                pendingIds.append(job.id)
            }
            revived = true
        }
        if first || revived || waitsForWifi != waited {
            applyNetworkRule()
        }
    }

    private var waitsForWifi: Bool {
        guard let path = networkPath else { return false }
        return path.satisfied && !DownloadCore.allowed(hasInternet: true, unmetered: path.unmetered, unmeteredOnly: unmeteredOnly)
    }

    private func applyNetworkRule() {
        guard restored, networkPath != nil else { return }
        let job = activeJob.flatMap { $0.cancelRequested ? nil : $0 }
        let actions = DownloadCore.networkActions(
            preparing: job?.state == DownloadJob.statePreparing && activeTask == nil, polling: pollTask != nil,
            taskFollows: job == nil || followsSetting(activeTask), wakeFollows: followsSetting(wakeTask),
            waitsForWifi: waitsForWifi)
        if let job = job, let task = activeTask, actions.contains(.replaceTransfer) {
            activeTask = nil
            task.cancel()
            removeResumeData(job)
            startTransferTask(job)
        }
        if actions.contains(.replaceWake) {
            wakeTask?.cancel()
            wakeTask = nil
        }
        if let job = job, actions.contains(.waitOnWake) {
            waitOnWake(job)
        } else if let job = job, actions.contains(.startPolling) {
            startPolling(job)
        }
        reportWifiWait()
        persist()
        advanceIfIdle()
        prepareAhead()
    }

    private func reportWifiWait() {
        guard networkPath != nil else { return }
        guard waitsForWifi else {
            for job in DownloadCore.releaseFromWifi(jobs) {
                for listener in coreListeners { listener.onResumed(job) }
            }
            return
        }
        for job in DownloadCore.parkForWifi(jobs) {
            for listener in coreListeners { listener.onParked(job) }
        }
    }

    // With the setting on, a metered network counts as no network at all for downloads
    static func allowed(hasInternet: Bool, unmetered: Bool, unmeteredOnly: Bool) -> Bool {
        return hasInternet && (unmetered || !unmeteredOnly)
    }

    static func storedUnmeteredOnly(_ defaults: UserDefaults) -> Bool {
        return defaults.object(forKey: unmeteredOnlyDefaultsKey) as? Bool ?? true
    }

    static func storeUnmeteredOnly(_ enabled: Bool, in defaults: UserDefaults) {
        defaults.set(enabled, forKey: unmeteredOnlyDefaultsKey)
    }

    // The background session is created once with a fixed configuration, so the setting travels on every request instead
    static func applySetting(to request: inout URLRequest, unmeteredOnly: Bool) {
        request.allowsCellularAccess = !unmeteredOnly
        request.allowsExpensiveNetworkAccess = !unmeteredOnly
        request.allowsConstrainedNetworkAccess = !unmeteredOnly
    }

    static func followsSetting(_ request: URLRequest, unmeteredOnly: Bool) -> Bool {
        return request.allowsCellularAccess != unmeteredOnly
            && request.allowsExpensiveNetworkAccess != unmeteredOnly
            && request.allowsConstrainedNetworkAccess != unmeteredOnly
    }

    private func followsSetting(_ task: URLSessionTask?) -> Bool {
        guard let request = task?.originalRequest else { return true }
        return DownloadCore.followsSetting(request, unmeteredOnly: unmeteredOnly)
    }

    enum NetworkAction {
        case replaceTransfer
        case replaceWake
        case startPolling
        case waitOnWake
    }

    // Tasks and wakes that carry the setting wait inside the session by themselves, so only one made under the other setting is replaced
    static func networkActions(
        preparing: Bool, polling: Bool, taskFollows: Bool, wakeFollows: Bool, waitsForWifi: Bool
    ) -> Set<NetworkAction> {
        var actions = Set<NetworkAction>()
        if !taskFollows {
            actions.insert(.replaceTransfer)
        }
        if !wakeFollows {
            actions.insert(.replaceWake)
        }
        if preparing && waitsForWifi {
            actions.insert(.waitOnWake)
        } else if preparing && !polling {
            actions.insert(.startPolling)
        }
        return actions
    }

    // Leaves a job that carries another reason alone and returns only the jobs marked now, which the app has to hear about
    static func parkForWifi(_ jobs: [DownloadJob]) -> [DownloadJob] {
        let parked = jobs.filter { !$0.isTerminal && !$0.cancelRequested && $0.reason == nil }
        for job in parked {
            job.reason = DownloadJob.reasonMetered
            job.retryable = true
        }
        return parked
    }

    // Returns the jobs released now, since only the one in front sends progress and the app hears of the others from this alone
    static func releaseFromWifi(_ jobs: [DownloadJob]) -> [DownloadJob] {
        let released = jobs.filter { !$0.isTerminal && $0.reason == DownloadJob.reasonMetered }
        for job in released {
            job.reason = nil
            job.retryable = false
        }
        return released
    }

    // Polling and a retry backoff run only while the app does, and a render waiting on a wake needs nothing from it until the wake arrives
    static func settled(hasJob: Bool, hasTask: Bool, preparing: Bool, polling: Bool, waking: Bool) -> Bool {
        return !hasJob || hasTask || (preparing && !polling && waking)
    }

    private var settled: Bool {
        return DownloadCore.settled(
            hasJob: activeJob != nil, hasTask: activeTask != nil,
            preparing: activeJob?.state == DownloadJob.statePreparing, polling: pollTask != nil, waking: wakeTask != nil)
    }

    // Background time is held while a job polls or waits out a retry, the stretches in which no transfer task keeps the queue alive
    private func updateBackgroundTime() {
        if !settled {
            guard !holdsBackgroundTime else { return }
            holdsBackgroundTime = true
            DispatchQueue.main.async { self.beginBackgroundTimeOnMain() }
            return
        }
        if eventsFinishedWhileBusy {
            eventsFinishedWhileBusy = false
            flushBackgroundCompletionHandler()
        }
        guard holdsBackgroundTime else { return }
        holdsBackgroundTime = false
        DispatchQueue.main.async { self.endBackgroundTimeOnMain() }
    }

    // The identifier lives on the main queue and the state queue never waits on main, so the expiry handler can wait on the state queue
    private func beginBackgroundTimeOnMain() {
        guard backgroundTimeOnMain == .invalid else { return }
        backgroundTimeOnMain = UIApplication.shared.beginBackgroundTask(withName: "matinee-downloads") { [weak self] in
            self?.backgroundTimeExpiredOnMain()
        }
        if backgroundTimeOnMain == .invalid {
            backgroundTimeExpiredOnMain()
        }
    }

    private func endBackgroundTimeOnMain() {
        guard backgroundTimeOnMain != .invalid else { return }
        UIApplication.shared.endBackgroundTask(backgroundTimeOnMain)
        backgroundTimeOnMain = .invalid
    }

    // The hand-off has to finish before the handler returns, since the app is suspended right after
    private func backgroundTimeExpiredOnMain() {
        stateQueue.sync { self.handOffToSession() }
        endBackgroundTimeOnMain()
        backgroundCompletionHandler?()
        backgroundCompletionHandler = nil
    }

    // Waiting retries become their transfer, and a render still in progress becomes a deferred status request that relaunches the app
    private func handOffToSession() {
        holdsBackgroundTime = false
        eventsFinishedWhileBusy = false
        guard let job = activeJob, activeTask == nil, !job.isTerminal, !job.cancelRequested else { return }
        if job.state == DownloadJob.statePreparing {
            stopPolling()
            scheduleWake(job)
        } else {
            startTransferTask(job)
        }
    }

    private func scheduleWake(_ job: DownloadJob) {
        guard wakeTask == nil, let url = URL(string: job.statusUrl) else { return }
        var request = URLRequest(url: url)
        for (key, value) in requestHeaders(job) {
            request.setValue(value, forHTTPHeaderField: key)
        }
        DownloadCore.applySetting(to: &request, unmeteredOnly: unmeteredOnly)
        let task = session.downloadTask(with: request)
        task.taskDescription = DownloadCore.wakeTaskPrefix + job.id
        task.earliestBeginDate = Date().addingTimeInterval(DownloadCore.wakeDelaySeconds)
        task.countOfBytesClientExpectsToSend = 2 * 1024
        task.countOfBytesClientExpectsToReceive = 4 * 1024
        wakeTask = task
        task.resume()
    }

    // Any wake restarts polling for whichever job is active now, since only one job polls at a time. One replaced for the other setting is no wake
    private func wakeArrived(_ task: URLSessionTask) {
        guard wakeTask === task else { return }
        wakeTask = nil
        guard let job = activeJob, job.state == DownloadJob.statePreparing,
              !job.cancelRequested, activeTask == nil, pollTask == nil else { return }
        startPolling(job)
    }

    private var coreListeners: [DownloadCoreListener] {
        listenersLock.lock()
        defer { listenersLock.unlock() }
        return listeners.allObjects.compactMap { $0 as? DownloadCoreListener }
    }

    // Progress would clear the reason the app shows, so a job waiting for Wi-Fi stays quiet until it runs again
    private func emitProgress(_ job: DownloadJob) {
        guard job.reason != DownloadJob.reasonMetered else { return }
        for listener in coreListeners { listener.onProgress(job) }
    }

    private func emitTerminal(_ job: DownloadJob) {
        let counted = DownloadCore.runCount(job)
        runCompleted += counted.completed
        runFailed += counted.failed
        persist()
        for listener in coreListeners { listener.onTerminal(job) }
    }

    private static func statusEndpointMessage(_ code: Int) -> String {
        return localizedString("statusEndpoint", fallback: "The status endpoint answered HTTP {code}")
            .replacingOccurrences(of: "{code}", with: String(code))
    }

    // Same table the Android service reads, synced from the app, with the English fallback for installs that never synced
    private static func localizedString(_ key: String, fallback: String) -> String {
        let strings = UserDefaults.standard.dictionary(forKey: stringsDefaultsKey) as? [String: String]
        guard let value = strings?[key], !value.isEmpty else { return fallback }
        return value
    }

    // The user asked for no poster, backdrop or still, so the closing notification never counts one
    static func runCount(_ job: DownloadJob) -> (completed: Int, failed: Int) {
        if job.artwork { return (0, 0) }
        return (job.state == DownloadJob.stateCompleted ? 1 : 0, job.state == DownloadJob.stateFailed ? 1 : 0)
    }

    static func doneNotificationKeys(completed: Int, failed: Int) -> (title: String, body: String)? {
        if failed > 0 {
            return (title: "incompleteTitle", body: failed == 1 ? "incompleteBodyOne" : "incompleteBody")
        }
        return completed > 0 ? (title: "doneTitle", body: "doneBody") : nil
    }

    static func doneNotificationText(completed: Int, failed: Int) -> (title: String, body: String)? {
        guard let keys = doneNotificationKeys(completed: completed, failed: failed) else { return nil }
        if failed == 0 {
            return (
                title: localizedString(keys.title, fallback: "Downloads finished"),
                body: localizedString(keys.body, fallback: "Your offline media is ready."))
        }
        let body = failed == 1
            ? localizedString(keys.body, fallback: "1 download could not finish.")
            : localizedString(keys.body, fallback: "{count} downloads could not finish.")
                .replacingOccurrences(of: "{count}", with: String(failed))
        return (title: localizedString(keys.title, fallback: "Not all downloads finished"), body: body)
    }

    private func maybePostDoneNotification() {
        guard let text = DownloadCore.doneNotificationText(completed: runCompleted, failed: runFailed) else { return }
        DispatchQueue.main.async {
            guard UIApplication.shared.applicationState != .active else { return }
            let center = UNUserNotificationCenter.current()
            center.getNotificationSettings { settings in
                guard settings.authorizationStatus == .authorized else { return }
                let content = UNMutableNotificationContent()
                content.title = text.title
                content.body = text.body
                content.sound = .default
                content.userInfo = DownloadNotifications.userInfo
                let request = UNNotificationRequest(
                    identifier: "matinee-downloads-done", content: content, trigger: nil)
                center.add(request)
            }
        }
    }

    func flushBackgroundCompletionHandler() {
        DispatchQueue.main.async {
            self.backgroundCompletionHandler?()
            self.backgroundCompletionHandler = nil
        }
    }

    private static var backupExclusionLogged = false

    // The directory carries the backup exclusion and has to exist before the finished file moves in
    private func prepareOfflineDir(_ destDir: String) {
        var url = URL(fileURLWithPath: destDir, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try url.setResourceValues(values)
        } catch {
            guard !DownloadCore.backupExclusionLogged else { return }
            DownloadCore.backupExclusionLogged = true
            NSLog("MatineeDownloads: could not exclude %@ from backup: %@", destDir, String(describing: error))
        }
    }

    // Only the first bytes matter, enough to tell a Matinee refusal from a proxy page
    private static func errorBody(_ location: URL) -> Data {
        guard let handle = try? FileHandle(forReadingFrom: location) else { return Data() }
        defer { try? handle.close() }
        return (try? handle.read(upToCount: errorBodyLimit)) ?? Data()
    }
}

extension DownloadCore: URLSessionDownloadDelegate {

    private func jobFor(_ task: URLSessionTask) -> DownloadJob? {
        guard let id = task.taskDescription else { return nil }
        return jobs.first(where: { $0.id == id })
    }

    func urlSession(
        _ session: URLSession, downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64, totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        guard activeTask === downloadTask, let job = jobFor(downloadTask), !job.isTerminal else { return }
        job.bytesDownloaded = totalBytesWritten
        if totalBytesExpectedToWrite > 0 { job.totalBytes = totalBytesExpectedToWrite }
        let progress = job.totalBytes > 0
            ? Double(job.bytesDownloaded) / Double(job.totalBytes) : 0
        job.progress = progress
        let now = Date().timeIntervalSince1970
        if now - lastEmitAt >= DownloadCore.emitThrottleSeconds
            || progress - lastEmittedProgress >= DownloadCore.emitProgressDelta {
            lastEmitAt = now
            lastEmittedProgress = progress
            emitProgress(job)
        }
    }

    func urlSession(
        _ session: URLSession, downloadTask: URLSessionDownloadTask,
        didFinishDownloadingTo location: URL
    ) {
        guard let job = jobFor(downloadTask) else { return }
        let response = downloadTask.response as? HTTPURLResponse
        guard activeTask === downloadTask else {
            publishLateFile(job, response: response, location: location)
            return
        }
        guard !job.isTerminal else { return }
        let code = response?.statusCode ?? 0
        switch code {
        case 200, 206:
            switch move(location, into: job, response: response) {
            case .moved:
                break
            case .incomplete(let written, let expected):
                job.error = DownloadCore.localizedString(
                    "closedEarly", fallback: "The connection closed after {written} of {total} bytes"
                ).replacingOccurrences(of: "{written}", with: String(written))
                    .replacingOccurrences(of: "{total}", with: String(expected))
                job.retryable = true
                job.reason = DownloadJob.reasonInterrupted
                removeResumeData(job)
                // Short files restart from zero, so the growing byte count must not reset the attempt budget
                bytesAtLastFailure = .max
            case .failed(let error):
                let full = DownloadCore.storageFull(error)
                job.error = DownloadCore.localizedString(
                    "moveFailed", fallback: "Could not move the finished download into place")
                job.retryable = full
                job.reason = full ? DownloadJob.reasonStorageFull : DownloadJob.reasonInterrupted
            }
        case 409:
            // The render is gone on the server, so didCompleteWithError prepares it again
            job.error = DownloadCore.renderMissingSentinel
        case 400..<500:
            job.error = DownloadCore.localizedString(
                "serverRejected", fallback: "The server rejected the download with HTTP {code}"
            ).replacingOccurrences(of: "{code}", with: String(code))
            job.reason = DownloadCore.reason(forStatus: code)
            if MediaHttp.authFailure(code) {
                job.storedHeadersRejected = true
            }
            job.retryable = MediaHttp.authFailure(code)
                || !MediaHttp.permanentRejection(code, body: DownloadCore.errorBody(location))
        default:
            job.error = DownloadCore.localizedString("unexpectedStatus", fallback: "Unexpected HTTP {code}")
                .replacingOccurrences(of: "{code}", with: String(code))
            job.retryable = true
            job.reason = DownloadJob.reasonServer
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if (task.taskDescription ?? "").hasPrefix(DownloadCore.wakeTaskPrefix) {
            stateQueue.async { self.wakeArrived(task) }
            return
        }
        guard task is URLSessionDownloadTask, let job = jobFor(task) else { return }
        stateQueue.async { self.finalizeTransfer(job, task: task, error: error) }
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        stateQueue.async {
            if self.settled {
                self.flushBackgroundCompletionHandler()
            } else {
                self.eventsFinishedWhileBusy = true
            }
        }
    }
}
