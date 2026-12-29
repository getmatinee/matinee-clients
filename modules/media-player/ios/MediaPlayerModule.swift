// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module over the native audio engine, with the method and event names of the Android module so src/audio stays platform-agnostic

import ExpoModulesCore

public class MediaPlayerModule: Module, PlaybackListener {

    private var engine: PlaybackEngine { PlaybackEngine.shared }

    public func definition() -> ModuleDefinition {
        Name("MatineeMediaPlayer")

        Events("state", "queue", "sleepElapsed", "favorite")

        // The engine binds the remote commands and the audio session, which belong on the main thread
        OnCreate {
            DispatchQueue.main.async {
                self.engine.addListener(self)
            }
        }

        OnDestroy {
            self.engine.removeListener(self)
        }

        AsyncFunction("setQueue") { (tracks: [[String: Any]], startIndex: Int, startTimeSeconds: Double, paused: Bool) in
            self.engine.setQueue(
                tracks: tracks.compactMap { Track.fromWeb($0) },
                startIndex: startIndex, startTimeSeconds: startTimeSeconds, paused: paused)
        }

        AsyncFunction("play") {
            self.engine.play()
        }

        AsyncFunction("pause") {
            self.engine.pause()
        }

        // Resolves only after the stopped report went out, flushed while the stream session lives
        AsyncFunction("stop") { (promise: Promise) in
            self.engine.stop {
                promise.resolve()
            }
        }

        AsyncFunction("seek") { (positionSeconds: Double) in
            self.engine.seek(toSeconds: positionSeconds)
        }

        AsyncFunction("skipTo") { (index: Int, restart: Bool) in
            self.engine.skipTo(index: index, restart: restart)
        }

        AsyncFunction("setRepeatMode") { (mode: String) in
            self.engine.setRepeatMode(QueueRepeatMode(rawValue: mode) ?? .off)
        }

        AsyncFunction("setShuffleMode") { (mode: String) in
            self.engine.setShuffleMode(mode)
        }

        AsyncFunction("setPlaybackRate") { (rate: Double) in
            self.engine.setPlaybackRate(rate)
        }

        AsyncFunction("setVolume") { (volume: Double, muted: Bool) in
            self.engine.setVolume(volume, muted: muted)
        }

        AsyncFunction("setGain") { (factor: Double) in
            self.engine.setGain(factor)
        }

        AsyncFunction("setFavorite") { (favorite: Bool?) in
            self.engine.setFavorite(favorite)
        }

        AsyncFunction("setSleepTimer") { (kind: String, endsAt: Double) in
            self.engine.setSleepTimer(kind: kind, endsAt: endsAt)
        }

        AsyncFunction("setQuality") { (quality: String) in
            self.engine.setQuality(quality.isEmpty ? "original" : quality)
        }

        // How the app adopts a queue the car started before JS was running
        AsyncFunction("getState") { (promise: Promise) in
            DispatchQueue.main.async {
                promise.resolve(["state": self.engine.stateSnapshot(), "queue": self.engine.queueSnapshot()])
            }
        }

        AsyncFunction("setSessionContext") { (context: [String: Any]) in
            let token = context["token"] as? String ?? ""
            if token.isEmpty {
                SessionStore.shared.clearToken()
                return
            }
            let kept = SessionStore.shared.putContext(
                baseUrl: context["baseUrl"] as? String,
                userId: context["userId"] as? String,
                token: token,
                deviceId: context["deviceId"] as? String,
                quality: context["quality"] as? String,
                volumeLeveling: context["volumeLeveling"] as? Bool ?? true,
                kids: context.keys.contains("kids") ? KidsPolicy.parse(context["kids"]) : nil)
            // The app keeps the token in its own storage only when this rejects
            guard kept else { throw Exception(name: "ERR_KEYCHAIN", description: "the device token could not be written to the keychain") }
        }

        AsyncFunction("clearSessionContext") {
            SessionStore.shared.clearToken()
        }

        AsyncFunction("legacySession") { () -> [String: String]? in
            guard let session = SessionStore.shared.legacySession() else { return nil }
            return [
                "baseUrl": session.baseUrl,
                "userId": session.userId,
                "token": session.token,
                "deviceId": session.deviceId,
            ]
        }

        AsyncFunction("readSecureToken") { () -> String? in
            let token = SessionStore.shared.token
            return token.isEmpty ? nil : token
        }

        AsyncFunction("rememberedPosition") { (albumId: String) -> [String: Any]? in
            guard let session = SessionStore.shared.credentials else { return nil }
            return PositionMemory.shared.position(albumId: albumId, scope: session.scope)?.json
        }
    }

    func playbackStateChanged(_ state: [String: Any]) {
        sendEvent("state", state)
    }

    func playbackQueueChanged(_ queue: [String: Any]) {
        sendEvent("queue", queue)
    }

    func playbackSleepElapsed() {
        sendEvent("sleepElapsed")
    }

    func playbackFavoriteChanged(_ mediaFileId: String, favorite: Bool) {
        sendEvent("favorite", ["mediaFileId": mediaFileId, "favorite": favorite])
    }
}
