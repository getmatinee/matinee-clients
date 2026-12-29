// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// State payload in the shape lib/audio/nativeEngine.ts reads on both platforms, and the rules for what goes in and when it is sent

import Foundation

struct EngineState: Equatable {

    let isPlaying: Bool
    let index: Int
    let positionSeconds: Double
    let durationSeconds: Double
    let loading: Bool
    let repeatMode: String
    let shuffleMode: String

    // nil while a source opens or buffers, so the outgoing position cannot become the incoming book's pause
    static func progressPaused(sourceFileId: String?, currentFileId: String?, opening: Bool, expired: Bool, ready: Bool, playing: Bool, playIntent: Bool) -> Bool? {
        guard !opening, !expired, ready, let sourceFileId = sourceFileId, sourceFileId == currentFileId else { return nil }
        return playIntent && !playing ? nil : !playIntent
    }

    static func canReuseSource(sourceFileId: String?, currentFileId: String?, opening: Bool, expired: Bool, failed: Bool) -> Bool {
        guard let sourceFileId = sourceFileId else { return false }
        return !opening && !expired && !failed && sourceFileId == currentFileId
    }

    // isPlaying is the play intent, never the momentary rate a stall or seek flips, which would flash the play button
    static func derive(
        playIntent: Bool, opening: Bool, waitingToPlay: Bool,
        index: Int, positionSeconds: Double, durationSeconds: Double,
        repeatMode: QueueRepeatMode, displayShuffleMode: String, queueShuffled: Bool
    ) -> EngineState {
        return EngineState(
            isPlaying: playIntent,
            index: max(index, 0),
            positionSeconds: positionSeconds,
            durationSeconds: durationSeconds,
            loading: opening || waitingToPlay,
            repeatMode: repeatMode.rawValue,
            shuffleMode: effectiveShuffleMode(display: displayShuffleMode, queueShuffled: queueShuffled))
    }

    // The app pushes its queue pre-shuffled, so the queue-local reorder stays reserved for the head unit's own toggle
    static func queueShuffle(afterWebMode mode: String) -> Bool {
        return false
    }

    // Head unit reorders play in an order the app never saw, which is what shuffle-all means to the rest of the system
    static func effectiveShuffleMode(display: String, queueShuffled: Bool) -> String {
        return queueShuffled ? "all" : display
    }

    // Errors always go out since each is a fresh object on the receiving side, and anything else only on change since each bridge crossing is a React commit
    static func shouldEmit(previous: EngineState?, next: EngineState, failed: Bool) -> Bool {
        return failed || previous != next
    }

    var json: [String: Any] {
        return [
            "isPlaying": isPlaying,
            "index": index,
            "positionSeconds": positionSeconds,
            "durationSeconds": durationSeconds,
            "loading": loading,
            "repeatMode": repeatMode,
            "shuffleMode": shuffleMode,
        ]
    }
}
