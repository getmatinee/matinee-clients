// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Now Playing surfaces driven by the native player, which alone carries the shuffle, repeat and heart actions

import Foundation
import MediaPlayer
import UIKit

final class NowPlayingCenter {

    weak var commands: PlaybackEngine?

    private let artwork: ArtworkLoader
    // The cover address the lock screen was given, empty for the placeholder and nil once it was cleared
    private var artworkKey: String?
    private var shownTitle: String?
    private var targets: [(command: MPRemoteCommand, target: Any)] = []

    init(artwork: ArtworkLoader) {
        self.artwork = artwork
    }

    // Runs again on every activation, since the video player clears every target of the shared center when it registers its first player
    func bind() {
        let center = MPRemoteCommandCenter.shared()
        for (command, target) in targets {
            command.removeTarget(target)
        }
        targets = []
        on(center.playCommand) { commands, _ in
            commands.remotePlay()
            return .success
        }
        on(center.pauseCommand) { commands, _ in
            commands.remotePause()
            return .success
        }
        on(center.stopCommand) { commands, _ in
            commands.remoteStop()
            return .success
        }
        on(center.togglePlayPauseCommand) { commands, _ in
            commands.remoteTogglePlayPause()
            return .success
        }
        on(center.nextTrackCommand) { commands, _ in
            commands.remoteNext()
            return .success
        }
        on(center.previousTrackCommand) { commands, _ in
            commands.remotePrevious()
            return .success
        }
        on(center.changePlaybackPositionCommand) { commands, event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            commands.remoteSeek(toSeconds: event.positionTime)
            return .success
        }
        on(center.changeShuffleModeCommand) { commands, event in
            guard let event = event as? MPChangeShuffleModeCommandEvent else { return .commandFailed }
            commands.remoteSetShuffle(event.shuffleType != .off)
            return .success
        }
        on(center.changeRepeatModeCommand) { commands, event in
            guard let event = event as? MPChangeRepeatModeCommandEvent else { return .commandFailed }
            commands.remoteSetRepeat(NowPlayingCenter.repeatMode(from: event.repeatType))
            return .success
        }
        center.likeCommand.localizedTitle = "Favorite"
        on(center.likeCommand) { commands, _ in
            commands.remoteToggleFavorite()
            return .success
        }
        for command in [center.playCommand, center.pauseCommand, center.stopCommand, center.togglePlayPauseCommand,
                        center.nextTrackCommand, center.previousTrackCommand] {
            command.isEnabled = true
        }
        center.changePlaybackPositionCommand.isEnabled = true
        center.changeShuffleModeCommand.isEnabled = true
        center.changeRepeatModeCommand.isEnabled = true
    }

    // Every bound target receives a command, so while a video shows its own item the video player answers alone
    private func on(_ command: MPRemoteCommand, _ handler: @escaping (PlaybackEngine, MPRemoteCommandEvent) -> MPRemoteCommandHandlerStatus) {
        let target = command.addTarget { [weak self] event in
            guard let self = self, let commands = self.commands,
                  NowPlayingCenter.showsOwnItem(MPNowPlayingInfoCenter.default().nowPlayingInfo, title: self.shownTitle) else { return .success }
            return handler(commands, event)
        }
        targets.append((command, target))
    }

    static func showsOwnItem(_ info: [String: Any]?, title: String?) -> Bool {
        guard let info = info, !info.isEmpty else { return true }
        return info[MPMediaItemPropertyTitle] as? String == title
    }

    static func repeatMode(from type: MPRepeatType) -> QueueRepeatMode {
        switch type {
        case .one:
            return .one
        case .all:
            return .all
        default:
            return .off
        }
    }

    static func repeatType(from mode: QueueRepeatMode) -> MPRepeatType {
        switch mode {
        case .one:
            return .one
        case .all:
            return .all
        case .off:
            return .off
        }
    }

    func update(track: Track?, positionSeconds: Double, durationSeconds: Double, isPlaying: Bool, rate: Double) {
        guard let track = track else {
            clear()
            return
        }
        var info: [String: Any] = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
        info[MPMediaItemPropertyTitle] = track.title
        shownTitle = track.title
        info[MPMediaItemPropertyArtist] = track.subtitle
        info[MPMediaItemPropertyAlbumTitle] = track.albumTitle
        info[MPNowPlayingInfoPropertyMediaType] = MPNowPlayingInfoMediaType.audio.rawValue
        info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = positionSeconds
        info[MPNowPlayingInfoPropertyPlaybackRate] = isPlaying ? rate : 0
        let duration = durationSeconds > 0 ? durationSeconds : track.durationSeconds
        if duration > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = duration
        }
        let wanted = artwork.url(for: track.posterUrl, downloadedAs: track.albumId, width: ArtworkLoader.nowPlayingWidth)
        let key = wanted?.absoluteString ?? ""
        if key != artworkKey {
            artworkKey = key
            info[MPMediaItemPropertyArtwork] = wanted == nil ? NowPlayingCenter.mediaArtwork(ArtworkLoader.placeholder) : nil
            if let wanted = wanted {
                loadArtwork(wanted, key: key, posterPath: track.posterUrl)
            }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    func setFavorite(_ favorite: Bool?) {
        let command = MPRemoteCommandCenter.shared().likeCommand
        command.isEnabled = favorite != nil
        command.isActive = favorite == true
    }

    func setShuffle(_ enabled: Bool) {
        MPRemoteCommandCenter.shared().changeShuffleModeCommand.currentShuffleType = enabled ? .items : .off
    }

    func setRepeat(_ mode: QueueRepeatMode) {
        MPRemoteCommandCenter.shared().changeRepeatModeCommand.currentRepeatType = NowPlayingCenter.repeatType(from: mode)
    }

    func clear() {
        artworkKey = nil
        shownTitle = nil
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }

    private static func mediaArtwork(_ image: UIImage?) -> MPMediaItemArtwork? {
        guard let image = image else { return nil }
        return MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }

    // An unreadable saved poster falls back to the server copy, and a cover that loads from neither shows the placeholder
    private func loadArtwork(_ url: URL, key: String, posterPath: String) {
        Task { [weak self] in
            guard let self = self else { return }
            var image = await self.artwork.image(at: url)
            if image == nil, url.isFileURL, let remote = self.artwork.url(for: posterPath, width: ArtworkLoader.nowPlayingWidth) {
                image = await self.artwork.image(at: remote)
            }
            guard let shown = NowPlayingCenter.mediaArtwork(image ?? ArtworkLoader.placeholder) else { return }
            DispatchQueue.main.async {
                guard self.artworkKey == key, var info = MPNowPlayingInfoCenter.default().nowPlayingInfo else { return }
                info[MPMediaItemPropertyArtwork] = shown
                MPNowPlayingInfoCenter.default().nowPlayingInfo = info
            }
        }
    }
}
