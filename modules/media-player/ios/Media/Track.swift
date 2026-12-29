// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One queue entry in the web player's MusicTrack shape, carrying its original JSON so no field is lost across the bridge

import Foundation

struct Track {

    let mediaFileId: String
    let title: String
    let artist: String
    let albumId: String
    let albumTitle: String
    let albumArtist: String
    let albumYear: Int
    let posterUrl: String
    let mediaType: String
    let durationSeconds: Double
    let replaygainTrackGain: Double?
    let replaygainAlbumGain: Double?
    let json: [String: Any]

    private init(json: [String: Any]) {
        self.json = json
        mediaFileId = Track.string(json, "mediaFileId")
        title = Track.string(json, "trackTitle")
        artist = Track.string(json, "artist")
        albumId = Track.string(json, "albumId")
        albumTitle = Track.string(json, "albumTitle")
        albumArtist = Track.string(json, "albumArtist")
        albumYear = (json["albumYear"] as? NSNumber)?.intValue ?? 0
        posterUrl = Track.string(json, "posterUrl")
        let type = Track.string(json, "mediaType")
        mediaType = type.isEmpty ? "music" : type
        durationSeconds = (json["durationSeconds"] as? NSNumber)?.doubleValue ?? 0
        replaygainTrackGain = (json["replaygainTrackGain"] as? NSNumber)?.doubleValue
        replaygainAlbumGain = (json["replaygainAlbumGain"] as? NSNumber)?.doubleValue
    }

    static func fromWeb(_ json: [String: Any]?) -> Track? {
        guard let json = json, !string(json, "mediaFileId").isEmpty else { return nil }
        return Track(json: json)
    }

    // Maps /api/car/resolve rows into the web shape once here rather than on both sides of the bridge
    static func fromCarRow(_ row: [String: Any], mediaType: String) -> Track? {
        var json: [String: Any] = [:]
        json["mediaFileId"] = string(row, "media_file_id")
        json["trackTitle"] = string(row, "track_title")
        json["albumId"] = string(row, "album_id")
        json["albumTitle"] = string(row, "album_title")
        json["mediaType"] = mediaType.isEmpty ? "music" : mediaType
        let mapped = [
            ("artist", "artist"),
            ("album_artist", "albumArtist"),
            ("album_year", "albumYear"),
            ("track_number", "trackNumber"),
            ("disc_number", "discNumber"),
            ("poster_url", "posterUrl"),
            ("library_id", "libraryId"),
            ("duration_seconds", "durationSeconds"),
            ("replaygain_track_gain", "replaygainTrackGain"),
            ("replaygain_album_gain", "replaygainAlbumGain"),
        ]
        for (from, to) in mapped {
            let value = row[from]
            if let value = value, !(value is NSNull) {
                json[to] = value
            }
        }
        return fromWeb(json)
    }

    var isAudiobook: Bool {
        return mediaType == "audiobook"
    }

    var subtitle: String {
        return artist.isEmpty ? albumTitle : artist
    }

    var albumLine: String {
        return isAudiobook || albumYear <= 0 ? albumTitle : "\(albumTitle) (\(albumYear))"
    }

    // Artist nodes are keyed on the album artist, so a featured artist on a compilation still lands on an artist page
    var artistBrowseId: String {
        let name = albumArtist.isEmpty ? artist : albumArtist
        return isAudiobook || name.isEmpty ? "" : "artist/" + name
    }

    var albumBrowseId: String {
        return isAudiobook || albumId.isEmpty ? "" : "album/" + albumId
    }

    // What the car hands back to play this again
    var browseMediaId: String {
        if albumId.isEmpty {
            return ""
        }
        return isAudiobook ? "audiobook/" + albumId : "album/" + albumId + "/" + mediaFileId
    }

    private static func string(_ json: [String: Any], _ key: String) -> String {
        guard let value = json[key], !(value is NSNull) else { return "" }
        if let text = value as? String {
            return text
        }
        return String(describing: value)
    }
}
