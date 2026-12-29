// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// CarPlay audio scene of browse tabs and the system Now Playing screen, which only connects once Apple grants the carplay-audio entitlement

import UIKit
import CarPlay

// Info.plist names the scene delegate by this Objective-C name, since the class lives outside the app module
@objc(MatineeCarPlaySceneDelegate)
class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {

    var interfaceController: CPInterfaceController?
    private var recentTemplate: CPListTemplate?
    private var recent: RecentRefresh?
    private var audience: CarPlayAudience?
    private var sessionWatch: NSObjectProtocol?

    func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didConnect interfaceController: CPInterfaceController
    ) {
        self.interfaceController = interfaceController
        recent = RecentRefresh(playing: PlaybackEngine.shared.currentTrack, schedule: { delay, work in
            DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
        }, reload: { [weak self] in
            self?.reloadRecent()
        })
        PlaybackEngine.shared.addListener(self)
        let nowPlaying = CPNowPlayingTemplate.shared
        nowPlaying.isAlbumArtistButtonEnabled = true
        nowPlaying.isUpNextButtonEnabled = true
        nowPlaying.add(self)
        audience = CarPlayAudience(SessionStore.shared)
        sessionWatch = NotificationCenter.default.addObserver(
            forName: SessionStore.changed, object: SessionStore.shared, queue: .main
        ) { [weak self] _ in
            self?.sessionChanged()
        }
        showRoot()
    }

    // Lists built for another account or kids mode start over from the root, which also drops every list pushed on top of it
    private func sessionChanged() {
        let current = CarPlayAudience(SessionStore.shared)
        guard interfaceController != nil, current != audience else { return }
        audience = current
        showRoot()
    }

    private func showRoot() {
        let placeholder = CPListTemplate(title: "Matinee", sections: [])
        recentTemplate = nil
        interfaceController?.setRootTemplate(placeholder, animated: false, completion: nil)
        Task { [weak self] in
            await self?.loadRoot(into: placeholder)
        }
    }

    func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didDisconnectInterfaceController interfaceController: CPInterfaceController
    ) {
        CPNowPlayingTemplate.shared.remove(self)
        PlaybackEngine.shared.removeListener(self)
        if let watch = sessionWatch {
            NotificationCenter.default.removeObserver(watch)
        }
        sessionWatch = nil
        audience = nil
        recent = nil
        recentTemplate = nil
        self.interfaceController = nil
    }

    // Categories come from the /api/car/browse root, so one added server-side needs no client release
    private func loadRoot(into placeholder: CPListTemplate) async {
        let result = await CarPlayBrowse.children(of: CarPlayBrowse.rootId)
        let categories: [CarPlayBrowseItem]
        switch result {
        case .items(let items) where !items.isEmpty, .offline(let items) where !items.isEmpty:
            categories = items
        default:
            DispatchQueue.main.async {
                self.apply(result, to: placeholder)
            }
            return
        }
        DispatchQueue.main.async {
            // Replaced by a newer root while its categories loaded
            guard self.interfaceController?.rootTemplate === placeholder else { return }
            let direct = CarPlayBrowse.directTabCount(
                categories: categories.count, maximum: CPTabBarTemplate.maximumTabCount)
            let pages = categories.prefix(direct).map { category -> (CarPlayBrowseItem, CPListTemplate) in
                let template = CPListTemplate(title: category.title, sections: [])
                template.tabTitle = category.title
                return (category, template)
            }
            var tabs: [CPTemplate] = pages.map { $0.1 }
            if direct < categories.count {
                let more = CPListTemplate(title: CarPlayStrings.state("more"), sections: [
                    CPListSection(items: categories.dropFirst(direct).map { self.listItem(for: $0) }),
                ])
                more.tabSystemItem = .more
                tabs.append(more)
            }
            self.interfaceController?.setRootTemplate(CPTabBarTemplate(templates: tabs), animated: false, completion: nil)
            self.recentTemplate = pages.first { $0.0.mediaId == CarPlayBrowse.recentId }?.1
            for (category, template) in pages {
                Task { [weak self] in
                    await self?.load(parentId: category.mediaId, into: template)
                }
            }
        }
    }

    private func reloadRecent() {
        guard let template = recentTemplate else { return }
        Task { [weak self] in
            await self?.load(parentId: CarPlayBrowse.recentId, into: template)
        }
    }

    private func load(parentId: String, into template: CPListTemplate, leading: [CPListSection] = []) async {
        let result = await CarPlayBrowse.children(of: parentId)
        DispatchQueue.main.async {
            self.apply(result, to: template, leading: leading)
        }
    }

    // Empty and failed lists look the same in a car unless each branch spells out its reason
    private func apply(_ result: CarPlayBrowseResult, to template: CPListTemplate, leading: [CPListSection] = []) {
        switch result {
        case .items(let items) where !items.isEmpty:
            template.updateSections(leading + sections(items, fallback: nil))
        case .offline(let items) where !items.isEmpty:
            template.updateSections(leading + sections(items, fallback: CarPlayStrings.state("offline")))
        case .items:
            template.emptyViewTitleVariants = [CarPlayStrings.state("emptyTitle")]
            template.emptyViewSubtitleVariants = [CarPlayStrings.state("emptyBody")]
            template.updateSections(leading)
        case .failed, .offline:
            template.emptyViewTitleVariants = [CarPlayStrings.state("failedTitle")]
            template.emptyViewSubtitleVariants = [CarPlayStrings.state("failedBody")]
            template.updateSections(leading)
        case .signedOut:
            template.emptyViewTitleVariants = [CarPlayStrings.state("signedOutTitle")]
            template.emptyViewSubtitleVariants = [CarPlayStrings.state("signedOutBody")]
            template.updateSections(leading)
        }
    }

    private func sections(_ items: [CarPlayBrowseItem], fallback: String?) -> [CPListSection] {
        return CarPlayBrowse.sections(items, fallback: fallback).map { section in
            CPListSection(items: section.items.map { self.listItem(for: $0) }, header: section.header, sectionIndexTitle: nil)
        }
    }

    private func listItem(for item: CarPlayBrowseItem) -> CPListItem {
        let listItem = CPListItem(text: item.title, detailText: item.subtitle)
        listItem.handler = { [weak self] _, complete in
            if item.playable {
                PlaybackEngine.shared.playMediaId(item.mediaId)
                self?.interfaceController?.pushTemplate(CPNowPlayingTemplate.shared, animated: true, completion: nil)
                complete()
            } else {
                self?.pushChildren(of: item, completion: complete)
            }
        }
        loadImage(for: item, into: listItem)
        return listItem
    }

    private func loadImage(for item: CarPlayBrowseItem, into listItem: CPListItem) {
        let fallback = item.showsCover ? ArtworkLoader.placeholder : nil
        guard let url = ArtworkLoader.shared.url(
            for: item.posterUrl, downloadedAs: item.artworkId, width: ArtworkLoader.browseWidth) else {
            listItem.setImage(fallback)
            return
        }
        Task {
            guard let image = await ArtworkLoader.shared.image(at: url) ?? fallback else { return }
            DispatchQueue.main.async {
                listItem.setImage(image)
            }
        }
    }

    private func pushChildren(of item: CarPlayBrowseItem, completion: @escaping () -> Void) {
        let template = CPListTemplate(title: item.title, sections: [])
        interfaceController?.pushTemplate(template, animated: true, completion: nil)
        completion()
        Task { [weak self] in
            await self?.load(parentId: item.mediaId, into: template)
        }
    }
}

