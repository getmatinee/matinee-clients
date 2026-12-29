// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Read-only view of the app's offline catalog, where an unreadable catalog means nothing is downloaded

import Foundation

// One downloaded album, audiobook or playlist, whose files keep the ones without a copy on this device so the order stays the whole book
struct Album {
    let mediaId: String
    let mediaType: String
    let title: String
    let albumArtist: String
    let year: Int
    let bookNumber: Double?
    let libraryId: String?
    let certificationAge: Double?
    let posterUrl: String
    let posterPath: String
    let files: [AlbumFile]
}

// Title and filePath are the keys sortAlbumFiles compares, and the album fields, posterUrl and albumYear describe the album a playlist track comes from
struct AlbumFile {
    let mediaFileId: String
    let localPath: String
    let title: String
    let artist: String
    let track: Int?
    let disc: Int?
    let filePath: String
    let duration: Double
    let gains: (track: Double?, album: Double?)
    let position: Int?
    let albumId: String
    let albumTitle: String
    let albumArtist: String
    let albumYear: Int
    let posterUrl: String
    let libraryId: String?
}

public final class OfflineCatalog {

    static let shared = OfflineCatalog()

    // The data root is the Documents directory the Capacitor app called Directory.Data, and every catalog localPath is relative to it
    public static var rootDirectory: URL {
        return FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    }

    private static let catalogPath = "matinee/catalog.json"

    struct Snapshot {
        var files: [String: String] = [:]
        var posters: [String: String] = [:]
        var albums: [Album] = []
    }

    private let root: URL
    private let lock = NSLock()
    private var snapshot = Snapshot()
    private var loadedStamp: Date?
    private var loadedOwner = ""

    init(root: URL = OfflineCatalog.rootDirectory) {
        self.root = root
    }

    func localFile(_ mediaFileId: String, owner: SessionStore.Credentials?) -> URL? {
        guard let owner = owner, !mediaFileId.isEmpty, let path = load(owner: owner).files[mediaFileId] else { return nil }
        return existing(path)
    }

    // Checked on every call, so a deleted download hands its cover back to the server copy at the next update
    func poster(_ mediaId: String, owner: SessionStore.Credentials?) -> URL? {
        guard let owner = owner, !mediaId.isEmpty, let path = load(owner: owner).posters[mediaId] else { return nil }
        let file = root.appendingPathComponent(path)
        return FileManager.default.fileExists(atPath: file.path) ? file : nil
    }

    func audio(owner: SessionStore.Credentials) -> [Album] {
        return load(owner: owner).albums
    }

    func onDisk(_ file: AlbumFile) -> Bool {
        return existing(file.localPath) != nil
    }

    static func parse(_ data: Data, owner: SessionStore.Credentials) -> Snapshot {
        var snapshot = Snapshot()
        guard
            let document = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let items = document["items"] as? [[String: Any]]
        else {
            return snapshot
        }
        var covers: [String: String] = [:]
        for item in items where owner.owns(item["owner"] as? String ?? "") {
            let mediaId = text(item["mediaId"])
            let poster = text((item["artwork"] as? [String: Any])?["poster"])
            if !mediaId.isEmpty && !poster.isEmpty {
                snapshot.posters[mediaId] = poster
            }
            for (albumId, path) in item["covers"] as? [String: Any] ?? [:] where !albumId.isEmpty && !text(path).isEmpty {
                covers[albumId] = text(path)
            }
            for file in item["files"] as? [[String: Any]] ?? [] {
                let id = text(file["mediaFileId"])
                let path = text(file["localPath"])
                if !id.isEmpty && !path.isEmpty {
                    snapshot.files[id] = path
                }
            }
            if let album = album(item) {
                snapshot.albums.append(album)
            }
        }
        snapshot.posters.merge(covers) { own, _ in own }
        return snapshot
    }

    // Size above zero, since an interrupted copy can leave an empty file behind. An empty path would name the data root itself
    private func existing(_ path: String) -> URL? {
        let file = root.appendingPathComponent(path)
        guard !path.isEmpty,
              let size = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? NSNumber,
              size.int64Value > 0
        else { return nil }
        return file
    }

