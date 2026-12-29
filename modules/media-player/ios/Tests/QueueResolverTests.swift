// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What /api/car/resolve answers, turned into a queue

import XCTest
@testable import MatineeMediaPlayer

final class QueueResolverTests: XCTestCase {

    private func response(startIndex: Any, rows: Int, mediaType: String = "music") -> [String: Any] {
        let tracks = (0..<rows).map { index -> [String: Any] in
            return [
                "media_file_id": "file-\(index)",
                "track_title": "Chapter \(index)",
                "album_id": "album-1",
                "album_title": "Album",
            ]
        }
        return [
            "media_type": mediaType,
            "start_index": startIndex,
            "start_time_seconds": 42.5,
            "tracks": tracks,
        ]
    }

    func testTheResumePositionSurvivesTheRoundTrip() {
        let resolved = QueueResolver.parse(response(startIndex: 2, rows: 5, mediaType: "audiobook"))
        XCTAssertEqual(resolved.tracks.count, 5)
        XCTAssertEqual(resolved.startIndex, 2)
        XCTAssertEqual(resolved.startTimeSeconds, 42.5)
        XCTAssertTrue(resolved.tracks[0].isAudiobook)
    }

    func testAStartIndexOutsideTheListFallsBackToTheBeginning() {
        XCTAssertEqual(QueueResolver.parse(response(startIndex: 9, rows: 3)).startIndex, 0)
        XCTAssertEqual(QueueResolver.parse(response(startIndex: -1, rows: 3)).startIndex, 0)
    }

    func testAnEmptyAnswerIsAnEmptyQueue() {
        let resolved = QueueResolver.parse(["media_type": "music", "tracks": []])
        XCTAssertTrue(resolved.tracks.isEmpty)
        XCTAssertEqual(resolved.startIndex, 0)
        XCTAssertEqual(resolved.startTimeSeconds, 0)
    }
}