extension CarPlaySceneDelegate: CPNowPlayingTemplateObserver {

    // Opens the album of the running track with its artist as the first row, so one tap reaches either
    func nowPlayingTemplateAlbumArtistButtonTapped(_ nowPlayingTemplate: CPNowPlayingTemplate) {
        guard let track = PlaybackEngine.shared.currentTrack, !track.albumBrowseId.isEmpty else { return }
        var leading: [CPListSection] = []
        let artistName = track.albumArtist.isEmpty ? track.artist : track.albumArtist
        if !track.artistBrowseId.isEmpty {
            let artist = CarPlayBrowseItem(mediaId: track.artistBrowseId, title: artistName, subtitle: nil, posterUrl: nil, playable: false)
            leading = [CPListSection(items: [listItem(for: artist)])]
        }
        let template = CPListTemplate(title: track.albumLine, sections: leading)
        interfaceController?.pushTemplate(template, animated: true, completion: nil)
        Task { [weak self] in
            await self?.load(parentId: track.albumBrowseId, into: template, leading: leading)
        }
    }

    func nowPlayingTemplateUpNextButtonTapped(_ nowPlayingTemplate: CPNowPlayingTemplate) {
        let (tracks, current) = PlaybackEngine.shared.upNext()
        guard current >= 0 && current < tracks.count else { return }
        let end = min(tracks.count, current + CPListTemplate.maximumItemCount)
        let items = (current..<end).map { position -> CPListItem in
            let track = tracks[position]
            let item = CPListItem(text: track.title, detailText: track.subtitle)
            item.isPlaying = position == current
            item.handler = { _, complete in
                PlaybackEngine.shared.skipTo(index: position, restart: false)
                complete()
            }
            return item
        }
        let template = CPListTemplate(title: CarPlayStrings.state("upNext"), sections: [CPListSection(items: items)])
        interfaceController?.pushTemplate(template, animated: true, completion: nil)
    }
}

extension CarPlaySceneDelegate: PlaybackListener {

    func playbackQueueChanged(_ queue: [String: Any]) {
        recent?.playing(PlaybackEngine.shared.currentTrack)
    }

    func playbackEnded() {
        recent?.playing(nil)
    }

    func playbackRecorded(_ track: Track, positionSeconds: Double, watched: Bool) {
        recent?.recorded(track, positionSeconds: positionSeconds, watched: watched)
    }
}
