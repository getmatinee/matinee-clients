// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for when the recent list in the car reloads

import XCTest
@testable import MatineeMediaPlayer

final class RecentRefreshTests: XCTestCase {

    private var due: [() -> Void] = []
    private var delays: [TimeInterval] = []
    private var reloads = 0

    private func refresh(playing track: Track? = nil) -> RecentRefresh {
        return RecentRefresh(playing: track, schedule: { [unowned self] delay, work in
            self.delays.append(delay)
            self.due.append(work)
        }, reload: { [unowned self] in
            self.reloads += 1
        })
    }

    private func track(_ fileId: String, _ albumId: String, _ mediaType: String = "music", duration: Double = 0) -> Track? {
        return Track.fromWeb(["mediaFileId": fileId, "albumId": albumId, "mediaType": mediaType, "durationSeconds": duration])
    }

    private func elapse() {
        let now = due
        due = []
        now.forEach { $0() }
    }

    func testAnotherAlbumReloadsRecentAndAnotherTrackOfTheSameAlbumDoesNot() {
        let recent = refresh()
        recent.playing(track("a1", "album-a"))
        elapse()
        XCTAssertEqual(reloads, 1)
        recent.playing(track("a2", "album-a"))
        recent.playing(track("a3", "album-a"))
        XCTAssertTrue(due.isEmpty, "tracks of one album schedule nothing")
        recent.playing(track("b1", "album-b"))
        elapse()
        XCTAssertEqual(reloads, 2)
        recent.playing(track("c2", "book-c", "audiobook"))
        elapse()
        XCTAssertEqual(reloads, 3, "an audiobook counts like an album")
    }

    func testStoppingPlaybackReloadsRecentOnce() {
        let recent = refresh()
        recent.playing(track("a1", "album-a"))
        elapse()
        recent.playing(nil)
        elapse()
        XCTAssertEqual(reloads, 2)
        recent.playing(nil)
        XCTAssertTrue(due.isEmpty, "nothing that plays cannot stop again")
        recent.playing(track("a1", "album-a"))
        elapse()
        XCTAssertEqual(reloads, 3, "the same album started again moves up the list")
    }

    func testChangesWithinTheGapShareOneReload() {
        let recent = refresh()
        recent.playing(track("a1", "album-a"))
        recent.playing(track("b1", "album-b"))
        recent.playing(track("c1", "book-c", "audiobook"))
        recent.playing(nil)
        XCTAssertEqual(due.count, 1)
        XCTAssertEqual(RecentRefresh.gapSeconds, 5)
        XCTAssertEqual(delays, [RecentRefresh.gapSeconds])
        XCTAssertEqual(reloads, 0, "nothing reloads before the gap is over")
        elapse()
        XCTAssertEqual(reloads, 1)
        recent.playing(track("d1", "album-d"))
        XCTAssertEqual(delays, [RecentRefresh.gapSeconds, RecentRefresh.gapSeconds], "the next change waits a whole gap again")
        elapse()
        XCTAssertEqual(reloads, 2)
    }

    func testTheAlbumPlayingWhenTheCarConnectsIsNoChange() {
        let recent = refresh(playing: track("a1", "album-a"))
        recent.playing(track("a2", "album-a"))
        XCTAssertTrue(due.isEmpty)
        recent.playing(nil)
        XCTAssertEqual(due.count, 1)
    }

    func testTheAlbumPlayingWhenTheCarConnectsReloadsOnceTheServerListsIt() throws {
        let a2 = try XCTUnwrap(track("a2", "album-a"))
        let recent = refresh(playing: track("a1", "album-a"))
        recent.recorded(a2, positionSeconds: 16, watched: false)
        XCTAssertTrue(due.isEmpty)
        recent.recorded(a2, positionSeconds: 32, watched: false)
        elapse()
        XCTAssertEqual(reloads, 1)
        recent.recorded(a2, positionSeconds: 40, watched: false)
        XCTAssertTrue(due.isEmpty)
    }

    func testTheFirstReportTheServerListsReloadsRecentOnceMore() throws {
        let b1 = try XCTUnwrap(track("b1", "album-b"))
        let recent = refresh()
        recent.playing(b1)
        elapse()
        XCTAssertEqual(reloads, 1, "the start reload runs before the server lists a music play")
        recent.recorded(b1, positionSeconds: 8, watched: false)
        recent.recorded(b1, positionSeconds: 16, watched: false)
        recent.recorded(b1, positionSeconds: 24, watched: false)
        XCTAssertTrue(due.isEmpty, "reports below the server's minimum list nothing")
        recent.recorded(b1, positionSeconds: 32, watched: false)
        elapse()
        XCTAssertEqual(reloads, 2)
        recent.recorded(b1, positionSeconds: 40, watched: false)
        let b2 = try XCTUnwrap(track("b2", "album-b"))
        recent.playing(b2)
        recent.recorded(b2, positionSeconds: 32, watched: false)
        XCTAssertTrue(due.isEmpty, "an album is listed once")
    }

    func testAReportForTheOutgoingAlbumDoesNotStandInForTheNewOne() throws {
        let a1 = try XCTUnwrap(track("a1", "album-a"))
        let b1 = try XCTUnwrap(track("b1", "album-b"))
        let recent = refresh()
        recent.playing(a1)
        elapse()
        recent.playing(b1)
        elapse()
        recent.recorded(a1, positionSeconds: 35, watched: false)
        XCTAssertTrue(due.isEmpty)
        recent.recorded(b1, positionSeconds: 32, watched: false)
        elapse()
        XCTAssertEqual(reloads, 3)
    }

    func testAListingReportInsideTheGapSharesTheStartReload() throws {
        let chapter = try XCTUnwrap(track("c1", "book-c", "audiobook"))
        let recent = refresh()
        recent.playing(chapter)
        recent.recorded(chapter, positionSeconds: 754, watched: false)
        XCTAssertEqual(due.count, 1)
        elapse()
        recent.recorded(chapter, positionSeconds: 756, watched: false)
        XCTAssertTrue(due.isEmpty)
        XCTAssertEqual(reloads, 1)
    }

    func testTheServerListsMusicFromThirtySecondsOrAPlayedThroughTrackAndABookFromAnyPosition() throws {
        XCTAssertEqual(RecentRefresh.musicListedSeconds, 30, "musicPlayMinimum in ws_insights.go")
        let song = try XCTUnwrap(track("s", "album", duration: 240))
        XCTAssertFalse(RecentRefresh.listed(song, positionSeconds: 29.9, watched: false))
        XCTAssertTrue(RecentRefresh.listed(song, positionSeconds: 30, watched: false))
        let intro = try XCTUnwrap(track("i", "album", duration: 20))
        XCTAssertFalse(RecentRefresh.listed(intro, positionSeconds: 17, watched: false))
        XCTAssertTrue(RecentRefresh.listed(intro, positionSeconds: 18, watched: false), "the server counts a short track played through as watched")
        let unknownLength = try XCTUnwrap(track("u", "album"))
        XCTAssertFalse(RecentRefresh.listed(unknownLength, positionSeconds: 20, watched: false))
        XCTAssertTrue(RecentRefresh.listed(unknownLength, positionSeconds: 20, watched: true), "the sleep timer's end reports watched")
        let chapter = try XCTUnwrap(track("c", "book", "audiobook", duration: 3600))
        XCTAssertFalse(RecentRefresh.listed(chapter, positionSeconds: 0, watched: false))
        XCTAssertTrue(RecentRefresh.listed(chapter, positionSeconds: 0.5, watched: false))
    }
}
