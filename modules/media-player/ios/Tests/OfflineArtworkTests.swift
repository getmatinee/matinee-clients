// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Lock screen and CarPlay covers come from the poster saved with a download, so they show without a network

import UIKit
import XCTest
@testable import MatineeMediaPlayer

final class OfflineArtworkTests: XCTestCase {

    private static let server = "https://server.test"
    private static let posterPath = "matinee/art/storage-album-1-poster.jpg"

    private var root: URL!
    private var defaultsName = ""

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("offline-artwork-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("matinee/art"), withIntermediateDirectories: true)
        let image = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).image { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        }
        try image.jpegData(compressionQuality: 0.9)!.write(to: root.appendingPathComponent(OfflineArtworkTests.posterPath))
        let owner = "[\"" + OfflineArtworkTests.server + "\",\"account-a\"]"
        let catalog: [String: Any] = ["items": [[
            "owner": owner, "mediaId": "album-1", "mediaType": "music",
            "artwork": ["poster": OfflineArtworkTests.posterPath],
            "files": [["mediaFileId": "track-1", "localPath": "matinee/media/t1.m4a"]],
        ]]]
        try JSONSerialization.data(withJSONObject: catalog).write(to: root.appendingPathComponent("matinee/catalog.json"))
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
        if !defaultsName.isEmpty {
            UserDefaults(suiteName: defaultsName)?.removePersistentDomain(forName: defaultsName)
        }
    }

    private static let owner = SessionStore.Credentials(baseUrl: server, userId: "account-a", token: "mtk_test", deviceId: "phone")

    private func writeCatalog(_ items: [[String: Any]]) throws {
        let owned = items.map { $0.merging(["owner": "[\"" + OfflineArtworkTests.server + "\",\"account-a\"]"]) { own, _ in own } }
        try JSONSerialization.data(withJSONObject: ["items": owned]).write(to: root.appendingPathComponent("matinee/catalog.json"))
    }

    private func signedIn(_ userId: String) -> SessionStore {
        defaultsName = "matinee.tests.artwork." + UUID().uuidString
        let store = SessionStore(defaults: UserDefaults(suiteName: defaultsName)!, keychain: MemoryKeychain())
        store.putContext(baseUrl: OfflineArtworkTests.server, userId: userId, token: "mtk_test", deviceId: "phone", quality: nil)
        return store
    }

    func testADownloadedAlbumShowsItsSavedPosterInsteadOfTheServerCopy() async {
        let store = signedIn("account-a")
        let loader = ArtworkLoader(store: store, catalog: OfflineCatalog(root: root))
        let local = loader.url(for: "/api/assets?path=album-1.jpg", downloadedAs: "album-1", width: ArtworkLoader.nowPlayingWidth)
        XCTAssertEqual(local, root.appendingPathComponent(OfflineArtworkTests.posterPath))
        let image = await loader.image(at: local!)
        XCTAssertNotNil(image, "the saved poster is read from disk without a request")

        let streamed = loader.url(for: "/api/assets?path=album-2.jpg", downloadedAs: "album-2", width: ArtworkLoader.nowPlayingWidth)
        XCTAssertTrue(streamed?.absoluteString.hasPrefix(OfflineArtworkTests.server + "/api/assets") == true, "an album that was not downloaded keeps the server copy")
    }

    func testAnotherAccountNeverSeesThePoster() {
        let catalog = OfflineCatalog(root: root)
        let other = SessionStore.Credentials(baseUrl: OfflineArtworkTests.server, userId: "account-b", token: "mtk_test", deviceId: "phone")
        let owner = SessionStore.Credentials(baseUrl: OfflineArtworkTests.server, userId: "account-a", token: "mtk_test", deviceId: "phone")
        XCTAssertNil(catalog.poster("album-1", owner: other))
        XCTAssertNotNil(catalog.poster("album-1", owner: owner), "switching back finds the poster again")
        XCTAssertNil(catalog.poster("album-1", owner: nil))
    }

    func testADeletedDownloadHandsTheCoverBackToTheServerAtTheNextLookup() throws {
        let store = signedIn("account-a")
        let loader = ArtworkLoader(store: store, catalog: OfflineCatalog(root: root))
        XCTAssertTrue(loader.url(for: "/api/assets?path=album-1.jpg", downloadedAs: "album-1", width: 480)?.isFileURL == true)
        try FileManager.default.removeItem(at: root.appendingPathComponent(OfflineArtworkTests.posterPath))
        let after = loader.url(for: "/api/assets?path=album-1.jpg", downloadedAs: "album-1", width: 480)
        XCTAssertFalse(after?.isFileURL ?? true)
        XCTAssertTrue(after?.absoluteString.hasPrefix(OfflineArtworkTests.server + "/api/assets") == true)
    }

    func testCarRowsNameTheDownloadTheirCoverIsSavedUnder() {
        let cases: [(String, String)] = [
            ("album/album-1", "album-1"),
            ("album/album-1/track-1", "album-1"),
            ("audiobook/book-1", "book-1"),
            ("artist/Abba", ""),
            ("playlist/p-1", "p-1"),
            ("playlist/p-1/track-1", ""),
            ("favorites", "favorites"),
            ("favorites/track-1", ""),
            ("album", ""),
            ("recent", ""),
        ]
        for (mediaId, want) in cases {
            let item = CarPlayBrowseItem(mediaId: mediaId, title: "", subtitle: nil, posterUrl: nil, playable: false)
            XCTAssertEqual(item.downloadId, want, mediaId)
            XCTAssertEqual(item.artworkId, want, mediaId)
        }
        let track = CarPlayBrowseItem(
            mediaId: "playlist/p-1/track-1", title: "", subtitle: nil, posterUrl: nil, playable: true, coverAlbumId: "album-9")
        XCTAssertEqual(track.artworkId, "album-9", "a playlist track shows the cover of its own album")
    }

    func testServerPlaylistTracksKeepTheCoverOfTheirOwnAlbum() throws {
        try writeCatalog([["mediaId": "p-1", "mediaType": "playlist", "title": "Mix",
                           "artwork": ["poster": OfflineArtworkTests.posterPath], "files": [] as [Any]]])
        let loader = ArtworkLoader(store: signedIn("account-a"), catalog: OfflineCatalog(root: root))
        let rows = CarPlayBrowse.parse(["items": [
            ["id": "playlist/p-1", "title": "Mix", "poster_url": "/api/assets?path=mix.jpg"],
            ["id": "playlist/p-1/track-1", "title": "Song", "poster_url": "/api/assets?path=song-album.jpg", "playable": true],
        ]])
        let urls = rows.map { loader.url(for: $0.posterUrl, downloadedAs: $0.artworkId, width: ArtworkLoader.browseWidth) }
        XCTAssertEqual(urls[0], root.appendingPathComponent(OfflineArtworkTests.posterPath), "the playlist row shows its saved poster")
        XCTAssertEqual(urls[1]?.isFileURL, false, "a track row never swaps in the poster of the playlist it is listed in")
        XCTAssertTrue(urls[1]?.absoluteString.contains("song-album.jpg") == true)
    }

    // The favorites download saves the cover of its first track as its own poster, which the offline row has to show without the server
    func testDownloadedFavoritesShowTheirSavedPosterOffline() throws {
        try writeCatalog([["mediaId": "favorites", "mediaType": "playlist", "title": "Favorite tracks",
                           "posterUrl": "/api/assets?path=first-track.jpg",
                           "artwork": ["poster": OfflineArtworkTests.posterPath],
                           "files": [["mediaFileId": "track-1", "localPath": "matinee/media/t1.m4a", "position": 0, "albumId": "album-9"]]]])
        let catalog = OfflineCatalog(root: root)
        let loader = ArtworkLoader(store: signedIn("account-a"), catalog: catalog)
        let library = OfflineLibrary(
            albums: catalog.audio(owner: OfflineArtworkTests.owner), kids: .unrestricted, onDisk: { _ in true }, remembered: { _ in nil })
        let row = try XCTUnwrap(library.children("playlists")?.first)
        XCTAssertEqual(row.mediaId, "favorites")
        XCTAssertEqual(
            loader.url(for: row.posterUrl, downloadedAs: row.artworkId, width: ArtworkLoader.browseWidth),
            root.appendingPathComponent(OfflineArtworkTests.posterPath))
    }

    func testTheAudioFieldsSurviveCatalogParsing() throws {
        try writeCatalog([
            [
                "mediaId": "album-1", "mediaType": "music", "title": "Item title", "libraryId": "music-lib",
                "certificationAge": NSNull(), "posterUrl": "/api/assets?path=item.jpg",
                "artwork": ["poster": OfflineArtworkTests.posterPath],
                "detail": [
                    "title": "Abbey Road", "album_artist": "The Beatles", "release_date": "1969-09-26T00:00:00Z",
                    "certification_age": 18, "files": [[
                        "id": "track-1", "title": "Come Together", "artist": "Lennon", "track_number": 1, "disc_number": 2,
                        "file_path": "Beatles/Abbey Road/01.flac", "duration_seconds": 259,
                        "replaygain_track_gain": -6.5, "replaygain_album_gain": -7.25,
                    ]],
                ],
                "files": [["mediaFileId": "track-1", "localPath": "matinee/media/t1.m4a", "durationSeconds": 1]],
            ],
            [
                "mediaId": "book-1", "mediaType": "audiobook", "title": "Book",
                "detail": ["book_number": 2.5, "library_id": "books-lib", "certification_age": 12, "files": [
                    ["id": "chapter-1", "track_number": 1], ["id": "chapter-2", "track_number": 2],
                    ["id": "chapter-3", "title": "Not saved", "track_number": 3],
                ]],
                "files": [["mediaFileId": "chapter-1", "localPath": "matinee/media/c1.m4a"], ["mediaFileId": "chapter-2"]],
            ],
            [
                "mediaId": "favorites", "mediaType": "playlist", "title": "Favorite tracks",
                "covers": ["album-9": "matinee/art/album-9.jpg"],
                "detail": ["playlist": ["name": "Favorite tracks"], "tracks": [
                    ["media_file_id": "track-9", "track_title": "Server title", "album_id": "album-9", "library_id": "server-lib",
                     "poster_url": "/api/assets?path=album-9.jpg", "album_year": 1997],
                    ["media_file_id": "track-10", "track_title": "Never saved", "album_id": "album-10"],
                ]],
                "files": [
                    [
                        "mediaFileId": "track-8", "localPath": "matinee/media/t8.m4a", "title": "Stored title", "artist": "Band",
                        "trackNumber": 4, "discNumber": 2, "durationSeconds": 180, "position": 3, "albumId": "album-8",
                        "albumTitle": "Eight", "albumArtist": "Band", "libraryId": "music-lib",
                    ],
                    [
                        "mediaFileId": "track-9", "localPath": "matinee/media/t9.m4a", "title": "Stored title",
                        "position": 0, "albumId": "album-0", "libraryId": "music-lib",
                    ],
                ],
            ],
        ])
        let albums = OfflineCatalog(root: root).audio(owner: OfflineArtworkTests.owner)
        XCTAssertEqual(albums.map { $0.mediaId }, ["album-1", "book-1", "favorites"])

        let album = albums[0]
        XCTAssertEqual(album.mediaType, "music")
        XCTAssertEqual(album.title, "Abbey Road")
        XCTAssertEqual(album.albumArtist, "The Beatles")
        XCTAssertEqual(album.year, 1969)
        XCTAssertEqual(album.libraryId, "music-lib")
        XCTAssertNil(album.certificationAge, "a null on the item wins over the detail, as in the app")
        XCTAssertEqual(album.posterUrl, "/api/assets?path=item.jpg")
        XCTAssertEqual(album.posterPath, OfflineArtworkTests.posterPath)
        let track = album.files[0]
        XCTAssertEqual(track.mediaFileId, "track-1")
        XCTAssertEqual(track.localPath, "matinee/media/t1.m4a")
        XCTAssertEqual(track.title, "Come Together")
        XCTAssertEqual(track.artist, "Lennon")
        XCTAssertEqual(track.track, 1)
        XCTAssertEqual(track.disc, 2)
        XCTAssertEqual(track.filePath, "Beatles/Abbey Road/01.flac")
        XCTAssertEqual(track.duration, 259)
        XCTAssertEqual(track.gains.track, -6.5)
        XCTAssertEqual(track.gains.album, -7.25)
        XCTAssertEqual(track.albumId, "album-1")
        XCTAssertEqual(track.albumTitle, "Abbey Road")
        XCTAssertEqual(track.albumArtist, "The Beatles")
        XCTAssertEqual(track.libraryId, "music-lib")

        let book = albums[1]
        XCTAssertEqual(book.bookNumber, 2.5)
        XCTAssertEqual(book.libraryId, "books-lib")
        XCTAssertEqual(book.certificationAge, 12)
        XCTAssertEqual(book.files.map { $0.mediaFileId }, ["chapter-1", "chapter-2", "chapter-3"], "the whole book, saved or not")
        XCTAssertEqual(book.files.map { $0.localPath }, ["matinee/media/c1.m4a", "", ""])
        XCTAssertEqual(book.files.last?.title, "Not saved")
        XCTAssertEqual(book.files.last?.track, 3)

        let playlist = albums[2]
        XCTAssertEqual(playlist.mediaType, "playlist")
        XCTAssertEqual(playlist.title, "Favorite tracks")
        XCTAssertEqual(playlist.albumArtist, "", "a playlist names no album artist of its own")
        XCTAssertEqual(playlist.files.map { $0.mediaFileId }, ["track-8", "track-9"], "a playlist holds only the tracks it saved")
        let stored = playlist.files[0]
        XCTAssertEqual(stored.title, "Stored title")
        XCTAssertEqual(stored.artist, "Band")
        XCTAssertEqual(stored.track, 4)
        XCTAssertEqual(stored.disc, 2)
        XCTAssertEqual(stored.duration, 180)
        XCTAssertEqual(stored.position, 3)
        XCTAssertEqual(stored.albumId, "album-8")
        XCTAssertEqual(stored.albumTitle, "Eight")
        XCTAssertEqual(stored.albumArtist, "Band")
        XCTAssertEqual(stored.libraryId, "music-lib")
        XCTAssertEqual(stored.posterUrl, "")
        XCTAssertEqual(stored.albumYear, 0)
        let cached = playlist.files[1]
        XCTAssertEqual(cached.title, "Server title", "the cached server track wins over the stored file fields")
        XCTAssertEqual(cached.albumId, "album-9")
        XCTAssertEqual(cached.libraryId, "server-lib")
        XCTAssertEqual(cached.position, 0)
        XCTAssertEqual(cached.posterUrl, "/api/assets?path=album-9.jpg")
        XCTAssertEqual(cached.albumYear, 1997)
    }

    func testVideosAreLeftOut() throws {
        try writeCatalog([
            ["mediaId": "movie-1", "mediaType": "movie", "title": "Movie",
             "files": [["mediaFileId": "movie-file", "localPath": "matinee/media/movie.mp4"]]],
            ["mediaId": "series-1", "mediaType": "tv_series", "title": "Series",
             "files": [["mediaFileId": "episode-file", "localPath": "matinee/media/episode.mp4"]]],
            ["mediaId": "album-1", "mediaType": "music", "title": "Album",
             "files": [["mediaFileId": "track-1", "localPath": "matinee/media/t1.m4a"]]],
        ])
        let catalog = OfflineCatalog(root: root)
        XCTAssertEqual(catalog.audio(owner: OfflineArtworkTests.owner).map { $0.mediaId }, ["album-1"])
    }

    func testAnotherAccountSeesNothing() {
        let catalog = OfflineCatalog(root: root)
        let other = SessionStore.Credentials(baseUrl: OfflineArtworkTests.server, userId: "account-b", token: "mtk_test", deviceId: "phone")
        let elsewhere = SessionStore.Credentials(baseUrl: "https://other.test", userId: "account-a", token: "mtk_test", deviceId: "phone")
        XCTAssertTrue(catalog.audio(owner: other).isEmpty)
        XCTAssertTrue(catalog.audio(owner: elsewhere).isEmpty)
        XCTAssertEqual(catalog.audio(owner: OfflineArtworkTests.owner).map { $0.mediaId }, ["album-1"])
        let library = OfflineLibrary(
            albums: catalog.audio(owner: other), kids: .unrestricted, onDisk: { _ in true }, remembered: { _ in nil })
        XCTAssertNil(library.children(CarPlayBrowse.rootId))
    }

    func testTheCatalogIsReadAgainOnlyWhenItsModificationTimeMoves() throws {
        let file = root.appendingPathComponent("matinee/catalog.json")
        let stamp = Date(timeIntervalSince1970: 1_800_000_000)
        try FileManager.default.setAttributes([.modificationDate: stamp], ofItemAtPath: file.path)
        let catalog = OfflineCatalog(root: root)
        XCTAssertEqual(catalog.audio(owner: OfflineArtworkTests.owner).map { $0.mediaId }, ["album-1"])

        try writeCatalog([
            ["mediaId": "album-1", "mediaType": "music", "title": "Album", "files": [] as [Any]],
            ["mediaId": "album-2", "mediaType": "music", "title": "Album", "files": [] as [Any]],
        ])
        try FileManager.default.setAttributes([.modificationDate: stamp], ofItemAtPath: file.path)
        XCTAssertEqual(catalog.audio(owner: OfflineArtworkTests.owner).count, 1, "an unchanged stamp keeps the parsed catalog")

        try FileManager.default.setAttributes([.modificationDate: stamp.addingTimeInterval(1)], ofItemAtPath: file.path)
        XCTAssertEqual(catalog.audio(owner: OfflineArtworkTests.owner).map { $0.mediaId }, ["album-1", "album-2"])
    }

    func testOnlyAFileWithContentCountsAsOnDisk() throws {
        let catalog = OfflineCatalog(root: root)
        let track = try XCTUnwrap(catalog.audio(owner: OfflineArtworkTests.owner).first?.files.first)
        XCTAssertFalse(catalog.onDisk(track))
        try FileManager.default.createDirectory(at: root.appendingPathComponent("matinee/media"), withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: root.appendingPathComponent(track.localPath).path, contents: Data())
        XCTAssertFalse(catalog.onDisk(track), "an empty file is an interrupted copy")
        try Data([1, 2, 3]).write(to: root.appendingPathComponent(track.localPath))
        XCTAssertTrue(catalog.onDisk(track))

        try writeCatalog([["mediaId": "book-1", "mediaType": "audiobook", "files": [["mediaFileId": "chapter-1"]]]])
        let reread = OfflineCatalog(root: root)
        let unsaved = try XCTUnwrap(reread.audio(owner: OfflineArtworkTests.owner).first?.files.first)
        XCTAssertFalse(reread.onDisk(unsaved), "a file without a local path is never the data root")
    }

    func testPlaylistCoversShowForTheirAlbumsWithoutReplacingAnAlbumsOwnPoster() throws {
        let cover = "matinee/art/playlist-cover-album-2.jpg"
        try Data([1]).write(to: root.appendingPathComponent(cover))
        try writeCatalog([
            ["mediaId": "playlist-1", "mediaType": "playlist", "title": "Mix",
             "covers": ["album-1": cover, "album-2": cover], "files": [] as [Any]],
            ["mediaId": "album-1", "mediaType": "music", "title": "Album",
             "artwork": ["poster": OfflineArtworkTests.posterPath], "files": [] as [Any]],
        ])
        let catalog = OfflineCatalog(root: root)
        XCTAssertEqual(catalog.poster("album-2", owner: OfflineArtworkTests.owner), root.appendingPathComponent(cover))
        XCTAssertEqual(
            catalog.poster("album-1", owner: OfflineArtworkTests.owner), root.appendingPathComponent(OfflineArtworkTests.posterPath),
            "the album's own download keeps its poster even when a playlist listed first carries a cover for it")
    }
}
