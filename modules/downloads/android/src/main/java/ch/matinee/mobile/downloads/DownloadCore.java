// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Serial download queue behind the downloads module that polls server renders, resumes transfers and survives process death

package ch.matinee.mobile.downloads;

import ch.matinee.mobile.media.SessionStore;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.PowerManager;
import android.util.Log;
import ch.matinee.mobile.media.MediaHttp;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

public final class DownloadCore {
    private static final String TAG = "MatineeDownloads";
    private static final String PREFS = "matinee_downloads";
    private static final String PREFS_KEY_JOBS = "jobs";
    private static final String PREFS_KEY_UNMETERED_ONLY = "unmeteredOnly";
    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 30_000;
    private static final int BUFFER_SIZE = 256 * 1024;
    private static final long POLL_INTERVAL_MS = 1_000;
    private final Set<String> preparedAhead = ConcurrentHashMap.newKeySet();
    private static final long[] RETRY_BACKOFF_MS = {5_000, 15_000, 30_000, 60_000};
    private static final long NETWORK_WAIT_MAX_MS = 10 * 60_000;
    private static final long RENDER_WAIT_MAX_MS = 4 * 60 * 60_000;
    static final long UNREACHABLE_MAX_MS = 2 * 60_000;
    static final int AUTH_ATTEMPT_LIMIT = 2;

    public interface Listener {
        void onProgress(DownloadJob job);

        void onTerminal(DownloadJob job);

        default void onParked(DownloadJob job) {}

        default void onResumed(DownloadJob job) {}

        default void onQueueIdle() {}
    }

    private static volatile DownloadCore instance;

    private void sessionChanged() {
        for (DownloadJob job : jobs) {
            if (!sessionStore.ownsAccount(job.owner)) cancel(job.id, true);
        }
    }

    public static synchronized DownloadCore getInstance(Context context) {
        if (instance == null) {
            instance = new DownloadCore(context.getApplicationContext());
        }
        return instance;
    }

    private final Context context;
    private final SessionStore sessionStore;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final ConcurrentLinkedQueue<DownloadJob> pending = new ConcurrentLinkedQueue<>();
    private final List<DownloadJob> jobs = new CopyOnWriteArrayList<>();
    private final List<Listener> listeners = new CopyOnWriteArrayList<>();
    private final AtomicBoolean workerActive = new AtomicBoolean(false);
    private final AtomicReference<HttpURLConnection> activeConnection = new AtomicReference<>();
    // Guards the hand-over from the pending queue to the worker against deferAll and cancel
    private final Object queueLock = new Object();
    private volatile DownloadJob activeJob;
    private PowerManager.WakeLock wakeLock;
    private final Object networkLock = new Object();
    private ConnectivityManager.NetworkCallback networkCallback;
    private volatile boolean dataSyncBudgetSpent = false;
    private volatile boolean foregroundHeld = false;
    private volatile boolean unmeteredOnly;
    private final Map<String, String> runOutcome = new ConcurrentHashMap<>();

    DownloadCore(Context context) {
        this.context = context;
        this.sessionStore = new SessionStore(context);
        this.unmeteredOnly = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(PREFS_KEY_UNMETERED_ONLY, true);
        restorePersistedJobs();
        SessionStore.onAccountChanged(this::sessionChanged);
    }

    public void addListener(Listener listener) {
        listeners.add(listener);
    }

    public void removeListener(Listener listener) {
        listeners.remove(listener);
    }

    public boolean isRunning() {
        return workerActive.get();
    }

    public boolean hasWork() {
        return workerActive.get() || !pending.isEmpty();
    }

    public boolean hasUnfinished() {
        for (DownloadJob job : jobs) {
            if (!job.isTerminal()) return true;
        }
        return false;
    }

    // Does not start the worker, which may only run once the foreground service is up
    public void enqueue(List<DownloadJob> newJobs) {
        for (DownloadJob job : newJobs) {
            DownloadJob existing = findJob(job.id);
            if (existing != null) {
                if (!existing.isTerminal()) continue;
                jobs.remove(existing);
                job.validator = carriedValidator(existing, job);
            }
            jobs.add(job);
            pending.add(job);
        }
        persist();
    }

    public void start() {
        startWorkerIfNeeded();
    }

    public void cancel(String id, boolean keepPartial) {
        DownloadJob job = findJob(id);
        if (job == null || job.isTerminal()) return;
        boolean running;
        synchronized (queueLock) {
            job.keepPartialOnCancel = keepPartial;
            job.cancelRequested = true;
            pending.remove(job);
            running = activeJob == job;
        }
        if (running) {
            disconnectActive();
        } else {
            finalizeCancel(job);
        }
    }

    public void cancelAll() {
        for (DownloadJob job : jobs) {
            if (!job.isTerminal()) cancel(job.id, false);
        }
    }

    public void acknowledge(List<String> ids) {
        for (String id : ids) {
            DownloadJob job = findJob(id);
            if (job != null && job.isTerminal()) {
                jobs.remove(job);
            }
        }
        persist();
    }

