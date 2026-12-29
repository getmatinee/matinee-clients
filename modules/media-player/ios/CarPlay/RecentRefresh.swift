// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tells the car its recent list changed when another album or audiobook starts, once the server lists it, and when playback stops, at most once per gap

import Foundation

final class RecentRefresh {

    // Also the wait before each reload, which lets a stop report still in flight reach the server
    static let gapSeconds: TimeInterval = 5

    // The server's musicPlayMinimum. A music report below it moves neither last_played_at nor the recent list
    static let musicListedSeconds: Double = 30

    // The server's default watched threshold, which lists a track shorter than the minimum once it played through
    static let watchedShare: Double = 0.9

    private let schedule: (TimeInterval, @escaping () -> Void) -> Void
    private let reload: () -> Void
    private var album: String?
    private var unlisted: String?
    private var pending = false

    // The album playing when the car connects may not be listed yet, so its first listing report still counts
    init(playing track: Track?, schedule: @escaping (TimeInterval, @escaping () -> Void) -> Void, reload: @escaping () -> Void) {
        self.album = RecentRefresh.album(of: track)
        self.unlisted = album
        self.schedule = schedule
        self.reload = reload
    }

    // nil when nothing plays or the queue ended. Another track of the same album or book changes nothing the list shows
    func playing(_ track: Track?) {
        let next = RecentRefresh.album(of: track)
        guard next != album else { return }
        album = next
        unlisted = next
        requestReload()
    }

    // Every progress report the server took. The first one that lists the playing album or book reloads once more
    func recorded(_ track: Track, positionSeconds: Double, watched: Bool) {
        guard let waiting = unlisted, waiting == RecentRefresh.album(of: track),
              RecentRefresh.listed(track, positionSeconds: positionSeconds, watched: watched) else { return }
        unlisted = nil
        requestReload()
    }

    // Mirrors the server, which moves last_played_at for a book at any position and for music from the minimum or a finished track
    static func listed(_ track: Track, positionSeconds: Double, watched: Bool) -> Bool {
        if watched {
            return true
        }
        if track.isAudiobook {
            return positionSeconds > 0
        }
        return positionSeconds >= musicListedSeconds
            || (track.durationSeconds > 0 && positionSeconds >= track.durationSeconds * watchedShare)
    }

    private func requestReload() {
        guard !pending else { return }
        pending = true
        schedule(RecentRefresh.gapSeconds) { [weak self] in
            self?.pending = false
            self?.reload()
        }
    }

    private static func album(of track: Track?) -> String? {
        return track.map { $0.mediaType + "/" + $0.albumId }
    }
}
