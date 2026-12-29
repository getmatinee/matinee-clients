// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Kids mode as the app last handed it over, applied to downloads by the same rule as kidsAllowsMedia in src/offline/kidsPolicy.ts

package ch.matinee.mobile.media;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

final class KidsPolicy {

    // JSON null means the account has no policy on this device, which hides nothing
    private static final KidsPolicy NONE = new KidsPolicy(false, false, null, Collections.emptyList());
    private static final KidsPolicy PENDING = new KidsPolicy(true, false, null, Collections.emptyList());

    final boolean pending;
    final boolean active;
    final Double maxAge;
    final List<String> libraryIds;

    private KidsPolicy(boolean pending, boolean active, Double maxAge, List<String> libraryIds) {
        this.pending = pending;
        this.active = active;
        this.maxAge = maxAge;
        this.libraryIds = libraryIds;
    }

    // Null is a context that never carried the key, and like unreadable text it hides every download
    static KidsPolicy parse(String json) {
        if (json == null) {
            return PENDING;
        }
        String trimmed = json.trim();
        if (trimmed.equals("null")) {
            return NONE;
        }
        try {
            JSONObject policy = new JSONObject(trimmed);
            Object age = policy.opt("maxAge");
            Double maxAge = age instanceof Number && Double.isFinite(((Number) age).doubleValue()) ? ((Number) age).doubleValue() : null;
            List<String> libraryIds = new ArrayList<>();
            JSONArray ids = policy.optJSONArray("libraryIds");
            for (int i = 0; ids != null && i < ids.length(); i++) {
                if (ids.opt(i) instanceof String) {
                    libraryIds.add((String) ids.opt(i));
                }
            }
            return new KidsPolicy(Boolean.TRUE.equals(policy.opt("pending")), Boolean.TRUE.equals(policy.opt("active")), maxAge, libraryIds);
        } catch (Exception ex) {
            return PENDING;
        }
    }

    boolean allows(String mediaType, String libraryId, Integer certificationAge) {
        if (pending) return false;
        if (!active) return true;
        if (libraryId == null || libraryId.isEmpty() || !libraryIds.contains(libraryId)) return false;
        if ("music".equals(mediaType) || "audiobook".equals(mediaType)) return true;
        return certificationAge != null && maxAge != null && certificationAge <= maxAge;
    }
}
