// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Car browse rows and play queues built from the downloads alone while the server gives no answer, under the ids of the server's car catalog

import Foundation

struct OfflineLibrary {

    let albums: [Album]
    let kids: KidsPolicy
    let onDisk: (AlbumFile) -> Bool
    let remembered: (String) -> RememberedPosition?

    static func current(
        store: SessionStore = .shared, catalog: OfflineCatalog = .shared, memory: PositionMemory = .shared
    ) -> OfflineLibrary? {
        guard let owner = store.credentials else { return nil }
        return OfflineLibrary(
            albums: catalog.audio(owner: owner),
            kids: store.kids,
            onDisk: { catalog.onDisk($0) },
            remembered: { memory.position(albumId: $0, scope: owner.scope) })
    }

    // No answer is a transport failure or a gateway status without JSON, since Matinee itself always answers in JSON
    static func unreachable(_ error: Error) -> Bool {
        if error is URLError { return true }
        guard let refusal = error as? MediaHttp.HttpError, [502, 503, 504].contains(refusal.status) else { return false }
        return (try? JSONSerialization.jsonObject(with: Data(refusal.body.utf8))) == nil
    }

    // Disc, track, then title or path like sortAlbumFiles, a playlist by its stored position, and never the order the downloads finished in
    static func playOrder(_ album: Album) -> [AlbumFile] {
        let indexed = Array(album.files.enumerated())
        if album.mediaType == "playlist" {
            return indexed.sorted {
                ($0.element.position ?? Int.max, $0.offset) < ($1.element.position ?? Int.max, $1.offset)
            }.map { $0.element }
        }
        return indexed.sorted { left, right in
            let a = left.element
            let b = right.element
            if (a.disc ?? 1) != (b.disc ?? 1) { return (a.disc ?? 1) < (b.disc ?? 1) }
            if (a.track ?? 9999) != (b.track ?? 9999) { return (a.track ?? 9999) < (b.track ?? 9999) }
            let order = sortTitle(a).localizedCompare(sortTitle(b))
            return order == .orderedSame ? left.offset < right.offset : order == .orderedAscending
        }.map { $0.element }
    }

    // Index into queued and the second to start at. Order is the whole book, so a remembered chapter that is gone still says which one follows it
    static func audiobookStart(
        _ order: [AlbumFile], _ queued: [AlbumFile], _ remembered: RememberedPosition?
    ) -> (index: Int, seconds: Double) {
        guard let remembered = remembered,
              let at = order.firstIndex(where: { $0.mediaFileId == remembered.mediaFileId }) else { return (0, 0) }
        if !remembered.watched, let index = queued.firstIndex(where: { $0.mediaFileId == remembered.mediaFileId }) {
            return (index, remembered.positionSeconds)
        }
        let later = Set(order[(at + 1)...].map { $0.mediaFileId })
        return (queued.firstIndex { later.contains($0.mediaFileId) } ?? 0, 0)
    }

    // The JS track shape of albumToTracks and tracksFromApi, so a queue the car started reads the same once the app adopts it
    static func track(_ album: Album, _ file: AlbumFile) -> Track? {
        let playlist = album.mediaType == "playlist"
        var json: [String: Any] = [
            "mediaFileId": file.mediaFileId,
            "trackTitle": displayTitle(file),
            "albumId": file.albumId,
            "albumTitle": file.albumTitle,
            "mediaType": playlist ? "music" : album.mediaType,
        ]
        let artist = file.artist.isEmpty && !playlist ? album.albumArtist : file.artist
        let year = playlist ? file.albumYear : album.year
        let poster = playlist ? file.posterUrl : album.posterUrl
        let optional: [(String, Any?)] = [
            ("artist", artist.isEmpty ? nil : artist),
            ("albumArtist", file.albumArtist.isEmpty ? nil : file.albumArtist),
            ("albumYear", year > 0 ? year : nil),
            ("posterUrl", poster.isEmpty ? nil : poster),
            ("trackNumber", file.track),
            ("discNumber", file.disc),
            ("libraryId", file.libraryId),
            ("durationSeconds", file.duration > 0 ? file.duration : nil),
            ("replaygainTrackGain", file.gains.track),
            ("replaygainAlbumGain", file.gains.album),
        ]
        for case let (key, value?) in optional {
            json[key] = value
        }
        return Track.fromWeb(json)
    }