    public JSONArray getStateSnapshot() {
        JSONArray arr = new JSONArray();
        for (DownloadJob job : jobs) {
            arr.put(job.toJson());
        }
        return arr;
    }

    // Parks everything resumable when the Android 15 dataSync timeout hits. Android allows the next start only after the app was in the foreground again
    public void failAllRetryable(String reason) {
        dataSyncBudgetSpent = true;
        for (DownloadJob job : jobs) {
            if (job.isTerminal()) continue;
            pending.remove(job);
            job.keepPartialOnCancel = true;
            job.cancelRequested = true;
            job.state = DownloadJob.STATE_FAILED;
            job.error = reason;
            job.reason = DownloadJob.REASON_INTERRUPTED;
            job.retryable = true;
            emitTerminal(job);
        }
        disconnectActive();
        persist();
    }

    // Parks unfinished jobs until the next foreground, and the running one keeps its part file
    public void deferAll(String reason) {
        Log.w(TAG, "deferring downloads: " + reason);
        synchronized (queueLock) {
            for (DownloadJob job : jobs) {
                if (job.isTerminal()) continue;
                if (activeJob == job) {
                    job.keepPartialOnCancel = true;
                    job.deferRequested = true;
                    job.cancelRequested = true;
                } else {
                    job.state = DownloadJob.STATE_DEFERRED;
                    pending.remove(job);
                }
            }
        }
        disconnectActive();
        persist();
    }

    public void foregrounded() {
        dataSyncBudgetSpent = false;
    }

    public boolean isUnmeteredOnly() {
        return unmeteredOnly;
    }

    // Saved at once, since the network may change long after the app is gone. True when parked jobs need a start
    public boolean setUnmeteredOnly(boolean enabled) {
        unmeteredOnly = enabled;
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(PREFS_KEY_UNMETERED_ONLY, enabled).commit();
        updateNetworkWatch();
        if (enabled) {
            leaveMeteredNetwork();
            return false;
        }
        return isNetworkAvailable() && resumeDeferred();
    }

    // Set by the download service while it holds the dataSync foreground, so a resume can start the worker without a new service start
    void setForegroundHeld(boolean held) {
        foregroundHeld = held;
    }

    boolean foregroundHeld() {
        return foregroundHeld;
    }

    public boolean waitsForNetwork() {
        return watchesNetwork(jobs, dataSyncBudgetSpent);
    }

    boolean waitsForWifi() {
        for (DownloadJob job : jobs) {
            if (DownloadJob.STATE_DEFERRED.equals(job.state) && DownloadJob.REASON_METERED.equals(job.reason)) return true;
        }
        return false;
    }

    // Only for a caller that already holds the foreground service. Without a network the jobs would only sit in the worker's own network wait
    boolean retryParked() {
        if (dataSyncBudgetSpent || !isNetworkAvailable() || !resumeDeferred()) return false;
        start();
        return true;
    }

    // Last state of every job since the previous call, so the closing notification also counts failures the app already took over
    List<String> takeRunOutcome() {
        List<String> states = new ArrayList<>(runOutcome.values());
        runOutcome.clear();
        return states;
    }

    // Skips jobs without headers and jobs waiting for Wi-Fi on a metered network. Every resumed job is reported to the app
    public boolean resumeDeferred() {
        List<DownloadJob> resumed = new ArrayList<>();
        boolean metered = meteredBlocked();
        synchronized (queueLock) {
            for (DownloadJob job : jobs) {
                if (!DownloadJob.STATE_DEFERRED.equals(job.state) || job.headers.isEmpty()) continue;
                if (metered && DownloadJob.REASON_METERED.equals(job.reason)) continue;
                job.state = DownloadJob.STATE_QUEUED;
                job.error = null;
                job.reason = null;
                pending.add(job);
                resumed.add(job);
            }
        }
        if (resumed.isEmpty()) return false;
        persist();
        for (DownloadJob job : resumed) {
            for (Listener l : listeners) l.onResumed(job);
        }
        return true;
    }

    // Headers never reach the disk, so this is how a job restored after process death gets them back, and with them the network watch that resumes it
    public void refreshHeaders(String owner, Map<String, String> headers) {
        for (DownloadJob job : jobs) {
            if (!job.isTerminal() && job.owner.equals(owner)) job.headers = new HashMap<>(headers);
        }
        updateNetworkWatch();
    }

