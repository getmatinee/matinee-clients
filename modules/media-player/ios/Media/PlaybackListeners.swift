// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Fans the engine's events out to every attached listener, since the JS module and a CarPlay scene can be attached at once

import Foundation

protocol PlaybackListener: AnyObject {
    func playbackStateChanged(_ state: [String: Any])
    func playbackQueueChanged(_ queue: [String: Any])
    func playbackSleepElapsed()
    func playbackFavoriteChanged(_ mediaFileId: String, favorite: Bool)
    func playbackEnded()
    func playbackRecorded(_ track: Track, positionSeconds: Double, watched: Bool)
}

extension PlaybackListener {
    func playbackStateChanged(_ state: [String: Any]) {}
    func playbackQueueChanged(_ queue: [String: Any]) {}
    func playbackSleepElapsed() {}
    func playbackFavoriteChanged(_ mediaFileId: String, favorite: Bool) {}
    func playbackEnded() {}
    func playbackRecorded(_ track: Track, positionSeconds: Double, watched: Bool) {}
}

// Held weakly, so the module of a reloaded JS bundle drops out without unregistering
final class PlaybackListeners {

    private let table = NSHashTable<AnyObject>.weakObjects()

    func add(_ listener: PlaybackListener) {
        table.add(listener)
    }

    func remove(_ listener: PlaybackListener) {
        table.remove(listener)
    }

    func forEach(_ body: (PlaybackListener) -> Void) {
        for listener in table.allObjects.compactMap({ $0 as? PlaybackListener }) {
            body(listener)
        }
    }
}
