// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Audio session configuration and interruption rules, where a resume the system did not offer would start a book in a pocket

import XCTest
import AVFoundation
@testable import MatineeMediaPlayer

final class AudioSessionPolicyTests: XCTestCase {

    func testABookRoutesAsSpokenAudioAndMusicDoesNot() {
        XCTAssertEqual(AudioSessionPolicy.forMediaType("audiobook").mode, .spokenAudio)
        XCTAssertEqual(AudioSessionPolicy.forMediaType("music").mode, .default)
    }

    func testEverythingClaimsTheLongFormRoutingPolicyACarExpects() {
        XCTAssertEqual(AudioSessionPolicy.forMediaType("audiobook").routeSharing, .longFormAudio)
        XCTAssertEqual(AudioSessionPolicy.forMediaType("music").routeSharing, .longFormAudio)
    }

    func testOnlyAnOfferedResumeAfterAnInterruptionStartsPlaybackAgain() {
        XCTAssertTrue(AudioSessionPolicy.shouldResume(after: .shouldResume, wasPlaying: true))
        XCTAssertFalse(AudioSessionPolicy.shouldResume(after: .shouldResume, wasPlaying: false))
        XCTAssertFalse(AudioSessionPolicy.shouldResume(after: [], wasPlaying: true))
    }

    func testASessionTheVideoPlayerLeftBehindIsConfiguredAgain() {
        let music = AudioSessionPolicy.forMediaType("music")
        XCTAssertTrue(music.isApplied(category: .playback, mode: .default, routeSharing: .longFormAudio, options: []))
        XCTAssertFalse(music.isApplied(category: .playback, mode: .moviePlayback, routeSharing: .default, options: []))
        XCTAssertFalse(music.isApplied(category: .playback, mode: .default, routeSharing: .longFormAudio, options: [.mixWithOthers]))
        XCTAssertFalse(music.isApplied(category: .ambient, mode: .default, routeSharing: .longFormAudio, options: []))
        XCTAssertFalse(AudioSessionPolicy.forMediaType("audiobook").isApplied(
            category: .playback, mode: .default, routeSharing: .longFormAudio, options: []))
    }

    func testAnUnpluggedCablePausesAndAnAddedRouteDoesNot() {
        XCTAssertTrue(AudioSessionPolicy.shouldPause(on: .oldDeviceUnavailable))
        XCTAssertFalse(AudioSessionPolicy.shouldPause(on: .newDeviceAvailable))
        XCTAssertFalse(AudioSessionPolicy.shouldPause(on: .categoryChange))
    }
}
