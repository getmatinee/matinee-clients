// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What CarPlay lists and plays from the downloads alone while the server gives no answer

import XCTest
@testable import MatineeMediaPlayer

final class OfflineLibraryTests: XCTestCase {

    private static let owner = SessionStore.Credentials(
        baseUrl: "https://server.test", userId: "listener", token: "mtk_test", deviceId: "phone")
    private static let kidsMode = KidsPolicy.parse(["active": true, "maxAge": 12, "libraryIds": ["kids-lib"]])

    private func file(_ id: String, _ fields: [String: Any] = [:]) -> [String: Any] {
        let base: [String: Any] = ["mediaFileId": id, "localPath": "matinee/media/" + id + ".m4a", "sizeBytes": 1]
        return base.merging(fields) { _, new in new }
    }

    private func item(_ mediaId: String, _ mediaType: String, _ files: [[String: Any]], _ fields: [String: Any] = [:]) -> [String: Any] {
        let base: [String: Any] = [
            "owner": "[\"https://server.test\",\"listener\"]", "storageId": "storage-" + mediaId, "mediaId": mediaId,
            "mediaType": mediaType, "title": mediaId, "status": "ready", "artwork": [String: Any](), "files": files,
        ]
        return base.merging(fields) { _, new in new }
    }

    private func albums(_ items: [[String: Any]]) throws -> [Album] {
        let data = try JSONSerialization.data(withJSONObject: ["items": items])
        return OfflineCatalog.parse(data, owner: OfflineLibraryTests.owner).albums
    }

    private func library(
        _ items: [[String: Any]], kids: KidsPolicy = .unrestricted, missing: Set<String> = [],
        remembered: [String: RememberedPosition] = [:]
    ) throws -> OfflineLibrary {
        return OfflineLibrary(
            albums: try albums(items), kids: kids,
            onDisk: { !$0.localPath.isEmpty && !missing.contains($0.mediaFileId) }, remembered: { remembered[$0] })
    }

    private func position(_ fileId: String, _ seconds: Double, watched: Bool = false, at: Double = 1_000) -> RememberedPosition {
        return RememberedPosition(mediaFileId: fileId, positionSeconds: seconds, watched: watched, at: at)
    }

    private var book: [String: Any] {
        return item("book", "audiobook", [file("ch-1"), file("ch-3"), file("ch-2"), file("ch-4")], [
            "detail": ["files": [
                ["id": "ch-1", "title": "Chapter 1", "track_number": 1],
                ["id": "ch-2", "title": "Chapter 2", "track_number": 2],
                ["id": "ch-3", "title": "Chapter 3", "track_number": 3],
                ["id": "ch-4", "title": "Chapter 4", "track_number": 4],
            ]],
        ])
    }

    private func ids(_ resolved: ResolvedQueue) -> [String] {
        return resolved.tracks.map { $0.mediaFileId }
    }

    func testTheOfflineRootListsOnlyCategoriesHoldingDownloads() throws {
        let downloads = try library([
            item("album-1", "music", [file("track-1")]),
            item("book-gone", "audiobook", [file("chapter-gone")]),
            item("movie-1", "movie", [file("movie-file")]),
        ], missing: ["chapter-gone"])
        let root = downloads.children(CarPlayBrowse.rootId)
        XCTAssertEqual(root?.map { $0.mediaId }, ["albums"])
        XCTAssertEqual(root?.first?.title, CarPlayStrings.name("albums", in: CarPlayStrings.language))
        XCTAssertEqual(root?.first?.playable, false)

        let all = try library([
            item("playlist-1", "playlist", [file("track-p")]),
            item("book-1", "audiobook", [file("chapter-1")]),
            item("album-1", "music", [file("track-1")]),
        ])
        XCTAssertEqual(all.children(CarPlayBrowse.rootId)?.map { $0.mediaId }, ["albums", "audiobooks", "playlists"])

        XCTAssertNil(try library([]).children(CarPlayBrowse.rootId))
        for serverOnly in ["artists", "genres", "favorites", "genre/rock", "search"] {
            XCTAssertNil(all.children(serverOnly), serverOnly)
        }
    }

