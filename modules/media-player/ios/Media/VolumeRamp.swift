// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Short volume ramps around track switches, since cutting a source mid-sample clicks and the web player fades for the same reason

import Foundation
import AVFoundation

final class VolumeRamp {

    static let duckSeconds: TimeInterval = 0.06
    static let fadeInSeconds: TimeInterval = 0.12

    private static let stepSeconds: TimeInterval = 0.015

    private let player: AVPlayer
    private var timer: Timer?
    private(set) var target: Float = 1

    init(player: AVPlayer) {
        self.player = player
    }

    // Volume times ReplayGain, or zero while muted. A ramp in flight ends on this value
    func setTarget(_ value: Float) {
        target = min(max(value, 0), 1)
        if timer == nil {
            player.volume = target
        }
    }

    func fadeIn(duration: TimeInterval) {
        player.volume = 0
        ramp(from: 0, to: target, duration: duration, then: nil)
    }

    func duck(duration: TimeInterval, during: @escaping () -> Void) {
        let from = player.volume
        ramp(from: from, to: 0, duration: duration) { [weak self] in
            during()
            guard let self = self else { return }
            self.ramp(from: 0, to: self.target, duration: duration * 2, then: nil)
        }
    }

    func cancel() {
        timer?.invalidate()
        timer = nil
    }

    private func ramp(from: Float, to: Float, duration: TimeInterval, then: (() -> Void)?) {
        cancel()
        let started = Date()
        timer = Timer.scheduledTimer(withTimeInterval: VolumeRamp.stepSeconds, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            let elapsed = Date().timeIntervalSince(started)
            let progress = duration <= 0 ? 1 : min(1, Float(elapsed / duration))
            self.player.volume = min(max(from + (to - from) * progress, 0), 1)
            guard progress >= 1 else { return }
            self.cancel()
            then?()
        }
    }
}