    private void disconnectActive() {
        HttpURLConnection conn = activeConnection.get();
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
            }
        }
    }

    private DownloadJob findJob(String id) {
        for (DownloadJob job : jobs) {
            if (job.id.equals(id)) return job;
        }
        return null;
    }

    private void startWorkerIfNeeded() {
        if (!workerActive.compareAndSet(false, true)) return;
        acquireWakeLock();
        updateNetworkWatch();
        worker.execute(() -> {
            try {
                while (true) {
                    DownloadJob job;
                    synchronized (queueLock) {
                        job = pending.poll();
                        if (job == null) break;
                        if (DownloadJob.STATE_DEFERRED.equals(job.state) || job.isTerminal()) continue;
                        activeJob = job;
                    }
                    try {
                        runJob(job);
                    } finally {
                        synchronized (queueLock) {
                            activeJob = null;
                        }
                    }
                    persist();
                }
            } finally {
                boolean idle;
                synchronized (queueLock) {
                    workerActive.set(false);
                    idle = pending.isEmpty();
                }
                releaseWakeLock();
                updateNetworkWatch();
                if (!idle) {
                    startWorkerIfNeeded();
                } else {
                    for (Listener l : listeners) l.onQueueIdle();
                }
            }
        });
    }

    static final int PREPARE_AHEAD_LIMIT = 1;

    // The server prunes finished renders oldest first, so only the next render starts while the current file transfers
    static List<DownloadJob> prepareAheadTargets(Iterable<DownloadJob> pending) {
        List<DownloadJob> targets = new ArrayList<>();
        for (DownloadJob job : pending) {
            if (targets.size() >= PREPARE_AHEAD_LIMIT) break;
            if (!job.needsPolling || job.prepareUrl == null || job.prepareUrl.isEmpty()) continue;
            if (job.isTerminal() || job.cancelRequested || DownloadJob.STATE_DEFERRED.equals(job.state)) continue;
            targets.add(job);
        }
        return targets;
    }

    private void prepareAhead() {
        List<DownloadJob> targets;
        synchronized (queueLock) {
            targets = prepareAheadTargets(new ArrayList<>(pending));
        }
        for (DownloadJob next : targets) {
            if (next.headers.isEmpty() || !sessionStore.ownsAccount(next.owner)) continue;
            if (preparedAhead.add(next.id)) postQuiet(next.prepareUrl, next.prepareBody, next.headers);
        }
    }

    private void runJob(DownloadJob job) {
        preparedAhead.remove(job.id);
        if (!sessionStore.ownsAccount(job.owner)) {
            job.keepPartialOnCancel = true;
            job.cancelRequested = true;
        }
        if (job.cancelRequested) {
            finalizeCancel(job);
            return;
        }
        try {
            int prepareCycles = 0;
            while (true) {
                requireAllowedNetwork();
                if (job.needsPolling) {
                    job.state = DownloadJob.STATE_PREPARING;
                    job.phase = "preparing";
                    emitProgress(job);
                    pollUntilReady(job);
                    if (job.cancelRequested) {
                        finalizeCancel(job);
                        return;
                    }
                }
                job.state = DownloadJob.STATE_TRANSFERRING;
                job.phase = "transferring";
                job.progress = 0;
                emitProgress(job);
                prepareAhead();
                try {
                    transferWithRetry(job);
                    break;
                } catch (RenderMissingException e) {
                    if (++prepareCycles > 2 || job.prepareUrl == null || job.prepareUrl.isEmpty()) {
                        throw new ServerException(
                            localized("renderGone", "The server render is gone and could not be restarted"), DownloadJob.REASON_RENDER_FAILED);
                    }
                    Log.i(TAG, "render for " + job.id + " is gone, re-preparing");
                    job.needsPolling = true;
                }
            }
            if (job.cancelRequested) {
                finalizeCancel(job);
                return;
            }
            job.state = DownloadJob.STATE_COMPLETED;
            job.progress = 1;
            emitTerminal(job);
        } catch (CancelledException e) {
            finalizeCancel(job);
        } catch (Exception e) {
            Log.w(TAG, "job " + job.id + " failed: " + e);
            job.error = e.getMessage() == null ? e.toString() : e.getMessage();
            job.reason = failureReason(e);
            job.retryable = !(e instanceof NonRetryableException);
            if (parksForNetwork(job.reason)) {
                park(job);
                return;
            }
            job.state = DownloadJob.STATE_FAILED;
            emitTerminal(job);
        }
    }

    // The slot is freed under the queue lock so a later cancel can finish the job. Queued jobs park too, since they share the network
    private void park(DownloadJob job) {
        boolean cancelled;
        List<DownloadJob> parked = new ArrayList<>();
        synchronized (queueLock) {
            cancelled = job.cancelRequested;
            if (!cancelled) {
                job.state = DownloadJob.STATE_DEFERRED;
                activeJob = null;
                parked.add(job);
                for (DownloadJob queued : parksAlongside(pending)) {
                    queued.state = DownloadJob.STATE_DEFERRED;
                    queued.error = job.error;
                    queued.reason = job.reason;
                    queued.retryable = true;
                    parked.add(queued);
                }
                pending.removeAll(parked);
            }
        }
        if (cancelled) {
            finalizeCancel(job);
            return;
        }
        Log.i(TAG, "parking " + parked.size() + " jobs for the network after " + job.id + ": " + job.error);
        for (DownloadJob p : parked) recordOutcome(runOutcome, p);
        persist();
        for (DownloadJob p : parked) {
            for (Listener l : listeners) l.onParked(p);
        }
    }

    static List<DownloadJob> parksAlongside(Iterable<DownloadJob> queued) {
        List<DownloadJob> alongside = new ArrayList<>();
        for (DownloadJob job : queued) {
            if (!job.isTerminal() && !DownloadJob.STATE_DEFERRED.equals(job.state)) alongside.add(job);
        }
        return alongside;
    }

    // Cancelled jobs, jobs waiting for Wi-Fi and artwork do not count as unfinished
    static void recordOutcome(Map<String, String> run, DownloadJob job) {
        boolean waitsForWifi = DownloadJob.STATE_DEFERRED.equals(job.state) && DownloadJob.REASON_METERED.equals(job.reason);
        if (job.artwork || DownloadJob.STATE_CANCELLED.equals(job.state) || waitsForWifi) {
            run.remove(job.id);
        } else {
            run.put(job.id, job.state);
        }
    }

    static String failureReason(Exception e) {
        if (e instanceof MeteredException) return DownloadJob.REASON_METERED;
        if (e instanceof StorageFullException) return DownloadJob.REASON_STORAGE_FULL;
        if (e instanceof NonRetryableException) return ((NonRetryableException) e).reason;
        if (e instanceof ServerException) return ((ServerException) e).reason;
        if (e instanceof AuthFailedException) return DownloadJob.REASON_AUTH;
        if (e instanceof JSONException) return DownloadJob.REASON_SERVER;
        if (e instanceof IOException || e instanceof NetworkLostException) return DownloadJob.REASON_NETWORK;
        return DownloadJob.REASON_INTERRUPTED;
    }

    // Counts a proxy whose server is down as the server out of reach, so the poll gives up on both after the same time
    static IOException unexpectedAnswer(int code, String refusal, String message) {
        return MediaHttp.gatewayDown(code, refusal) ? new IOException(message) : new ServerException(message, DownloadJob.REASON_SERVER);
    }

    // Only a failure the server never answered, or a metered network the setting rules out, waits for the network. Every other one goes back to the app
    static boolean parksForNetwork(String reason) {
        return DownloadJob.REASON_NETWORK.equals(reason) || DownloadJob.REASON_METERED.equals(reason);
    }

    private void finalizeCancel(DownloadJob job) {
        synchronized (job) {
            if (job.isTerminal()) return;
            if (job.deferRequested) {
                job.deferRequested = false;
                job.cancelRequested = false;
                job.state = DownloadJob.STATE_DEFERRED;
                persist();
                return;
            }
            job.state = DownloadJob.STATE_CANCELLED;
        }
        job.retryable = job.keepPartialOnCancel;
        if (!job.keepPartialOnCancel) {
            new File(job.partPath()).delete();
        }

        if (job.cancelUrl != null && !job.cancelUrl.isEmpty()) {
            postQuiet(job.cancelUrl, job.cancelBody, job.headers);
        }
        emitTerminal(job);
    }

    private void pollUntilReady(DownloadJob job) throws Exception {
        long started = System.currentTimeMillis();
        long unreachableSince = 0;
        int authFailures = 0;
        while (true) {
            checkCancelled(job);
            requireAllowedNetwork();
            if (System.currentTimeMillis() - started > RENDER_WAIT_MAX_MS) {
                throw new ServerException(localized("renderTimeout", "The server render timed out"), DownloadJob.REASON_RENDER_FAILED);
            }
            JSONObject status;
            try {
                status = requestJson(job.statusUrl, job.headers, null);
                if ("none".equals(status.optString("status", "none")) && job.prepareUrl != null && !job.prepareUrl.isEmpty()) {
                    status = requestJson(job.prepareUrl, job.headers, job.prepareBody == null ? "{}" : job.prepareBody);
                }
                authFailures = 0;
                unreachableSince = 0;
            } catch (AuthFailedException e) {
                unreachableSince = 0;
                if (authRetryExhausted(++authFailures)) throw e;
                sleepCancellable(job, POLL_INTERVAL_MS);
                continue;
            } catch (ServerException e) {
                unreachableSince = 0;
                sleepCancellable(job, POLL_INTERVAL_MS);
                continue;
            } catch (IOException e) {
                long now = System.currentTimeMillis();
                if (unreachableSince == 0) unreachableSince = now;
                if (pollGivesUpOnServer(now - unreachableSince)) throw e;
                waitForNetwork(job);
                sleepCancellable(job, POLL_INTERVAL_MS);
                continue;
            }
            String state = status.optString("status", "none");
            if (status.has("container")) job.container = status.optString("container", job.container);
            if ("ready".equals(state) || transfersOriginal(state, job.prepareUrl)) return;
            switch (state) {
                case "none":
                    sleepCancellable(job, POLL_INTERVAL_MS);
                    break;
                case "failed":
                    String reason = status.optString("reason", "");
                    throw new NonRetryableException(
                        reason.isEmpty() ? localized("renderFailed", "The server could not prepare the download") : reason,
                        DownloadJob.REASON_RENDER_FAILED);
                default:
                    job.progress = Math.min(status.optDouble("progress", 0), 99) / 100.0;
                    emitProgress(job);
                    sleepCancellable(job, POLL_INTERVAL_MS);
            }
        }
    }

    // Servers at home are out of reach on mobile data, so the job parks instead of waiting for the render limit
    static boolean pollGivesUpOnServer(long unreachableMillis) {
        return unreachableMillis >= UNREACHABLE_MAX_MS;
    }

    private void transferWithRetry(DownloadJob job) throws Exception {
        int attempt = 0;
        long bytesAtLastFailure = job.bytesDownloaded;
        while (true) {
            checkCancelled(job);
            try {
                transfer(job);
                return;
            } catch (IOException e) {
                if (job.cancelRequested) throw new CancelledException();
                requireAllowedNetwork();
                if (job.bytesDownloaded > bytesAtLastFailure) {
                    attempt = 0;
                    bytesAtLastFailure = job.bytesDownloaded;
                }
                if (attempt >= RETRY_BACKOFF_MS.length) throw e;
                long backoff = RETRY_BACKOFF_MS[attempt++];
                Log.i(TAG, "transfer " + job.id + " retry in " + backoff + "ms after: " + e);
                sleepCancellable(job, backoff);
                waitForNetwork(job);
            }
        }
    }

    private void transfer(DownloadJob job) throws Exception {
        File dir = new File(job.destDir);
        dir.mkdirs();
        File part = new File(job.partPath());

        for (int pass = 0; ; pass++) {
            long resumeFrom = resumeOffset(part.isFile() ? part.length() : 0, job.validator);
            HttpURLConnection conn =
                MediaHttp.open(job.downloadUrl, "GET", job.headers, CONNECT_TIMEOUT_MS, READ_TIMEOUT_MS);
            if (resumeFrom > 0) {
                conn.setRequestProperty("Range", "bytes=" + resumeFrom + "-");
                // If the render changed since the part was written, the server answers 200 with the new file
                conn.setRequestProperty("If-Range", job.validator);
            }
            activeConnection.set(conn);
            try {
                requireAllowedNetwork();
                int code = conn.getResponseCode();
                boolean append;
                long total;
                if (code == 206 && resumeFrom > 0) {
                    append = true;
                    total = parseTotalFromContentRange(conn.getHeaderField("Content-Range"));
                    if (job.totalBytes > 0 && total > 0 && total != job.totalBytes && pass == 0) {
                        part.delete();
                        continue;
                    }
                } else if (code == 200) {
                    append = false;
                    resumeFrom = 0;
                    total = conn.getContentLengthLong();
                    job.validator = validatorOf(conn.getHeaderField("ETag"), conn.getHeaderField("Last-Modified"));
                    persist();
                } else if (code == 416 && resumeFrom > 0 && pass == 0) {
                    part.delete();
                    continue;
                } else if (code == 409) {
                    throw new RenderMissingException();
                } else if (authFailure(code)) {
                    throw new AuthFailedException(
                        localized("serverRejected", "The server rejected the download with HTTP {code}")
                            .replace("{code}", String.valueOf(code)));
                } else if (code == 403 || code == 404 || code == 422) {
                    String message = localized("serverRejected", "The server rejected the download with HTTP {code}")
                        .replace("{code}", String.valueOf(code));
                    if (MediaHttp.rejectedForGood(code, MediaHttp.jsonBody(conn.getContentType(), MediaHttp.readError(conn)))) {
                        throw new NonRetryableException(message, DownloadJob.REASON_SERVER);
                    }
                    throw new ServerException(message, DownloadJob.REASON_SERVER);
                } else {
                    throw new ServerException(localized("unexpectedStatus", "Unexpected HTTP {code}")
                        .replace("{code}", String.valueOf(code)), DownloadJob.REASON_SERVER);
                }
                if (total > 0) job.totalBytes = total;
                String containerHeader = conn.getHeaderField("X-Matinee-Container");
                if (containerHeader != null && !containerHeader.isEmpty()) job.container = containerHeader;

                long reclaimed = append ? 0 : part.length();
                long usable = dir.getUsableSpace();
                // Zero is also what a failed lookup returns, so only a real write error proves an empty volume
                if (usable > 0 && outOfSpace(usable + reclaimed, job.totalBytes - resumeFrom)) {
                    throw storageFull();
                }

                long written = resumeFrom;
                long lastEmit = 0;
                double lastEmittedProgress = -1;
                try (InputStream in = new BufferedInputStream(conn.getInputStream(), BUFFER_SIZE);
                     FileOutputStream out = openPart(part, append, dir, job.totalBytes - resumeFrom)) {
                    byte[] buffer = new byte[BUFFER_SIZE];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        checkCancelled(job);
                        try {
                            out.write(buffer, 0, read);
                        } catch (IOException e) {
                            throw writeFailure(e, dir, job.totalBytes - written);
                        }
                        written += read;
                        job.bytesDownloaded = written;
                        long now = System.currentTimeMillis();
                        double progress = job.totalBytes > 0 ? (double) written / job.totalBytes : 0;
                        if (now - lastEmit >= 500 || progress - lastEmittedProgress >= 0.01) {
                            lastEmit = now;
                            lastEmittedProgress = progress;
                            job.progress = progress;
                            emitProgress(job);
                        }
                    }
                    if (job.totalBytes > 0 && written < job.totalBytes) {
                        throw new IOException(localized("closedEarly", "The connection closed after {written} of {total} bytes")
                            .replace("{written}", String.valueOf(written))
                            .replace("{total}", String.valueOf(job.totalBytes)));
                    }
                    // Without this a power loss right after the rename can leave a finished download with a hole of zeros at its end
                    try {
                        out.getFD().sync();
                    } catch (IOException e) {
                        throw writeFailure(e, dir, 0);
                    }
                }

                File target = new File(job.targetPath());
                target.delete();
                if (!part.renameTo(target)) {
                    throw new NonRetryableException(
                        localized("moveFailed", "Could not move the finished download into place"), null);
                }
                job.finalPath = target.getAbsolutePath();
                job.sizeBytes = target.length();
                job.progress = 1;
                return;
            } finally {
                activeConnection.compareAndSet(conn, null);
                conn.disconnect();
            }
        }
    }

    // Unknown sizes never count as too large
    static boolean outOfSpace(long usableBytes, long remainingBytes) {
        return remainingBytes > 0 && usableBytes < remainingBytes;
    }

    // ENOSPC reaches Java only as the message text of the IOException or of its cause
    static boolean noSpaceLeft(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            String message = t.getMessage();
            if (message != null && (message.contains("ENOSPC") || message.contains("No space left on device"))) return true;
        }
        return false;
    }

    // Only a full volume waits for freed space. Any other write error belongs to the disk, so it must not park the job for a network that is fine
    static String writeFailureReason(IOException e, long usableBytes, long remainingBytes) {
        return noSpaceLeft(e) || outOfSpace(usableBytes, remainingBytes) ? DownloadJob.REASON_STORAGE_FULL : null;
    }

    private Exception writeFailure(IOException e, File dir, long remainingBytes) {
        if (DownloadJob.REASON_STORAGE_FULL.equals(writeFailureReason(e, dir.getUsableSpace(), remainingBytes))) {
            return storageFull();
        }
        Log.w(TAG, "writing to " + dir + " failed: " + e);
        return new StorageErrorException(localized("storageError", "Could not write the download to storage"));
    }

    private FileOutputStream openPart(File part, boolean append, File dir, long remainingBytes) throws Exception {
        try {
            return new FileOutputStream(part, append);
        } catch (IOException e) {
            throw writeFailure(e, dir, remainingBytes);
        }
    }

    private StorageFullException storageFull() {
        return new StorageFullException(localized("storageFull", "There is not enough free storage for this download"));
    }

    // Strong ETag, else Last-Modified, else empty
    static String validatorOf(String etag, String lastModified) {
        if (etag != null && !etag.isEmpty() && !etag.startsWith("W/")) return etag;
        return lastModified == null ? "" : lastModified;
    }

    // The app re-enqueues a retry without a validator, and the part file only belongs to it while the download URL is unchanged
    static String carriedValidator(DownloadJob previous, DownloadJob next) {
        if (next.validator != null && !next.validator.isEmpty()) return next.validator;
        if (previous.downloadUrl == null || !previous.downloadUrl.equals(next.downloadUrl)) return "";
        return previous.validator == null ? "" : previous.validator;
    }

    // The part file is only extended when a validator proves the server still serves the same bytes
    static long resumeOffset(long partLength, String validator) {
        return validator == null || validator.isEmpty() ? 0 : partLength;
    }

    // Prepare and status are answered with a 401 once the token the job carries has expired
    static boolean authFailure(int code) {
        return code == 401;
    }

    // Headers are fixed at enqueue, so past this limit only a token from the app moves the job again
    static boolean authRetryExhausted(int consecutiveFailures) {
        return consecutiveFailures >= AUTH_ATTEMPT_LIMIT;
    }

    // Without a prepare URL the server does not render, and the original file transfers as is
    static boolean transfersOriginal(String state, String prepareUrl) {
        return "none".equals(state) && (prepareUrl == null || prepareUrl.isEmpty());
    }

    private static long parseTotalFromContentRange(String header) {
        if (header == null) return 0;
        int slash = header.lastIndexOf('/');
        if (slash < 0) return 0;
        try {
            return Long.parseLong(header.substring(slash + 1).trim());
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private JSONObject requestJson(String url, Map<String, String> headers, String body) throws Exception {
        HttpURLConnection conn = MediaHttp.open(url, body == null ? "GET" : "POST", headers, CONNECT_TIMEOUT_MS, READ_TIMEOUT_MS);
        activeConnection.set(conn);
        try {
            requireAllowedNetwork();
            if (body != null) {
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setDoOutput(true);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int code = conn.getResponseCode();
            String message = localized("statusEndpoint", "The status endpoint answered HTTP {code}")
                .replace("{code}", String.valueOf(code));
            String refusal = code >= 400 ? MediaHttp.jsonBody(conn.getContentType(), MediaHttp.readError(conn)) : "";
            if (MediaHttp.rejectedForGood(code, refusal)) {
                throw new NonRetryableException(message, DownloadJob.REASON_SERVER);
            }
            if (authFailure(code)) {
                throw new AuthFailedException(message);
            }
            if (code != 200 && code != 202) {
                throw unexpectedAnswer(code, refusal, message);
            }
            try (InputStream in = conn.getInputStream()) {
                return new JSONObject(new String(MediaHttp.readAll(in), StandardCharsets.UTF_8));
            }
        } finally {
            activeConnection.compareAndSet(conn, null);
            conn.disconnect();
        }
    }

    private void postQuiet(String url, String body, Map<String, String> headers) {
        network.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = MediaHttp.open(url, "POST", headers, CONNECT_TIMEOUT_MS, READ_TIMEOUT_MS);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setDoOutput(true);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write((body == null ? "{}" : body).getBytes(StandardCharsets.UTF_8));
                }
                int code = conn.getResponseCode();
                InputStream response = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
                if (response != null) {
                    try (InputStream in = response) {
                        MediaHttp.readAll(in);
                    }
                }
                Log.i(TAG, "server cancel POST " + url + " -> " + code);
            } catch (Exception e) {
                Log.w(TAG, "server cancel POST failed (best-effort): " + e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    // Failure text is shown as is by the notification and the app, so it comes from the service's string table
    private String localized(String key, String fallback) {
        return DownloadService.localized(
            context.getSharedPreferences(DownloadService.STRINGS_PREFS, Context.MODE_PRIVATE), key, fallback);
    }

    private static class CancelledException extends Exception {
    }

    static class NonRetryableException extends Exception {
        final String reason;

        NonRetryableException(String message, String reason) {
            super(message);
            this.reason = reason;
        }
    }

    // Carries no reason, so the app shows the text and offers a retry once the disk works again
    static class StorageErrorException extends NonRetryableException {
        StorageErrorException(String message) {
            super(message, null);
        }
    }

    // Retried like a dropped connection, but the server did answer, so the job does not wait for a network change
    static class ServerException extends IOException {
        final String reason;

        ServerException(String message, String reason) {
            super(message);
            this.reason = reason;
        }
    }

    // Not an IOException, so the transfer gives up at once and keeps its part file for a retry after space was freed
    static class StorageFullException extends Exception {
        StorageFullException(String message) {
            super(message);
        }
    }

    static class NetworkLostException extends Exception {
        NetworkLostException(String message) {
            super(message);
        }
    }

    // Not an IOException, so the retry loops pass it on and the job parks at once
    static class MeteredException extends Exception {
        MeteredException(String message) {
            super(message);
        }
    }

    private static class RenderMissingException extends Exception {
    }

    // Retryable on purpose, since the job comes back with credentials the app fetched
    static class AuthFailedException extends Exception {
        AuthFailedException(String message) {
            super(message);
        }
    }

    private void checkCancelled(DownloadJob job) throws CancelledException {
        if (job.cancelRequested) throw new CancelledException();
    }

    private void sleepCancellable(DownloadJob job, long ms) throws CancelledException {
        long deadline = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < deadline) {
            checkCancelled(job);
            try {
                Thread.sleep(Math.min(500, deadline - System.currentTimeMillis() + 1));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new CancelledException();
            }
        }
    }

    // With the setting on, a metered network counts as no network at all for downloads
    static boolean allowed(boolean hasInternet, boolean unmetered, boolean unmeteredOnly) {
        return hasInternet && (unmetered || !unmeteredOnly);
    }

    private boolean isNetworkAvailable() {
        return networkAllows(unmeteredOnly);
    }

    private boolean networkAllows(boolean onlyUnmetered) {
        ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        Network network = cm.getActiveNetwork();
        if (network == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(network);
        return caps != null && allowed(
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED),
            onlyUnmetered);
    }

    // Only the setting holds the job back here, so a phone without any network keeps waiting for one instead
    private boolean meteredBlocked() {
        return unmeteredOnly && !networkAllows(true) && networkAllows(false);
    }

    private void requireAllowedNetwork() throws MeteredException {
        if (meteredBlocked()) throw new MeteredException(localized("waitingWifi", "Waiting for Wi-Fi"));
    }

    // Closing the connection makes the running job park itself. New connections check the network again
    private void leaveMeteredNetwork() {
        if (activeJob != null && meteredBlocked()) disconnectActive();
    }

    private void waitForNetwork(DownloadJob job) throws Exception {
        long started = System.currentTimeMillis();
        while (!isNetworkAvailable()) {
            checkCancelled(job);
            requireAllowedNetwork();
            if (System.currentTimeMillis() - started > NETWORK_WAIT_MAX_MS) {
                throw new NetworkLostException(localized("networkUnavailable", "The network is unavailable"));
            }
            sleepCancellable(job, 5_000);
        }
    }

    private void acquireWakeLock() {
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            if (wakeLock == null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "matinee:downloads");
                wakeLock.setReferenceCounted(false);
            }
            wakeLock.acquire(6 * 60 * 60_000L);
        } catch (Exception e) {
            Log.w(TAG, "wakelock acquire failed: " + e);
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {
        }
    }

    private void emitProgress(DownloadJob job) {
        for (Listener l : listeners) l.onProgress(job);
    }

    // Completions are written through before anyone hears of them, or a crash right after would report the finished file as interrupted
    private void emitTerminal(DownloadJob job) {
        Log.i(TAG, "job " + job.id + " -> " + job.state + (job.error != null ? " (" + job.error + ")" : ""));
        recordOutcome(runOutcome, job);
        persist(DownloadJob.STATE_COMPLETED.equals(job.state));
        for (Listener l : listeners) l.onTerminal(job);
    }

    private void persist() {
        persist(false);
    }

    private void persist(boolean durable) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit().putString(PREFS_KEY_JOBS, getStateSnapshot().toString());
            if (durable) {
                editor.commit();
            } else {
                editor.apply();
            }
        } catch (Exception e) {
            Log.w(TAG, "persist failed: " + e);
        }
        updateNetworkWatch();
    }

    // Only a parked job that still holds its headers can restart without the app, and after a dataSync timeout nothing may start before the next foreground
    static boolean watchesNetwork(List<DownloadJob> jobs, boolean dataSyncBudgetSpent) {
        if (dataSyncBudgetSpent) return false;
        for (DownloadJob job : jobs) {
            if (DownloadJob.STATE_DEFERRED.equals(job.state) && !job.headers.isEmpty()) return true;
        }
        return false;
    }

    // With Wi-Fi only, a running queue also listens, so leaving Wi-Fi parks it before it spends mobile data
    private void updateNetworkWatch() {
        boolean wanted = watchesNetwork(jobs, dataSyncBudgetSpent) || (unmeteredOnly && hasWork() && !dataSyncBudgetSpent);
        ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return;
        synchronized (networkLock) {
            if (wanted && networkCallback == null) {
                NetworkReturn callback = new NetworkReturn(cm.getActiveNetwork());
                try {
                    cm.registerDefaultNetworkCallback(callback);
                    networkCallback = callback;
                } catch (RuntimeException e) {
                    Log.w(TAG, "network watch failed: " + e);
                }
            } else if (!wanted && networkCallback != null) {
                try {
                    cm.unregisterNetworkCallback(networkCallback);
                } catch (RuntimeException ignored) {
                }
                networkCallback = null;
            }
        }
    }

    // The network a job was parked on already failed it, so registering must not resume the job on that same network at once
    private final class NetworkReturn extends ConnectivityManager.NetworkCallback {
        private Network handled;

        NetworkReturn(Network current) {
            handled = current;
        }

        // Forgetting the handled network on a metered one lets that same network resume the queue once it counts as unmetered
        @Override
        public void onCapabilitiesChanged(Network net, NetworkCapabilities caps) {
            if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) return;
            if (!allowed(true, caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED), unmeteredOnly)) {
                handled = null;
                network.execute(DownloadCore.this::leaveMeteredNetwork);
                return;
            }
            if (net.equals(handled)) return;
            handled = net;
            network.execute(DownloadCore.this::resumeAfterNetwork);
        }

        @Override
        public void onLost(Network net) {
            if (net.equals(handled)) handled = null;
        }
    }

    // Android 12 and later refuse a service start from the background, so only a service still holding the foreground resumes with the screen locked
    private void resumeAfterNetwork() {
        if (dataSyncBudgetSpent || !resumeDeferred()) return;
        Log.i(TAG, "network is back, resuming parked downloads");
        if (foregroundHeld) {
            start();
        } else {
            DownloadService.launch(context, this);
        }
    }

    private void restorePersistedJobs() {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String raw = prefs.getString(PREFS_KEY_JOBS, null);
            if (raw == null) return;
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                DownloadJob job = DownloadJob.fromJson(arr.getJSONObject(i));
                if (!job.isTerminal() && !DownloadJob.STATE_DEFERRED.equals(job.state)) {
                    job.state = DownloadJob.STATE_FAILED;
                    job.error = "interrupted";
                    job.reason = DownloadJob.REASON_INTERRUPTED;
                    job.retryable = true;
                }
                jobs.add(job);
            }
        } catch (Exception e) {
            Log.w(TAG, "restore failed: " + e);
        }
    }
}
