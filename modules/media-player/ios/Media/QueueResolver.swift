// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Turns one browse id into the queue the player starts on, with the server owning the id grammar and resume rule

import Foundation

struct ResolvedQueue {
    let tracks: [Track]
    let startIndex: Int
    let startTimeSeconds: Double
}

final class QueueResolver {

    private let api: ApiClient

    init(api: ApiClient) {
        self.api = api
    }

    func byMediaId(_ mediaId: String) async throws -> ResolvedQueue {
        return try await resolve("id=" + QueueResolver.encoded(mediaId))
    }

    static func parse(_ response: [String: Any]) -> ResolvedQueue {
        let mediaType = response["media_type"] as? String ?? "music"
        let rows = response["tracks"] as? [[String: Any]] ?? []
        let tracks = rows.compactMap { Track.fromCarRow($0, mediaType: mediaType) }
        var startIndex = (response["start_index"] as? NSNumber)?.intValue ?? 0
        if startIndex < 0 || startIndex >= tracks.count {
            startIndex = 0
        }
        let startTime = (response["start_time_seconds"] as? NSNumber)?.doubleValue ?? 0
        return ResolvedQueue(tracks: tracks, startIndex: startIndex, startTimeSeconds: startTime)
    }

    private func resolve(_ query: String) async throws -> ResolvedQueue {
        return QueueResolver.parse(try await api.json("/api/car/resolve?" + query))
    }

    private static func encoded(_ value: String) -> String {
        return MediaHttp.encodeQueryValue(value)
    }
}
