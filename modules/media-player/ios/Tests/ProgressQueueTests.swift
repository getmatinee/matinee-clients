// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The offline report queue writes exactly what lib/offline/progressQueue.ts queues and never replays an entry the server applied

import XCTest
@testable import MatineeMediaPlayer

final class ProgressQueueTests: XCTestCase {

    func testLargeQueuesUseBatchesOfAtMost200Entries() {
        let entries = (0..<450).map { entry("file-\($0)") }
        let batches = ProgressQueue.batches(entries)
        XCTAssertEqual(batches.map { $0.count }, [200, 200, 50])
        XCTAssertEqual(batches.flatMap { $0 }, entries)
        XCTAssertTrue(ProgressQueue.batches([]).isEmpty)
    }

    private func entry(_ fileId: String, position: Double = 30, stamp: String? = nil, attempt: String = "") -> QueuedProgress {
        return QueuedProgress(
            mediaFileId: fileId, currentTimeSeconds: position,
            watched: false, paused: true, attemptId: attempt,
            clientTimestamp: stamp ?? ProgressQueue.timestamp(Date()))
    }

    private func temporaryFile() -> URL {
        return FileManager.default.temporaryDirectory
            .appendingPathComponent("native-progress-tests-" + UUID().uuidString)
            .appendingPathComponent("queue.json")
    }

    func testOneEntryMatchesTheBatchWireShapeAndCarriesNoStoppedFlag() {
        let json = entry("file-1", stamp: "2026-08-07T10:00:00.000Z").json
        XCTAssertEqual(json["media_file_id"] as? String, "file-1")
        XCTAssertEqual(json["current_time_seconds"] as? Double, 30)
        XCTAssertEqual(json["watched"] as? Bool, false)
        XCTAssertEqual(json["paused"] as? Bool, true)
        XCTAssertEqual(json["client_timestamp"] as? String, "2026-08-07T10:00:00.000Z")
        XCTAssertEqual(Set(json.keys), ["media_file_id", "current_time_seconds", "watched", "paused", "client_timestamp"])
    }

    // Reports kept for days still name their playback, so the server can tell them from the one that replaced it
    func testAnEntryKeepsTheAttemptItWasRecordedUnder() {
        let stored = entry("file-1", attempt: "attempt-1")
        XCTAssertEqual(stored.json["attempt_id"] as? String, "attempt-1")
        let queue = ProgressQueue(fileURL: temporaryFile())
        queue.enqueue(stored, scope: "owner")
        queue.enqueue(entry("file-2", attempt: "attempt-2"), scope: "owner")
        let byFile = Dictionary(uniqueKeysWithValues: queue.entries(scope: "owner").map { ($0.mediaFileId, $0.attemptId) })
        XCTAssertEqual(byFile["file-1"], "attempt-1")
        XCTAssertEqual(byFile["file-2"], "attempt-2")
    }

    func testTheBatchBodyWrapsTheEntriesUnderTheKeyTheServerBinds() {
        let body = ProgressQueue.batchBody([entry("file-1"), entry("file-2")])
        XCTAssertEqual((body["entries"] as? [[String: Any]])?.count, 2)
        XCTAssertEqual(Array(body.keys), ["entries"])
    }

    func testANewerPositionReplacesTheOlderOneForTheSameFile() {
        var document: [String: QueuedProgress] = [:]
        document = ProgressQueue.merged(document, with: entry("file-1", position: 30))
        document = ProgressQueue.merged(document, with: entry("file-1", position: 90))
        document = ProgressQueue.merged(document, with: entry("file-2", position: 5))
        XCTAssertEqual(document.count, 2)
        XCTAssertEqual(document["file-1"]?.currentTimeSeconds, 90)
    }

    func testTheTimestampIsIso8601TheServerCanParse() {
        XCTAssertEqual(
            ProgressQueue.timestamp(Date(timeIntervalSince1970: 1_800_000_000)),
            "2027-01-15T08:00:00.000Z")
    }

    func testAFlushedEntryIsGoneAndASurvivorQueuedMidFlightIsNot() {
        let queue = ProgressQueue(fileURL: temporaryFile())
        queue.enqueue(entry("file-1"), scope: "owner")
        queue.enqueue(entry("file-2"), scope: "owner")
        let batch = queue.entries(scope: "owner")
        // While the batch was in flight, file-2 moved on
        queue.enqueue(entry("file-2", position: 120, stamp: ProgressQueue.timestamp(Date().addingTimeInterval(1))), scope: "owner")
        queue.remove(batch, scope: "owner")
        XCTAssertEqual(queue.entries(scope: "owner").map { $0.mediaFileId }, ["file-2"])
        XCTAssertEqual(queue.entries(scope: "owner").first?.currentTimeSeconds, 120)
    }

