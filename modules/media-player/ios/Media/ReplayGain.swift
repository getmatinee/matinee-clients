// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// ReplayGain for playback so a queue begun from the car is levelled the same as one begun in the app
import Foundation

enum ReplayGain {
    static func gainDb(queue: [Track], current: Track?) -> Double? {
        guard let current = current else { return nil }
        let singleAlbum = !queue.isEmpty && queue.allSatisfy { $0.albumId == queue[0].albumId }
        return singleAlbum
            ? current.replaygainAlbumGain ?? current.replaygainTrackGain
            : current.replaygainTrackGain ?? current.replaygainAlbumGain
    }

    static func factor(db: Double?) -> Double {
        guard let db = db else { return 1 }
        return min(1, pow(10, db / 20))
    }

    static func playerVolume(volume: Double, muted: Bool, webGain: Double?, nativeFactor: Double) -> Float {
        if muted {
            return 0
        }
        return Float(volume * (webGain ?? nativeFactor))
    }
}
