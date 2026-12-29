// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The car asks for a browse node one page at a time, and a whole-list answer reflows its adapter from the top mid-scroll

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import androidx.media3.common.MediaItem;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

public class BrowseTreePageTest {

    private static List<MediaItem> items(int count) {
        List<MediaItem> items = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            items.add(new MediaItem.Builder().setMediaId("id-" + i).build());
        }
        return items;
    }

    private static List<String> idsOf(List<MediaItem> items) {
        List<String> ids = new ArrayList<>();
        for (MediaItem item : items) {
            ids.add(item.mediaId);
        }
        return ids;
    }

    @Test
    public void everyPageIsItsOwnWindow() {
        List<MediaItem> all = items(25);
        assertEquals(idsOf(all).subList(0, 10), idsOf(BrowseTree.page(all, 0, 10)));
        assertEquals(idsOf(all).subList(10, 20), idsOf(BrowseTree.page(all, 1, 10)));
        assertEquals(idsOf(all).subList(20, 25), idsOf(BrowseTree.page(all, 2, 10)));
    }

    @Test
    public void aPageBeyondTheEndIsEmptyRatherThanTheWholeList() {
        List<MediaItem> all = items(25);
        assertTrue(BrowseTree.page(all, 3, 10).isEmpty());
        assertTrue(BrowseTree.page(all, 400, 10).isEmpty());
    }

    @Test
    public void anUnsetPageSizeMeansTheWholeList() {
        List<MediaItem> all = items(25);
        assertSame(all, BrowseTree.page(all, 0, 0));
        assertSame(all, BrowseTree.page(all, 0, -1));
        assertSame(all, BrowseTree.page(all, -1, 10));
    }

    @Test
    public void aPageSizeLargerThanTheListStopsAtItsEnd() {
        List<MediaItem> all = items(3);
        assertEquals(idsOf(all), idsOf(BrowseTree.page(all, 0, 100)));
    }

    @Test
    public void aFarPageIndexDoesNotWrapAround() {
        assertTrue(BrowseTree.page(items(5), Integer.MAX_VALUE, 1000).isEmpty());
    }
}
