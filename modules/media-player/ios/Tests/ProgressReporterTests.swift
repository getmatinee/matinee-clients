// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Cadence and retire rules must match lib/playbackProgress.ts and Android, or a car-resumed book loses position and retired rows revive

import XCTest
@testable import MatineeMediaPlayer

final class ProgressReporterTests: XCTestCase {

    private let now: TimeInterval = 1_800_000_000

    func testMusicReportsEveryEightSeconds() {
        XCTAssertFalse(ProgressReporter.shouldSend(mediaType: "music", lastSaveAt: now - 3, now: now, force: false))
        XCTAssertTrue(ProgressReporter.shouldSend(mediaType: "music", lastSaveAt: now - 8, now: now, force: false))
    }

    func testAudiobooksReportFourTimesAsOften() {
        XCTAssertTrue(ProgressReporter.shouldSend(mediaType: "audiobook", lastSaveAt: now - 3, now: now, force: false))
        XCTAssertFalse(ProgressReporter.shouldSend(mediaType: "audiobook", lastSaveAt: now - 1, now: now, force: false))
    }

    func testPlayPauseAndTeardownAlwaysReport() {
        XCTAssertTrue(ProgressReporter.shouldSend(mediaType: "music", lastSaveAt: now, now: now, force: true))
    }

    func testARetiredFileDropsPlainReportsButLetsAStoppedOneThrough() {
        XCTAssertFalse(ProgressReporter.shouldReport(fileId: "f1", retiredFileId: "f1", stopped: false))
        XCTAssertTrue(ProgressReporter.shouldReport(fileId: "f1", retiredFileId: "f1", stopped: true))
        XCTAssertTrue(ProgressReporter.shouldReport(fileId: "f2", retiredFileId: "f1", stopped: false))
        XCTAssertTrue(ProgressReporter.shouldReport(fileId: "f1", retiredFileId: nil, stopped: false))
    }

    func testTheTrackASleepTimerEndsReportsLikeANaturalEnd() {
        let report = ProgressReporter.sleepEndReport()
        XCTAssertTrue(report.watched)
        XCTAssertTrue(report.paused)
        XCTAssertTrue(report.stopped)
    }

    func testTheReportBodyCarriesTheWatchedVerdict() {
        let body = ProgressReporter.body(
            fileId: "f1", positionSeconds: 300, watched: true, paused: true, stopped: true, attemptId: "")
        XCTAssertEqual(body["media_file_id"] as? String, "f1")
        XCTAssertEqual(body["current_time_seconds"] as? Double, 300)
        XCTAssertEqual(body["watched"] as? Bool, true)
        XCTAssertEqual(body["paused"] as? Bool, true)
        XCTAssertEqual(body["stopped"] as? Bool, true)
        XCTAssertNil(body["attempt_id"])
    }

    // Downloaded files play without a stream session, and the server still applies a report naming no attempt
    func testTheReportBodyNamesTheAttemptWhenThereIsOne() {
        let body = ProgressReporter.body(
            fileId: "f1", positionSeconds: 30, watched: false, paused: false, stopped: false, attemptId: "attempt-1")
        XCTAssertEqual(body["attempt_id"] as? String, "attempt-1")
    }
}

private final class DelayedProgressProtocol: URLProtocol {
    static var opened: ((DelayedProgressProtocol) -> Void)?

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "progress.test" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() { DispatchQueue.main.async { Self.opened?(self) } }
    override func stopLoading() {}