    func testOfflineIdsUseTheServerGrammar() throws {
        let downloads = try library([
            item("album-1", "music", [file("track-1", ["artist": "Guest"]), file("track-2")], [
                "detail": ["album_artist": "The Band", "poster_url": "/api/assets?path=album-1.jpg"],
            ]),
            item("book-1", "audiobook", [file("chapter-1")], ["detail": ["album_artist": "Narrated"]]),
            item("playlist-1", "playlist", [file("track-p", ["albumTitle": "Elsewhere", "albumId": "album-e"])]),
            item("album-2", "music", [file("track-3"), file("track-4", ["albumArtist": "Solo Act"])]),
        ])
        let albums = try XCTUnwrap(downloads.children("albums"))
        XCTAssertEqual(albums.map { $0.mediaId }, ["album/album-1", "album/album-2"])
        XCTAssertEqual(albums.map { $0.subtitle }, ["The Band", "Solo Act"], "without detail the files name the album artist")
        XCTAssertEqual(albums.map { $0.playable }, [false, false], "an album opens its tracks like the server's album rows")
        XCTAssertEqual(albums.first?.downloadId, "album-1")

        let books = try XCTUnwrap(downloads.children("audiobooks"))
        XCTAssertEqual(books.map { $0.mediaId }, ["audiobook/book-1"])
        XCTAssertEqual(books.map { $0.playable }, [true])
        XCTAssertEqual(downloads.children("playlists")?.map { $0.mediaId }, ["playlist/playlist-1"])
        XCTAssertEqual(downloads.children("playlists")?.map { $0.playable }, [false])

        let tracks = try XCTUnwrap(downloads.children("album/album-1"))
        XCTAssertEqual(tracks.map { $0.mediaId }, ["album/album-1/track-1", "album/album-1/track-2"])
        XCTAssertEqual(tracks.map { $0.subtitle }, ["Guest", "album-1"], "the artist, or else the album title")
        XCTAssertTrue(tracks.allSatisfy { $0.playable && $0.downloadId == "album-1" })
        XCTAssertEqual(downloads.children("audiobook/book-1")?.map { $0.mediaId }, ["audiobook/book-1/chapter-1"])
        let listed = try XCTUnwrap(downloads.children("playlist/playlist-1"))
        XCTAssertEqual(listed.map { $0.mediaId }, ["playlist/playlist-1/track-p"])
        XCTAssertEqual(listed.map { $0.subtitle }, ["Elsewhere"])
        XCTAssertEqual(listed.first?.downloadId, "")
        XCTAssertEqual(listed.first?.artworkId, "album-e", "a playlist track shows the saved cover of its own album")

        XCTAssertEqual(downloads.children("artist/the band")?.map { $0.mediaId }, ["album/album-1"])
        XCTAssertEqual(downloads.children("artist/solo act")?.map { $0.mediaId }, ["album/album-2"])
        let solo = try XCTUnwrap(downloads.resolve("album/album-2").tracks.first)
        XCTAssertEqual(solo.artist, "Solo Act", "a file without an artist takes the album artist the row shows")
        XCTAssertEqual(solo.artistBrowseId, "artist/Solo Act")
        XCTAssertNotNil(downloads.children(solo.artistBrowseId), "the album artist button opens a list the downloads can answer")
        XCTAssertNil(downloads.children("playlist/album-1"), "a playlist id never opens an album")

        for id in ["album/album-1", "album/album-1/track-2", "audiobook/book-1", "playlist/playlist-1", "playlist/playlist-1/track-p"] {
            XCTAssertFalse(downloads.resolve(id).tracks.isEmpty, id)
        }
        XCTAssertEqual(downloads.resolve("album/album-1/track-2").startIndex, 1)
        XCTAssertTrue(downloads.resolve("favorites/track-1").tracks.isEmpty)
    }

    func testCachedDetailOrdersByDiscTrackAndTitle() throws {
        let album = try XCTUnwrap(try albums([item("album-1", "music", [
            file("untitled", ["trackNumber": 1]),
            file("disc-2", ["trackNumber": 1]),
            file("beta", ["trackNumber": 2]),
            file("alpha"),
            file("opener", ["trackNumber": 9]),
        ], ["detail": ["files": [
            ["id": "disc-2", "title": "Second disc opener", "track_number": 1, "disc_number": 2],
            ["id": "opener", "title": "Opener", "track_number": 1],
            ["id": "beta", "title": "Beta"],
            ["id": "alpha", "title": "Alpha"],
            ["id": "untitled", "file_path": "Music/Band/Album/Aaa_bonus.flac"],
        ]]])]).first)
        XCTAssertEqual(
            OfflineLibrary.playOrder(album).map { $0.mediaFileId }, ["opener", "alpha", "beta", "untitled", "disc-2"],
            "disc, then track, then the title or the path of an untitled file")
        let untitled = try XCTUnwrap(album.files.first { $0.mediaFileId == "untitled" })
        XCTAssertEqual(OfflineLibrary.track(album, untitled)?.title, "Aaa bonus")
    }

