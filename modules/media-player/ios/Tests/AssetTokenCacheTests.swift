// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The asset token replaces the device token in artwork URLs only while valid, and a server without the endpoint is asked once

import XCTest
@testable import MatineeMediaPlayer

private final class ScriptedFetch {

    private let lock = NSLock()
    private var answers: [Result<Data, Error>]
    private(set) var calls = 0

    init(_ answers: [Result<Data, Error>]) {
        self.answers = answers
    }

    func next() throws -> Data {
        lock.lock()
        defer { lock.unlock() }
        calls += 1
        guard !answers.isEmpty else { throw MediaHttp.HttpError(status: 0, body: "Unscripted fetch") }
        return try answers.removeFirst().get()
    }
}

final class AssetTokenCacheTests: XCTestCase {

    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let hour: TimeInterval = 60 * 60

    private func body(_ token: String, expiresIn: TimeInterval) -> Data {
        let stamp = ISO8601DateFormatter().string(from: Date().addingTimeInterval(expiresIn))
        return Data("{\"token\":\"\(token)\",\"expires_at\":\"\(stamp)\"}".utf8)
    }

    private func cache(_ script: ScriptedFetch) -> AssetTokenCache {
        return AssetTokenCache(fetch: { try script.next() })
    }

    func testNothingIsHandedOutBeforeTheServerAnswered() {
        XCTAssertNil(cache(ScriptedFetch([])).imageToken())
    }

    func testAFetchedTokenIsHandedOutWhileItIsValid() async throws {
        let script = ScriptedFetch([.success(body("asset-1", expiresIn: 12 * hour))])
        let cache = cache(script)
        try await cache.refresh()
        XCTAssertEqual(cache.imageToken(), "asset-1")
        try await cache.refresh()
        XCTAssertEqual(script.calls, 1)
    }

    func testATokenInsideTheMarginIsStillHandedOutWhileItIsReplaced() async throws {
        let script = ScriptedFetch([
            .success(body("asset-1", expiresIn: 30 * 60)),
            .success(body("asset-2", expiresIn: 12 * hour)),
        ])
        let cache = cache(script)
        try await cache.refresh()
        XCTAssertEqual(cache.imageToken(), "asset-1")
        try await cache.refresh()
        XCTAssertEqual(script.calls, 2)
        XCTAssertEqual(cache.imageToken(), "asset-2")
    }

    func testAnExpiredTokenIsNeverHandedOut() async throws {
        let cache = cache(ScriptedFetch([.success(body("stale", expiresIn: -1))]))
        try await cache.refresh()
        XCTAssertNil(cache.imageToken())
    }

    func testAServerWithoutTheEndpointIsAskedOnce() async throws {
        let script = ScriptedFetch([
            .failure(MediaHttp.HttpError(status: 404, body: "")),
            .success(body("late", expiresIn: 12 * hour)),
        ])
        let cache = cache(script)
        try await cache.refresh()
        try await cache.refresh()
        XCTAssertEqual(script.calls, 1)
        XCTAssertNil(cache.imageToken())
    }

    func testClearForgetsThatTheServerHadNoEndpoint() async throws {
        let script = ScriptedFetch([
            .failure(MediaHttp.HttpError(status: 404, body: "")),
            .success(body("late", expiresIn: 12 * hour)),
        ])
        let cache = cache(script)
        try await cache.refresh()
        cache.clear()
        try await cache.refresh()
        XCTAssertEqual(script.calls, 2)
        XCTAssertEqual(cache.imageToken(), "late")
    }

    func testAFailedFetchIsTriedAgainNextTime() async throws {
        let script = ScriptedFetch([
            .failure(MediaHttp.HttpError(status: 500, body: "")),
            .failure(MediaHttp.HttpError(status: 0, body: "offline")),
            .success(body("asset-1", expiresIn: 12 * hour)),
        ])
        let cache = cache(script)
        try await cache.refresh()
        XCTAssertNil(cache.imageToken())
        try await cache.refresh()
        XCTAssertNil(cache.imageToken())
        try await cache.refresh()
        XCTAssertEqual(cache.imageToken(), "asset-1")
        XCTAssertEqual(script.calls, 3)
    }

