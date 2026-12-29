// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Download end, auth retry, failure reason, stored path and original-transfer rules, all of which Android mirrors

import XCTest
@testable import MatineeDownloads
@testable import MatineeMediaPlayer

final class DownloadCoreTests: XCTestCase {

    func testAnExpiredTokenAndThrottlingAreRetriedLater() {
        for code in [401, 408, 429] {
            XCTAssertFalse(MediaHttp.rejectedForGood(code), "HTTP \(code)")
        }
    }

    func testOtherClientErrorsEndTheJob() {
        for code in [400, 403, 404, 409, 410, 422] {
            XCTAssertTrue(MediaHttp.rejectedForGood(code), "HTTP \(code)")
        }
        XCTAssertFalse(MediaHttp.rejectedForGood(200))
        XCTAssertFalse(MediaHttp.rejectedForGood(503))
    }

    func testOnlyAnUnauthorizedAnswerCountsAsAnAuthFailure() {
        XCTAssertTrue(MediaHttp.authFailure(401))
        for code in [403, 404, 429, 500] {
            XCTAssertFalse(MediaHttp.authFailure(code), "HTTP \(code)")
        }
    }

    // Without a bound the poll leg retries an expired token for four hours under a background task
    func testRepeatedAuthFailuresEndTheJobInsteadOfPolling() {
        XCTAssertFalse(DownloadCore.authRetryExhausted(1))
        XCTAssertTrue(DownloadCore.authRetryExhausted(DownloadCore.authAttemptLimit))
        XCTAssertTrue(DownloadCore.authRetryExhausted(DownloadCore.authAttemptLimit + 1))
        XCTAssertLessThanOrEqual(DownloadCore.authAttemptLimit, 3)
    }

    func testAServerOutOfReachParksTheJobAfterTwoMinutes() {
        XCTAssertFalse(DownloadCore.pollGivesUpOnServer(0))
        XCTAssertFalse(DownloadCore.pollGivesUpOnServer(DownloadCore.unreachableMaxSeconds - 1))
        XCTAssertTrue(DownloadCore.pollGivesUpOnServer(DownloadCore.unreachableMaxSeconds))
    }

    func testOnlyNetworkFailuresCountAsTheServerOutOfReach() {
        XCTAssertEqual(DownloadCore.failureReason(NSError(domain: NSURLErrorDomain, code: NSURLErrorCannotConnectToHost)), DownloadJob.reasonNetwork)
        XCTAssertNotEqual(DownloadCore.failureReason(NSError(domain: NSURLErrorDomain, code: NSURLErrorBadServerResponse)), DownloadJob.reasonNetwork)
    }

    func testAFileWithoutARenderIsTransferredAsItIs() {
        XCTAssertTrue(DownloadCore.transfersOriginal(state: "none", prepareUrl: ""))
        XCTAssertFalse(DownloadCore.transfersOriginal(state: "none", prepareUrl: "https://server.test/api/downloads/prepare"))
        XCTAssertFalse(DownloadCore.transfersOriginal(state: "processing", prepareUrl: ""))
        XCTAssertFalse(DownloadCore.transfersOriginal(state: "failed", prepareUrl: ""))
    }

    private let documents = "/var/mobile/Containers/Data/Application/NEW-UUID/Documents"

    // An app update moves the container, and an absolute path in jobs.json would point into the old one
    func testPathsInsideDocumentsAreStoredRelativeToIt() {
        XCTAssertEqual(DownloadJob.storedPath(documents + "/matinee-media", documents: documents), "matinee-media")
        XCTAssertEqual(DownloadJob.storedPath("file://" + documents + "/matinee-media", documents: documents), "matinee-media")
        XCTAssertEqual(DownloadJob.storedPath("/private" + documents + "/matinee-media/a.mp4", documents: documents), "matinee-media/a.mp4")
        XCTAssertEqual(DownloadJob.storedPath(documents, documents: documents), "")
    }

    func testAPathFromThePreviousContainerLandsInTheCurrentOne() {
        let old = "/var/mobile/Containers/Data/Application/OLD-UUID/Documents/matinee-media"
        let stored = DownloadJob.storedPath(old, documents: documents)
        XCTAssertEqual(stored, "matinee-media")
        XCTAssertEqual(DownloadJob.resolvedPath(stored, documents: documents), documents + "/matinee-media")
    }