    func testWithoutDetailTheFileFieldsOrderAndNotCompletionOrder() throws {
        let downloads = try library([item("album-1", "music", [
            file("third", ["trackNumber": 3, "title": "Third"]),
            file("bonus-b", ["title": "B side"]),
            file("first", ["trackNumber": 1, "title": "First"]),
            file("bonus-a", ["title": "A side"]),
            file("second", ["trackNumber": 2, "title": "Second"]),
        ])])
        XCTAssertEqual(
            ids(downloads.resolve("album/album-1")), ["first", "second", "third", "bonus-a", "bonus-b"])
        XCTAssertEqual(
            downloads.children("album/album-1")?.map { $0.title }, ["First", "Second", "Third", "A side", "B side"])
    }

    func testAFileMissingOnDiskIsNeitherListedNorQueued() throws {
        let downloads = try library([item("album-1", "music", [
            file("one", ["trackNumber": 1]), file("two", ["trackNumber": 2]), file("three", ["trackNumber": 3]),
        ])], missing: ["two"])
        XCTAssertEqual(downloads.children("album/album-1")?.map { $0.mediaId }, ["album/album-1/one", "album/album-1/three"])
        XCTAssertEqual(ids(downloads.resolve("album/album-1")), ["one", "three"])
        XCTAssertEqual(downloads.resolve("album/album-1/two").startIndex, 0, "a start file that is gone falls back to the beginning")
    }

    func testAnAudiobookStartsWhereThisDeviceStopped() throws {
        let resumed = try library([book], remembered: ["book": position("ch-3", 754)]).resolve("audiobook/book")
        XCTAssertEqual(ids(resumed), ["ch-1", "ch-2", "ch-3", "ch-4"])
        XCTAssertEqual(resumed.startIndex, 2)
        XCTAssertEqual(resumed.startTimeSeconds, 754)
        XCTAssertTrue(resumed.tracks.allSatisfy { $0.isAudiobook })

        let viaAlbumId = try library([book], remembered: ["book": position("ch-3", 754)]).resolve("album/book")
        XCTAssertEqual(viaAlbumId.startIndex, 2, "the type comes from the download, not from the id")

        let fresh = try library([book]).resolve("audiobook/book")
        XCTAssertEqual(fresh.startIndex, 0)
        XCTAssertEqual(fresh.startTimeSeconds, 0)

        let music = try library(
            [item("book", "music", [file("ch-1"), file("ch-2")])], remembered: ["book": position("ch-2", 30)]).resolve("album/book")
        XCTAssertEqual(music.startIndex, 0, "music always starts at the top")
        XCTAssertEqual(music.startTimeSeconds, 0)
    }

    func testAFinishedChapterStartsTheNextAtZero() throws {
        let next = try library([book], remembered: ["book": position("ch-2", 1_800, watched: true)]).resolve("audiobook/book")
        XCTAssertEqual(next.startIndex, 2)
        XCTAssertEqual(next.startTimeSeconds, 0)

        let finished = try library([book], remembered: ["book": position("ch-4", 1_800, watched: true)]).resolve("audiobook/book")
        XCTAssertEqual(finished.startIndex, 0, "a finished book starts over")
        XCTAssertEqual(finished.startTimeSeconds, 0)
    }

    func testARememberedChapterThatIsGoneStartsTheNextDownloadedOne() throws {
        let gone = try library([book], missing: ["ch-2"], remembered: ["book": position("ch-2", 600)]).resolve("audiobook/book")
        XCTAssertEqual(ids(gone), ["ch-1", "ch-3", "ch-4"])
        XCTAssertEqual(gone.startIndex, 1)
        XCTAssertEqual(gone.startTimeSeconds, 0)

        let skipped = try library(
            [book], missing: ["ch-3"], remembered: ["book": position("ch-2", 1_800, watched: true)]).resolve("audiobook/book")
        XCTAssertEqual(ids(skipped)[skipped.startIndex], "ch-4", "a finished chapter moves on to the next one that is on disk")
        XCTAssertEqual(skipped.startTimeSeconds, 0)
    }

