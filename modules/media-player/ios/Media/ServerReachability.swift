// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Whether the server counts as gone, so car lists and play commands turn to the downloads at once instead of waiting out a timeout on every tap

import Foundation
import Network

final class ServerReachability {

    static let offlineSeconds: TimeInterval = 30

    static let shared: ServerReachability = {
        let path = NetworkPath()
        return ServerReachability(hasNetwork: { path.available })
    }()

    private let clock: () -> Date
    private let hasNetwork: () -> Bool
    private let lock = NSLock()
    private var failedAt: Date?

    init(clock: @escaping () -> Date = { Date() }, hasNetwork: @escaping () -> Bool) {
        self.clock = clock
        self.hasNetwork = hasNetwork
    }

    func answered() {
        lock.lock()
        defer { lock.unlock() }
        failedAt = nil
    }

    func failed() {
        lock.lock()
        defer { lock.unlock() }
        failedAt = clock()
    }

    func assumeOffline() -> Bool {
        if !hasNetwork() { return true }
        lock.lock()
        defer { lock.unlock() }
        guard let failedAt = failedAt else { return false }
        return clock().timeIntervalSince(failedAt) < ServerReachability.offlineSeconds
    }

    // Nil when the server gives no answer, so the caller turns to the downloads. Every other failure is thrown as it came
    func attempt<T>(_ call: () async throws -> T) async throws -> T? {
        if assumeOffline() { return nil }
        do {
            let value = try await call()
            answered()
            return value
        } catch {
            if OfflineLibrary.unreachable(error) {
                failed()
                return nil
            }
            if let refusal = error as? MediaHttp.HttpError, refusal.status > 0 {
                answered()
            }
            throw error
        }
    }
}

// Reports a network until the monitor says otherwise, so a cold start never skips a server that is there
private final class NetworkPath: @unchecked Sendable {

    private let monitor = NWPathMonitor()
    private let lock = NSLock()
    private var satisfied = true

    init() {
        monitor.pathUpdateHandler = { [weak self] path in
            self?.update(path.status == .satisfied)
        }
        monitor.start(queue: DispatchQueue(label: "ch.matinee.media.network"))
    }

    var available: Bool {
        lock.lock()
        defer { lock.unlock() }
        return satisfied
    }

    private func update(_ value: Bool) {
        lock.lock()
        defer { lock.unlock() }
        satisfied = value
    }
}
