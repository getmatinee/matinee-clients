// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Document paths stay inside the data root, and the files the Capacitor app left there are read back under the same names

import XCTest
@testable import MatineeDownloads
@testable import MatineeMediaPlayer

final class OfflineDocumentsTests: XCTestCase {

    private var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("matinee-documents-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testPathsThatLeaveTheDataRootAreRefused() {
        let documents = "/var/mobile/Containers/Data/Application/ABC/Documents"
        for path in ["../Library/secret", "matinee/../../escape", "/etc/hosts", "./matinee/catalog.json"] {
            XCTAssertThrowsError(try OfflineDocuments.relativePath(path, root: documents), path)
        }
    }

    func testRelativeAndInsideAbsolutePathsResolveToTheSameDocument() throws {
        let documents = "/var/mobile/Containers/Data/Application/ABC/Documents"
        XCTAssertEqual(try OfflineDocuments.relativePath("matinee/catalog.json", root: documents), "matinee/catalog.json")
        XCTAssertEqual(try OfflineDocuments.relativePath(documents + "/matinee/catalog.json", root: documents), "matinee/catalog.json")
        XCTAssertEqual(try OfflineDocuments.relativePath("file://" + documents + "/matinee/media", root: documents), "matinee/media")
        XCTAssertEqual(try OfflineDocuments.relativePath("matinee//art/", root: documents), "matinee/art")
        XCTAssertEqual(try OfflineDocuments.relativePath("", root: documents), "")
    }

    func testTheDataRootIsTheDirectoryCapacitorCalledData() {
        let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        XCTAssertEqual(OfflineCatalog.rootDirectory, documents)
    }

    func testDocumentsRoundTripAndAMissingOneReadsAsNil() throws {
        let store = OfflineDocuments(root: root)
        XCTAssertNil(try store.read("matinee/catalog.json"))
        XCTAssertEqual(try store.list("matinee"), [])
        XCTAssertFalse(try store.info("matinee/catalog.json").exists)

        try store.write("matinee/catalog.json", data: "{\"items\":[]}")
        try store.write("matinee/progress.json", data: "[]")
        XCTAssertEqual(try store.read("matinee/catalog.json"), "{\"items\":[]}")
        XCTAssertEqual(try store.list("matinee"), ["catalog.json", "progress.json"])
        XCTAssertEqual(try store.info("matinee/catalog.json"), OfflineDocuments.Info(exists: true, isDirectory: false, sizeBytes: 12))
        XCTAssertEqual(try store.info("matinee"), OfflineDocuments.Info(exists: true, isDirectory: true, sizeBytes: 0))

        try store.delete("matinee/catalog.json")
        try store.delete("matinee/catalog.json")
        XCTAssertNil(try store.read("matinee/catalog.json"))
    }

    func testACatalogThatExistsButCannotBeReadThrowsInsteadOfReadingAsMissing() throws {
        let store = OfflineDocuments(root: root)
        try store.write("matinee/catalog.json", data: "{\"items\":[]}")
        let file = root.appendingPathComponent("matinee/catalog.json")
        try FileManager.default.setAttributes([.posixPermissions: 0], ofItemAtPath: file.path)
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path) }
        XCTAssertThrowsError(try store.read("matinee/catalog.json"))

        try FileManager.default.createDirectory(at: root.appendingPathComponent("matinee/progress.json"), withIntermediateDirectories: true)
        XCTAssertThrowsError(try store.read("matinee/progress.json"))
    }

    func testTheRootItselfCanBeListedButNeverWrittenOrDeleted() throws {
        let store = OfflineDocuments(root: root)
        try store.write("matinee/progress.json", data: "[]")
        XCTAssertEqual(try store.list(""), ["matinee"])
        XCTAssertThrowsError(try store.delete(""))
        XCTAssertThrowsError(try store.write("", data: "x"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("matinee/progress.json").path))
    }

    func testFileUrisPointIntoTheRoot() throws {
        let store = OfflineDocuments(root: root)
        let uri = try store.url("matinee/media/a b.mp4").absoluteString
        XCTAssertTrue(uri.hasPrefix("file://"), uri)
        XCTAssertTrue(uri.hasSuffix("/matinee/media/a%20b.mp4"), uri)
    }

    func testFreeSpaceIsReadForAFolderThatDoesNotExistYet() {
        let store = OfflineDocuments(root: root)
        XCTAssertGreaterThan(store.freeSpace("matinee/media"), 0)
    }
}

final class DownloadTapRouteTests: XCTestCase {

    func testATapBeforeJsListensOpensTheLinkOnceItDoes() {
        var route = DownloadTapRoute()
        XCTAssertFalse(route.tapped())
        XCTAssertTrue(route.setListening(true))
        XCTAssertFalse(route.setListening(true))
    }

    func testATapWhileJsListensOpensTheLinkAtOnce() {
        var route = DownloadTapRoute()
        XCTAssertFalse(route.setListening(true))
        XCTAssertTrue(route.tapped())
        XCTAssertFalse(route.pending)
    }

    func testTheNotificationTheEngineFilesIsTheOneATapRoutes() {
        XCTAssertTrue(DownloadNotifications.isDownloadsTap(DownloadNotifications.userInfo))
        XCTAssertFalse(DownloadNotifications.isDownloadsTap(["matinee": "other"]))
        XCTAssertFalse(DownloadNotifications.isDownloadsTap([:]))
        XCTAssertEqual(DownloadNotifications.link.absoluteString, "matinee://downloads")
    }
}
