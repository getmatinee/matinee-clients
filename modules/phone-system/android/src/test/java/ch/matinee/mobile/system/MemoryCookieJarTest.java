// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The HTTP clients keep cookies in memory, never in the WebView cookie store, and never cache stream segments

package ch.matinee.mobile.system;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import com.facebook.react.modules.network.OkHttpClientProvider;
import java.util.Collections;
import java.util.List;
import okhttp3.Cookie;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import org.junit.After;
import org.junit.Test;

public class MemoryCookieJarTest {

    private static final HttpUrl SERVER = HttpUrl.get("https://matinee.example.com/api/libraries");

    private static Cookie cookie(String name, String value, long expiresAt) {
        return new Cookie.Builder().name(name).value(value).domain("matinee.example.com").path("/").expiresAt(expiresAt).build();
    }

    private static Cookie session(String name, String value) {
        return new Cookie.Builder().name(name).value(value).domain("matinee.example.com").path("/").build();
    }

    @After
    public void resetFactory() {
        OkHttpClientProvider.setOkHttpClientFactory(null);
    }

    @Test
    public void theWebViewBackedJarReactNativeHandsOverIsIgnored() {
        MemoryCookieJar jar = new MemoryCookieJar();
        CookieJar webView = new CookieJar() {
            @Override
            public void saveFromResponse(HttpUrl url, List<Cookie> cookies) {
                throw new AssertionError("the WebView cookie store must not be written");
            }

            @Override
            public List<Cookie> loadForRequest(HttpUrl url) {
                throw new AssertionError("the WebView cookie store must not be read");
            }
        };
        jar.setCookieJar(webView);
        jar.saveFromResponse(SERVER, Collections.singletonList(session("hook", "1")));
        assertEquals(1, jar.loadForRequest(SERVER).size());
    }

    @Test
    public void cookiesGoBackOnlyToTheirOwnHost() {
        MemoryCookieJar jar = new MemoryCookieJar();
        jar.saveFromResponse(SERVER, Collections.singletonList(session("hook", "1")));
        assertEquals("1", jar.loadForRequest(HttpUrl.get("https://matinee.example.com/other")).get(0).value());
        assertTrue(jar.loadForRequest(HttpUrl.get("https://elsewhere.example.com/")).isEmpty());
    }

    @Test
    public void aNewerCookieReplacesTheOldOneAndAnExpiredOneDeletesIt() {
        MemoryCookieJar jar = new MemoryCookieJar();
        long later = System.currentTimeMillis() + 60_000;
        jar.saveFromResponse(SERVER, Collections.singletonList(cookie("hook", "1", later)));
        jar.saveFromResponse(SERVER, Collections.singletonList(cookie("hook", "2", later)));
        List<Cookie> sent = jar.loadForRequest(SERVER);
        assertEquals(1, sent.size());
        assertEquals("2", sent.get(0).value());

        jar.saveFromResponse(SERVER, Collections.singletonList(cookie("hook", "", 1)));
        assertTrue(jar.loadForRequest(SERVER).isEmpty());
    }

    @Test
    public void everyClientSharesOneJarAndNoneHasAnHttpCache() {
        assertFalse(OkHttpClientProvider.createClient().cookieJar() instanceof MemoryCookieJar);
        MemoryCookieJar.install();
        OkHttpClient fetch = OkHttpClientProvider.createClient();
        OkHttpClient images = OkHttpClientProvider.createClient();
        assertTrue(fetch.cookieJar() instanceof MemoryCookieJar);
        assertSame(fetch.cookieJar(), images.cookieJar());
        assertNull(fetch.cache());
    }
}
