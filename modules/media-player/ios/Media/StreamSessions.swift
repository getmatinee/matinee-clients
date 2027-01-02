// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Mints the signed stream URL only when a source opens, so a player paused overnight gets a fresh source on the next play

import Foundation

// The stream ceiling is an answer rather than a failure, so it has its own case
enum StreamError: Error {
    case limitReached(limit: String)
    case expired(reason: String)
    case gone
    case unavailable(reason: String)
}

// Rides out a server restart without hammering a broken file, and the web player and Android session carry the same budget
struct RetryBudget {

    static let maxAttempts = 5
    static let minGapSeconds: TimeInterval = 5
    static let clearedSeconds: Double = 5

    private var attempts = 0
    private var lastAttemptAt: Date?
    private var failedFileId: String?
    private var failedPosition: Double = 0

    mutating func reset() {
        attempts = 0
        lastAttemptAt = nil
    }

    // Damaged songs play on for a moment at every retry, so only sound well past the failed spot refills the budget
    mutating func played(fileId: String?, position: Double) {
        if fileId != failedFileId || position >= failedPosition + RetryBudget.clearedSeconds { reset() }
    }

    // nil once the budget is spent, and the counter clears itself on the way out so pressing play tries again
    mutating func nextDelay(fileId: String?, position: Double, now: Date) -> TimeInterval? {
        if attempts >= RetryBudget.maxAttempts {
            reset()
            return nil
        }
        attempts += 1
        failedFileId = fileId
        failedPosition = position
        guard let last = lastAttemptAt else {
            lastAttemptAt = now
            return 0
        }
        let wait = max(0, RetryBudget.minGapSeconds - now.timeIntervalSince(last))
        lastAttemptAt = now.addingTimeInterval(wait)
        return wait
    }
}

final class StreamSessions {

    static let remintMargin: TimeInterval = 60
    static let fallbackTtl: TimeInterval = 6 * 60 * 60

    static func shouldRemint(expiresAt: Date?, now: Date, margin: TimeInterval) -> Bool {
        guard let expiresAt = expiresAt else { return true }
        return now.addingTimeInterval(margin) >= expiresAt
    }

    // RFC 3339 with the server's own offset, so it is parsed as a calendar rather than assumed UTC
    static func expiry(from raw: String, now: Date, fallback: TimeInterval = fallbackTtl) -> Date {
        if !raw.isEmpty {
            let withFraction = ISO8601DateFormatter()
            withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let parsed = withFraction.date(from: raw) {
                return parsed
            }
            let plain = ISO8601DateFormatter()
            plain.formatOptions = [.withInternetDateTime]
            if let parsed = plain.date(from: raw) {
                return parsed
            }
        }
        return now.addingTimeInterval(fallback)
    }

    private struct Minted {
        let url: URL
        let expiresAt: Date
        let sessionId: String
        let attemptId: String
    }

    private let api: ApiClient
    private let store: SessionStore
    private let catalog: OfflineCatalog
    private let lock = NSLock()
    private var minted: [String: Minted] = [:]
    private var generations: [String: Int] = [:]
    private var pending: [String: Task<Minted, Error>] = [:]
    private var stopping: Task<Void, Never>?

    init(api: ApiClient, store: SessionStore, catalog: OfflineCatalog) {
        self.api = api
        self.store = store
        self.catalog = catalog
    }

    // Gives the slot back too, or a discarded prefetch would count against the stream ceiling until the token expires
    func invalidate(_ mediaFileId: String) {
        retire(mediaFileId)()
    }

    // Detaches now, and the stopped report completes before the captured session is released
    func retire(_ mediaFileId: String) -> () -> Void {
        lock.lock()
        generations[mediaFileId, default: 0] += 1
        pending.removeValue(forKey: mediaFileId)
        let entry = minted.removeValue(forKey: mediaFileId)
        lock.unlock()
        return { self.release(entry) }
    }

    func renew(_ mediaFileId: String) {
        lock.lock()
        defer { lock.unlock() }
        generations[mediaFileId, default: 0] += 1
        pending.removeValue(forKey: mediaFileId)
        if let entry = minted[mediaFileId] {
            minted[mediaFileId] = Minted(
                url: entry.url, expiresAt: .distantPast, sessionId: entry.sessionId, attemptId: entry.attemptId)
        }
    }

    // Empty for a downloaded file and until the first session is minted
    func attemptId(for mediaFileId: String) -> String {
        lock.lock()
        defer { lock.unlock() }
        return minted[mediaFileId]?.attemptId ?? ""
    }

    func attemptWhenReady(for mediaFileId: String) -> Task<String, Error> {
        lock.lock()
        let opening = pending[mediaFileId]
        let attempt = minted[mediaFileId]?.attemptId ?? ""
        lock.unlock()
        return Task {
            if let opening = opening { return try await opening.value.attemptId }
            return attempt
        }
    }

    func waitForStop(_ report: Task<Void, Never>?) {
        guard let report = report else { return }
        lock.lock()
        let previous = stopping
        stopping = Task {
            await previous?.value
            await report.value
        }
        lock.unlock()
    }

