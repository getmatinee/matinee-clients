// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for when the recent list in the car reloads

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;
import org.junit.Test;

public class RecentRefreshTest {

    private final List<Runnable> due = new ArrayList<>();
    private final List<Long> delays = new ArrayList<>();
    private int reloads;
    private final RecentRefresh refresh = new RecentRefresh((task, delayMs) -> {
        due.add(task);
        delays.add(delayMs);
    }, () -> reloads++);

    private static Track track(String fileId, String albumId, String mediaType) throws Exception {
        return Track.fromWeb(new JSONObject().put("mediaFileId", fileId).put("albumId", albumId).put("mediaType", mediaType));
    }

    private static Track track(String fileId, String albumId, String mediaType, double durationSeconds) throws Exception {
        return Track.fromWeb(new JSONObject().put("mediaFileId", fileId).put("albumId", albumId).put("mediaType", mediaType)
            .put("durationSeconds", durationSeconds));
    }

    private void elapse() {
        List<Runnable> now = new ArrayList<>(due);
        due.clear();
        now.forEach(Runnable::run);
    }

    @Test
    public void anotherAlbumReloadsRecentAndAnotherTrackOfTheSameAlbumDoesNot() throws Exception {
        refresh.playing(track("a1", "album-a", "music"));
        elapse();
        assertEquals(1, reloads);
        refresh.playing(track("a2", "album-a", "music"));
        refresh.playing(track("a3", "album-a", "music"));
        assertTrue("tracks of one album schedule nothing", due.isEmpty());
        refresh.playing(track("b1", "album-b", "music"));
        elapse();
        assertEquals(2, reloads);
        refresh.playing(track("c2", "book-c", "audiobook"));
        elapse();
        assertEquals("an audiobook counts like an album", 3, reloads);
    }

    @Test
    public void stoppingPlaybackReloadsRecentOnce() throws Exception {
        refresh.playing(track("a1", "album-a", "music"));
        elapse();
        refresh.playing(null);
        elapse();
        assertEquals(2, reloads);
        refresh.playing(null);
        assertTrue("nothing that plays cannot stop again", due.isEmpty());
        refresh.playing(track("a1", "album-a", "music"));
        elapse();
        assertEquals("the same album started again moves up the list", 3, reloads);
    }

    @Test
    public void changesWithinTheGapShareOneReload() throws Exception {
        refresh.playing(track("a1", "album-a", "music"));
        refresh.playing(track("b1", "album-b", "music"));
        refresh.playing(track("c1", "book-c", "audiobook"));
        refresh.playing(null);
        assertEquals(1, due.size());
        assertEquals(5_000L, RecentRefresh.GAP_MS);
        assertEquals(Long.valueOf(RecentRefresh.GAP_MS), delays.get(0));
        assertEquals("nothing reloads before the gap is over", 0, reloads);
        elapse();
        assertEquals(1, reloads);
        refresh.playing(track("d1", "album-d", "music"));
        assertEquals("the next change waits a whole gap again", Long.valueOf(RecentRefresh.GAP_MS), delays.get(1));
        elapse();
        assertEquals(2, reloads);
    }

    @Test
    public void theFirstReportTheServerListsReloadsRecentOnceMore() throws Exception {
        Track b1 = track("b1", "album-b", "music");
        refresh.playing(b1);
        elapse();
        assertEquals("the start reload runs before the server lists a music play", 1, reloads);
        refresh.recorded(b1, 8, false);
        refresh.recorded(b1, 16, false);
        refresh.recorded(b1, 24, false);
        assertTrue("reports below the server's minimum list nothing", due.isEmpty());
        refresh.recorded(b1, 32, false);
        elapse();
        assertEquals(2, reloads);
        refresh.recorded(b1, 40, false);
        Track b2 = track("b2", "album-b", "music");
        refresh.playing(b2);
        refresh.recorded(b2, 32, false);
        assertTrue("an album is listed once", due.isEmpty());
    }

    @Test
    public void aReportForTheOutgoingAlbumDoesNotStandInForTheNewOne() throws Exception {
        Track a1 = track("a1", "album-a", "music");
        Track b1 = track("b1", "album-b", "music");
        refresh.playing(a1);
        elapse();
        refresh.playing(b1);
        elapse();
        refresh.recorded(a1, 35, false);
        assertTrue(due.isEmpty());
        refresh.recorded(b1, 32, false);
        elapse();
        assertEquals(3, reloads);
    }

    @Test
    public void aListingReportInsideTheGapSharesTheStartReload() throws Exception {
        Track chapter = track("c1", "book-c", "audiobook");
        refresh.playing(chapter);
        refresh.recorded(chapter, 754, false);
        assertEquals(1, due.size());
        elapse();
        refresh.recorded(chapter, 756, false);
        assertTrue(due.isEmpty());
        assertEquals(1, reloads);
    }

    @Test
    public void theServerListsMusicFromThirtySecondsOrAPlayedThroughTrackAndABookFromAnyPosition() throws Exception {
        assertEquals("musicPlayMinimum in ws_insights.go", 30, RecentRefresh.MUSIC_LISTED_SECONDS, 0);
        Track song = track("s", "album", "music", 240);
        assertFalse(RecentRefresh.listed(song, 29.9, false));
        assertTrue(RecentRefresh.listed(song, 30, false));
        Track intro = track("i", "album", "music", 20);
        assertFalse(RecentRefresh.listed(intro, 17, false));
        assertTrue("the server counts a short track played through as watched", RecentRefresh.listed(intro, 18, false));
        Track unknownLength = track("u", "album", "music", 0);
        assertFalse(RecentRefresh.listed(unknownLength, 20, false));
        assertTrue("the sleep timer's end reports watched", RecentRefresh.listed(unknownLength, 20, true));
        Track chapter = track("c", "book", "audiobook", 3600);
        assertFalse(RecentRefresh.listed(chapter, 0, false));
        assertTrue(RecentRefresh.listed(chapter, 0.5, false));
    }
}