    func testPathsOutsideDocumentsStayAbsolute() {
        XCTAssertEqual(DownloadJob.storedPath("/tmp/elsewhere", documents: documents), "/tmp/elsewhere")
        XCTAssertEqual(DownloadJob.resolvedPath("/tmp/elsewhere", documents: documents), "/tmp/elsewhere")
        XCTAssertEqual(DownloadJob.resolvedPath("", documents: documents), documents)
    }

    func testTheDiskFormIsRelativeAndTheWebViewGetsAnAbsolutePath() {
        let absolute = DownloadJob.documentsPath + "/matinee-media"
        let job = DownloadJob.from([
            "id": "file-1", "mediaId": "media-1", "downloadUrl": "https://server.test/d", "destDir": absolute,
        ])!
        XCTAssertEqual(job.toDictionary(forDisk: true)["destDir"] as? String, "matinee-media")
        XCTAssertEqual(job.toDictionary()["destDir"] as? String, absolute)
        XCTAssertEqual(job.targetPath, absolute + "/file-1.mp4")
        let restored = DownloadJob.from(job.toDictionary(forDisk: true))!
        XCTAssertEqual(restored.targetPath, absolute + "/file-1.mp4")
    }

    func testTheFailureReasonSurvivesARestart() {
        let job = DownloadJob.from(["id": "f", "mediaId": "m", "downloadUrl": "https://server.test/d", "destDir": "x"])!
        job.reason = DownloadJob.reasonStorageFull
        XCTAssertEqual(DownloadJob.from(job.toDictionary(forDisk: true))?.reason, DownloadJob.reasonStorageFull)
        XCTAssertEqual(job.toDictionary()["reason"] as? String, "storage_full")
    }

    func testAFullDiskIsRecognisedWhereverTheErrorComesFrom() {
        XCTAssertTrue(DownloadCore.storageFull(NSError(domain: NSCocoaErrorDomain, code: NSFileWriteOutOfSpaceError)))
        XCTAssertTrue(DownloadCore.storageFull(NSError(domain: NSPOSIXErrorDomain, code: Int(ENOSPC))))
        XCTAssertTrue(DownloadCore.storageFull(NSError(domain: NSURLErrorDomain, code: NSURLErrorCannotWriteToFile)))
        let wrapped = NSError(
            domain: NSURLErrorDomain, code: NSURLErrorUnknown,
            userInfo: [NSUnderlyingErrorKey: NSError(domain: NSPOSIXErrorDomain, code: Int(ENOSPC))])
        XCTAssertTrue(DownloadCore.storageFull(wrapped))
        XCTAssertFalse(DownloadCore.storageFull(NSError(domain: NSURLErrorDomain, code: NSURLErrorTimedOut)))
    }

    func testTransferErrorsMapToTheReasonTheWebShows() {
        XCTAssertEqual(DownloadCore.failureReason(NSError(domain: NSPOSIXErrorDomain, code: Int(ENOSPC))), "storage_full")
        for code in [NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorTimedOut] {
            XCTAssertEqual(DownloadCore.failureReason(NSError(domain: NSURLErrorDomain, code: code)), "network", "code \(code)")
        }
        XCTAssertEqual(DownloadCore.failureReason(NSError(domain: NSURLErrorDomain, code: NSURLErrorBadServerResponse)), "interrupted")
        XCTAssertEqual(DownloadCore.reason(forStatus: 401), "auth")
        XCTAssertEqual(DownloadCore.reason(forStatus: 404), "server")
    }

    // Revoked access or playback stopped by an administrator answers 403, and telling the user to sign in again would not help
    func testAPermissionRefusalIsNotReportedAsAnExpiredSignIn() {
        XCTAssertEqual(DownloadCore.reason(forStatus: 403), "server")
    }

    // Resumed transfers answer 206 for the remainder, and the finished file must still hold the whole length
    func testTheExpectedSizeOfAResumedFileIsTheTotalFromContentRange() {
        XCTAssertEqual(
            DownloadCore.expectedFileSize(status: 206, contentLength: 400, contentRange: "bytes 600-999/1000", contentEncoding: nil),
            1000)
        XCTAssertNil(DownloadCore.expectedFileSize(status: 206, contentLength: 400, contentRange: "bytes 600-999/*", contentEncoding: nil))
        XCTAssertNil(DownloadCore.expectedFileSize(status: 206, contentLength: 400, contentRange: nil, contentEncoding: nil))
    }

