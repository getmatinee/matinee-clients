// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Only a server that gives no answer sends the car to the downloads, and only for a short window

import XCTest
@testable import MatineeMediaPlayer

final class ServerReachabilityTests: XCTestCase {

    func testOnlyMissingAnswersCountAsOffline() {
        let offline: [Error] = [
            URLError(.notConnectedToInternet),
            URLError(.timedOut),
            URLError(.cannotConnectToHost),
            MediaHttp.HttpError(status: 502, body: "<html>Bad Gateway</html>"),
            MediaHttp.HttpError(status: 503, body: ""),
            MediaHttp.HttpError(status: 504, body: "upstream timed out"),
        ]
        for error in offline {
            XCTAssertTrue(OfflineLibrary.unreachable(error), "\(error)")
        }
        let answered: [Error] = [
            MediaHttp.HttpError(status: 401, body: "{\"error\":\"Unauthorized\"}"),
            MediaHttp.HttpError(status: 404, body: "<html>Not Found</html>"),
            MediaHttp.HttpError(status: 500, body: "{\"error\":\"Database error\"}"),
            MediaHttp.HttpError(status: 503, body: "{\"error\":\"Maintenance\"}"),
            MediaHttp.HttpError(status: 0, body: "No server session available"),
            CancellationError(),
        ]
        for error in answered {
            XCTAssertFalse(OfflineLibrary.unreachable(error), "\(error)")
        }
    }

    func testOneFailureSkipsTheServerForTheWindowAndAnyAnswerEndsIt() {
        var now = Date(timeIntervalSince1970: 1_000)
        let reachability = ServerReachability(clock: { now }, hasNetwork: { true })
        XCTAssertFalse(reachability.assumeOffline())
        reachability.failed()
        XCTAssertTrue(reachability.assumeOffline())
        now = now.addingTimeInterval(ServerReachability.offlineSeconds - 1)
        XCTAssertTrue(reachability.assumeOffline())
        now = now.addingTimeInterval(2)
        XCTAssertFalse(reachability.assumeOffline(), "the server is asked again once the window has passed")
        reachability.failed()
        reachability.answered()
        XCTAssertFalse(reachability.assumeOffline())
    }

    func testNoNetworkSkipsTheServerWithoutAFailure() {
        var network = false
        let reachability = ServerReachability(hasNetwork: { network })
        XCTAssertTrue(reachability.assumeOffline())
        network = true
        XCTAssertFalse(reachability.assumeOffline())
    }

    func testAnAttemptWithoutAnAnswerFallsBackAndTheNextOneDoesNotAskAgain() async throws {
        var now = Date(timeIntervalSince1970: 1_000)
        let reachability = ServerReachability(clock: { now }, hasNetwork: { true })
        var calls = 0
        let unreachable: () async throws -> String = {
            calls += 1
            throw URLError(.notConnectedToInternet)
        }
        let first = try await reachability.attempt(unreachable)
        XCTAssertNil(first)
        let second = try await reachability.attempt(unreachable)
        XCTAssertNil(second)
        XCTAssertEqual(calls, 1, "the window skips the server call")

        now = now.addingTimeInterval(ServerReachability.offlineSeconds)
        let answer = try await reachability.attempt { () async throws -> String in
            calls += 1
            return "items"
        }
        XCTAssertEqual(answer, "items")
        XCTAssertEqual(calls, 2)
        XCTAssertFalse(reachability.assumeOffline())
    }

    func testATokenRequestWithoutAnAnswerEndsTheAttemptBeforeTheBrowseCall() async throws {
        let reachability = ServerReachability(hasNetwork: { true })
        let tokens = AssetTokenCache(fetch: { throw URLError(.timedOut) })
        var browsed = 0
        let answer = try await reachability.attempt { () async throws -> String in
            try await tokens.refresh()
            browsed += 1
            return "items"
        }
        XCTAssertNil(answer)
        XCTAssertEqual(browsed, 0, "one silent server costs one timeout")
        XCTAssertTrue(reachability.assumeOffline())
    }

    func testARefusalIsThrownAndKeepsAskingTheServer() async {
        let reachability = ServerReachability(hasNetwork: { true })
        for status in [401, 404] {
            do {
                _ = try await reachability.attempt { () async throws -> String in
                    throw MediaHttp.HttpError(status: status, body: "{\"error\":\"refused\"}")
                }
                XCTFail("a \(status) must reach the caller")
            } catch {
                XCTAssertEqual((error as? MediaHttp.HttpError)?.status, status)
            }
            XCTAssertFalse(reachability.assumeOffline(), "a \(status) is an answer")
        }
    }
}
