// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Progress reports that could not reach the server, kept until the batch endpoint replays them so an offline car ride loses no position

import Foundation

// One POST /api/playback/state/batch entry, without a stopped field since the batch sync ends every applied session
struct QueuedProgress: Equatable {

    let mediaFileId: String
    let currentTimeSeconds: Double
    let watched: Bool
    let paused: Bool
    let attemptId: String
    let clientTimestamp: String

    var json: [String: Any] {
        var entry: [String: Any] = [
            "media_file_id": mediaFileId,
            "current_time_seconds": currentTimeSeconds,
            "watched": watched,
            "paused": paused,
            "client_timestamp": clientTimestamp,
        ]
        if !attemptId.isEmpty {
            entry["attempt_id"] = attemptId
        }
        return entry
    }
}

final class ProgressQueue {

    static let maxEntries = 500
    static let maxAge: TimeInterval = 30 * 24 * 60 * 60

    static let batchPath = "/api/playback/state/batch"
    static let entryPath = "/api/playback/state"

    static func permanentRejection(_ error: Error) -> Bool {
        guard let failure = error as? MediaHttp.HttpError else { return false }
        return MediaHttp.permanentRejection(failure.status, body: Data(failure.body.utf8))
    }

    // Replay order for a refused batch, so the newest position for a file is the last one the server sees
    static func oldestFirst(_ entries: [QueuedProgress]) -> [QueuedProgress] {
        return entries.sorted { $0.clientTimestamp < $1.clientTimestamp }
    }

    static func jsonString(_ object: [String: Any]) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: object) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static var defaultFileURL: URL {
        return OfflineCatalog.rootDirectory.appendingPathComponent("matinee/native-progress.json")
    }

    // Only the newest position per file matters, and the server ignores anything older than what it has
    static func merged(_ document: [String: QueuedProgress], with entry: QueuedProgress) -> [String: QueuedProgress] {
        if let current = document[entry.mediaFileId], current.clientTimestamp > entry.clientTimestamp { return document }
        var next = document
        next[entry.mediaFileId] = entry
        return next
    }

    static func batchBody(_ entries: [QueuedProgress]) -> [String: Any] {
        return ["entries": entries.map { $0.json }]
    }

    static func batches(_ entries: [QueuedProgress]) -> [[QueuedProgress]] {
        return stride(from: 0, to: entries.count, by: 200).map { offset in
            Array(entries[offset..<min(offset + 200, entries.count)])
        }
    }

    static func timestamp(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: date)
    }

    static func retained(_ document: [String: QueuedProgress], now: Date) -> [String: QueuedProgress] {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let valid = document.compactMap { id, entry -> (QueuedProgress, Date)? in
            guard id == entry.mediaFileId, entry.currentTimeSeconds.isFinite, entry.currentTimeSeconds >= 0,
                  let stamp = formatter.date(from: entry.clientTimestamp),
                  stamp >= now.addingTimeInterval(-maxAge), stamp <= now.addingTimeInterval(60) else { return nil }
            return (entry, stamp)
        }.sorted { $0.1 < $1.1 }.suffix(maxEntries)
        return Dictionary(uniqueKeysWithValues: valid.map { ($0.0.mediaFileId, $0.0) })
    }

    private let fileURL: URL
    private let lock = NSLock()
    private var document: [String: [String: QueuedProgress]]?
    private var flushing = false

    init(fileURL: URL = ProgressQueue.defaultFileURL) {
        self.fileURL = fileURL
    }

    func isEmpty(scope: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return loadLocked(scope: scope).isEmpty
    }

    func entries(scope: String) -> [QueuedProgress] {
        lock.lock()
        defer { lock.unlock() }
        return Array(loadLocked(scope: scope).values)
    }

    func enqueue(_ entry: QueuedProgress, scope: String) {
        lock.lock()
        let rows = ProgressQueue.retained(ProgressQueue.merged(loadLocked(scope: scope), with: entry), now: Date())
        document?[scope] = rows
        persistLocked()
        lock.unlock()
    }

    // An entry re-queued with a newer timestamp mid-flight differs from the sent one and survives for the next flush
    func remove(_ sent: [QueuedProgress], scope: String) {
        lock.lock()
        var next = loadLocked(scope: scope)
        for entry in sent where next[entry.mediaFileId] == entry {
            next.removeValue(forKey: entry.mediaFileId)
        }
        document?[scope] = next
        persistLocked()
        lock.unlock()
    }

    func flush(via api: ApiClient) async {
        guard let session = api.credentials else { return }
        let scope = session.scope
        lock.lock()
        let batch = flushing || !api.isReady ? [] : Array(loadLocked(scope: scope).values)
        flushing = flushing || !batch.isEmpty
        lock.unlock()
        guard !batch.isEmpty else { return }
        defer { endFlush() }
        for chunk in ProgressQueue.batches(batch) {
            guard let json = ProgressQueue.jsonString(ProgressQueue.batchBody(chunk)) else { return }
            do {
                try await api.send(ProgressQueue.batchPath, method: "POST", jsonBody: json, session: session)
            } catch {
                guard ProgressQueue.permanentRejection(error) else { return }
                guard await flushOneByOne(chunk, via: api, session: session) else { return }
                continue
            }
            remove(chunk, scope: scope)
        }
    }

    // Drops the entries the server keeps refusing, so one undeliverable report cannot hold up the rest
    private func flushOneByOne(_ chunk: [QueuedProgress], via api: ApiClient, session: SessionStore.Credentials) async -> Bool {
        for entry in ProgressQueue.oldestFirst(chunk) {
            guard let json = ProgressQueue.jsonString(entry.json) else { continue }
            do {
                try await api.send(ProgressQueue.entryPath, method: "PUT", jsonBody: json, session: session)
            } catch {
                guard ProgressQueue.permanentRejection(error) else { return false }
            }
            remove([entry], scope: session.scope)
        }
        return true
    }

    private func endFlush() {
        lock.lock()
        flushing = false
        lock.unlock()
    }

    private func loadLocked(scope: String) -> [String: QueuedProgress] {
        if document == nil {
            var loaded: [String: [String: QueuedProgress]] = [:]
            if let data = try? Data(contentsOf: fileURL),
               let raw = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               raw["version"] as? Int == 1,
               let scopes = raw["scopes"] as? [String: [String: [String: Any]]] {
                for (owner, rows) in scopes {
                    var entries: [String: QueuedProgress] = [:]
                    for (fileId, row) in rows {
                        guard let position = row["current_time_seconds"] as? Double,
                              let watched = row["watched"] as? Bool,
                              let stamp = row["client_timestamp"] as? String else { continue }
                        entries[fileId] = QueuedProgress(
                            mediaFileId: fileId, currentTimeSeconds: position, watched: watched,
                            paused: row["paused"] as? Bool ?? false,
                            attemptId: row["attempt_id"] as? String ?? "", clientTimestamp: stamp)
                    }
                    loaded[owner] = ProgressQueue.retained(entries, now: Date())
                }
            }
            document = loaded
        }
        let rows = ProgressQueue.retained(document?[scope] ?? [:], now: Date())
        document?[scope] = rows
        return rows
    }

    private func persistLocked() {
        let scopes = (document ?? [:]).mapValues { rows in rows.mapValues { $0.json } }
        let raw: [String: Any] = ["version": 1, "scopes": scopes]
        guard let data = try? JSONSerialization.data(withJSONObject: raw) else { return }
        try? FileManager.default.createDirectory(
            at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: fileURL, options: .atomic)
    }
}