    func testTheExpectedSizeOfAFullTransferIsItsContentLength() {
        XCTAssertEqual(DownloadCore.expectedFileSize(status: 200, contentLength: 1000, contentRange: nil, contentEncoding: nil), 1000)
        XCTAssertEqual(DownloadCore.expectedFileSize(status: 200, contentLength: 1000, contentRange: nil, contentEncoding: "identity"), 1000)
        XCTAssertNil(DownloadCore.expectedFileSize(status: 200, contentLength: -1, contentRange: nil, contentEncoding: nil))
        XCTAssertNil(DownloadCore.expectedFileSize(status: 200, contentLength: 1000, contentRange: nil, contentEncoding: "gzip"))
    }

    private let owner = "[\"https://server.test\",\"user-1\"]"
    private let credentials = SessionStore.Credentials(
        baseUrl: "https://server.test", userId: "user-1", token: "mtk_device", deviceId: "device-1")

    func testTheWebHeadersAreUsedWhileTheyCarryAToken() {
        let stored = ["Authorization": "Bearer web", "X-Matinee-Device": "device-1"]
        XCTAssertEqual(
            DownloadCore.requestHeaders(stored: stored, storedRejected: false, owner: owner, credentials: credentials), stored)
    }

    // Headers never reach jobs.json, so a job restored by a background relaunch would otherwise poll with no token at all
    func testARestoredOrRefusedJobFallsBackToTheDeviceToken() {
        let restored = DownloadCore.requestHeaders(stored: [:], storedRejected: false, owner: owner, credentials: credentials)
        XCTAssertEqual(restored["Authorization"], "Bearer mtk_device")
        XCTAssertEqual(restored["X-Matinee-Device"], "device-1")
        let refused = DownloadCore.requestHeaders(
            stored: ["Authorization": "Bearer expired"], storedRejected: true, owner: owner, credentials: credentials)
        XCTAssertEqual(refused["Authorization"], "Bearer mtk_device")
    }

    func testAnotherAccountsDeviceTokenIsNeverLent() {
        let other = "[\"https://server.test\",\"user-2\"]"
        XCTAssertEqual(DownloadCore.requestHeaders(stored: [:], storedRejected: false, owner: other, credentials: credentials), [:])
        XCTAssertEqual(DownloadCore.requestHeaders(stored: [:], storedRejected: false, owner: owner, credentials: nil), [:])
    }

    func testARunWithAFailureNeverReportsThatEverythingFinished() {
        XCTAssertEqual(DownloadCore.doneNotificationKeys(completed: 5, failed: 1)?.title, "incompleteTitle")
        XCTAssertEqual(DownloadCore.doneNotificationKeys(completed: 5, failed: 1)?.body, "incompleteBodyOne")
        XCTAssertEqual(DownloadCore.doneNotificationKeys(completed: 0, failed: 2)?.body, "incompleteBody")
        XCTAssertEqual(DownloadCore.doneNotificationKeys(completed: 3, failed: 0)?.title, "doneTitle")
        XCTAssertNil(DownloadCore.doneNotificationKeys(completed: 0, failed: 0))
    }

    func testArtworkNeverCountsInTheRun() {
        let film = DownloadJob.from(["id": "f", "mediaId": "m", "downloadUrl": "https://server.test/d", "destDir": "x"])!
        film.state = DownloadJob.stateFailed
        XCTAssertEqual(DownloadCore.runCount(film).failed, 1)
        let poster = DownloadJob.from(["id": "p", "mediaId": "m", "downloadUrl": "https://server.test/p", "destDir": "x", "artwork": true])!
        poster.state = DownloadJob.stateFailed
        XCTAssertEqual(DownloadCore.runCount(poster).failed, 0)
        poster.state = DownloadJob.stateCompleted
        XCTAssertEqual(DownloadCore.runCount(poster).completed, 0)
        XCTAssertEqual(DownloadJob.from(poster.toDictionary(forDisk: true))?.artwork, true)
    }

    private func queued(_ id: String, owner: String) -> DownloadJob {
        return DownloadJob.from([
            "id": id, "mediaId": "m", "owner": owner, "downloadUrl": "https://server.test/d", "destDir": "x",
            "needsPolling": true, "statusUrl": "https://server.test/s/" + id,
        ])!
    }

    private func rendered(_ id: String) -> DownloadJob {
        return DownloadJob.from([
            "id": id, "mediaId": "m", "owner": owner, "downloadUrl": "https://server.test/d", "destDir": "x",
            "needsPolling": true, "statusUrl": "https://server.test/s/" + id, "prepareUrl": "https://server.test/p",
        ])!
    }