    func testAChapterThisDeviceNeverSavedStillPlacesTheBook() throws {
        let streamed = ["book": position("ch-3", 600)]
        let detailOnly = item("book", "audiobook", [file("ch-1"), file("ch-2"), file("ch-4")], ["detail": book["detail"]!])
        let notListed = try library([detailOnly], remembered: streamed).resolve("audiobook/book")
        XCTAssertEqual(ids(notListed), ["ch-1", "ch-2", "ch-4"])
        XCTAssertEqual(notListed.startIndex, 2, "the detail lists the whole book, so the chapter after the streamed one starts")
        XCTAssertEqual(notListed.startTimeSeconds, 0)

        let pending = item("book", "audiobook", [file("ch-1"), file("ch-2"), ["mediaFileId": "ch-3"], file("ch-4")], ["detail": book["detail"]!])
        let downloading = try library([pending], remembered: streamed).resolve("audiobook/book")
        XCTAssertEqual(ids(downloading), ["ch-1", "ch-2", "ch-4"], "a file without a local path is never queued")
        XCTAssertEqual(downloading.startIndex, 2)

        let bare = item("book", "audiobook", [
            file("ch-1", ["trackNumber": 1]), ["mediaFileId": "ch-3", "trackNumber": 3], file("ch-4", ["trackNumber": 4]),
        ])
        let withoutDetail = try library([bare], remembered: streamed).resolve("audiobook/book")
        XCTAssertEqual(ids(withoutDetail), ["ch-1", "ch-4"])
        XCTAssertEqual(withoutDetail.startIndex, 1, "without detail the catalog files still place the book")
        XCTAssertEqual(try library([bare], remembered: streamed).children("audiobook/book")?.map { $0.mediaId },
                       ["audiobook/book/ch-1", "audiobook/book/ch-4"])
    }

    func testATrailingFileIdStartsThatFileAtZero() throws {
        let downloads = try library([book], remembered: ["book": position("ch-2", 754)])
        let chosen = downloads.resolve("audiobook/book/ch-4")
        XCTAssertEqual(chosen.startIndex, 3)
        XCTAssertEqual(chosen.startTimeSeconds, 0)
    }

    func testTheRecentListGivesAudiobooksHeardOnThisDeviceNewestFirst() throws {
        let downloads = try library([
            item("older", "audiobook", [file("older-1")]),
            item("unheard", "audiobook", [file("unheard-1")]),
            item("newer", "audiobook", [file("newer-1"), file("newer-2")]),
            item("album-1", "music", [file("track-1")]),
        ], remembered: [
            "older": position("older-1", 10, at: 1_000),
            "newer": position("newer-2", 42, at: 2_000),
            "album-1": position("track-1", 5, at: 3_000),
        ])
        XCTAssertEqual(downloads.children("recent")?.map { $0.mediaId }, ["audiobook/newer", "audiobook/older"])
        XCTAssertEqual(downloads.children("recent")?.map { $0.group }, ["continue", "continue"])
        XCTAssertEqual(downloads.children("audiobooks")?.map { $0.group }, [nil, nil, nil], "only the recent list groups books")
        let recent = downloads.resolveRecent()
        XCTAssertEqual(ids(recent), ["newer-1", "newer-2"])
        XCTAssertEqual(recent.startIndex, 1)
        XCTAssertEqual(recent.startTimeSeconds, 42)
        XCTAssertEqual(ids(downloads.resolve("recent")), ["newer-1", "newer-2"])
    }

    func testAudiobooksListByBookNumberThenTitle() throws {
        let downloads = try library([
            item("loose", "audiobook", [file("loose-1")], ["title": "A loose book"]),
            item("second", "audiobook", [file("second-1")], ["detail": ["book_number": 2]]),
            item("first", "audiobook", [file("first-1")], ["detail": ["book_number": 1.5]]),
        ])
        XCTAssertEqual(
            downloads.children("audiobooks")?.map { $0.mediaId }, ["audiobook/first", "audiobook/second", "audiobook/loose"])
    }