    func testATokenRequestThatGetsNoAnswerSaysSoAndIsTriedAgain() async throws {
        let script = ScriptedFetch([
            .failure(URLError(.timedOut)),
            .failure(MediaHttp.HttpError(status: 503, body: "")),
            .success(body("asset-1", expiresIn: 12 * hour)),
        ])
        let cache = cache(script)
        do {
            try await cache.refresh()
            XCTFail("a timeout must reach the caller")
        } catch {
            XCTAssertTrue(error is URLError)
        }
        do {
            try await cache.refresh()
            XCTFail("a gateway without word from Matinee must reach the caller")
        } catch {
            XCTAssertEqual((error as? MediaHttp.HttpError)?.status, 503)
        }
        try await cache.refresh()
        XCTAssertEqual(cache.imageToken(), "asset-1")
        XCTAssertEqual(script.calls, 3)
    }

    func testAMalformedAnswerLeavesTheCacheEmpty() async throws {
        let script = ScriptedFetch([
            .success(Data("not json".utf8)),
            .success(Data("{\"expires_at\":\"x\"}".utf8)),
        ])
        let cache = cache(script)
        try await cache.refresh()
        XCTAssertNil(cache.imageToken())
        try await cache.refresh()
        XCTAssertNil(cache.imageToken())
        XCTAssertEqual(script.calls, 2)
    }

    func testAnUnreadableStampGetsTheShortenedLifetime() async throws {
        let cache = cache(ScriptedFetch([.success(Data("{\"token\":\"asset-1\",\"expires_at\":\"soon\"}".utf8))]))
        try await cache.refresh()
        XCTAssertEqual(cache.imageToken(), "asset-1")
        XCTAssertEqual(cache.imageToken(now: Date().addingTimeInterval(10 * hour)), "asset-1")
        XCTAssertNil(cache.imageToken(now: Date().addingTimeInterval(AssetTokenCache.fallbackTtl + 60)))
    }

    func testClearDropsTheTokenSoTheNextSignInGetsItsOwn() async throws {
        let script = ScriptedFetch([
            .success(body("asset-1", expiresIn: 12 * hour)),
            .success(body("asset-2", expiresIn: 12 * hour)),
        ])
        let cache = cache(script)
        try await cache.refresh()
        XCTAssertEqual(cache.imageToken(), "asset-1")
        cache.clear()
        XCTAssertNil(cache.imageToken())
        try await cache.refresh()
        XCTAssertEqual(cache.imageToken(), "asset-2")
        XCTAssertEqual(script.calls, 2)
    }

    func testTheRefreshWindowOpensAnHourBeforeExpiry() {
        let margin = AssetTokenCache.refreshMargin
        XCTAssertFalse(AssetTokenCache.shouldRefresh(expiresAt: now.addingTimeInterval(2 * hour), now: now, margin: margin))
        XCTAssertTrue(AssetTokenCache.shouldRefresh(expiresAt: now.addingTimeInterval(30 * 60), now: now, margin: margin))
        XCTAssertTrue(AssetTokenCache.shouldRefresh(expiresAt: nil, now: now, margin: margin))
    }

    func testAStoreWithoutAnAssetTokenKeepsTheDeviceTokenOutOfImageUrls() {
        let defaults = UserDefaults(suiteName: "matinee.tests.assettoken")!
        defaults.removePersistentDomain(forName: "matinee.tests.assettoken")
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        store.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_abc", deviceId: "device-1", quality: nil)

        XCTAssertNil(store.imageToken())
        XCTAssertEqual(
            ArtworkLoader.assetUrl(store: store, posterPath: "/api/assets?path=cover.jpg", width: 256)?.absoluteString,
            "https://media.example/api/assets?path=cover.jpg&w=256")
    }
}
