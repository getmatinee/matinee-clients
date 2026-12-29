// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the car renders from one browse answer, where a row that loses its playable flag takes the user somewhere unasked

import XCTest
@testable import MatineeMediaPlayer

final class CarPlayBrowseTests: XCTestCase {

    func testEveryColumnTheCarShowsSurvivesParsing() {
        let items = CarPlayBrowse.parse([
            "items": [
                [
                    "id": "album/album-1",
                    "key": "",
                    "title": "Abbey Road",
                    "subtitle": "The Beatles",
                    "poster_url": "/api/assets?path=cover.jpg",
                    "playable": true,
                ]
            ]
        ])
        XCTAssertEqual(items.count, 1)
        XCTAssertEqual(items[0].mediaId, "album/album-1")
        XCTAssertEqual(items[0].title, "Abbey Road")
        XCTAssertEqual(items[0].subtitle, "The Beatles")
        XCTAssertEqual(items[0].posterUrl, "/api/assets?path=cover.jpg")
        XCTAssertTrue(items[0].playable)
    }

    func testACategoryKeyIsNamedOnTheDeviceRatherThanByTheServer() {
        let items = CarPlayBrowse.parse([
            "items": [
                ["id": "recent", "key": "recent", "title": "wording the server sent", "browsable": true],
                ["id": "favorites", "key": "favorites", "title": "wording the server sent", "browsable": true],
            ]
        ])
        XCTAssertNotEqual(items[0].title, "wording the server sent")
        XCTAssertNotEqual(items[1].title, "wording the server sent")
        XCTAssertEqual(items.map { $0.playable }, [false, false])
    }

    func testACategoryKeyTheAppDoesNotKnowKeepsTheServerTitle() {
        let items = CarPlayBrowse.parse([
            "items": [["id": "x", "key": "a-key-from-a-newer-server", "title": "Server wording", "browsable": true]]
        ])
        XCTAssertEqual(items.map { $0.title }, ["Server wording"])
    }

    func testEveryBrowseRootIsNamedInEveryShippedLanguage() {
        for key in ["recent", "albums", "artists", "playlists", "audiobooks", "favorites"] {
            for language in CarPlayStrings.shippedLanguages {
                XCTAssertFalse(CarPlayStrings.name(key, in: language).isEmpty, "\(key) has no \(language) name")
            }
        }
    }

    func testEveryRootCategoryLabelFitsATabInEveryShippedLanguage() {
        let tabCharacters = 10
        let longerWords = ["fr/audiobooks": "Livres audio", "es/audiobooks": "Audiolibros"]
        XCTAssertTrue(CarPlayStrings.rootKeys.contains("recent"))
        for key in CarPlayStrings.rootKeys {
            for language in CarPlayStrings.shippedLanguages {
                let label = CarPlayStrings.name(key, in: language)
                XCTAssertFalse(label.isEmpty, "\(key) has no \(language) name")
                if label == longerWords[language + "/" + key] { continue }
                XCTAssertLessThanOrEqual(label.count, tabCharacters, "\(language) \(key) \"\(label)\" is cut off in a car tab")
            }
        }
    }

    func testGermanSetToSwitzerlandReadsTheBerneseColumn() {
        XCTAssertEqual(CarPlayStrings.language(for: "de-CH"), "de_CH")
        XCTAssertEqual(CarPlayStrings.language(for: "de_CH"), "de_CH")
        XCTAssertEqual(CarPlayStrings.language(for: "de-DE"), "de")
        XCTAssertEqual(CarPlayStrings.language(for: "de-AT"), "de")
        XCTAssertEqual(CarPlayStrings.language(for: "fr-CH"), "fr")
        XCTAssertEqual(CarPlayStrings.language(for: "pt-BR"), "en")
        XCTAssertEqual(CarPlayStrings.groupName("continue", in: "de_CH"), "Witerlose", "home.continueListening in de_CH.json")
        XCTAssertEqual(CarPlayStrings.groupName("recent", in: "de_CH"), "Zletscht gspilt", "home.recentlyPlayed in de_CH.json")
    }

    func testEveryCarTextExistsInEveryShippedLanguage() {
        XCTAssertTrue(CarPlayStrings.stateKeys.contains("offline"))
        for key in CarPlayStrings.stateKeys {
            for language in CarPlayStrings.shippedLanguages {
                XCTAssertFalse(CarPlayStrings.stateName(key, in: language).isEmpty, "\(key) has no \(language) text")
            }
        }
    }

    func testTheGroupLabelsExistInEveryShippedLanguage() {
        XCTAssertEqual(CarPlayStrings.groupKeys, ["all", "continue", "recent"])
        for key in CarPlayStrings.groupKeys {
            for language in CarPlayStrings.shippedLanguages {
                XCTAssertFalse(CarPlayStrings.groupName(key, in: language).isEmpty, "\(key) has no \(language) section title")
            }
        }
    }

