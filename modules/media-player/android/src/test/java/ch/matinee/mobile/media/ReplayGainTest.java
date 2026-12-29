// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Album or track gain for the native player, which only ever attenuates

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class ReplayGainTest {

    private static Track track(String fileId, String albumId, Double trackGain, Double albumGain) throws JSONException {
        JSONObject json = new JSONObject();
        json.put("mediaFileId", fileId);
        json.put("albumId", albumId);
        if (trackGain != null) {
            json.put("replaygainTrackGain", (double) trackGain);
        }
        if (albumGain != null) {
            json.put("replaygainAlbumGain", (double) albumGain);
        }
        return Track.fromWeb(json);
    }

    @Test
    public void aSingleAlbumQueueUsesTheAlbumGain() throws JSONException {
        Track current = track("f1", "album-1", -3.0, -6.0);
        List<Track> queue = Arrays.asList(current, track("f2", "album-1", -1.0, -6.0));
        assertEquals(-6.0, ReplayGain.gainDb(queue, current), 0.0001);
    }

    @Test
    public void aMixedQueueUsesTheTrackGain() throws JSONException {
        Track current = track("f1", "album-1", -3.0, -6.0);
        List<Track> queue = Arrays.asList(current, track("f2", "album-2", -1.0, -2.0));
        assertEquals(-3.0, ReplayGain.gainDb(queue, current), 0.0001);
    }

    @Test
    public void aMissingGainFallsBackToTheOtherOne() throws JSONException {
        Track current = track("f1", "album-1", -3.0, null);
        assertEquals(-3.0, ReplayGain.gainDb(Collections.singletonList(current), current), 0.0001);
        Track mixed = track("f1", "album-1", null, -6.0);
        List<Track> queue = Arrays.asList(mixed, track("f2", "album-2", null, null));
        assertEquals(-6.0, ReplayGain.gainDb(queue, mixed), 0.0001);
    }

    @Test
    public void untaggedTracksLevelToUnity() throws JSONException {
        Track current = track("f1", "album-1", null, null);
        assertNull(ReplayGain.gainDb(Collections.singletonList(current), current));
        assertEquals(1.0, ReplayGain.factor(Collections.singletonList(current), current), 0.0001);
    }

    @Test
    public void aPositiveGainIsClampedToAttenuationOnly() throws JSONException {
        Track current = track("f1", "album-1", 4.0, null);
        assertEquals(1.0, ReplayGain.factor(Collections.singletonList(current), current), 0.0001);
    }

    @Test
    public void aNegativeGainAttenuates() throws JSONException {
        Track current = track("f1", "album-1", -6.0, null);
        assertEquals(Math.pow(10, -6.0 / 20), ReplayGain.factor(Collections.singletonList(current), current), 0.0001);
    }
}