    // The server evicts the oldest renders when its cache fills, so a long queue must not start them all before the phone fetches them
    func testOnlyTheNextRenderStartsAhead() {
        let cancelled = rendered("e1")
        cancelled.cancelRequested = true
        let original = queued("e2", owner: owner)
        original.needsPolling = false
        let pending = [cancelled, original, queued("e3", owner: owner), rendered("e4"), rendered("e5"), rendered("e6")]
        XCTAssertEqual(DownloadCore.prepareAheadTargets(pending).map { $0.id }, ["e4"])
        XCTAssertEqual(DownloadCore.prepareAheadTargets([]).map { $0.id }, [])
    }

    // Another account's files never take over, and only the next few are asked so a long season costs a handful of requests
    func testOnlyTheNextFewFilesOfTheSameAccountMayTakeOverTheTransfer() {
        let other = "[\"https://server.test\",\"user-2\"]"
        let cancelled = queued("e2", owner: owner)
        cancelled.cancelRequested = true
        let failed = queued("e3", owner: owner)
        failed.state = DownloadJob.stateFailed
        let pending = [
            queued("e1", owner: other), cancelled, failed, queued("e4", owner: owner), queued("e5", owner: owner),
            queued("e6", owner: owner), queued("e7", owner: owner),
        ]
        XCTAssertEqual(DownloadCore.readyCandidates(pending, owner: owner).map { $0.id }, ["e4", "e5", "e6"])
        XCTAssertEqual(DownloadCore.readyCandidates(pending, owner: other).map { $0.id }, ["e1"])
    }

    func testWithWifiOnlyAMeteredNetworkCountsAsNoNetwork() {
        XCTAssertTrue(DownloadCore.allowed(hasInternet: true, unmetered: true, unmeteredOnly: true))
        XCTAssertFalse(DownloadCore.allowed(hasInternet: true, unmetered: false, unmeteredOnly: true))
        XCTAssertFalse(DownloadCore.allowed(hasInternet: false, unmetered: true, unmeteredOnly: true))
    }

    func testWithoutWifiOnlyEveryNetworkWithInternetCounts() {
        XCTAssertTrue(DownloadCore.allowed(hasInternet: true, unmetered: true, unmeteredOnly: false))
        XCTAssertTrue(DownloadCore.allowed(hasInternet: true, unmetered: false, unmeteredOnly: false))
        XCTAssertFalse(DownloadCore.allowed(hasInternet: false, unmetered: true, unmeteredOnly: false))
    }

    private func withDefaults(_ body: (String) -> Void) {
        let suite = "matinee.downloads.tests." + UUID().uuidString
        defer { UserDefaults().removePersistentDomain(forName: suite) }
        body(suite)
    }

    func testWifiOnlyIsOnWhenNothingWasStored() {
        withDefaults { suite in
            XCTAssertTrue(DownloadCore.storedUnmeteredOnly(UserDefaults(suiteName: suite)!))
        }
    }

    func testTheStoredSettingSurvivesANewInstance() {
        withDefaults { suite in
            DownloadCore.storeUnmeteredOnly(false, in: UserDefaults(suiteName: suite)!)
            XCTAssertFalse(DownloadCore.storedUnmeteredOnly(UserDefaults(suiteName: suite)!))
            DownloadCore.storeUnmeteredOnly(true, in: UserDefaults(suiteName: suite)!)
            XCTAssertTrue(DownloadCore.storedUnmeteredOnly(UserDefaults(suiteName: suite)!))
        }
    }

    // The job keeps its place and its task, so the app hears the reason without the job ending
    func testAJobOnMobileDataReportsMeteredOnce() {
        let running = queued("w1", owner: owner)
        running.state = DownloadJob.stateTransferring
        let waiting = queued("w2", owner: owner)
        let finished = queued("w3", owner: owner)
        finished.state = DownloadJob.stateCompleted
        let full = queued("w4", owner: owner)
        full.reason = DownloadJob.reasonStorageFull
        XCTAssertEqual(DownloadCore.parkForWifi([running, waiting, finished, full]).map { $0.id }, ["w1", "w2"])
        XCTAssertEqual(running.toDictionary()["reason"] as? String, "metered")
        XCTAssertEqual(running.state, DownloadJob.stateTransferring)
        XCTAssertTrue(waiting.retryable)
        XCTAssertFalse(waiting.isTerminal)
        XCTAssertEqual(full.reason, DownloadJob.reasonStorageFull)
        XCTAssertEqual(DownloadJob.from(waiting.toDictionary(forDisk: true))?.reason, "metered")
        XCTAssertEqual(DownloadCore.parkForWifi([running, waiting]).count, 0)
    }

