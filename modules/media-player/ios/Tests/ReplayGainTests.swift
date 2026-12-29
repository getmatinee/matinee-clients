// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Native ReplayGain must answer like lib/audio/queuePolicy.ts, or a car-started queue plays at a different level than the app's

import XCTest
@testable import MatineeMediaPlayer

final class ReplayGainTests: XCTestCase {

    private func track(_ id: String, album: String = "album-1", trackGain: Double? = nil, albumGain: Double? = nil) -> Track {
        var json: [String: Any] = [
            "mediaFileId": id, "trackTitle": "Track " + id, "albumId": album, "albumTitle": "Album",
        ]
        if let trackGain = trackGain {
            json["replaygainTrackGain"] = trackGain
        }
        if let albumGain = albumGain {
            json["replaygainAlbumGain"] = albumGain
        }
        return Track.fromWeb(json)!
    }

    func testAnAlbumPlayedWholeLevelsPerAlbumAndAMixedQueuePerTrack() {
        let current = track("a1", trackGain: -8, albumGain: -4)
        let sameAlbum = [current, track("a2", albumGain: -4)]
        let mixed = [current, track("b1", album: "album-2")]
        XCTAssertEqual(ReplayGain.gainDb(queue: sameAlbum, current: current), -4)
        XCTAssertEqual(ReplayGain.gainDb(queue: mixed, current: current), -8)
        XCTAssertNil(ReplayGain.gainDb(queue: sameAlbum, current: nil))
    }

    func testAMissingGainFallsBackToTheOtherOneThenToNoLeveling() {
        let albumOnly = track("a1", albumGain: -6)
        let trackOnly = track("a1", trackGain: -6)
        let untagged = track("a1")
        XCTAssertEqual(ReplayGain.gainDb(queue: [albumOnly, track("a2", album: "album-2")], current: albumOnly), -6)
        XCTAssertEqual(ReplayGain.gainDb(queue: [trackOnly], current: trackOnly), -6)
        XCTAssertNil(ReplayGain.gainDb(queue: [untagged], current: untagged))
    }

    func testTheGainFactorAttenuatesButNeverAmplifies() {
        XCTAssertEqual(ReplayGain.factor(db: nil), 1)
        XCTAssertEqual(ReplayGain.factor(db: 0), 1)
        XCTAssertEqual(ReplayGain.factor(db: 6), 1)
        XCTAssertEqual(ReplayGain.factor(db: -6), 0.501, accuracy: 0.001)
        XCTAssertEqual(ReplayGain.factor(db: -20), 0.1, accuracy: 0.001)
    }

    func testAWebPushedGainWinsSoGainIsNeverAppliedTwice() {
        XCTAssertEqual(ReplayGain.playerVolume(volume: 1, muted: false, webGain: 0.5, nativeFactor: 0.8), 0.5)
        XCTAssertEqual(ReplayGain.playerVolume(volume: 1, muted: false, webGain: nil, nativeFactor: 0.8), 0.8)
        XCTAssertEqual(ReplayGain.playerVolume(volume: 0.5, muted: false, webGain: nil, nativeFactor: 0.5), 0.25)
        XCTAssertEqual(ReplayGain.playerVolume(volume: 1, muted: true, webGain: 0.5, nativeFactor: 0.8), 0)
    }
}