    func reply(_ body: String) {
        let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

extension ProgressReporterTests {
    @MainActor
    func testDelayedExpiryBelongsToTheOriginalPlaybackAndCurrentExpiryStillApplies() async {
        for change in ["generation", "attempt", "retired"] {
            let name = "matinee.tests.progress." + UUID().uuidString
            let defaults = UserDefaults(suiteName: name)!
            let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
            store.putContext(baseUrl: "https://progress.test", userId: "viewer", token: "mtk_test", deviceId: "phone", quality: nil)
            let config = URLSessionConfiguration.ephemeral
            config.protocolClasses = [DelayedProgressProtocol.self]
            let session = URLSession(configuration: config)
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(name + ".json")
            let memoryFile = FileManager.default.temporaryDirectory.appendingPathComponent(name + "-memory.json")
            let reporter = ProgressReporter(
                api: ApiClient(store: store, session: session), queue: ProgressQueue(fileURL: file),
                memory: PositionMemory(fileURL: memoryFile))
            var attempt = "attempt-a"
            var expired: [String] = []
            reporter.attemptId = { _ in attempt }
            reporter.onExpired = { fileId, reason in expired.append(fileId + ":" + reason) }
            let track = Track.fromWeb(["mediaFileId": "a", "mediaType": "audiobook"])!
            var pending: DelayedProgressProtocol?
            let arrived = expectation(description: "Old playback report arrived")
            DelayedProgressProtocol.opened = { pending = $0; arrived.fulfill() }
            let completed = expectation(description: "Old playback report completed")
            reporter.save(track: track, positionSeconds: 600, paused: true, stopped: false, force: true) { completed.fulfill() }
            await fulfillment(of: [arrived], timeout: 5)
            if change == "generation" {
                reporter.reset()
                reporter.reset()
            } else if change == "attempt" {
                attempt = "replacement-a"
            } else {
                reporter.retire("a")
            }
            pending?.reply("{\"status\":\"expired\",\"reason\":\"paused\"}")
            await fulfillment(of: [completed], timeout: 5)
            XCTAssertTrue(expired.isEmpty, change)
            reporter.reset()
            let current = expectation(description: "Current playback report arrived")
            DelayedProgressProtocol.opened = { pending = $0; current.fulfill() }
            let currentDone = expectation(description: "Current playback report completed")
            reporter.save(track: track, positionSeconds: 601, paused: true, stopped: false, force: true) { currentDone.fulfill() }
            await fulfillment(of: [current], timeout: 5)
            pending?.reply("{\"status\":\"expired\",\"reason\":\"stopped\"}")
            await fulfillment(of: [currentDone], timeout: 5)
            XCTAssertEqual(expired, ["a:stopped"], change)
            DelayedProgressProtocol.opened = nil
            session.invalidateAndCancel()
            defaults.removePersistentDomain(forName: name)
            try? FileManager.default.removeItem(at: file)
            try? FileManager.default.removeItem(at: memoryFile)
        }
    }

    @MainActor
    func testOnlyAReportTheServerTookCountsAsRecorded() async {
        let name = "matinee.tests.recorded." + UUID().uuidString
        let defaults = UserDefaults(suiteName: name)!
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        store.putContext(baseUrl: "https://progress.test", userId: "listener", token: "mtk_test", deviceId: "phone", quality: nil)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [DelayedProgressProtocol.self]
        let session = URLSession(configuration: config)
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        addTeardownBlock {
            DelayedProgressProtocol.opened = nil
            session.invalidateAndCancel()
            defaults.removePersistentDomain(forName: name)
            try? FileManager.default.removeItem(at: directory)
        }
        let reporter = ProgressReporter(
            api: ApiClient(store: store, session: session), queue: ProgressQueue(fileURL: directory.appendingPathComponent("queue.json")),
            memory: PositionMemory(fileURL: directory.appendingPathComponent("memory.json")))
        var recorded: [String] = []
        reporter.onRecorded = { track, position, watched in
            recorded.append("\(track.mediaFileId)@\(position)" + (watched ? " watched" : ""))
        }
        let track = Track.fromWeb(["mediaFileId": "a", "mediaType": "music", "albumId": "album-1"])
        let replies: [(position: Double, watched: Bool, stopped: Bool, reply: String)] = [
            (40, false, false, "{}"),
            (48, false, false, "{\"status\":\"expired\",\"reason\":\"superseded\"}"),
            (60, true, true, "{}"),
        ]
        for step in replies {
            let finished = expectation(description: "Report at \(step.position) finished")
            DelayedProgressProtocol.opened = { $0.reply(step.reply) }
            reporter.save(
                track: track, positionSeconds: step.position, watched: step.watched,
                paused: true, stopped: step.stopped, force: true) { finished.fulfill() }
            await fulfillment(of: [finished], timeout: 5)
        }
        XCTAssertEqual(recorded, ["a@40.0", "a@60.0 watched"])

        let offline = offlineReporter().reporter
        var unreachable = 0
        offline.onRecorded = { _, _, _ in unreachable += 1 }
        await report(offline, ["mediaFileId": "b", "mediaType": "music", "albumId": "album-1"], at: 40)
        XCTAssertEqual(unreachable, 0, "a report the server never saw lists nothing")
    }
}

private final class UnreachableProgressProtocol: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "unreachable.test" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() { client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet)) }
    override func stopLoading() {}
}

extension ProgressReporterTests {

