// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Owns the audio session of the native player, so background audio, calls and unplugged cables behave and CarPlay gets long-form routing

import Foundation
import AVFoundation

struct AudioSessionPolicy: Equatable {

    let mode: AVAudioSession.Mode
    let routeSharing: AVAudioSession.RouteSharingPolicy

    static func forMediaType(_ mediaType: String) -> AudioSessionPolicy {
        if mediaType == "audiobook" {
            return AudioSessionPolicy(mode: .spokenAudio, routeSharing: .longFormAudio)
        }
        return AudioSessionPolicy(mode: .default, routeSharing: .longFormAudio)
    }

    // Only the system says a resume is welcome, since a call that ended in the pocket must not start music
    static func shouldResume(after options: AVAudioSession.InterruptionOptions, wasPlaying: Bool) -> Bool {
        return wasPlaying && options.contains(.shouldResume)
    }

    // Pulling the headphones or leaving the car means silence, not the speaker suddenly playing a book out loud
    static func shouldPause(on reason: AVAudioSession.RouteChangeReason) -> Bool {
        return reason == .oldDeviceUnavailable
    }

    func isApplied(category: AVAudioSession.Category, mode: AVAudioSession.Mode,
                   routeSharing: AVAudioSession.RouteSharingPolicy, options: AVAudioSession.CategoryOptions) -> Bool {
        return category == .playback && mode == self.mode && routeSharing == self.routeSharing && options.isEmpty
    }
}

final class AudioSessionController: NSObject {

    var onPause: (() -> Void)?
    var onResume: (() -> Void)?

    private let session = AVAudioSession.sharedInstance()
    private var active = false
    private var wasPlayingBeforeInterruption = false

    override init() {
        super.init()
        NotificationCenter.default.addObserver(
            self, selector: #selector(onInterruption(_:)),
            name: AVAudioSession.interruptionNotification, object: session)
        NotificationCenter.default.addObserver(
            self, selector: #selector(onRouteChange(_:)),
            name: AVAudioSession.routeChangeNotification, object: session)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    // The shared session is read as it stands, since the video player sets its own category and deactivates it on the way out
    func activate(for mediaType: String, isPlaying: @escaping () -> Bool) {
        self.isPlaying = isPlaying
        let wanted = AudioSessionPolicy.forMediaType(mediaType)
        if !wanted.isApplied(category: session.category, mode: session.mode,
                             routeSharing: session.routeSharingPolicy, options: session.categoryOptions) {
            do {
                try session.setCategory(.playback, mode: wanted.mode, policy: wanted.routeSharing, options: [])
            } catch {
                // Not every routing policy is accepted everywhere, and a refused one must not cost playback
                try? session.setCategory(.playback, mode: wanted.mode, options: [])
            }
        }
        activateSession()
    }

    func deactivate() {
        guard active else { return }
        active = false
        try? session.setActive(false, options: [.notifyOthersOnDeactivation])
    }

    private var isPlaying: () -> Bool = { false }

    private func activateSession() {
        do {
            try session.setActive(true)
            active = true
        } catch {
            active = false
        }
    }

    @objc private func onInterruption(_ notification: Notification) {
        guard
            let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: raw)
        else { return }
        if type == .began {
            wasPlayingBeforeInterruption = isPlaying()
            onPause?()
            return
        }
        let rawOptions = notification.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
        let options = AVAudioSession.InterruptionOptions(rawValue: rawOptions)
        if AudioSessionPolicy.shouldResume(after: options, wasPlaying: wasPlayingBeforeInterruption) {
            activateSession()
            onResume?()
        }
        wasPlayingBeforeInterruption = false
    }

    @objc private func onRouteChange(_ notification: Notification) {
        guard
            let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
            let reason = AVAudioSession.RouteChangeReason(rawValue: raw),
            AudioSessionPolicy.shouldPause(on: reason)
        else { return }
        onPause?()
    }
}
