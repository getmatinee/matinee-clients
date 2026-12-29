// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Headers every native API call carries, where a missing device id silently breaks kids mode and the "who is playing" view

import XCTest
@testable import MatineeMediaPlayer

final class MediaHttpTests: XCTestCase {

    func testEveryCallIdentifiesTheDevice() {
        let headers = MediaHttp.headers(token: "mtk_token", deviceId: "device-1", accept: "application/json")
        XCTAssertEqual(headers["X-Matinee-Device"], "device-1")
        XCTAssertEqual(headers["Authorization"], "Bearer mtk_token")
        XCTAssertEqual(headers["Accept"], "application/json")
    }

    func testMissingValuesAreOmittedRatherThanSentEmpty() {
        let headers = MediaHttp.headers(token: "", deviceId: "", accept: nil)
        XCTAssertNil(headers["X-Matinee-Device"])
        XCTAssertNil(headers["Authorization"])
        XCTAssertNil(headers["Accept"])
    }

    func testOnlyMatineesOwnJsonRefusalIsPermanent() {
        XCTAssertTrue(MediaHttp.permanentRejection(404, body: Data(#"{"error":"Media file not found"}"#.utf8)))
        XCTAssertTrue(MediaHttp.permanentRejection(422, body: Data(#"{"code":"x","error":"Invalid"}"#.utf8)))
    }

    // Proxies in front of a stopped server answer with their own page, and the server takes the request once it is back
    func testAProxyPageIsNeverPermanent() {
        XCTAssertFalse(MediaHttp.permanentRejection(404, body: Data("<html><body>404 Not Found</body></html>".utf8)))
        XCTAssertFalse(MediaHttp.permanentRejection(404, body: Data("404 page not found".utf8)))
        XCTAssertFalse(MediaHttp.permanentRejection(404, body: Data()))
        XCTAssertFalse(MediaHttp.permanentRejection(404, body: Data(#"{"message":"no route"}"#.utf8)))
    }

    func testAProxyWithoutItsServerCountsAsOutOfReachWhileABusyServerDoesNot() {
        for code in [502, 503, 504] {
            XCTAssertTrue(MediaHttp.gatewayDown(code, body: Data("<html>Bad Gateway</html>".utf8)), "HTTP \(code)")
        }
        XCTAssertFalse(MediaHttp.gatewayDown(503, body: Data(#"{"error":"Server is busy","code":"player.serverBusy"}"#.utf8)))
        XCTAssertFalse(MediaHttp.gatewayDown(500, body: Data()))
    }

    func testAMatineeRefusalThatIsRetriedStaysRetried() {
        for code in [401, 408, 429, 500] {
            XCTAssertFalse(MediaHttp.permanentRejection(code, body: Data(#"{"error":"x"}"#.utf8)), "HTTP \(code)")
        }
    }
}
