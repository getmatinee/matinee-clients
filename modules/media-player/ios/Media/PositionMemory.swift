// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Where this device last stopped in each audiobook, kept even after the server took the report so a book resumes while the server is out of reach

import Foundation

// at is the epoch milliseconds of the report
struct RememberedPosition: Equatable {

    let mediaFileId: String
    let positionSeconds: Double
    let watched: Bool
    let at: Double

    // The stored row and the dictionary rememberedPosition hands the app share these keys
    var json: [String: Any] {
        return [
            "mediaFileId": mediaFileId,
            "positionSeconds": positionSeconds,
            "watched": watched,
            "at": at,
        ]
    }
}

final class PositionMemory {

    static let shared = PositionMemory()

    static let maxAudiobooks = 100

    static var defaultFileURL: URL {
        return OfflineCatalog.rootDirectory.appendingPathComponent("matinee/matinee_position_memory.json")
    }

    static func merged(
        _ document: [String: RememberedPosition], albumId: String, with position: RememberedPosition
    ) -> [String: RememberedPosition] {
        var next = document
        next[albumId] = position
        return retained(next)
    }

    // Equal timestamps fall back to the album id, so the same document always keeps the same books
    static func retained(_ document: [String: RememberedPosition]) -> [String: RememberedPosition] {
        let newest = document.sorted { ($0.value.at, $0.key) > ($1.value.at, $1.key) }.prefix(maxAudiobooks)
        return Dictionary(uniqueKeysWithValues: newest.map { ($0.key, $0.value) })
    }

    static func decoded(_ data: Data?) -> [String: [String: RememberedPosition]] {
        guard let data = data,
              let raw = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              raw["version"] as? Int == 1,
              let scopes = raw["scopes"] as? [String: Any] else { return [:] }
        var loaded: [String: [String: RememberedPosition]] = [:]
        for (scope, value) in scopes {
            guard let rows = value as? [String: Any] else { continue }
            var books: [String: RememberedPosition] = [:]
            for (albumId, value) in rows {
                guard !albumId.isEmpty,
                      let row = value as? [String: Any],
                      let fileId = row["mediaFileId"] as? String, !fileId.isEmpty,
                      let position = row["positionSeconds"] as? Double, position.isFinite, position > 0,
                      let watched = row["watched"] as? Bool,
                      let at = row["at"] as? Double, at.isFinite else { continue }
                books[albumId] = RememberedPosition(mediaFileId: fileId, positionSeconds: position, watched: watched, at: at)
            }
            loaded[scope] = retained(books)
        }
        return loaded
    }

    static func encoded(_ scopes: [String: [String: RememberedPosition]]) -> Data? {
        let raw: [String: Any] = ["version": 1, "scopes": scopes.mapValues { rows in rows.mapValues { $0.json } }]
        return try? JSONSerialization.data(withJSONObject: raw)
    }

    private let fileURL: URL
    private let lock = NSLock()
    private var document: [String: [String: RememberedPosition]]?

    init(fileURL: URL = PositionMemory.defaultFileURL) {
        self.fileURL = fileURL
    }

    func position(albumId: String, scope: String) -> RememberedPosition? {
        lock.lock()
        defer { lock.unlock() }
        return loadLocked()[scope]?[albumId]
    }

    func record(_ position: RememberedPosition, albumId: String, scope: String) {
        lock.lock()
        defer { lock.unlock() }
        var scopes = loadLocked()
        scopes[scope] = PositionMemory.merged(scopes[scope] ?? [:], albumId: albumId, with: position)
        document = scopes
        guard let data = PositionMemory.encoded(scopes) else { return }
        try? FileManager.default.createDirectory(
            at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: fileURL, options: .atomic)
    }

    private func loadLocked() -> [String: [String: RememberedPosition]] {
        if let document = document {
            return document
        }
        let loaded = PositionMemory.decoded(try? Data(contentsOf: fileURL))
        document = loaded
        return loaded
    }
}