    func testABrowseItemsGroupBecomesItsSectionTitle() {
        let items = CarPlayBrowse.parse(["items": [
            ["id": "audiobook/b1", "title": "Started", "playable": true, "group": "continue"],
            ["id": "audiobook/b2", "title": "Also started", "playable": true, "group": "continue"],
            ["id": "album/a1", "title": "Played", "group": "recent"],
            ["id": "audiobook/b3", "title": "Unstarted", "playable": true, "group": "all"],
        ]])
        let sections = CarPlayBrowse.sections(items, fallback: nil)
        XCTAssertEqual(sections.map { $0.header }, [
            CarPlayStrings.group("continue"), CarPlayStrings.group("recent"), CarPlayStrings.group("all"),
        ])
        XCTAssertEqual(sections.map { $0.items.map { $0.mediaId } }, [["audiobook/b1", "audiobook/b2"], ["album/a1"], ["audiobook/b3"]])
        for (key, header) in zip(["continue", "recent", "all"], sections.map { $0.header }) {
            XCTAssertEqual(header, CarPlayStrings.groupName(key, in: CarPlayStrings.language))
        }
    }

    func testAnUnknownOrMissingGroupGivesNoSectionTitle() {
        let items = CarPlayBrowse.parse(["items": [
            ["id": "album/a1", "title": "One", "group": "bestsellers"],
            ["id": "album/a2", "title": "Two"],
            ["id": "album/a3", "title": "Three", "group": NSNull()],
        ]])
        XCTAssertEqual(items.count, 3)
        let sections = CarPlayBrowse.sections(items, fallback: nil)
        XCTAssertEqual(sections.count, 1, "a server without groups shows one list as before")
        XCTAssertNil(sections[0].header)
        XCTAssertEqual(sections[0].items.count, 3)
    }

    func testTheOfflineRootUsesTheNormalCategoryLabels() throws {
        let owner = SessionStore.Credentials(baseUrl: "https://server.test", userId: "listener", token: "mtk_test", deviceId: "phone")
        let downloads: [[String: Any]] = [("album-1", "music"), ("book-1", "audiobook"), ("playlist-1", "playlist")].map { id, type in
            ["owner": "[\"https://server.test\",\"listener\"]", "mediaId": id, "mediaType": type, "title": id,
             "files": [["mediaFileId": id + "-file", "localPath": "matinee/media/" + id + ".m4a"]]]
        }
        let albums = OfflineCatalog.parse(try JSONSerialization.data(withJSONObject: ["items": downloads]), owner: owner).albums
        let library = OfflineLibrary(albums: albums, kids: .unrestricted, onDisk: { _ in true }, remembered: { _ in nil })
        guard case .offline(let root) = CarPlayBrowse.offline(CarPlayBrowse.rootId, in: library) else {
            return XCTFail("downloads answer the root while the server is gone")
        }
        XCTAssertEqual(root.map { $0.mediaId }, ["albums", "audiobooks", "playlists"])
        XCTAssertEqual(root.map { $0.title }, ["albums", "audiobooks", "playlists"].map { CarPlayStrings.name($0, in: CarPlayStrings.language) })
        for language in CarPlayStrings.shippedLanguages {
            XCTAssertFalse(CarPlayStrings.stateName("offline", in: language).isEmpty, "the offline header has no \(language) text")
        }
    }

    func testOfflineRecentBooksShowUnderContinueListeningAndOtherRowsUnderOffline() throws {
        let owner = SessionStore.Credentials(baseUrl: "https://server.test", userId: "listener", token: "mtk_test", deviceId: "phone")
        let book: [String: Any] = [
            "owner": "[\"https://server.test\",\"listener\"]", "mediaId": "book-1", "mediaType": "audiobook", "title": "Book",
            "files": [["mediaFileId": "chapter-1", "localPath": "matinee/media/chapter-1.m4a"]],
        ]
        let albums = OfflineCatalog.parse(try JSONSerialization.data(withJSONObject: ["items": [book]]), owner: owner).albums
        let library = OfflineLibrary(albums: albums, kids: .unrestricted, onDisk: { _ in true }, remembered: {
            $0 == "book-1" ? RememberedPosition(mediaFileId: "chapter-1", positionSeconds: 30, watched: false, at: 1_000) : nil
        })
        let offline = CarPlayStrings.state("offline")
        let recent = try XCTUnwrap(library.children(CarPlayBrowse.recentId))
        XCTAssertEqual(CarPlayBrowse.sections(recent, fallback: offline).map { $0.header }, [CarPlayStrings.group("continue")])
        let books = try XCTUnwrap(library.children("audiobooks"))
        XCTAssertEqual(CarPlayBrowse.sections(books, fallback: offline).map { $0.header }, [offline])
    }

