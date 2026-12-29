// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The asset token replaces the device token in artwork URLs only while valid, and a server without the endpoint is asked once

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

public class AssetTokenCacheTest {

    private static final long HOUR_MS = 60 * 60_000L;
    private static final long NOW = 1_800_000_000_000L;
    private static final String DEVICE = "mtk_device";

    private static final class ScriptedFetcher implements AssetTokenCache.Fetcher {

        private final List<Object> answers = new ArrayList<>();
        int calls;

        ScriptedFetcher answer(String body) {
            answers.add(body);
            return this;
        }

        ScriptedFetcher fail(IOException ex) {
            answers.add(ex);
            return this;
        }

        @Override
        public String fetch() throws IOException {
            calls++;
            if (answers.isEmpty()) {
                throw new IOException("Unscripted fetch");
            }
            Object next = answers.remove(0);
            if (next instanceof IOException) {
                throw (IOException) next;
            }
            return (String) next;
        }
    }

    private static String body(String token, long expiresInMs) {
        String stamp = Instant.ofEpochMilli(System.currentTimeMillis() + expiresInMs).toString();
        return "{\"token\":\"" + token + "\",\"expires_at\":\"" + stamp + "\"}";
    }

    private static AssetTokenCache cache(ScriptedFetcher fetcher) {
        return new AssetTokenCache(fetcher, Runnable::run, () -> {});
    }

    @Test
    public void nothingIsHandedOutBeforeTheServerAnswered() {
        assertNull(cache(new ScriptedFetcher()).imageToken(DEVICE));
    }

    @Test
    public void aFetchedTokenIsHandedOutWhileItIsValid() {
        ScriptedFetcher fetcher = new ScriptedFetcher().answer(body("asset-1", 12 * HOUR_MS));
        AssetTokenCache cache = cache(fetcher);
        cache.ensure(DEVICE);
        assertEquals("asset-1", cache.imageToken(DEVICE));
        cache.ensure(DEVICE);
        assertEquals(1, fetcher.calls);
    }

    @Test
    public void aTokenInsideTheMarginIsStillHandedOutWhileItIsReplaced() {
        ScriptedFetcher fetcher = new ScriptedFetcher()
            .answer(body("asset-1", 30 * 60_000L))
            .answer(body("asset-2", 12 * HOUR_MS));
        AssetTokenCache cache = cache(fetcher);
        cache.ensure(DEVICE);
        assertEquals("asset-1", cache.imageToken(DEVICE));
        cache.ensure(DEVICE);
        assertEquals(2, fetcher.calls);
        assertEquals("asset-2", cache.imageToken(DEVICE));
    }

    @Test
    public void anExpiredTokenIsNeverHandedOut() {
        AssetTokenCache cache = cache(new ScriptedFetcher().answer(body("stale", -1000)));
        cache.ensure(DEVICE);
        assertNull(cache.imageToken(DEVICE));
    }

    @Test
    public void aServerWithoutTheEndpointIsAskedOnce() {
        ScriptedFetcher fetcher = new ScriptedFetcher()
            .fail(new MediaHttp.HttpException(404, "https://media.example/api/me/asset-token", ""))
            .answer(body("late", 12 * HOUR_MS));
        AssetTokenCache cache = cache(fetcher);
        cache.ensure(DEVICE);
        cache.ensure(DEVICE);
        assertEquals(1, fetcher.calls);
        assertNull(cache.imageToken(DEVICE));
    }

    @Test
    public void clearForgetsThatTheServerHadNoEndpoint() {
        ScriptedFetcher fetcher = new ScriptedFetcher()
            .fail(new MediaHttp.HttpException(404, "https://media.example/api/me/asset-token", ""))
            .answer(body("late", 12 * HOUR_MS));
        AssetTokenCache cache = cache(fetcher);
        cache.ensure(DEVICE);
        cache.clear();
        cache.ensure(DEVICE);
        assertEquals(2, fetcher.calls);
        assertEquals("late", cache.imageToken(DEVICE));
    }

    @Test
    public void aSecondUserNeverSeesTheFirstUsersToken() {
        ScriptedFetcher fetcher = new ScriptedFetcher()
            .answer(body("asset-1", 12 * HOUR_MS))
            .answer(body("asset-2", 12 * HOUR_MS));
        AssetTokenCache cache = cache(fetcher);
        cache.ensure(DEVICE);
        assertEquals("asset-1", cache.imageToken(DEVICE));
        assertNull(cache.imageToken("mtk_other"));
        cache.ensure("mtk_other");
        assertEquals("asset-2", cache.imageToken("mtk_other"));
        assertEquals(2, fetcher.calls);
    }

    @Test
    public void aFetchQueuedUnderTheOldTokenIsDropped() {
        ScriptedFetcher fetcher = new ScriptedFetcher().answer(body("asset-1", 12 * HOUR_MS));
        List<Runnable> queued = new ArrayList<>();
        int[] announced = {0};
        AssetTokenCache cache = new AssetTokenCache(fetcher, queued::add, () -> announced[0]++);
        cache.ensure(DEVICE);
        assertNull(cache.imageToken("mtk_other"));
        queued.remove(0).run();
        assertEquals(1, fetcher.calls);
        assertNull(cache.imageToken("mtk_other"));
        assertNull(cache.imageToken(DEVICE));
        assertEquals("a dropped answer is never announced", 0, announced[0]);
    }

