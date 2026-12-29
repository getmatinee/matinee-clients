// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Headers every native API call carries and the answers that count as a refusal for good, where a missing device id silently breaks kids mode

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Map;
import org.junit.Test;

public class MediaHttpTest {

    @Test
    public void everyCallIdentifiesTheDevice() {
        Map<String, String> headers = MediaHttp.headers("mtk_token", "device-1", "application/json");
        assertEquals("device-1", headers.get("X-Matinee-Device"));
        assertEquals("Bearer mtk_token", headers.get("Authorization"));
        assertEquals("application/json", headers.get("Accept"));
    }

    @Test
    public void missingValuesAreOmittedRatherThanSentEmpty() {
        Map<String, String> headers = MediaHttp.headers("", "", null);
        assertFalse(headers.containsKey("X-Matinee-Device"));
        assertFalse(headers.containsKey("Authorization"));
        assertFalse(headers.containsKey("Accept"));
    }

    @Test
    public void onlyAJsonAnswerKeepsItsBody() {
        assertEquals("{\"error\":\"x\"}", MediaHttp.jsonBody("application/json; charset=utf-8", "{\"error\":\"x\"}"));
        assertEquals("{\"error\":\"x\"}", MediaHttp.jsonBody("Application/JSON", "{\"error\":\"x\"}"));
        assertEquals("", MediaHttp.jsonBody("text/html", "<html>404</html>"));
        assertEquals("", MediaHttp.jsonBody(null, "{\"error\":\"x\"}"));
        assertEquals("", MediaHttp.jsonBody("application/json", null));
    }

    // The server writes every refusal as an object with an error field, anything else in front of it is not the server speaking
    @Test
    public void onlyTheServersOwnErrorIsARefusalForGood() {
        assertTrue(MediaHttp.rejectedForGood(404, "{\"error\":\"Not found\"}"));
        assertFalse(MediaHttp.rejectedForGood(404, ""));
        assertFalse(MediaHttp.rejectedForGood(404, "{\"status\":\"missing\"}"));
        assertFalse(MediaHttp.rejectedForGood(404, "{\"error\":404}"));
        assertFalse(MediaHttp.rejectedForGood(404, "[]"));
        assertFalse(MediaHttp.rejectedForGood(404, null));
    }
}
