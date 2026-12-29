// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One queue entry in the JS player's MusicTrack shape, carrying its original JSON so no field is lost across the bridge

package ch.matinee.mobile.media;

import org.json.JSONException;
import org.json.JSONObject;

final class Track {

    final String mediaFileId;
    final String title;
    final String artist;
    final String albumId;
    final String albumTitle;
    final String albumArtist;
    final int albumYear;
    final String posterUrl;
    final String mediaType;
    final long durationMs;
    final Double replaygainTrackGain;
    final Double replaygainAlbumGain;
    final JSONObject json;

    private Track(JSONObject json) {
        this.json = json;
        mediaFileId = optString(json, "mediaFileId");
        title = optString(json, "trackTitle");
        artist = optString(json, "artist");
        albumId = optString(json, "albumId");
        albumTitle = optString(json, "albumTitle");
        albumArtist = optString(json, "albumArtist");
        albumYear = json.optInt("albumYear", 0);
        posterUrl = optString(json, "posterUrl");
        String type = optString(json, "mediaType");
        mediaType = type.isEmpty() ? "music" : type;
        durationMs = Math.round(json.optDouble("durationSeconds", 0) * 1000);
        replaygainTrackGain = optDouble(json, "replaygainTrackGain");
        replaygainAlbumGain = optDouble(json, "replaygainAlbumGain");
    }

    static Track fromWeb(JSONObject json) {
        if (json == null || optString(json, "mediaFileId").isEmpty()) {
            return null;
        }
        return new Track(json);
    }

    // Maps /api/car/resolve rows into the JS shape once here rather than on both sides of the bridge
    static Track fromCarRow(JSONObject row, String mediaType) throws JSONException {
        JSONObject json = new JSONObject();
        json.put("mediaFileId", row.optString("media_file_id"));
        json.put("trackTitle", row.optString("track_title"));
        copy(row, "artist", json, "artist");
        copy(row, "track_number", json, "trackNumber");
        copy(row, "disc_number", json, "discNumber");
        json.put("albumId", row.optString("album_id"));
        json.put("albumTitle", row.optString("album_title"));
        copy(row, "album_artist", json, "albumArtist");
        copy(row, "album_year", json, "albumYear");
        copy(row, "poster_url", json, "posterUrl");
        copy(row, "library_id", json, "libraryId");
        copy(row, "duration_seconds", json, "durationSeconds");
        copy(row, "replaygain_track_gain", json, "replaygainTrackGain");
        copy(row, "replaygain_album_gain", json, "replaygainAlbumGain");
        json.put("mediaType", mediaType != null && !mediaType.isEmpty() ? mediaType : "music");
        return fromWeb(json);
    }

    boolean isAudiobook() {
        return "audiobook".equals(mediaType);
    }

    // What the resumption card and the car hand back to play this again
    String browseMediaId() {
        if (albumId.isEmpty()) {
            return "";
        }
        return isAudiobook() ? "audiobook/" + albumId : "album/" + albumId + "/" + mediaFileId;
    }

    String subtitle() {
        return artist.isEmpty() ? albumTitle : artist;
    }

    String albumLine() {
        return isAudiobook() || albumYear <= 0 ? albumTitle : albumTitle + " (" + albumYear + ")";
    }

    // Artist nodes are keyed on the album artist, so a featured artist on a compilation still lands on an artist page
    String artistLinkId() {
        String name = albumArtist.isEmpty() ? artist : albumArtist;
        return isAudiobook() || name.isEmpty() ? "" : "artist/" + name;
    }

    String albumLinkId() {
        return isAudiobook() || albumId.isEmpty() ? "" : "album/" + albumId;
    }

    private static void copy(JSONObject from, String fromKey, JSONObject to, String toKey) throws JSONException {
        Object value = from.opt(fromKey);
        if (value != null && value != JSONObject.NULL) {
            to.put(toKey, value);
        }
    }

    private static String optString(JSONObject json, String key) {
        Object value = json.opt(key);
        return value == null || value == JSONObject.NULL ? "" : String.valueOf(value);
    }

    private static Double optDouble(JSONObject json, String key) {
        double value = json.optDouble(key);
        return Double.isNaN(value) ? null : value;
    }
}