    // Only the job in front sends progress again, so every released job is handed back for the app to hear of
    func testAnAllowedNetworkClearsTheMeteredReason() {
        let job = queued("w1", owner: owner)
        let full = queued("w2", owner: owner)
        full.reason = DownloadJob.reasonStorageFull
        _ = DownloadCore.parkForWifi([job])
        XCTAssertEqual(DownloadCore.releaseFromWifi([job, full]).map { $0.id }, ["w1"])
        XCTAssertEqual(full.reason, DownloadJob.reasonStorageFull)
        XCTAssertEqual(DownloadCore.releaseFromWifi([job]).count, 0, "a job released before is not reported again")
        XCTAssertNil(job.reason)
        XCTAssertFalse(job.retryable)
        XCTAssertEqual(DownloadCore.parkForWifi([job]).map { $0.id }, ["w1"])
    }

    // Tasks and wakes made while Wi-Fi only was on never run on mobile data, so switching it off replaces them and polls again
    func testSwitchingWifiOnlyOffOnMobileDataReplacesWhatWaitsForWifi() {
        XCTAssertEqual(
            DownloadCore.networkActions(preparing: true, polling: false, taskFollows: true, wakeFollows: false, waitsForWifi: false),
            [.replaceWake, .startPolling])
        XCTAssertEqual(
            DownloadCore.networkActions(preparing: false, polling: false, taskFollows: false, wakeFollows: false, waitsForWifi: false),
            [.replaceTransfer, .replaceWake])
    }

    func testSwitchingWifiOnlyOnOnMobileDataTradesPollingForAWifiOnlyWake() {
        XCTAssertEqual(
            DownloadCore.networkActions(preparing: true, polling: true, taskFollows: true, wakeFollows: false, waitsForWifi: true),
            [.replaceWake, .waitOnWake])
        XCTAssertEqual(
            DownloadCore.networkActions(preparing: false, polling: false, taskFollows: false, wakeFollows: true, waitsForWifi: true),
            [.replaceTransfer])
    }

    func testWifiReturningRestartsPollingAndKeepsWhatAlreadyFollowsTheSetting() {
        XCTAssertEqual(
            DownloadCore.networkActions(preparing: true, polling: false, taskFollows: true, wakeFollows: true, waitsForWifi: false),
            [.startPolling])
        XCTAssertEqual(
            DownloadCore.networkActions(preparing: true, polling: true, taskFollows: true, wakeFollows: true, waitsForWifi: false), [])
        XCTAssertEqual(
            DownloadCore.networkActions(preparing: false, polling: false, taskFollows: true, wakeFollows: true, waitsForWifi: false), [])
    }

    // Background launches hand their completion handler back only once settled, and the app is suspended right after
    func testARenderWaitingOnAWakeLetsTheAppSuspendButPollingAndRetriesDoNot() {
        XCTAssertTrue(DownloadCore.settled(hasJob: true, hasTask: false, preparing: true, polling: false, waking: true))
        XCTAssertFalse(DownloadCore.settled(hasJob: true, hasTask: false, preparing: true, polling: true, waking: true))
        XCTAssertFalse(DownloadCore.settled(hasJob: true, hasTask: false, preparing: true, polling: false, waking: false))
        XCTAssertFalse(DownloadCore.settled(hasJob: true, hasTask: false, preparing: false, polling: false, waking: true))
        XCTAssertTrue(DownloadCore.settled(hasJob: true, hasTask: true, preparing: false, polling: false, waking: false))
        XCTAssertTrue(DownloadCore.settled(hasJob: false, hasTask: false, preparing: false, polling: false, waking: false))
    }

    // Resume data keeps the request it began with, and one made under the other setting would wait for Wi-Fi or spend mobile data against it
    func testARequestOnlyFollowsTheSettingItWasMadeFor() {
        var request = URLRequest(url: URL(string: "https://server.test/d")!)
        XCTAssertTrue(DownloadCore.followsSetting(request, unmeteredOnly: false))
        XCTAssertFalse(DownloadCore.followsSetting(request, unmeteredOnly: true))
        DownloadCore.applySetting(to: &request, unmeteredOnly: true)
        XCTAssertFalse(request.allowsCellularAccess)
        XCTAssertFalse(request.allowsExpensiveNetworkAccess)
        XCTAssertFalse(request.allowsConstrainedNetworkAccess)
        XCTAssertTrue(DownloadCore.followsSetting(request, unmeteredOnly: true))
        XCTAssertFalse(DownloadCore.followsSetting(request, unmeteredOnly: false))
    }
}
