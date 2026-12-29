// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Short-lived artwork URL token, since CarPlay and the system player log and cache those URLs and they must not carry the device token

import Foundation

final class AssetTokenCache {

    static let path = "/api/me/asset-token"

    // Refresh lead time, so artwork URLs in a list the car keeps showing never go dead mid-drive
    static let refreshMargin: TimeInterval = 60 * 60

    // Applied when the server's stamp is unreadable, one hour under the token's real lifetime
    static let fallbackTtl: TimeInterval = 11 * 60 * 60

    static func shouldRefresh(expiresAt: Date?, now: Date, margin: TimeInterval) -> Bool {
        guard let expiresAt = expiresAt else { return true }
        return expiresAt.timeIntervalSince(now) < margin
    }

    private let fetch: () async throws -> Data
    private let lock = NSLock()
    private var token: String?
    private var expiresAt: Date?
    private var unsupported = false
    private var inFlight = false

    // The one call that reaches the server, so a test can answer it without a socket
    init(fetch: @escaping () async throws -> Data) {
        self.fetch = fetch
    }

    // nil when the caller has to fall back to the device token
    func imageToken(now: Date = Date()) -> String? {
        lock.lock()
        defer { lock.unlock() }
        guard let token = token, let expiresAt = expiresAt, now < expiresAt else { return nil }
        return token
    }

    // Safe from the main thread and never throws
    func ensure() {
        guard claim() else { return }
        Task {
            try? await self.perform()
        }
    }

    // The same fetch, awaited, for a caller that wants the next list built with the token. It throws only when the server gave no answer
    func refresh() async throws {
        guard claim() else { return }
        try await perform()
    }

    func clear() {
        lock.lock()
        defer { lock.unlock() }
        token = nil
        expiresAt = nil
        unsupported = false
    }

    private func claim() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let due = AssetTokenCache.shouldRefresh(expiresAt: expiresAt, now: Date(), margin: AssetTokenCache.refreshMargin)
        if unsupported || inFlight || !due {
            return false
        }
        inFlight = true
        return true
    }

    private func perform() async throws {
        var fetched: (token: String, expiresAt: Date)?
        var failure: Error?
        do {
            let data = try await fetch()
            if let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let token = object["token"] as? String, !token.isEmpty {
                let raw = object["expires_at"] as? String ?? ""
                fetched = (token, StreamSessions.expiry(from: raw, now: Date(), fallback: AssetTokenCache.fallbackTtl))
            }
        } catch {
            failure = error
        }
        // 404 disables token requests until reset. Other failures can be retried
        settle(fetched, missing: (failure as? MediaHttp.HttpError)?.status == 404)
        if let failure = failure, OfflineLibrary.unreachable(failure) {
            throw failure
        }
    }

    private func settle(_ fetched: (token: String, expiresAt: Date)?, missing: Bool) {
        lock.lock()
        defer { lock.unlock() }
        inFlight = false
        unsupported = unsupported || missing
        if let fetched = fetched {
            token = fetched.token
            expiresAt = fetched.expiresAt
        }
    }
}
