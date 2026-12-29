// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Queue model with no player in it, deciding what follows an entry, where skips land and what shuffle reorders

import Foundation

enum QueueRepeatMode: String {
    case off
    case all
    case one
}

enum SkipBackTarget: Equatable {
    case restart
    case move(Int)
}

struct PlaybackQueue {

    static let restartThresholdSeconds: Double = 3

    static func holdsCurrentAtEnd(repeatMode: QueueRepeatMode, sleepAtTrackEnd: Bool) -> Bool {
        return repeatMode == .one || sleepAtTrackEnd
    }

    private(set) var tracks: [Track] = []
    private(set) var order: [Int] = []
    private(set) var shuffled = false
    var index = 0
    var repeatMode: QueueRepeatMode = .off

    var isEmpty: Bool {
        return tracks.isEmpty
    }

    var current: Track? {
        return track(at: index)
    }

    func track(at position: Int) -> Track? {
        guard position >= 0 && position < tracks.count else { return nil }
        return tracks[position]
    }

    // Seeks in flight report their target, since the player answers the old position until it lands
    static func reportedPosition(player seconds: Double, pendingSeek: Double?) -> Double {
        if let pending = pendingSeek {
            return max(0, pending)
        }
        return seconds.isFinite && seconds > 0 ? seconds : 0
    }

    mutating func replace(tracks newTracks: [Track], startIndex: Int) {
        tracks = newTracks
        index = min(max(startIndex, 0), max(newTracks.count - 1, 0))
        rebuildOrder()
    }

    mutating func clear() {
        tracks = []
        order = []
        index = 0
    }

    mutating func setShuffled(_ enabled: Bool) {
        guard enabled != shuffled else { return }
        shuffled = enabled
        rebuildOrder()
    }

    // What plays once the entry finishes on its own, where a spent queue answers nil
    func successor(of position: Int) -> Int? {
        guard !tracks.isEmpty else { return nil }
        if repeatMode == .one {
            return position
        }
        guard let slot = order.firstIndex(of: position) else { return nil }
        if slot + 1 < order.count {
            return order[slot + 1]
        }
        return repeatMode == .all ? order.first : nil
    }

    // nil when no track is left. Repeat one moves on too, since the track it repeats is the missing one
    func nextPlayable(after position: Int, missing: Set<String>) -> Int? {
        guard let slot = order.firstIndex(of: position) else { return nil }
        let ahead = Array(order[(slot + 1)...])
        let rest = repeatMode == .all ? ahead + Array(order[..<slot]) : ahead
        return rest.first { !missing.contains(tracks[$0].mediaFileId) }
    }

    // Skipping past either end wraps like the app's queue buttons, so a head unit never lands on a dead button
    func skipForwardTarget(from position: Int) -> Int? {
        guard !tracks.isEmpty else { return nil }
        guard let slot = order.firstIndex(of: position) else { return order.first }
        return slot + 1 < order.count ? order[slot + 1] : order.first
    }

    // Past the threshold the button restarts the track, like the app's own previous button
    func skipBackTarget(from position: Int, positionSeconds: Double) -> SkipBackTarget? {
        guard !tracks.isEmpty else { return nil }
        if positionSeconds > PlaybackQueue.restartThresholdSeconds {
            return .restart
        }
        guard let slot = order.firstIndex(of: position) else { return .move(order[0]) }
        return .move(slot > 0 ? order[slot - 1] : order[order.count - 1])
    }

    // The playing entry stays first so turning shuffle on does not interrupt it
    private mutating func rebuildOrder() {
        let positions = Array(0..<tracks.count)
        guard shuffled, tracks.count > 1 else {
            order = positions
            return
        }
        var rest = positions.filter { $0 != index }
        rest.shuffle()
        order = [index] + rest
    }
}
