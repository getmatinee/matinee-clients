// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Every attached listener hears the engine, so the JS module and a CarPlay scene never take the events from each other

import XCTest
@testable import MatineeMediaPlayer

private final class RecordingListener: PlaybackListener {

    var states: [[String: Any]] = []
    var sleeps = 0
    var favorites: [(String, Bool)] = []

    func playbackStateChanged(_ state: [String: Any]) {
        states.append(state)
    }

    func playbackSleepElapsed() {
        sleeps += 1
    }

    func playbackFavoriteChanged(_ mediaFileId: String, favorite: Bool) {
        favorites.append((mediaFileId, favorite))
    }
}

final class PlaybackListenersTests: XCTestCase {

    func testASecondListenerDoesNotTakeTheEventsFromTheFirst() {
        let listeners = PlaybackListeners()
        let module = RecordingListener()
        let car = RecordingListener()
        listeners.add(module)
        listeners.add(car)

        listeners.forEach { $0.playbackStateChanged(["index": 2]) }
        listeners.forEach { $0.playbackSleepElapsed() }
        listeners.forEach { $0.playbackFavoriteChanged("file", favorite: true) }

        for listener in [module, car] {
            XCTAssertEqual(listener.states.count, 1)
            XCTAssertEqual(listener.states.first?["index"] as? Int, 2)
            XCTAssertEqual(listener.sleeps, 1)
            XCTAssertEqual(listener.favorites.first?.0, "file")
        }
    }

    func testARemovedOrReleasedListenerHearsNothingMore() {
        let listeners = PlaybackListeners()
        let removed = RecordingListener()
        weak var releasedRef: RecordingListener?
        // The handed-over listener can sit in an autorelease pool, so it only goes once the pool drains
        autoreleasepool {
            let released = RecordingListener()
            releasedRef = released
            listeners.add(released)
        }
        listeners.add(removed)
        listeners.remove(removed)

        var heard = 0
        listeners.forEach { _ in heard += 1 }
        XCTAssertNil(releasedRef)
        XCTAssertEqual(heard, 0)
        XCTAssertTrue(removed.states.isEmpty)
    }
}