    // Nil when the downloads hold nothing for the list, which is always so for artists and genres
    func children(_ parentId: String) -> [CarPlayBrowseItem]? {
        let items = rows(parentId)
        return items.isEmpty ? nil : items
    }

    private func rows(_ parentId: String) -> [CarPlayBrowseItem] {
        let shown = albums.filter { !queue($0).isEmpty }
        switch parentId {
        case CarPlayBrowse.rootId:
            let present = Set(shown.map { $0.mediaType })
            return [("music", "albums"), ("audiobook", "audiobooks"), ("playlist", "playlists")]
                .filter { present.contains($0.0) }
                .map { CarPlayBrowseItem(
                    mediaId: $0.1, title: CarPlayStrings.title(key: $0.1, serverTitle: $0.1), subtitle: nil, posterUrl: nil,
                    playable: false) }
        case "albums":
            return shown.filter { $0.mediaType == "music" }.sorted(by: OfflineLibrary.byTitle).map { row($0) }
        case "audiobooks":
            return shown.filter { $0.mediaType == "audiobook" }.sorted(by: OfflineLibrary.byBookNumber).map { row($0) }
        case "playlists":
            return shown.filter { $0.mediaType == "playlist" }.sorted(by: OfflineLibrary.byTitle).map { row($0) }
        case CarPlayBrowse.recentId:
            return recent(shown).map { row($0, group: CarPlayBrowse.continueGroup) }
        default:
            break
        }
        if parentId.hasPrefix("artist/") {
            let name = parentId.dropFirst("artist/".count).lowercased()
            return shown.filter { $0.mediaType == "music" && $0.albumArtist.lowercased() == name }
                .sorted(by: OfflineLibrary.byTitle).map { row($0) }
        }
        guard let found = target(parentId), found.fileId == nil else { return [] }
        let playlist = found.album.mediaType == "playlist"
        return queue(found.album).map { file in
            let subtitle = file.artist.isEmpty ? file.albumTitle : file.artist
            let poster = playlist ? file.posterUrl : found.album.posterUrl
            return CarPlayBrowseItem(
                mediaId: parentId + "/" + file.mediaFileId, title: OfflineLibrary.displayTitle(file),
                subtitle: subtitle.isEmpty ? nil : subtitle, posterUrl: poster.isEmpty ? nil : poster,
                playable: true, coverAlbumId: playlist && !file.albumId.isEmpty ? file.albumId : nil)
        }
    }

    // An empty queue for anything not downloaded, which the engine reports like a server that found nothing
    func resolve(_ mediaId: String) -> ResolvedQueue {
        if mediaId == "recent" {
            return resolveRecent()
        }
        guard let found = target(mediaId) else {
            return ResolvedQueue(tracks: [], startIndex: 0, startTimeSeconds: 0)
        }
        let album = found.album
        let order = OfflineLibrary.playOrder(album)
        let queued = order.filter { playable(album, $0) }
        var start: (index: Int, seconds: Double) = (0, 0)
        if let fileId = found.fileId {
            start = (queued.firstIndex { $0.mediaFileId == fileId } ?? 0, 0)
        } else if album.mediaType == "audiobook" {
            start = OfflineLibrary.audiobookStart(order, queued, remembered(album.mediaId))
        }
        return ResolvedQueue(
            tracks: queued.compactMap { OfflineLibrary.track(album, $0) },
            startIndex: start.index, startTimeSeconds: start.seconds)
    }

    func resolveRecent() -> ResolvedQueue {
        guard let latest = recent(albums.filter { !queue($0).isEmpty }).first else {
            return ResolvedQueue(tracks: [], startIndex: 0, startTimeSeconds: 0)
        }
        return resolve("audiobook/" + latest.mediaId)
    }

