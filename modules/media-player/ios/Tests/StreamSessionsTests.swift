// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// When a signed stream URL is replaced and how often a dead one reopens, which fail an hour into a drive rather than on a desk

import XCTest
@testable import MatineeMediaPlayer

final class StreamSessionsTests: XCTestCase {

    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let margin: TimeInterval = 60

    func testALiveSessionIsKept() {
        let expires = now.addingTimeInterval(10 * 60)
        XCTAssertFalse(StreamSessions.shouldRemint(expiresAt: expires, now: now, margin: margin))
    }

    func testASessionInsideTheMarginIsReplacedBeforeItDies() {
        XCTAssertTrue(StreamSessions.shouldRemint(expiresAt: now.addingTimeInterval(30), now: now, margin: margin))
        XCTAssertTrue(StreamSessions.shouldRemint(expiresAt: now.addingTimeInterval(-1), now: now, margin: margin))
    }

    func testAnUnknownExpiryIsNeverTrusted() {
        XCTAssertTrue(StreamSessions.shouldRemint(expiresAt: nil, now: now, margin: margin))
    }

    func testAnUnparsableStampFallsBackToTheServerLifetime() {
        XCTAssertEqual(
            StreamSessions.expiry(from: "not a date", now: now),
            now.addingTimeInterval(StreamSessions.fallbackTtl))
        XCTAssertEqual(
            StreamSessions.expiry(from: "2027-01-15T10:30:00+01:00", now: now),
            Date(timeIntervalSince1970: 1_800_005_400))
    }

    func testOnlyMatinees404CountsAsAMissingFile() {
        let body = "{\"error\":\"The server cannot find this file in storage\",\"code\":\"detailCommon.fileMissing\"}"
        XCTAssertTrue(StreamSessions.fileGone(404, body: body))
        XCTAssertFalse(StreamSessions.fileGone(404, body: ""))
        XCTAssertFalse(StreamSessions.fileGone(404, body: "{\"message\":\"no route\"}"))
        XCTAssertFalse(StreamSessions.fileGone(403, body: body))
        XCTAssertFalse(StreamSessions.fileGone(503, body: body))
    }

    func testReopeningIsCappedAndNeverFasterThanFiveSeconds() {
        var budget = RetryBudget()
        XCTAssertEqual(budget.nextDelay(fileId: "song", position: 60, now: now), 0)
        XCTAssertEqual(budget.nextDelay(fileId: "song", position: 60, now: now), RetryBudget.minGapSeconds)
        XCTAssertEqual(budget.nextDelay(fileId: "song", position: 60, now: now.addingTimeInterval(60)), 0)
        XCTAssertNotNil(budget.nextDelay(fileId: "song", position: 60, now: now.addingTimeInterval(120)))
        XCTAssertNotNil(budget.nextDelay(fileId: "song", position: 60, now: now.addingTimeInterval(180)))
        XCTAssertNil(budget.nextDelay(fileId: "song", position: 60, now: now.addingTimeInterval(240)))
    }

    func testAGivenUpBudgetStartsOverSoPlayTriesAgain() {
        var budget = RetryBudget()
        for _ in 0..<RetryBudget.maxAttempts {
            XCTAssertNotNil(budget.nextDelay(fileId: "song", position: 60, now: now.addingTimeInterval(600)))
        }
        XCTAssertNil(budget.nextDelay(fileId: "song", position: 60, now: now.addingTimeInterval(600)))
        XCTAssertEqual(budget.nextDelay(fileId: "song", position: 60, now: now.addingTimeInterval(600)), 0)
    }

    func testASongThatPlaysForAMomentAtTheDamagedSpotIsGivenUp() {
        var budget = RetryBudget()
        for attempt in 0..<RetryBudget.maxAttempts {
            XCTAssertNotNil(budget.nextDelay(fileId: "song", position: 60, now: now.addingTimeInterval(Double(attempt) * 60)))
            budget.played(fileId: "song", position: 60)
            budget.played(fileId: "song", position: 62)
        }
        XCTAssertNil(budget.nextDelay(fileId: "song", position: 60, now: now.addingTimeInterval(600)))
    }