    func retireAll() -> () -> Void {
        lock.lock()
        let entries = Array(minted.values)
        for fileId in Set(generations.keys).union(minted.keys) {
            generations[fileId, default: 0] += 1
        }
        minted = [:]
        pending = [:]
        lock.unlock()
        return {
            for entry in entries { self.release(entry) }
        }
    }

    // Fire and forget, since nothing useful can be done about a failed DELETE
    private func release(_ entry: Minted?) {
        guard let sessionId = entry?.sessionId, !sessionId.isEmpty, api.isReady else { return }
        let api = self.api
        Task {
            try? await api.send("/api/stream/sessions/" + sessionId, method: "DELETE")
        }
    }

    // Downloaded copies win over the network, and a catalog read problem falls through to streaming
    func source(for mediaFileId: String) -> Task<URL, Error> {
        if let local = catalog.localFile(mediaFileId, owner: store.credentials) {
            return Task { local }
        }
        lock.lock()
        let cached = minted[mediaFileId]
        let generation = generations[mediaFileId, default: 0]
        generations[mediaFileId] = generation
        if let cached = cached, !StreamSessions.shouldRemint(expiresAt: cached.expiresAt, now: Date(), margin: StreamSessions.remintMargin) {
            lock.unlock()
            return Task { cached.url }
        }
        let opening: Task<Minted, Error>
        if let existing = pending[mediaFileId] {
            opening = existing
        } else {
            let pendingStop = stopping
            opening = Task {
                await pendingStop?.value
                self.lock.lock()
                let current = self.generations[mediaFileId] == generation
                self.lock.unlock()
                guard current else { throw CancellationError() }
                return try await self.mint(mediaFileId, previousAttemptId: cached?.attemptId ?? "")
            }
            pending[mediaFileId] = opening
        }
        lock.unlock()
        return Task {
            do {
                let session = try await opening.value
                self.lock.lock()
                guard self.generations[mediaFileId] == generation else {
                    self.lock.unlock()
                    self.release(session)
                    throw CancellationError()
                }
                self.pending.removeValue(forKey: mediaFileId)
                let replaced = self.minted.updateValue(session, forKey: mediaFileId)
                self.lock.unlock()
                if replaced?.sessionId != session.sessionId { self.release(replaced) }
                return session.url
            } catch {
                self.lock.lock()
                if self.generations[mediaFileId] == generation { self.pending.removeValue(forKey: mediaFileId) }
                self.lock.unlock()
                throw error
            }
        }
    }

    private func mint(_ mediaFileId: String, previousAttemptId: String) async throws -> Minted {
        var request: [String: Any] = ["media_file_id": mediaFileId, "quality": store.quality]
        if !previousAttemptId.isEmpty { request["previous_attempt_id"] = previousAttemptId }
        guard
            let body = try? JSONSerialization.data(withJSONObject: request),
            let json = String(data: body, encoding: .utf8)
        else {
            throw StreamError.unavailable(reason: "Unable to build stream request")
        }
        let response: [String: Any]
        do {
            response = try await api.json("/api/stream/sessions", method: "POST", jsonBody: json)
        } catch let error as MediaHttp.HttpError {
            if error.status == 409, let data = error.body.data(using: .utf8),
               let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               body["status"] as? String == "expired" {
                throw StreamError.expired(reason: body["reason"] as? String ?? "ended")
            }
            if StreamSessions.fileGone(error.status, body: error.body) {
                throw StreamError.gone
            }
            if let limit = StreamSessions.streamLimit(error) {
                throw StreamError.limitReached(limit: limit)
            }
            throw error
        }
        var raw = response["url"] as? String ?? ""
        if raw.isEmpty {
            throw StreamError.unavailable(reason: "Stream session carried no url")
        }
        // Direct-audio sessions answer with a path rooted at /api
        if !raw.hasPrefix("http") {
            raw = store.baseUrl + raw
        }
        guard let url = URL(string: raw) else {
            throw StreamError.unavailable(reason: "Malformed stream url")
        }
        return Minted(
            url: url,
            expiresAt: StreamSessions.expiry(from: response["expires_at"] as? String ?? "", now: Date()),
            sessionId: response["session_id"] as? String ?? "",
            attemptId: response["attempt_id"] as? String ?? "")
    }

    // Only Matinee itself knows that nothing replaced the file, and a proxy in front of it answers 404 too
    static func fileGone(_ status: Int, body: String) -> Bool {
        return status == 404 && MediaHttp.permanentRejection(status, body: Data(body.utf8))
    }

    private static func streamLimit(_ error: MediaHttp.HttpError) -> String? {
        guard error.status == 429 else { return nil }
        guard
            let data = error.body.data(using: .utf8),
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            json["code"] as? String == "player.streamLimitReached"
        else {
            // 429 without the documented body is still a limit
            return ""
        }
        if let limit = json["limit"] as? NSNumber {
            return limit.stringValue
        }
        return json["limit"] as? String ?? ""
    }
}