    // Playlist tracks pass kids mode one by one, since sharing a playlist never shares the libraries behind it
    private func playable(_ album: Album, _ file: AlbumFile) -> Bool {
        guard onDisk(file) else { return false }
        if album.mediaType == "playlist" {
            return kids.allows(mediaType: "music", libraryId: file.libraryId, certificationAge: nil)
        }
        return kids.allows(mediaType: album.mediaType, libraryId: album.libraryId, certificationAge: album.certificationAge)
    }

    private func queue(_ album: Album) -> [AlbumFile] {
        return OfflineLibrary.playOrder(album).filter { playable(album, $0) }
    }

    // Audiobooks this device remembers a position for, the last one heard first
    private func recent(_ shown: [Album]) -> [Album] {
        return shown.filter { $0.mediaType == "audiobook" }
            .compactMap { album in remembered(album.mediaId).map { (album, $0.at) } }
            .sorted { $0.1 > $1.1 }
            .map { $0.0 }
    }

    // Kind and id with an optional trailing file id, and favorites, whose only id is the file
    private func target(_ mediaId: String) -> (album: Album, fileId: String?)? {
        let parts = mediaId.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        if parts[0] == "favorites" {
            guard parts.count <= 2, let album = find("playlist", "favorites") else { return nil }
            return (album, parts.count == 2 ? parts[1] : nil)
        }
        guard parts.count == 2 || parts.count == 3, let album = find(parts[0], parts[1]) else { return nil }
        return (album, parts.count == 3 ? parts[2] : nil)
    }

    private func find(_ kind: String, _ id: String) -> Album? {
        let playlist = kind == "playlist"
        guard playlist || kind == "album" || kind == "audiobook" else { return nil }
        return albums.first { $0.mediaId == id && ($0.mediaType == "playlist") == playlist }
    }

    // Favorites keep the server's own id, since the server reads every id after playlist as a playlist UUID
    private func row(_ album: Album, group: String? = nil) -> CarPlayBrowseItem {
        let kind = album.mediaType == "music" ? "album" : album.mediaType
        let favorites = album.mediaType == "playlist" && album.mediaId == "favorites"
        return CarPlayBrowseItem(
            mediaId: favorites ? "favorites" : kind + "/" + album.mediaId, title: album.title,
            subtitle: album.albumArtist.isEmpty ? nil : album.albumArtist,
            posterUrl: album.posterUrl.isEmpty ? nil : album.posterUrl,
            playable: album.mediaType == "audiobook", coverAlbumId: cover(album), group: group)
    }

    // Playlists without a saved poster of their own show the cover of the first track's album
    private func cover(_ album: Album) -> String? {
        guard album.mediaType == "playlist", album.posterPath.isEmpty,
              let albumId = queue(album).first?.albumId, !albumId.isEmpty else { return nil }
        return albumId
    }

    private static func byTitle(_ a: Album, _ b: Album) -> Bool {
        let order = a.title.localizedCaseInsensitiveCompare(b.title)
        return order == .orderedSame ? a.mediaId < b.mediaId : order == .orderedAscending
    }

    // Unnumbered books sort behind the numbered run, the order of the server's audiobook list
    private static func byBookNumber(_ a: Album, _ b: Album) -> Bool {
        let left = a.bookNumber ?? 999_999
        let right = b.bookNumber ?? 999_999
        return left == right ? byTitle(a, b) : left < right
    }

    private static func sortTitle(_ file: AlbumFile) -> String {
        return file.title.isEmpty ? file.filePath : file.title
    }

    // The file name without its extension and with underscores read as spaces, like trackTitleFromFile
    private static func displayTitle(_ file: AlbumFile) -> String {
        if !file.title.isEmpty { return file.title }
        guard !file.filePath.isEmpty else { return "Untitled" }
        let name = (file.filePath as NSString).lastPathComponent as NSString
        return name.deletingPathExtension.replacingOccurrences(of: "_", with: " ")
    }
}