    func testSoundWellPastTheSpotOrInAnotherSongRefillsTheBudget() {
        var budget = RetryBudget()
        for attempt in 0..<(3 * RetryBudget.maxAttempts) {
            let position = 60 + Double(attempt) * 10
            XCTAssertEqual(budget.nextDelay(fileId: "song", position: position, now: now), 0)
            budget.played(fileId: "song", position: position + RetryBudget.clearedSeconds)
        }
        for _ in 0..<RetryBudget.maxAttempts { _ = budget.nextDelay(fileId: "song", position: 300, now: now) }
        budget.played(fileId: "next", position: 1)
        XCTAssertEqual(budget.nextDelay(fileId: "next", position: 1, now: now), 0)
    }
}

private final class DelayedStreamProtocol: URLProtocol {
    static var opened: ((DelayedStreamProtocol) -> Void)?

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "streams.test" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() { DispatchQueue.main.async { Self.opened?(self) } }
    override func stopLoading() {}

    var body: [String: Any] {
        var data = request.httpBody ?? Data()
        if let input = request.httpBodyStream {
            input.open()
            defer { input.close() }
            var bytes = [UInt8](repeating: 0, count: 1024)
            while input.hasBytesAvailable {
                let count = input.read(&bytes, maxLength: bytes.count)
                if count <= 0 { break }
                data.append(contentsOf: bytes.prefix(count))
            }
        }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }

    func reply(_ body: String, status: Int = 200) {
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

extension StreamSessionsTests {
    @MainActor
    func testPendingSourceRetainsItsAttemptForStopButCannotReplaceARevisitedSource() async throws {
        let name = "matinee.tests.streams." + UUID().uuidString
        let defaults = UserDefaults(suiteName: name)!
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        store.putContext(baseUrl: "https://streams.test", userId: "viewer", token: "mtk_test", deviceId: "phone", quality: nil)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [DelayedStreamProtocol.self]
        let session = URLSession(configuration: config)
        let streams = StreamSessions(api: ApiClient(store: store, session: session), store: store, catalog: OfflineCatalog())
        defer {
            DelayedStreamProtocol.opened = nil
            session.invalidateAndCancel()
            defaults.removePersistentDomain(forName: name)
        }
        var pending: DelayedStreamProtocol?
        let arrived = expectation(description: "Initial mint arrived")
        var requests = 0
        DelayedStreamProtocol.opened = { pending = $0; requests += 1; arrived.fulfill() }
        let first = streams.source(for: "a")
        let shared = streams.source(for: "a")
        await fulfillment(of: [arrived], timeout: 5)
        XCTAssertEqual(requests, 1)
        XCTAssertNil(pending?.body["previous_attempt_id"])
        let attempt = streams.attemptWhenReady(for: "a")
        streams.retire("a")()
        pending?.reply("{\"url\":\"/old-a\",\"attempt_id\":\"old-a\"}")
        let retiredAttempt = try await attempt.value
        XCTAssertEqual(retiredAttempt, "old-a")
        for source in [first, shared] {
            do {
                _ = try await source.value
                XCTFail("Retired source was accepted")
            } catch is CancellationError {} catch { XCTFail("Unexpected error \(error)") }
        }
        XCTAssertEqual(streams.attemptId(for: "a"), "")
        let returned = expectation(description: "Revisited book mints a fresh attempt")
        DelayedStreamProtocol.opened = { pending = $0; returned.fulfill() }
        let fresh = streams.source(for: "a")
        await fulfillment(of: [returned], timeout: 5)
        XCTAssertNil(pending?.body["previous_attempt_id"])
        pending?.reply("{\"url\":\"/fresh-a\",\"attempt_id\":\"fresh-a\"}")
        _ = try await fresh.value
        streams.renew("a")
        let renewal = expectation(description: "Recovery renews the current attempt")
        DelayedStreamProtocol.opened = { pending = $0; renewal.fulfill() }
        let recovered = streams.source(for: "a")
        await fulfillment(of: [renewal], timeout: 5)
        XCTAssertEqual(pending?.body["previous_attempt_id"] as? String, "fresh-a")
        pending?.reply("{\"status\":\"expired\",\"reason\":\"ended\"}", status: 409)
        do {
            _ = try await recovered.value
            XCTFail("An ended attempt was renewed")
        } catch StreamError.expired(let reason) {
            XCTAssertEqual(reason, "ended")
        }
    }
}
