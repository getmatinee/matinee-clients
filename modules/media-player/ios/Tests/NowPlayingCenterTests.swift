// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Remote commands reach the music engine only while the lock screen shows its item, since a video registers its own targets beside them

import XCTest
import MediaPlayer
@testable import MatineeMediaPlayer

final class NowPlayingCenterTests: XCTestCase {

    func testAVideoOnTheLockScreenAnswersTheRemoteCommandsAlone() {
        XCTAssertFalse(NowPlayingCenter.showsOwnItem([MPMediaItemPropertyTitle: "Film"], title: "Song"))
        XCTAssertFalse(NowPlayingCenter.showsOwnItem([MPMediaItemPropertyTitle: ""], title: "Song"))
        XCTAssertFalse(NowPlayingCenter.showsOwnItem([MPMediaItemPropertyTitle: "Film"], title: nil))
    }

    func testTheMusicItemOrAnEmptyLockScreenLetsTheEngineAnswer() {
        XCTAssertTrue(NowPlayingCenter.showsOwnItem([MPMediaItemPropertyTitle: "Song"], title: "Song"))
        XCTAssertTrue(NowPlayingCenter.showsOwnItem([:], title: "Song"))
        XCTAssertTrue(NowPlayingCenter.showsOwnItem(nil, title: nil))
    }
}