    @Test
    public void onlyAStoredTokenIsAnnouncedAndOnlyOnceItIsHandedOut() {
        ScriptedFetcher fetcher = new ScriptedFetcher()
            .fail(new IOException("offline"))
            .answer("{\"expires_at\":\"x\"}")
            .answer(body("asset-1", 12 * HOUR_MS));
        List<String> announced = new ArrayList<>();
        AssetTokenCache[] cache = new AssetTokenCache[1];
        cache[0] = new AssetTokenCache(fetcher, Runnable::run, () -> announced.add(cache[0].imageToken(DEVICE)));
        cache[0].ensure(DEVICE);
        cache[0].ensure(DEVICE);
        assertTrue("a failed or empty answer announces nothing", announced.isEmpty());
        cache[0].ensure(DEVICE);
        assertEquals(Collections.singletonList("asset-1"), announced);
    }

    @Test
    public void aFailedFetchIsTriedAgainNextTime() {
        ScriptedFetcher fetcher = new ScriptedFetcher()
            .fail(new MediaHttp.HttpException(500, "https://media.example/api/me/asset-token", ""))
            .fail(new IOException("offline"))
            .answer(body("asset-1", 12 * HOUR_MS));
        AssetTokenCache cache = cache(fetcher);
        cache.ensure(DEVICE);
        assertNull(cache.imageToken(DEVICE));
        cache.ensure(DEVICE);
        assertNull(cache.imageToken(DEVICE));
        cache.ensure(DEVICE);
        assertEquals("asset-1", cache.imageToken(DEVICE));
        assertEquals(3, fetcher.calls);
    }

    @Test
    public void aMalformedAnswerLeavesTheCacheEmpty() {
        ScriptedFetcher fetcher = new ScriptedFetcher().answer("not json").answer("{\"expires_at\":\"x\"}");
        AssetTokenCache cache = cache(fetcher);
        cache.ensure(DEVICE);
        assertNull(cache.imageToken(DEVICE));
        cache.ensure(DEVICE);
        assertNull(cache.imageToken(DEVICE));
        assertEquals(2, fetcher.calls);
    }

    @Test
    public void anUnreadableStampGetsTheShortenedLifetime() {
        AssetTokenCache cache = cache(new ScriptedFetcher().answer("{\"token\":\"asset-1\",\"expires_at\":\"soon\"}"));
        cache.ensure(DEVICE);
        assertEquals("asset-1", cache.imageToken(DEVICE));
    }

    @Test
    public void clearDropsTheTokenSoTheNextSignInGetsItsOwn() {
        ScriptedFetcher fetcher = new ScriptedFetcher()
            .answer(body("asset-1", 12 * HOUR_MS))
            .answer(body("asset-2", 12 * HOUR_MS));
        AssetTokenCache cache = cache(fetcher);
        cache.ensure(DEVICE);
        assertEquals("asset-1", cache.imageToken(DEVICE));
        cache.clear();
        assertNull(cache.imageToken(DEVICE));
        cache.ensure(DEVICE);
        assertEquals("asset-2", cache.imageToken(DEVICE));
        assertEquals(2, fetcher.calls);
    }

    @Test
    public void aRejectedExecutorLeavesTheNextEnsureFree() {
        ScriptedFetcher fetcher = new ScriptedFetcher().answer(body("asset-1", 12 * HOUR_MS));
        boolean[] refused = { false };
        AssetTokenCache cache = new AssetTokenCache(fetcher, task -> {
            if (!refused[0]) {
                refused[0] = true;
                throw new IllegalStateException("shut down");
            }
            task.run();
        }, () -> {});
        cache.ensure(DEVICE);
        assertEquals(0, fetcher.calls);
        assertNull(cache.imageToken(DEVICE));
        cache.ensure(DEVICE);
        assertEquals("asset-1", cache.imageToken(DEVICE));
    }

    @Test
    public void theTokenFetchSkipsTheServerInsideTheOfflineWindow() {
        long[] now = {1_000};
        ServerReachability reachability = new ServerReachability(() -> now[0], () -> true);
        ScriptedFetcher server = new ScriptedFetcher().answer(body("asset-1", 12 * HOUR_MS));
        AssetTokenCache cache = new AssetTokenCache(reachability.skipWhileOffline(server), Runnable::run, () -> {});
        reachability.failed();
        cache.ensure(DEVICE);
        assertEquals(0, server.calls);
        assertNull(cache.imageToken(DEVICE));
        now[0] += ServerReachability.OFFLINE_WINDOW_MS;
        cache.ensure(DEVICE);
        assertEquals("the server is asked again once the window is over", 1, server.calls);
        assertEquals("asset-1", cache.imageToken(DEVICE));
    }

    @Test
    public void theRefreshWindowOpensAnHourBeforeExpiry() {
        assertFalse(AssetTokenCache.shouldRefresh(NOW + 2 * HOUR_MS, NOW));
        assertTrue(AssetTokenCache.shouldRefresh(NOW + 30 * 60_000L, NOW));
        assertTrue(AssetTokenCache.shouldRefresh(0, NOW));
    }
}