    private func load(owner: SessionStore.Credentials) -> Snapshot {
        lock.lock()
        defer { lock.unlock() }

        let catalog = root.appendingPathComponent(OfflineCatalog.catalogPath)
        let stamp = (try? FileManager.default.attributesOfItem(atPath: catalog.path))?[.modificationDate] as? Date
        if stamp == loadedStamp && owner.scope == loadedOwner {
            return snapshot
        }
        loadedStamp = stamp
        loadedOwner = owner.scope
        snapshot = Snapshot()
        guard stamp != nil, let data = try? Data(contentsOf: catalog) else {
            return snapshot
        }
        snapshot = OfflineCatalog.parse(data, owner: owner)
        return snapshot
    }

    // Library and certification come from the item first, as in the kids filter of the app
    private static func album(_ item: [String: Any]) -> Album? {
        let mediaType = text(item["mediaType"])
        let mediaId = text(item["mediaId"])
        guard ["music", "audiobook", "playlist"].contains(mediaType), !mediaId.isEmpty else { return nil }
        let playlist = mediaType == "playlist"
        let detail = item["detail"] as? [String: Any] ?? [:]
        let detailRows = detail[playlist ? "tracks" : "files"] as? [[String: Any]] ?? []
        var rows: [String: [String: Any]] = [:]
        for row in detailRows {
            rows[text(row[playlist ? "media_file_id" : "id"])] = row
        }
        var entries = (item["files"] as? [[String: Any]] ?? []).filter { !text($0["mediaFileId"]).isEmpty }
        if !playlist {
            var listed = Set(entries.map { text($0["mediaFileId"]) })
            for id in detailRows.map({ text($0["id"]) }) where !id.isEmpty && listed.insert(id).inserted {
                entries.append(["mediaFileId": id])
            }
        }
        let title = first(text(detail["title"]), text(item["title"]))
        let fileArtist = entries.lazy.map { text($0["albumArtist"]) }.first { !$0.isEmpty } ?? ""
        let albumArtist = playlist ? "" : first(text(detail["album_artist"]), fileArtist)
        let libraryId = item["libraryId"] as? String ?? detail["library_id"] as? String
        let files = entries.map { file -> AlbumFile in
            let id = text(file["mediaFileId"])
            let row = rows[id] ?? [:]
            let rowTitle = text(row[playlist ? "track_title" : "title"])
            let filePath = text(row["file_path"])
            return AlbumFile(
                mediaFileId: id,
                localPath: text(file["localPath"]),
                title: rowTitle.isEmpty && filePath.isEmpty ? text(file["title"]) : rowTitle,
                artist: first(text(row["artist"]), text(file["artist"])),
                track: integer(row.isEmpty ? file["trackNumber"] : row["track_number"]),
                disc: integer(row.isEmpty ? file["discNumber"] : row["disc_number"]),
                filePath: filePath,
                duration: number(row["duration_seconds"]) ?? number(file["durationSeconds"]) ?? 0,
                gains: (number(row["replaygain_track_gain"]), number(row["replaygain_album_gain"])),
                position: integer(file["position"]),
                albumId: first(text(row["album_id"]), playlist ? "" : mediaId, text(file["albumId"])),
                albumTitle: first(text(row["album_title"]), playlist ? "" : title, text(file["albumTitle"])),
                albumArtist: first(text(row["album_artist"]), playlist ? "" : albumArtist, text(file["albumArtist"])),
                albumYear: integer(row["album_year"]) ?? 0,
                posterUrl: text(row["poster_url"]),
                libraryId: row["library_id"] as? String ?? (playlist ? nil : libraryId) ?? file["libraryId"] as? String)
        }
        return Album(
            mediaId: mediaId,
            mediaType: mediaType,
            title: title,
            albumArtist: albumArtist,
            year: Int(text(detail["release_date"]).prefix(4)) ?? 0,
            bookNumber: number(detail["book_number"]),
            libraryId: libraryId,
            certificationAge: item.keys.contains("certificationAge")
                ? number(item["certificationAge"]) : number(detail["certification_age"]),
            posterUrl: first(text(detail["poster_url"]), text(item["posterUrl"])),
            posterPath: text((item["artwork"] as? [String: Any])?["poster"]),
            files: files)
    }

    private static func first(_ values: String...) -> String {
        return values.first { !$0.isEmpty } ?? ""
    }

    private static func text(_ value: Any?) -> String {
        return value as? String ?? ""
    }

    private static func number(_ value: Any?) -> Double? {
        guard let value = (value as? NSNumber)?.doubleValue, value.isFinite else { return nil }
        return value
    }

    private static func integer(_ value: Any?) -> Int? {
        return number(value).flatMap { Int(exactly: $0.rounded(.towardZero)) }
    }
}
