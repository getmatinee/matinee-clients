// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Decides which apps may connect to the media session, which hands out the whole library over a device token

package ch.matinee.mobile.media;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

final class CallerAllowlist {

    // The platform's own uid, meaning the system media UI rather than an installed app
    private static final int SYSTEM_UID = 1000;

    // Trusted by package name. The README's car integration section says why not by digest
    private static final Set<String> TRUSTED_PACKAGES = new HashSet<>(
        Arrays.asList(
            "com.google.android.projection.gearhead",
            "com.google.android.carassistant",
            "com.google.android.googlequicksearchbox",
            "com.google.android.wearable.app",
            "com.google.android.gms",
            "com.android.systemui",
            "com.android.bluetooth",
            "com.google.android.bluetooth"
        )
    );

    static final class Caller {

        final String packageName;
        final String signatureDigest;
        final int uid;
        final boolean hasMediaContentControl;

        Caller(String packageName, String signatureDigest, int uid, boolean hasMediaContentControl) {
            this.packageName = packageName != null ? packageName : "";
            this.signatureDigest = signatureDigest != null ? signatureDigest : "";
            this.uid = uid;
            this.hasMediaContentControl = hasMediaContentControl;
        }
    }

    private final Map<String, Set<String>> requiredDigests = new HashMap<>();

    // The app registers itself this way, so a repackaged clone cannot drive the session through the app's own module
    void require(String packageName, String digest) {
        if (packageName == null || digest == null || digest.isEmpty()) {
            return;
        }
        Set<String> digests = requiredDigests.get(packageName);
        if (digests == null) {
            digests = new HashSet<>();
            requiredDigests.put(packageName, digests);
        }
        digests.add(digest);
    }

    boolean allows(Caller caller) {
        if (caller.uid == SYSTEM_UID) {
            return true;
        }
        // The media resumption UI and other system surfaces hold this permission, and refusing them takes the resumption card away
        if (caller.hasMediaContentControl) {
            return true;
        }
        Set<String> digests = requiredDigests.get(caller.packageName);
        if (digests != null) {
            return digests.contains(caller.signatureDigest);
        }
        return TRUSTED_PACKAGES.contains(caller.packageName);
    }
}