    func testKidsModeHidesWhatTheAppHides() throws {
        let items = [
            item("kids-album", "music", [file("kids-track")], ["libraryId": "kids-lib"]),
            item("adult-album", "music", [file("adult-track")], ["libraryId": "adult-lib"]),
            item("older-download", "audiobook", [file("older-chapter")], ["detail": ["library_id": "kids-lib"]]),
        ]
        let downloads = try library(items, kids: OfflineLibraryTests.kidsMode)
        XCTAssertEqual(downloads.children("albums")?.map { $0.mediaId }, ["album/kids-album"])
        XCTAssertEqual(downloads.children("audiobooks")?.map { $0.mediaId }, ["audiobook/older-download"])
        XCTAssertNil(downloads.children("album/adult-album"))
        XCTAssertEqual(try library(items).children("albums")?.count, 2)
    }

    func testKidsModeGuardsResolve() throws {
        let downloads = try library([
            item("adult-album", "music", [file("adult-track")], ["libraryId": "adult-lib"]),
            item("kids-album", "music", [file("kids-track")], ["libraryId": "kids-lib"]),
        ], kids: OfflineLibraryTests.kidsMode)
        XCTAssertTrue(downloads.resolve("album/adult-album").tracks.isEmpty)
        XCTAssertTrue(downloads.resolve("album/adult-album/adult-track").tracks.isEmpty)
        XCTAssertEqual(ids(downloads.resolve("album/kids-album")), ["kids-track"])
    }

    func testAPolicyThatWasNeverSentHidesEverything() throws {
        let downloads = try library([
            item("kids-album", "music", [file("kids-track")], ["libraryId": "kids-lib"]),
            item("playlist-1", "playlist", [file("track-p", ["libraryId": "kids-lib"])]),
        ], kids: .unknown)
        XCTAssertNil(downloads.children(CarPlayBrowse.rootId))
        XCTAssertNil(downloads.children("albums"))
        XCTAssertTrue(downloads.resolve("album/kids-album").tracks.isEmpty)
        XCTAssertTrue(downloads.resolve("playlist/playlist-1").tracks.isEmpty)
    }

    func testPlaylistTracksKeepTheirOwnAlbumAndTheirOrder() throws {
        let playlist = item("playlist-1", "playlist", [
            file("track-c", ["position": 2, "albumId": "album-c", "albumTitle": "Third album", "libraryId": "kids-lib"]),
            file("track-a", ["position": 0, "albumId": "album-a", "albumTitle": "First album", "albumArtist": "Band A", "libraryId": "kids-lib"]),
            file("track-x", ["position": 3, "albumId": "album-x", "albumTitle": "Adult album", "libraryId": "adult-lib"]),
            file("track-b", ["position": 1, "libraryId": "kids-lib"]),
        ], [
            "title": "Road trip", "posterUrl": "/api/assets?path=road-trip.jpg",
            "detail": ["playlist": ["id": "playlist-1", "name": "Road trip"], "tracks": [
                ["media_file_id": "track-b", "track_title": "Song B", "artist": "Band B", "album_id": "album-b",
                 "album_title": "Second album", "album_artist": "Band B", "replaygain_track_gain": -3.5,
                 "poster_url": "/api/assets?path=album-b.jpg", "album_year": 2001],
            ]],
        ])
        let resolved = try library([playlist]).resolve("playlist/playlist-1")
        XCTAssertEqual(ids(resolved), ["track-a", "track-b", "track-c", "track-x"])
        XCTAssertEqual(resolved.tracks.map { $0.albumId }, ["album-a", "album-b", "album-c", "album-x"])
        XCTAssertEqual(resolved.tracks.map { $0.albumTitle }, ["First album", "Second album", "Third album", "Adult album"])
        XCTAssertEqual(resolved.tracks[0].albumArtist, "Band A")
        XCTAssertEqual(resolved.tracks[1].title, "Song B")
        XCTAssertEqual(resolved.tracks[1].replaygainTrackGain, -3.5)
        XCTAssertEqual(resolved.tracks.map { $0.posterUrl }, ["", "/api/assets?path=album-b.jpg", "", ""], "never the playlist's own cover")
        XCTAssertEqual(resolved.tracks[1].albumYear, 2001)
        XCTAssertEqual(resolved.tracks[1].albumLine, "Second album (2001)")
        XCTAssertEqual(resolved.tracks.map { $0.mediaType }, ["music", "music", "music", "music"])
        XCTAssertEqual(resolved.tracks[1].browseMediaId, "album/album-b/track-b")
        let rows = try XCTUnwrap(try library([playlist]).children("playlist/playlist-1"))
        XCTAssertEqual(rows.map { $0.posterUrl }, [nil, "/api/assets?path=album-b.jpg", nil, nil])
        XCTAssertEqual(rows.map { $0.artworkId }, ["album-a", "album-b", "album-c", "album-x"])
        XCTAssertEqual(
            try library([playlist]).children("playlists")?.first?.artworkId, "album-a",
            "a playlist without a saved poster shows the cover of its first track's album")

        let filtered = try library([playlist], kids: OfflineLibraryTests.kidsMode)
        XCTAssertEqual(ids(filtered.resolve("playlist/playlist-1")), ["track-a", "track-b", "track-c"])
        XCTAssertEqual(
            filtered.children("playlist/playlist-1")?.map { $0.mediaId },
            ["playlist/playlist-1/track-a", "playlist/playlist-1/track-b", "playlist/playlist-1/track-c"])
        XCTAssertEqual(filtered.resolve("playlist/playlist-1/track-c").startIndex, 2)
    }

