// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The player locks to both landscape sides, an iPhone returns to portrait after it, and an iPad keeps rotating freely

import XCTest
import UIKit
@testable import MatineePhoneSystem

final class OrientationLockTests: XCTestCase {

    private let declared: UIInterfaceOrientationMask = [.portrait, .landscapeLeft, .landscapeRight]

    func testThePlayerLockKeepsBothLandscapeSides() {
        for idiom in [UIUserInterfaceIdiom.phone, .pad] {
            XCTAssertEqual(OrientationLock.mask(for: .landscape, idiom: idiom, declared: declared), .landscape)
        }
    }

    func testPortraitIsPortraitOnlyOnIPhoneAndFreeOnIPad() {
        XCTAssertEqual(OrientationLock.mask(for: .portrait, idiom: .phone, declared: declared), .portrait)
        XCTAssertEqual(OrientationLock.mask(for: .portrait, idiom: .pad, declared: .all), .all)
    }

    func testWithoutALockTheInfoPlistOrientationsApply() {
        XCTAssertEqual(OrientationLock.mask(for: .free, idiom: .phone, declared: declared), declared)
    }

    func testTheDeclaredMaskPrefersTheIPadKeyOnIPad() {
        let info: [String: Any] = [
            "UISupportedInterfaceOrientations": ["UIInterfaceOrientationPortrait"],
            "UISupportedInterfaceOrientations~ipad": [
                "UIInterfaceOrientationPortrait", "UIInterfaceOrientationPortraitUpsideDown",
                "UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight",
            ],
        ]
        XCTAssertEqual(OrientationLock.declaredMask(idiom: .phone, info: info), .portrait)
        XCTAssertEqual(OrientationLock.declaredMask(idiom: .pad, info: info), .all)
        XCTAssertEqual(OrientationLock.declaredMask(idiom: .pad, info: ["UISupportedInterfaceOrientations": ["UIInterfaceOrientationLandscapeLeft"]]), .landscapeLeft)
        XCTAssertEqual(OrientationLock.declaredMask(idiom: .phone, info: nil), .allButUpsideDown)
    }
}
