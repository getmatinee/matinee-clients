// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Kids mode in the car hides exactly what kidsAllowsMedia hides in the app, case by case from src/offline/kidsPolicy.test.ts

import XCTest
@testable import MatineeMediaPlayer

final class KidsPolicyTests: XCTestCase {

    private static let active: [String: Any] = ["profileEnabled": true, "active": true, "maxAge": 12, "libraryIds": ["kids-lib"]]

    private func policy(_ changes: [String: Any]) -> Any {
        return KidsPolicyTests.active.merging(changes) { _, new in new }
    }

    func testKidsModeFollowsTheServerPredicateForLibraryAgeAndAudio() {
        let cases: [(String, Any?, String, String?, Double?, Bool)] = [
            ("everything shows while kids mode is off", policy(["active": false]), "movie", "adult-lib", 18, true),
            ("no stored policy means kids mode was never seen on", NSNull(), "movie", nil, nil, true),
            ("a film under the age limit in a kids library shows", KidsPolicyTests.active, "movie", "kids-lib", 6, true),
            ("the age limit itself is allowed", KidsPolicyTests.active, "tv_series", "kids-lib", 12, true),
            ("a film over the age limit is hidden", KidsPolicyTests.active, "movie", "kids-lib", 16, false),
            ("a video without a known certification is hidden", KidsPolicyTests.active, "documentary", "kids-lib", nil, false),
            ("music needs no certification inside a kids library", KidsPolicyTests.active, "music", "kids-lib", nil, true),
            ("an audiobook outside the kids libraries is hidden", KidsPolicyTests.active, "audiobook", "adult-lib", nil, false),
            ("a download with no known library is hidden", KidsPolicyTests.active, "music", nil, 0, false),
            ("an empty library id counts as unknown", KidsPolicyTests.active, "music", "", 0, false),
            ("without a known age limit every video is hidden", policy(["maxAge": NSNull()]), "movie", "kids-lib", 0, false),
            ("an account whose kids mode is not known yet hides even music in a kids library",
             policy(["active": false, "pending": true]), "music", "kids-lib", nil, false),
        ]
        for (name, value, mediaType, libraryId, age, expected) in cases {
            XCTAssertEqual(
                KidsPolicy.parse(value).allows(mediaType: mediaType, libraryId: libraryId, certificationAge: age), expected, name)
        }
    }

    func testTheValueTheBridgeHandsOverParsesLikeTheAppReadsIt() {
        let bridged = KidsPolicy.parse(["active": true, "maxAge": 9.0, "libraryIds": ["kids-lib", 7, NSNull()], "pending": false])
        XCTAssertEqual(bridged, KidsPolicy(active: true, maxAge: 9, libraryIds: ["kids-lib"], pending: false))
        XCTAssertEqual(KidsPolicy.parse(nil), .unrestricted)
        XCTAssertEqual(KidsPolicy.parse("kids"), .unrestricted)
        XCTAssertEqual(KidsPolicy.parse(["maxAge": Double.infinity]).maxAge, nil)
        XCTAssertEqual(KidsPolicy.parse(KidsPolicy.unknown.json), .unknown)
        XCTAssertEqual(KidsPolicy.parse(bridged.json), bridged, "the stored shape reads back as the same policy")
    }
}