    // Foundation ships its own ProgressReporter from iOS 27 on, so a type position has to name the module
    private func offlineReporter() -> (
        reporter: MatineeMediaPlayer.ProgressReporter, memory: PositionMemory, queue: ProgressQueue, scope: String
    ) {
        let name = "matinee.tests.memory." + UUID().uuidString
        let defaults = UserDefaults(suiteName: name)!
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        store.putContext(baseUrl: "https://unreachable.test", userId: "listener", token: "mtk_test", deviceId: "phone", quality: nil)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [UnreachableProgressProtocol.self]
        let session = URLSession(configuration: config)
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        let memory = PositionMemory(fileURL: directory.appendingPathComponent("memory.json"))
        let queue = ProgressQueue(fileURL: directory.appendingPathComponent("queue.json"))
        addTeardownBlock {
            session.invalidateAndCancel()
            defaults.removePersistentDomain(forName: name)
            try? FileManager.default.removeItem(at: directory)
        }
        let reporter = ProgressReporter(api: ApiClient(store: store, session: session), queue: queue, memory: memory)
        return (reporter, memory, queue, store.credentials?.scope ?? "")
    }

    @MainActor
    private func report(
        _ reporter: MatineeMediaPlayer.ProgressReporter, _ track: [String: Any], at position: Double,
        watched: Bool = false, stopped: Bool = false, force: Bool = true
    ) async {
        let finished = expectation(description: "Report finished")
        reporter.save(
            track: Track.fromWeb(track), positionSeconds: position, watched: watched,
            paused: true, stopped: stopped, force: force) { finished.fulfill() }
        await fulfillment(of: [finished], timeout: 5)
    }

    @MainActor
    func testAnAudiobookPositionIsRememberedEvenWhenTheServerCannotBeReached() async {
        let (reporter, memory, queue, scope) = offlineReporter()
        let started = Date().timeIntervalSince1970 * 1000
        await report(reporter, ["mediaFileId": "chapter-3", "mediaType": "audiobook", "albumId": "book-1"], at: 754)
        XCTAssertEqual(queue.entries(scope: scope).map { $0.mediaFileId }, ["chapter-3"])
        let remembered = memory.position(albumId: "book-1", scope: scope)
        XCTAssertEqual(remembered?.mediaFileId, "chapter-3")
        XCTAssertEqual(remembered?.positionSeconds, 754)
        XCTAssertEqual(remembered?.watched, false)
        XCTAssertGreaterThanOrEqual(remembered?.at ?? 0, started.rounded(.down))
        XCTAssertLessThanOrEqual(remembered?.at ?? .infinity, Date().timeIntervalSince1970 * 1000 + 1)
        await report(
            reporter, ["mediaFileId": "chapter-4", "mediaType": "audiobook", "albumId": "book-1"], at: 1_800,
            watched: true, stopped: true)
        XCTAssertEqual(memory.position(albumId: "book-1", scope: scope)?.mediaFileId, "chapter-4")
        XCTAssertEqual(memory.position(albumId: "book-1", scope: scope)?.watched, true)
    }

    @MainActor
    func testMusicIsNeverRemembered() async {
        let (reporter, memory, _, scope) = offlineReporter()
        await report(reporter, ["mediaFileId": "song", "mediaType": "music", "albumId": "album-1"], at: 120)
        XCTAssertNil(memory.position(albumId: "album-1", scope: scope))
        await report(reporter, ["mediaFileId": "chapter", "mediaType": "audiobook", "albumId": "album-1"], at: 120)
        XCTAssertEqual(memory.position(albumId: "album-1", scope: scope)?.mediaFileId, "chapter")
    }

    @MainActor
    func testAnAudiobookWithoutAnAlbumIsNotRemembered() async {
        let (reporter, memory, _, scope) = offlineReporter()
        await report(reporter, ["mediaFileId": "chapter", "mediaType": "audiobook", "albumId": ""], at: 120)
        await report(reporter, ["mediaFileId": "chapter", "mediaType": "audiobook"], at: 130)
        XCTAssertNil(memory.position(albumId: "", scope: scope))
        await report(reporter, ["mediaFileId": "chapter", "mediaType": "audiobook", "albumId": "book"], at: 140)
        XCTAssertEqual(memory.position(albumId: "book", scope: scope)?.positionSeconds, 140)
    }

    @MainActor
    func testAReportTheThrottleDropsIsNotRemembered() async {
        let (reporter, memory, _, scope) = offlineReporter()
        let book: [String: Any] = ["mediaFileId": "chapter", "mediaType": "audiobook", "albumId": "book"]
        await report(reporter, book, at: 100)
        await report(reporter, book, at: 101, force: false)
        XCTAssertEqual(memory.position(albumId: "book", scope: scope)?.positionSeconds, 100)
    }
}
