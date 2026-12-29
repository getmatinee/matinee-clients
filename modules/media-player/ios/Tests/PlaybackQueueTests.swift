// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What follows an entry and where skips land, so a head unit never hits a dead button and a spent queue never silently restarts

import XCTest
@testable import MatineeMediaPlayer

final class PlaybackQueueTests: XCTestCase {

    private func queue(count: Int, startIndex: Int = 0) -> PlaybackQueue {
        var queue = PlaybackQueue()
        queue.replace(tracks: (0..<count).map { PlaybackQueueTests.track(String($0)) }, startIndex: startIndex)
        return queue
    }

    private static func track(_ id: String) -> Track {
        return Track.fromWeb(["mediaFileId": id, "trackTitle": "Track " + id, "albumId": "album", "albumTitle": "Album"])!
    }

    func testAFinishedTrackMovesOnAndTheLastOneEndsTheQueue() {
        let three = queue(count: 3)
        XCTAssertEqual(three.successor(of: 0), 1)
        XCTAssertNil(three.successor(of: 2))
    }

    func testRepeatAllWrapsAndRepeatOnePlaysTheSameEntryAgain() {
        var three = queue(count: 3)
        three.repeatMode = .all
        XCTAssertEqual(three.successor(of: 2), 0)
        three.repeatMode = .one
        XCTAssertEqual(three.successor(of: 2), 2)
    }

    func testRepeatOneAndTrackSleepRetainTheItemAtItsEnd() {
        for mode in [QueueRepeatMode.off, .all, .one] {
            XCTAssertTrue(PlaybackQueue.holdsCurrentAtEnd(repeatMode: mode, sleepAtTrackEnd: true))
            XCTAssertEqual(
                PlaybackQueue.holdsCurrentAtEnd(repeatMode: mode, sleepAtTrackEnd: false), mode == .one)
        }
    }

    func testAMissingTrackHandsOverToTheNextOneWithAFile() {
        var three = queue(count: 3)
        XCTAssertEqual(three.nextPlayable(after: 0, missing: ["0"]), 1)
        XCTAssertEqual(three.nextPlayable(after: 0, missing: ["0", "1"]), 2)
        XCTAssertNil(three.nextPlayable(after: 2, missing: ["2"]))
        three.repeatMode = .one
        XCTAssertEqual(three.nextPlayable(after: 1, missing: ["1"]), 2)
        XCTAssertNil(three.nextPlayable(after: 2, missing: ["2"]))
        three.repeatMode = .all
        XCTAssertEqual(three.nextPlayable(after: 2, missing: ["2"]), 0)
        XCTAssertEqual(three.nextPlayable(after: 2, missing: ["2", "0"]), 1)
        XCTAssertNil(three.nextPlayable(after: 1, missing: ["0", "1", "2"]))
        XCTAssertNil(PlaybackQueue().nextPlayable(after: 0, missing: []))
    }

    func testTheSkipButtonsWrapEvenWithRepeatOff() {
        let three = queue(count: 3)
        XCTAssertEqual(three.skipForwardTarget(from: 2), 0)
        XCTAssertEqual(three.skipBackTarget(from: 0, positionSeconds: 0), SkipBackTarget.move(2))
    }

    func testPastTheFirstFewSecondsTheBackButtonRestarts() {
        let three = queue(count: 3, startIndex: 1)
        XCTAssertEqual(three.skipBackTarget(from: 1, positionSeconds: 0.5), SkipBackTarget.move(0))
        XCTAssertEqual(three.skipBackTarget(from: 1, positionSeconds: 12), SkipBackTarget.restart)
    }

    func testAnEmptyQueueHasNoTargetAtAll() {
        let empty = PlaybackQueue()
        XCTAssertNil(empty.successor(of: 0))
        XCTAssertNil(empty.skipForwardTarget(from: 0))
        XCTAssertNil(empty.skipBackTarget(from: 0, positionSeconds: 0))
    }

    func testShufflingKeepsThePlayingEntryFirstAndCoversEveryOther() {
        var ten = queue(count: 10, startIndex: 4)
        ten.setShuffled(true)
        XCTAssertEqual(ten.order.first, 4)
        XCTAssertEqual(Set(ten.order), Set(0..<10))
        XCTAssertNotNil(ten.successor(of: 4))

        ten.setShuffled(false)
        XCTAssertEqual(ten.order, Array(0..<10))
        XCTAssertEqual(ten.successor(of: 4), 5)
    }

    func testShufflingASingleEntryQueueChangesNothing() {
        var one = queue(count: 1)
        one.setShuffled(true)
        XCTAssertEqual(one.order, [0])
        XCTAssertNil(one.successor(of: 0))
    }

    func testASavedIndexTheQueueCannotHoldIsClampedToItsEnds() {
        XCTAssertEqual(queue(count: 3, startIndex: 7).index, 2)
        XCTAssertEqual(queue(count: 3, startIndex: -2).index, 0)
        XCTAssertEqual(queue(count: 0, startIndex: 4).index, 0)
    }

    func testASeekInFlightReportsItsTargetAndTheLandedPlayerItsOwn() {
        XCTAssertEqual(PlaybackQueue.reportedPosition(player: 0, pendingSeek: 73.5), 73.5)
        XCTAssertEqual(PlaybackQueue.reportedPosition(player: 12, pendingSeek: -1), 0)
        XCTAssertEqual(PlaybackQueue.reportedPosition(player: 12, pendingSeek: nil), 12)
        XCTAssertEqual(PlaybackQueue.reportedPosition(player: .nan, pendingSeek: nil), 0)
        XCTAssertEqual(PlaybackQueue.reportedPosition(player: -3, pendingSeek: nil), 0)
    }
}
