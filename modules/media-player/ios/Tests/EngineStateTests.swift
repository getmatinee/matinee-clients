// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// State event rules for isPlaying, bridge crossings and the two shuffle sources, which fail as a flashing play button

import XCTest
@testable import MatineeMediaPlayer

final class EngineStateTests: XCTestCase {

    func testProgressWaitsForTheIncomingSourceAndDoesNotCallBufferingAPause() {
        XCTAssertNil(EngineState.progressPaused(sourceFileId: "a", currentFileId: "b", opening: true, expired: false, ready: true, playing: false, playIntent: false))
        XCTAssertNil(EngineState.progressPaused(sourceFileId: "a", currentFileId: "b", opening: false, expired: false, ready: true, playing: true, playIntent: true))
        XCTAssertNil(EngineState.progressPaused(sourceFileId: "b", currentFileId: "b", opening: false, expired: false, ready: true, playing: false, playIntent: true))
        XCTAssertNil(EngineState.progressPaused(sourceFileId: "b", currentFileId: "b", opening: false, expired: false, ready: false, playing: false, playIntent: false))
        XCTAssertNil(EngineState.progressPaused(sourceFileId: "b", currentFileId: "b", opening: false, expired: true, ready: true, playing: false, playIntent: false))
        XCTAssertEqual(EngineState.progressPaused(sourceFileId: "b", currentFileId: "b", opening: false, expired: false, ready: true, playing: true, playIntent: true), false)
        XCTAssertEqual(EngineState.progressPaused(sourceFileId: "b", currentFileId: "b", opening: false, expired: false, ready: true, playing: false, playIntent: false), true)
    }

    func testOnlyTheSelectedLiveSourceCanBeReusedByPlayOrAQueueReorder() {
        let cases: [(String?, String?, Bool, Bool, Bool, Bool)] = [
            ("a", "a", false, false, false, true),
            ("a", "a", false, true, false, false),
            ("a", "a", false, false, true, false),
            ("a", "b", false, false, false, false),
            ("a", "a", true, false, false, false),
            (nil, "a", false, false, false, false),
            (nil, nil, false, false, false, false),
        ]
        for (source, selected, opening, expired, failed, reusable) in cases {
            XCTAssertEqual(EngineState.canReuseSource(
                sourceFileId: source, currentFileId: selected, opening: opening,
                expired: expired, failed: failed), reusable)
        }
    }

    private func state(
        playIntent: Bool = true, opening: Bool = false, waitingToPlay: Bool = false,
        index: Int = 0, position: Double = 10, duration: Double = 120,
        repeatMode: QueueRepeatMode = .off, display: String = "off", queueShuffled: Bool = false
    ) -> EngineState {
        return EngineState.derive(
            playIntent: playIntent, opening: opening, waitingToPlay: waitingToPlay,
            index: index, positionSeconds: position, durationSeconds: duration,
            repeatMode: repeatMode, displayShuffleMode: display, queueShuffled: queueShuffled)
    }

    func testABufferingStallKeepsThePlayButtonPlaying() {
        let stalled = state(playIntent: true, waitingToPlay: true)
        XCTAssertTrue(stalled.isPlaying)
        XCTAssertTrue(stalled.loading)
        let paused = state(playIntent: false, waitingToPlay: false)
        XCTAssertFalse(paused.isPlaying)
        XCTAssertFalse(paused.loading)
    }

    func testASeekChangesThePositionButNeverFlipsIsPlaying() {
        let before = state(position: 10)
        let after = state(waitingToPlay: true, position: 80)
        XCTAssertEqual(before.isPlaying, after.isPlaying)
        XCTAssertTrue(EngineState.shouldEmit(previous: before, next: after, failed: false))
    }

    func testAnUnchangedPayloadIsNotReEmitted() {
        XCTAssertFalse(EngineState.shouldEmit(previous: state(), next: state(), failed: false))
        XCTAssertTrue(EngineState.shouldEmit(previous: nil, next: state(), failed: false))
        XCTAssertTrue(EngineState.shouldEmit(previous: state(), next: state(playIntent: false), failed: false))
    }

    func testAFailureAlwaysGoesThroughEvenWhenNothingElseChanged() {
        XCTAssertTrue(EngineState.shouldEmit(previous: state(), next: state(), failed: true))
    }

    func testWebShuffleModeNeverReordersTheQueue() {
        for mode in ["off", "album", "all"] {
            XCTAssertFalse(EngineState.queueShuffle(afterWebMode: mode))
        }
    }

    func testTheCarToggleReportsAsShuffleAllAndTheWebModeSurvivesOtherwise() {
        XCTAssertEqual(EngineState.effectiveShuffleMode(display: "off", queueShuffled: true), "all")
        XCTAssertEqual(EngineState.effectiveShuffleMode(display: "album", queueShuffled: false), "album")
        XCTAssertEqual(EngineState.effectiveShuffleMode(display: "all", queueShuffled: false), "all")
        XCTAssertEqual(EngineState.effectiveShuffleMode(display: "off", queueShuffled: false), "off")
    }

    func testThePayloadCarriesBothModesForTheProviderRoundTrip() {
        let json = state(repeatMode: .all, display: "album").json
        XCTAssertEqual(json["repeatMode"] as? String, "all")
        XCTAssertEqual(json["shuffleMode"] as? String, "album")
        XCTAssertEqual(json["isPlaying"] as? Bool, true)
    }

    func testANegativeIndexIsClampedLikeTheOldSnapshotDid() {
        XCTAssertEqual(state(index: -1).index, 0)
    }
}