    func testTheQueueSurvivesARestartThroughItsFile() {
        let file = temporaryFile()
        let original = entry("file-1", position: 42)
        ProgressQueue(fileURL: file).enqueue(original, scope: "owner")
        let reloaded = ProgressQueue(fileURL: file)
        XCTAssertEqual(reloaded.entries(scope: "owner").count, 1)
        XCTAssertEqual(reloaded.entries(scope: "owner").first, original)
    }

    func testRetentionDropsExpiredInvalidAndExcessRows() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        var document = Dictionary(uniqueKeysWithValues: (0..<502).map { index in
            ("file-\(index)", entry("file-\(index)", stamp: ProgressQueue.timestamp(now.addingTimeInterval(Double(index - 502)))))
        })
        document["old"] = entry("old", stamp: ProgressQueue.timestamp(now.addingTimeInterval(-ProgressQueue.maxAge - 1)))
        document["future"] = entry("future", stamp: ProgressQueue.timestamp(now.addingTimeInterval(3600)))
        document["invalid"] = entry("invalid", stamp: "bad-date")
        document["negative"] = entry("negative", position: -1, stamp: ProgressQueue.timestamp(now))
        document["nan"] = entry("nan", position: .nan, stamp: ProgressQueue.timestamp(now))
        let result = ProgressQueue.retained(document, now: now)
        XCTAssertEqual(result.count, 500)
        for id in ["old", "future", "invalid", "negative", "nan", "file-0", "file-1"] {
            XCTAssertNil(result[id])
        }
        XCTAssertTrue(ProgressQueue.retained(result, now: now.addingTimeInterval(ProgressQueue.maxAge + 1)).isEmpty)
    }

    func testOwnerIsolationSurvivesReloadAndAcknowledgement() {
        let file = temporaryFile()
        defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        let queue = ProgressQueue(fileURL: file)
        queue.enqueue(entry("file", position: 10), scope: "first-server\nfirst-user")
        queue.enqueue(entry("file", position: 90), scope: "second-server\nsecond-user")
        queue.remove(queue.entries(scope: "first-server\nfirst-user"), scope: "first-server\nfirst-user")
        let reopened = ProgressQueue(fileURL: file)
        XCTAssertTrue(reopened.entries(scope: "first-server\nfirst-user").isEmpty)
        XCTAssertEqual(reopened.entries(scope: "second-server\nsecond-user").first?.currentTimeSeconds, 90)
        XCTAssertTrue(reopened.entries(scope: "unknown-owner").isEmpty)
    }

    // Deleted files answer 404 forever, so keeping the entry would hold every later position back for thirty days
    func testAnEntryTheServerKeepsRefusingIsDropped() {
        for status in [400, 403, 404, 410, 422] {
            let refusal = MediaHttp.HttpError(status: status, body: #"{"error":"Media file not found"}"#)
            XCTAssertTrue(ProgressQueue.permanentRejection(refusal), "HTTP \(status)")
        }
    }

    // Proxies answer 404 while the server is down, and dropping the entry then loses the position for good
    func testAProxyRefusalKeepsTheEntry() {
        for body in ["", "<html><body>404 Not Found</body></html>", "404 page not found"] {
            XCTAssertFalse(ProgressQueue.permanentRejection(MediaHttp.HttpError(status: 404, body: body)), body)
        }
    }

    func testAnExpiredTokenTimeoutOrRateLimitKeepsTheEntry() {
        for status in [0, 401, 408, 429, 500, 503] {
            XCTAssertFalse(ProgressQueue.permanentRejection(MediaHttp.HttpError(status: status, body: "")), "HTTP \(status)")
        }
        XCTAssertFalse(ProgressQueue.permanentRejection(URLError(.notConnectedToInternet)))
    }

    func testARefusedBatchIsReplayedOldestEntryFirst() {
        let older = entry("file-1", stamp: "2026-09-07T10:00:00.000Z")
        let newer = entry("file-2", stamp: "2026-09-07T10:00:02.000Z")
        XCTAssertEqual(ProgressQueue.oldestFirst([newer, older]), [older, newer])
    }

    func testADelayedOlderFailureCannotReplaceNewerProgress() {
        let newer = entry("file", position: 90, stamp: "2026-09-07T10:01:00.000Z")
        let older = entry("file", position: 10, stamp: "2026-09-07T10:00:00.000Z")
        XCTAssertEqual(ProgressQueue.merged(["file": newer], with: older)["file"], newer)
    }
}
