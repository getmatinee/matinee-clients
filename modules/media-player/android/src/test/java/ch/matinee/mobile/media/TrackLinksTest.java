// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Where the artist and album lines of a playing track link to in the car, and how the album line reads

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;

import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class TrackLinksTest {

    private static Track carRow(String artist, String albumArtist, Integer year, String mediaType) throws JSONException {
        JSONObject row = new JSONObject()
            .put("media_file_id", "file-1")
            .put("track_title", "Zeit")
            .put("album_id", "album-1")
            .put("album_title", "Zeit");
        if (artist != null) row.put("artist", artist);
        if (albumArtist != null) row.put("album_artist", albumArtist);
        if (year != null) row.put("album_year", year);
        return Track.fromCarRow(row, mediaType);
    }

    @Test
    public void theArtistLineLinksToTheAlbumArtist() throws JSONException {
        assertEquals("artist/Rammstein", carRow("Rammstein feat. Someone", "Rammstein", 2022, "music").artistLinkId());
        assertEquals("artist/Rammstein", carRow("Rammstein", null, null, "music").artistLinkId());
        assertEquals("", carRow(null, null, null, "music").artistLinkId());
    }

    @Test
    public void theAlbumLineLinksToTheAlbumAndCarriesTheYear() throws JSONException {
        Track track = carRow("Rammstein", "Rammstein", 2022, "music");
        assertEquals("album/album-1", track.albumLinkId());
        assertEquals("Zeit (2022)", track.albumLine());
        assertEquals("Zeit", carRow("Rammstein", "Rammstein", null, "music").albumLine());
    }

    @Test
    public void audiobooksLinkNowhere() throws JSONException {
        Track book = carRow("Author", "Author", 2020, "audiobook");
        assertEquals("", book.artistLinkId());
        assertEquals("", book.albumLinkId());
    }
}
