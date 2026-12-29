// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The one place a server row turns into the web player's MusicTrack shape, asserted key by key since a lost field breaks the queue

import XCTest
@testable import MatineeMediaPlayer

final class TrackTests: XCTestCase {

    private let row: [String: Any] = [
        "media_file_id": "file-1",
        "track_title": "Come Together",
        "artist": "The Beatles",
        "track_number": 1,
        "disc_number": 1,
        "album_id": "album-1",
        "album_title": "Abbey Road",
        "poster_url": "/api/assets?path=cover.jpg",
        "duration_seconds": 259.5,
        "replaygain_track_gain": -3.2,
        "library_id": NSNull(),
    ]

    func testACarRowBecomesTheWebShape() {
        let track = Track.fromCarRow(row, mediaType: "music")
        XCTAssertNotNil(track)
        XCTAssertEqual(track?.mediaFileId, "file-1")
        XCTAssertEqual(track?.title, "Come Together")
        XCTAssertEqual(track?.artist, "The Beatles")
        XCTAssertEqual(track?.albumTitle, "Abbey Road")
        XCTAssertEqual(track?.durationSeconds, 259.5)
        XCTAssertEqual(track?.json["trackNumber"] as? Int, 1)
        XCTAssertEqual(track?.json["replaygainTrackGain"] as? Double, -3.2)
    }

    func testANullColumnIsLeftOutRatherThanSentAsNull() {
        let track = Track.fromCarRow(row, mediaType: "music")
        XCTAssertNil(track?.json["libraryId"])
    }

    func testARowWithoutAFileIdIsNotAQueueEntry() {
        XCTAssertNil(Track.fromCarRow(["track_title": "Orphan"], mediaType: "music"))
        XCTAssertNil(Track.fromWeb(nil))
    }

    func testTheMediaTypeDecidesTheIdTheCarPlaysBack() {
        let book = Track.fromCarRow(row, mediaType: "audiobook")
        XCTAssertEqual(book?.browseMediaId, "audiobook/album-1")
        XCTAssertTrue(book?.isAudiobook ?? false)

        let song = Track.fromCarRow(row, mediaType: "music")
        XCTAssertEqual(song?.browseMediaId, "album/album-1/file-1")
    }

    func testAnEntryWithoutAnArtistFallsBackToItsAlbum() {
        var bare = row
        bare.removeValue(forKey: "artist")
        XCTAssertEqual(Track.fromCarRow(bare, mediaType: "music")?.subtitle, "Abbey Road")
    }

    func testTheArtistLineLinksToTheAlbumArtist() {
        var featured = row
        featured["artist"] = "Rammstein feat. Someone"
        featured["album_artist"] = "Rammstein"
        XCTAssertEqual(Track.fromCarRow(featured, mediaType: "music")?.artistBrowseId, "artist/Rammstein")
        var bare = row
        bare.removeValue(forKey: "artist")
        XCTAssertEqual(Track.fromCarRow(bare, mediaType: "music")?.artistBrowseId, "")
    }

    func testTheAlbumLineCarriesTheYearForMusicOnly() {
        var dated = row
        dated["album_year"] = 1969
        XCTAssertEqual(Track.fromCarRow(dated, mediaType: "music")?.albumLine, "Abbey Road (1969)")
        XCTAssertEqual(Track.fromCarRow(dated, mediaType: "music")?.albumBrowseId, "album/album-1")
        XCTAssertEqual(Track.fromCarRow(dated, mediaType: "audiobook")?.albumLine, "Abbey Road")
        XCTAssertEqual(Track.fromCarRow(dated, mediaType: "audiobook")?.albumBrowseId, "")
    }
}
