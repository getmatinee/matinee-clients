// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// CarPlay rows and the lock screen show the bundled Matinee cover where a track, album or list has none or its cover fails to load

import MediaPlayer
import UIKit
import XCTest
@testable import MatineeMediaPlayer

final class CoverPlaceholderTests: XCTestCase {

    private static let server = "https://server.test"
    private static let posterPath = "matinee/art/album-1-poster.jpg"

    private var root: URL!
    private var defaultsName = ""

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("cover-placeholder-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("matinee/art"), withIntermediateDirectories: true)
        defaultsName = "matinee.tests.placeholder." + UUID().uuidString
    }

    override func tearDownWithError() throws {
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        try? FileManager.default.removeItem(at: root)
        UserDefaults(suiteName: defaultsName)?.removePersistentDomain(forName: defaultsName)
    }

    private func signedIn() -> SessionStore {
        let store = SessionStore(defaults: UserDefaults(suiteName: defaultsName)!, keychain: MemoryKeychain())
        store.putContext(baseUrl: CoverPlaceholderTests.server, userId: "account-a", token: "mtk_test", deviceId: "phone", quality: nil)
        return store
    }

    private func savePoster() throws {
        let image = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).image { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        }
        try image.jpegData(compressionQuality: 0.9)!.write(to: root.appendingPathComponent(CoverPlaceholderTests.posterPath))
        let catalog: [String: Any] = ["items": [[
            "owner": "[\"" + CoverPlaceholderTests.server + "\",\"account-a\"]", "mediaId": "album-1", "mediaType": "music",
            "artwork": ["poster": CoverPlaceholderTests.posterPath], "files": [] as [Any],
        ]]]
        try JSONSerialization.data(withJSONObject: catalog).write(to: root.appendingPathComponent("matinee/catalog.json"))
    }

    private static func track(posterUrl: String) -> Track {
        return Track.fromWeb(["mediaFileId": "track-1", "trackTitle": "Song", "albumId": "album-1", "posterUrl": posterUrl])!
    }

    private static func shownArtworkWidth() -> CGFloat? {
        guard let artwork = MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPMediaItemPropertyArtwork] as? MPMediaItemArtwork else { return nil }
        return artwork.bounds.width
    }

    func testThePlaceholderShipsInTheModulesResourceBundle() throws {
        let placeholder = try XCTUnwrap(ArtworkLoader.placeholder)
        XCTAssertEqual(placeholder.size.width * placeholder.scale, 512)
        XCTAssertEqual(placeholder.size.height * placeholder.scale, 512)
    }

    func testOnlyAlbumsAudiobooksPlaylistsAndTracksShowThePlaceholder() {
        let cases: [(String, Bool)] = [
            ("album/a1", true),
            ("album/a1/t1", true),
            ("audiobook/b1", true),
            ("audiobook/b1/c1", true),
            ("playlist/p1", true),
            ("playlist/p1/t1", true),
            ("favorites", true),
            ("favorites/t1", true),
            ("artist/Abba", false),
            ("genre/g1", false),
            ("albums", false),
            ("playlists", false),
            ("recent", false),
        ]
        for (mediaId, want) in cases {
            let item = CarPlayBrowseItem(mediaId: mediaId, title: "", subtitle: nil, posterUrl: nil, playable: false)
            XCTAssertEqual(item.showsCover, want, mediaId)
        }
    }

    func testACategoryNeverShowsThePlaceholder() {
        let rows = CarPlayBrowse.parse(["items": [
            ["id": "favorites", "key": "favorites", "title": "Favorite tracks", "browsable": true],
            ["id": "album/a1", "title": "Uncovered", "browsable": true],
        ]])
        XCTAssertEqual(rows.map { $0.showsCover }, [false, true], "the favorites category in the More list keeps no picture")
    }

    func testATrackWithoutACoverShowsThePlaceholderOnTheLockScreen() {
        let center = NowPlayingCenter(artwork: ArtworkLoader(store: signedIn(), catalog: OfflineCatalog(root: root)))
        center.update(track: CoverPlaceholderTests.track(posterUrl: ""), positionSeconds: 0, durationSeconds: 60, isPlaying: true, rate: 1)
        XCTAssertEqual(CoverPlaceholderTests.shownArtworkWidth(), ArtworkLoader.placeholder?.size.width)

        center.clear()
        center.update(track: CoverPlaceholderTests.track(posterUrl: ""), positionSeconds: 0, durationSeconds: 60, isPlaying: true, rate: 1)
        XCTAssertEqual(CoverPlaceholderTests.shownArtworkWidth(), ArtworkLoader.placeholder?.size.width, "a cleared lock screen gets it back")
    }

    func testACoverThatArrivesLaterReplacesThePlaceholder() throws {
        let center = NowPlayingCenter(artwork: ArtworkLoader(store: signedIn(), catalog: OfflineCatalog(root: root)))
        center.update(track: CoverPlaceholderTests.track(posterUrl: ""), positionSeconds: 0, durationSeconds: 60, isPlaying: true, rate: 1)
        XCTAssertEqual(CoverPlaceholderTests.shownArtworkWidth(), ArtworkLoader.placeholder?.size.width)

        try savePoster()
        center.update(track: CoverPlaceholderTests.track(posterUrl: ""), positionSeconds: 1, durationSeconds: 60, isPlaying: true, rate: 1)
        let placeholder = ArtworkLoader.placeholder?.size.width
        let saved = expectation(for: NSPredicate { _, _ in
            guard let width = CoverPlaceholderTests.shownArtworkWidth() else { return false }
            return width != placeholder
        }, evaluatedWith: nil)
        wait(for: [saved], timeout: 5)
    }

    func testACoverThatFailsToLoadShowsThePlaceholder() {
        let center = NowPlayingCenter(artwork: ArtworkLoader(store: signedIn(), catalog: OfflineCatalog(root: root)))
        center.update(
            track: CoverPlaceholderTests.track(posterUrl: "http://127.0.0.1:9/cover.jpg"), positionSeconds: 0, durationSeconds: 60,
            isPlaying: true, rate: 1)
        let placeholder = ArtworkLoader.placeholder?.size.width
        let shown = expectation(for: NSPredicate { _, _ in CoverPlaceholderTests.shownArtworkWidth() == placeholder }, evaluatedWith: nil)
        wait(for: [shown], timeout: 10)
    }
}