    func testDownloadedFavoritesKeepTheServerIds() throws {
        let other = item("playlist-1", "playlist", [file("track-p")])
        let favorites = item("favorites", "playlist", [
            file("fav-2", ["position": 1, "albumId": "album-2"]),
            file("fav-1", ["position": 0, "albumId": "album-1"]),
        ], ["title": "Favorite tracks"])
        let downloads = try library([other, favorites])
        XCTAssertEqual(downloads.children("playlists")?.map { $0.mediaId }, ["favorites", "playlist/playlist-1"])
        XCTAssertEqual(downloads.children("favorites")?.map { $0.mediaId }, ["favorites/fav-1", "favorites/fav-2"])
        XCTAssertEqual(ids(downloads.resolve("favorites")), ["fav-1", "fav-2"])
        let chosen = downloads.resolve("favorites/fav-2")
        XCTAssertEqual(ids(chosen), ["fav-1", "fav-2"])
        XCTAssertEqual(chosen.startIndex, 1)
        XCTAssertEqual(chosen.startTimeSeconds, 0)

        let without = try library([other])
        XCTAssertNil(without.children("favorites"), "favorites that were never downloaded stay failed")
        XCTAssertTrue(without.resolve("favorites/fav-1").tracks.isEmpty)
    }

    func testTracksCarryTheFieldsOfTheAppPlayer() throws {
        let album = try XCTUnwrap(try albums([item("album-1", "music", [file("track-1", ["durationSeconds": 99])], [
            "libraryId": "music-lib",
            "detail": [
                "title": "Abbey Road", "album_artist": "The Beatles", "release_date": "1969-09-26T00:00:00Z",
                "poster_url": "/api/assets?path=abbey.jpg",
                "files": [["id": "track-1", "title": "Come Together", "track_number": 1, "disc_number": 1,
                           "duration_seconds": 259, "replaygain_track_gain": -6.2, "replaygain_album_gain": -7.1]],
            ],
        ])]).first)
        let track = try XCTUnwrap(OfflineLibrary.track(album, album.files[0]))
        XCTAssertEqual(track.title, "Come Together")
        XCTAssertEqual(track.artist, "The Beatles", "a file without its own artist takes the album artist")
        XCTAssertEqual(track.albumId, "album-1")
        XCTAssertEqual(track.albumTitle, "Abbey Road")
        XCTAssertEqual(track.albumArtist, "The Beatles")
        XCTAssertEqual(track.albumYear, 1969)
        XCTAssertEqual(track.posterUrl, "/api/assets?path=abbey.jpg")
        XCTAssertEqual(track.durationSeconds, 259)
        XCTAssertEqual(track.replaygainTrackGain, -6.2)
        XCTAssertEqual(track.replaygainAlbumGain, -7.1)
        XCTAssertEqual(track.mediaType, "music")
        XCTAssertEqual(track.json["libraryId"] as? String, "music-lib")
        XCTAssertEqual(track.json["trackNumber"] as? Int, 1)
        XCTAssertEqual(track.browseMediaId, "album/album-1/track-1")
    }
}
