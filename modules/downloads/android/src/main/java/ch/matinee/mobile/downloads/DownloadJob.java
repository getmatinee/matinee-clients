// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One queued download, persisted as JSON so the queue survives process death

package ch.matinee.mobile.downloads;

import org.json.JSONException;
import org.json.JSONObject;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

public class DownloadJob {
    public static final String STATE_QUEUED = "queued";
    public static final String STATE_PREPARING = "preparing";
    public static final String STATE_TRANSFERRING = "transferring";
    public static final String STATE_COMPLETED = "completed";
    public static final String STATE_FAILED = "failed";
    public static final String STATE_CANCELLED = "cancelled";
    public static final String STATE_DEFERRED = "deferred";
    public static final String REASON_STORAGE_FULL = "storage_full";
    public static final String REASON_NETWORK = "network";
    public static final String REASON_INTERRUPTED = "interrupted";
    public static final String REASON_AUTH = "auth";
    public static final String REASON_SERVER = "server";
    public static final String REASON_RENDER_FAILED = "render_failed";
    public static final String REASON_METERED = "metered";

    public String id;
    public String mediaId;
    public String owner = "";
    public String itemTitle;
    public int fileIndex;
    public int totalFiles;
    public String statusUrl;
    public String downloadUrl;
    public String cancelUrl;
    public String cancelBody;
    public String prepareUrl;
    public String prepareBody;
    public volatile Map<String, String> headers = new HashMap<>();
    public String destDir;
    public String container;
    public boolean needsPolling;
    public boolean artwork;
    public volatile String validator = "";

    public volatile String state = STATE_QUEUED;
    public volatile String phase = "preparing";
    public volatile double progress = 0;
    public volatile long bytesDownloaded = 0;
    public volatile long totalBytes = 0;
    public volatile String error;
    public volatile String reason;
    public volatile boolean retryable = false;
    public volatile String finalPath;
    public volatile long sizeBytes = 0;
    public volatile boolean cancelRequested = false;
    public volatile boolean keepPartialOnCancel = false;
    public volatile boolean deferRequested = false;

    public boolean isTerminal() {
        return STATE_COMPLETED.equals(state) || STATE_FAILED.equals(state) || STATE_CANCELLED.equals(state);
    }

    public String partPath() {
        return destDir + "/" + id + variantSuffix() + ".part";
    }

    private String variantSuffix() {
        int q = downloadUrl == null ? -1 : downloadUrl.indexOf('?');
        if (q < 0 || q == downloadUrl.length() - 1) {
            return "";
        }
        return "-v" + Integer.toHexString(downloadUrl.substring(q + 1).hashCode());
    }

    public String targetPath() {
        String ext = container == null || container.isEmpty() ? "mp4" : container;
        return destDir + "/" + id + "." + ext;
    }

    public static DownloadJob fromJson(JSONObject obj) throws JSONException {
        DownloadJob job = new DownloadJob();
        job.id = obj.getString("id");
        job.mediaId = obj.getString("mediaId");
        job.owner = obj.optString("owner", "");
        job.itemTitle = obj.optString("itemTitle", "");
        job.fileIndex = obj.optInt("fileIndex", 1);
        job.totalFiles = obj.optInt("totalFiles", 1);
        job.statusUrl = obj.optString("statusUrl", "");
        job.downloadUrl = obj.getString("downloadUrl");
        job.cancelUrl = obj.optString("cancelUrl", "");
        job.cancelBody = obj.optString("cancelBody", "");
        job.prepareUrl = obj.optString("prepareUrl", "");
        job.prepareBody = obj.optString("prepareBody", "");
        job.destDir = obj.getString("destDir");
        job.container = obj.optString("container", "mp4");
        job.needsPolling = obj.optBoolean("needsPolling", false);
        job.artwork = obj.optBoolean("artwork", false);
        job.validator = obj.optString("validator", "");
        JSONObject headers = obj.optJSONObject("headers");
        if (headers != null) {
            Iterator<String> keys = headers.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                job.headers.put(key, headers.getString(key));
            }
        }
        job.state = obj.optString("state", STATE_QUEUED);
        job.phase = obj.optString("phase", "preparing");
        job.progress = obj.optDouble("progress", 0);
        job.bytesDownloaded = obj.optLong("bytesDownloaded", 0);
        job.totalBytes = obj.optLong("totalBytes", 0);
        job.error = obj.has("error") ? obj.optString("error") : null;
        job.reason = obj.has("reason") ? obj.optString("reason") : null;
        job.retryable = obj.optBoolean("retryable", false);
        job.finalPath = obj.has("finalPath") ? obj.optString("finalPath") : null;
        job.sizeBytes = obj.optLong("sizeBytes", 0);
        return job;
    }

    public JSONObject toJson() {
        JSONObject obj = new JSONObject();
        try {
            obj.put("id", id);
            obj.put("mediaId", mediaId);
            obj.put("owner", owner);
            obj.put("itemTitle", itemTitle);
            obj.put("fileIndex", fileIndex);
            obj.put("totalFiles", totalFiles);
            obj.put("statusUrl", statusUrl);
            obj.put("downloadUrl", downloadUrl);
            obj.put("cancelUrl", cancelUrl);
            obj.put("cancelBody", cancelBody);
            obj.put("prepareUrl", prepareUrl);
            obj.put("prepareBody", prepareBody);
            obj.put("destDir", destDir);
            obj.put("container", container);
            obj.put("needsPolling", needsPolling);
            obj.put("artwork", artwork);
            obj.put("validator", validator);
            obj.put("state", state);
            obj.put("phase", phase);
            obj.put("progress", progress);
            obj.put("bytesDownloaded", bytesDownloaded);
            obj.put("totalBytes", totalBytes);
            if (error != null) obj.put("error", error);
            if (reason != null) obj.put("reason", reason);
            obj.put("retryable", retryable);
            if (finalPath != null) obj.put("finalPath", finalPath);
            obj.put("sizeBytes", sizeBytes);
        } catch (JSONException ignored) {
        }
        return obj;
    }
}