    func testOfflineListsOnlyWhatTheDownloadsHoldAndFailsOtherwise() throws {
        let owner = SessionStore.Credentials(baseUrl: "https://server.test", userId: "listener", token: "mtk_test", deviceId: "phone")
        let catalog: [String: Any] = ["items": [[
            "owner": "[\"https://server.test\",\"listener\"]", "mediaId": "album-1", "mediaType": "music", "title": "Album",
            "files": [["mediaFileId": "track-1", "localPath": "matinee/media/t1.m4a"]],
        ]]]
        let albums = OfflineCatalog.parse(try JSONSerialization.data(withJSONObject: catalog), owner: owner).albums
        let library = OfflineLibrary(albums: albums, kids: .unrestricted, onDisk: { _ in true }, remembered: { _ in nil })

        guard case .offline(let root) = CarPlayBrowse.offline(CarPlayBrowse.rootId, in: library) else {
            return XCTFail("downloads answer the root while the server is gone")
        }
        XCTAssertEqual(root.map { $0.mediaId }, ["albums"])
        guard case .failed = CarPlayBrowse.offline("artists", in: library) else {
            return XCTFail("artists need the server")
        }
        let empty = OfflineLibrary(albums: [], kids: .unrestricted, onDisk: { _ in true }, remembered: { _ in nil })
        guard case .failed = CarPlayBrowse.offline(CarPlayBrowse.rootId, in: empty) else {
            return XCTFail("no downloads keep the unreachable message")
        }
        guard case .failed = CarPlayBrowse.offline(CarPlayBrowse.rootId, in: nil) else {
            return XCTFail("no account keeps the unreachable message")
        }
    }

    func testCategoriesPastTheTabLimitShareTheLastTab() {
        XCTAssertEqual(CarPlayBrowse.directTabCount(categories: 7, maximum: 4), 3)
        XCTAssertEqual(CarPlayBrowse.directTabCount(categories: 7, maximum: 5), 4)
        XCTAssertEqual(CarPlayBrowse.directTabCount(categories: 4, maximum: 4), 4)
        XCTAssertEqual(CarPlayBrowse.directTabCount(categories: 2, maximum: 5), 2)
    }

    // The app hands the session over on every foreground, and only another account or kids mode may redraw the lists the driver is in
    func testOnlyAnotherAccountOrKidsModeRedrawsTheCar() {
        let suite = "matinee.tests.carplay.audience"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        store.putContext(baseUrl: "https://media.example", userId: "parent", token: "mtk_a", deviceId: "phone", quality: nil, kids: .unrestricted)
        let shown = CarPlayAudience(store)
        store.putContext(baseUrl: "https://media.example", userId: "parent", token: "mtk_b", deviceId: "phone", quality: "high", kids: .unrestricted)
        XCTAssertEqual(CarPlayAudience(store), shown, "a renewed token or another quality keeps the lists")
        store.putContext(
            baseUrl: "https://media.example", userId: "parent", token: "mtk_b", deviceId: "phone", quality: nil,
            kids: KidsPolicy(active: true, maxAge: 6, libraryIds: ["kids"], pending: false))
        XCTAssertNotEqual(CarPlayAudience(store), shown, "kids mode hides downloads the lists may show")
        let kidsOn = CarPlayAudience(store)
        store.putContext(baseUrl: "https://media.example", userId: "kid", token: "mtk_c", deviceId: "phone", quality: nil)
        XCTAssertNotEqual(CarPlayAudience(store), kidsOn, "another account has other lists")
        store.clearToken()
        XCTAssertNil(CarPlayAudience(store).scope, "signing out leaves no account to list for")
    }

    func testARowWithoutAnIdIsDroppedRatherThanShownAsADeadEnd() {
        let items = CarPlayBrowse.parse(["items": [["title": "Nameless"], ["id": "", "title": "Empty"]]])
        XCTAssertTrue(items.isEmpty)
    }

    func testAnAssetPathBecomesAnAbsoluteUrlWithSizeAndNoDeviceToken() {
        let defaults = UserDefaults(suiteName: "matinee.tests.artwork")!
        defaults.removePersistentDomain(forName: "matinee.tests.artwork")
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        store.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_abc", deviceId: "device-1", quality: nil)

        let url = ArtworkLoader.assetUrl(store: store, posterPath: "/api/assets?path=cover.jpg", width: 256)
        XCTAssertEqual(url?.absoluteString, "https://media.example/api/assets?path=cover.jpg&w=256")
        XCTAssertNil(ArtworkLoader.assetUrl(store: store, posterPath: nil, width: 256))
        XCTAssertEqual(
            ArtworkLoader.assetUrl(store: store, posterPath: "https://cdn.example/a.jpg", width: 256)?.absoluteString,
            "https://cdn.example/a.jpg")
    }
}
