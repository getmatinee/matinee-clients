// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Each account keeps its own last position per audiobook, bounded to the newest books and readable whatever is on disk

import XCTest
@testable import MatineeMediaPlayer

final class PositionMemoryTests: XCTestCase {

    private func position(_ fileId: String, seconds: Double = 30, at: Double = 1_800_000_000_000) -> RememberedPosition {
        return RememberedPosition(mediaFileId: fileId, positionSeconds: seconds, watched: false, at: at)
    }

    private func temporaryFile() -> URL {
        return FileManager.default.temporaryDirectory
            .appendingPathComponent("position-memory-tests-" + UUID().uuidString)
            .appendingPathComponent("memory.json")
    }

    func testANewPositionReplacesTheOlderOneOfTheSameAudiobook() {
        var document: [String: RememberedPosition] = [:]
        document = PositionMemory.merged(document, albumId: "book-1", with: position("chapter-1", seconds: 30, at: 1_000))
        document = PositionMemory.merged(document, albumId: "book-2", with: position("other", seconds: 5, at: 1_500))
        document = PositionMemory.merged(document, albumId: "book-1", with: position("chapter-2", seconds: 90, at: 2_000))
        XCTAssertEqual(document.count, 2)
        XCTAssertEqual(document["book-1"], position("chapter-2", seconds: 90, at: 2_000))
        XCTAssertEqual(document["book-2"], position("other", seconds: 5, at: 1_500))
    }

    func testTwoAccountsNeverSeeEachOthersPosition() {
        let file = temporaryFile()
        defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        let memory = PositionMemory(fileURL: file)
        memory.record(position("chapter-1", seconds: 10), albumId: "book", scope: "first-server\nfirst-user")
        memory.record(position("chapter-9", seconds: 90), albumId: "book", scope: "second-server\nsecond-user")
        for store in [memory, PositionMemory(fileURL: file)] {
            XCTAssertEqual(store.position(albumId: "book", scope: "first-server\nfirst-user")?.positionSeconds, 10)
            XCTAssertEqual(store.position(albumId: "book", scope: "second-server\nsecond-user")?.positionSeconds, 90)
            XCTAssertNil(store.position(albumId: "book", scope: "first-server\nsecond-user"))
        }
    }

    func testThe101stAudiobookDropsTheOneHeardLongestAgo() {
        var document: [String: RememberedPosition] = [:]
        for index in 0..<PositionMemory.maxAudiobooks {
            document = PositionMemory.merged(
                document, albumId: "book-\(index)", with: position("file-\(index)", at: index == 50 ? 1 : Double(1_000 + index)))
        }
        XCTAssertEqual(document.count, 100)
        document = PositionMemory.merged(document, albumId: "book-1", with: position("file-1", at: 4_000))
        XCTAssertEqual(document.count, 100)
        document = PositionMemory.merged(document, albumId: "book-new", with: position("file-new", at: 5_000))
        XCTAssertEqual(document.count, 100)
        XCTAssertNil(document["book-50"])
        XCTAssertNotNil(document["book-0"])
        XCTAssertNotNil(document["book-new"])
    }

    func testACorruptStoredDocumentReadsAsEmpty() throws {
        let corrupt = [
            "",
            "not json",
            "[1,2,3]",
            #"{"version":2,"scopes":{"owner":{}}}"#,
            #"{"version":1,"scopes":{"owner":"text"}}"#,
            #"{"version":1,"scopes":{"owner":{"book":{"mediaFileId":"f","positionSeconds":"ten","watched":false,"at":1}}}}"#,
        ]
        for bytes in corrupt {
            XCTAssertTrue(PositionMemory.decoded(Data(bytes.utf8)).values.allSatisfy { $0.isEmpty }, bytes)
        }
        let file = temporaryFile()
        defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(#"{"version":1,"scopes":"#.utf8).write(to: file)
        let memory = PositionMemory(fileURL: file)
        XCTAssertNil(memory.position(albumId: "book", scope: "owner"))
        memory.record(position("chapter-1", seconds: 42), albumId: "book", scope: "owner")
        XCTAssertEqual(PositionMemory(fileURL: file).position(albumId: "book", scope: "owner"), position("chapter-1", seconds: 42))
    }
}
