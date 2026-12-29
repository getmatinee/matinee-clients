// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Each book keeps only its newest position, accounts never share one, and the store stays bounded and readable when damaged

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class PositionMemoryTest {

    private static final long NOW = 1_800_000_000_000L;

    @Test
    public void aNewerReportReplacesTheBooksEarlierPosition() throws JSONException {
        String document = PositionMemory.put("{}", "book", "chapter-1", 900, false, NOW);
        document = PositionMemory.put(document, "book", "chapter-2", 30.5, true, NOW + 2000);
        assertEquals(1, new JSONObject(document).length());
        PositionMemory.Position position = PositionMemory.position(document, "book");
        assertEquals("chapter-2", position.mediaFileId);
        assertEquals(30.5, position.positionSeconds, 0);
        assertTrue(position.watched);
        assertEquals(NOW + 2000, position.at);
    }

    @Test
    public void oneAccountNeverSeesAnotherAccountsPosition() {
        MemoryPreferences storage = new MemoryPreferences();
        PositionMemory memory = new PositionMemory(storage.prefs);
        memory.record("https://server.test\nfirst", "book", "chapter-1", 120, false, NOW);
        memory.record("https://server.test\nsecond", "book", "chapter-7", 45, false, NOW + 1000);
        PositionMemory reopened = new PositionMemory(storage.prefs);
        assertEquals("chapter-1", reopened.read("https://server.test\nfirst", "book").mediaFileId);
        assertEquals(120, reopened.read("https://server.test\nfirst", "book").positionSeconds, 0);
        assertEquals("chapter-7", reopened.read("https://server.test\nsecond", "book").mediaFileId);
        assertNull(reopened.read("https://other.test\nfirst", "book"));
    }

    @Test
    public void theHundredAndFirstBookDropsTheLeastRecentlyPlayed() throws JSONException {
        String document = "{}";
        for (int i = 0; i < PositionMemory.MAX_BOOKS; i++) {
            document = PositionMemory.put(document, "book-" + i, "file-" + i, 60, false, NOW + ((i + 50) % 100) * 1000L);
        }
        assertEquals(100, new JSONObject(document).length());
        assertTrue(new JSONObject(document).has("book-50"));
        document = PositionMemory.put(document, "book-new", "file-new", 60, false, NOW + 100_000);
        JSONObject kept = new JSONObject(document);
        assertEquals(100, kept.length());
        assertFalse(kept.has("book-50"));
        assertTrue(kept.has("book-new"));
        assertTrue(kept.has("book-0"));
        assertTrue(kept.has("book-49"));
    }

    @Test
    public void aCorruptStoreReadsAsEmpty() throws JSONException {
        assertNull(PositionMemory.position("not json at all", "book"));
        assertNull(PositionMemory.position("{\"book\":\"chapter-1\"}", "book"));
        assertNull(PositionMemory.position(null, "book"));
        MemoryPreferences storage = new MemoryPreferences();
        storage.values.put("books:scope", "{\"book\":");
        PositionMemory memory = new PositionMemory(storage.prefs);
        assertNull(memory.read("scope", "book"));
        memory.record("scope", "book", "chapter-1", 12, false, NOW);
        assertEquals(12, memory.read("scope", "book").positionSeconds, 0);
        assertEquals(1, new JSONObject((String) storage.values.get("books:scope")).length());
    }
}
