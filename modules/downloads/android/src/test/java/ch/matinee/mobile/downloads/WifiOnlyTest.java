// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Wi-Fi only setting of the download queue, which has to hold after the app and the phone restart

package ch.matinee.mobile.downloads;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowNetworkCapabilities;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, manifest = Config.NONE)
public class WifiOnlyTest {

    private static final String OWNER = "[\"https://server.test\",\"user-1\"]";
    private static final int FILE_BYTES = 512 * 1024;

    @Rule
    public TemporaryFolder storage = new TemporaryFolder();

    private Context context;
    private ServerSocket server;
    private final AtomicInteger requests = new AtomicInteger();
    private final CountDownLatch clientGone = new CountDownLatch(1);
    private volatile boolean holdsSecondHalf = false;

    @Before
    public void signIn() throws IOException {
        context = RuntimeEnvironment.getApplication();
        context.getSharedPreferences("matinee_media_session", Context.MODE_PRIVATE).edit()
            .putString("base_url", "https://server.test")
            .putString("user_id", "user-1")
            .commit();
        server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        Thread accepting = new Thread(this::serve, "file-server");
        accepting.setDaemon(true);
        accepting.start();
    }

    @After
    public void stopServer() throws IOException {
        server.close();
    }

    private void serve() {
        while (true) {
            Socket socket;
            try {
                socket = server.accept();
            } catch (IOException closed) {
                return;
            }
            requests.incrementAndGet();
            new Thread(() -> answer(socket), "file-answer").start();
        }
    }

    private void answer(Socket socket) {
        try (Socket open = socket) {
            BufferedReader request = new BufferedReader(new InputStreamReader(open.getInputStream(), StandardCharsets.US_ASCII));
            String line;
            do {
                line = request.readLine();
            } while (line != null && !line.isEmpty());
            OutputStream out = open.getOutputStream();
            out.write(("HTTP/1.1 200 OK\r\nContent-Length: " + FILE_BYTES + "\r\nConnection: close\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
            out.write(new byte[FILE_BYTES / 2]);
            out.flush();
            if (holdsSecondHalf) awaitClientGone(open, request);
            out.write(new byte[FILE_BYTES / 2]);
            out.flush();
        } catch (IOException dropped) {
        }
    }

    // The client sends nothing after its request, so any end of the read means it closed the connection
    private void awaitClientGone(Socket open, BufferedReader request) {
        try {
            open.setSoTimeout(3_000);
            request.read();
            clientGone.countDown();
        } catch (SocketTimeoutException stillOpen) {
        } catch (IOException reset) {
            clientGone.countDown();
        }
    }

    private void awaitClientGone() {
        try {
            clientGone.await(3, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static NetworkCapabilities capabilities(boolean unmetered) {
        NetworkCapabilities caps = ShadowNetworkCapabilities.newInstance();
        shadowOf(caps).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        if (unmetered) shadowOf(caps).addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
        return caps;
    }

    private void onNetwork(boolean unmetered) {
        ConnectivityManager cm = context.getSystemService(ConnectivityManager.class);
        shadowOf(cm).setNetworkCapabilities(cm.getActiveNetwork(), capabilities(unmetered));
    }

    // Robolectric never calls the registered callback by itself, so this stands in for the system reporting the default network
    private void reportNetwork(boolean unmetered) {
        ConnectivityManager cm = context.getSystemService(ConnectivityManager.class);
        NetworkCapabilities caps = capabilities(unmetered);
        shadowOf(caps).addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        List<ConnectivityManager.NetworkCallback> callbacks = new ArrayList<>(shadowOf(cm).getNetworkCallbacks());
        assertFalse("nothing watches the network", callbacks.isEmpty());
        for (ConnectivityManager.NetworkCallback callback : callbacks) {
            callback.onCapabilitiesChanged(cm.getActiveNetwork(), caps);
        }
    }

    private DownloadJob job(String id) {
        DownloadJob job = new DownloadJob();
        job.id = id;
        job.mediaId = "m1";
        job.owner = OWNER;
        job.downloadUrl = "http://127.0.0.1:" + server.getLocalPort() + "/files/" + id;
        job.destDir = storage.getRoot().getAbsolutePath();
        job.headers.put("Authorization", "Bearer mtk_token");
        return job;
    }

    private static void untilIdle(DownloadCore core, Consumer<DownloadJob> onProgress, Runnable action) throws InterruptedException {
        CountDownLatch idle = new CountDownLatch(1);
        DownloadCore.Listener listener = new DownloadCore.Listener() {
            @Override
            public void onProgress(DownloadJob job) {
                onProgress.accept(job);
            }

            @Override
            public void onTerminal(DownloadJob job) {}

            @Override
            public void onQueueIdle() {
                idle.countDown();
            }
        };
        core.addListener(listener);
        action.run();
        assertTrue("the worker never went idle", idle.await(10, TimeUnit.SECONDS));
        core.removeListener(listener);
    }

    private DownloadCore parkedOnMobileData() throws InterruptedException {
        onNetwork(false);
        DownloadCore core = new DownloadCore(context);
        untilIdle(core, job -> {}, () -> {
            core.enqueue(Arrays.asList(job("a"), job("b")));
            core.start();
        });
        return core;
    }

    @Test
    public void wifiOnlyIsOnWhenNothingWasStored() {
        assertTrue(new DownloadCore(context).isUnmeteredOnly());
    }

    @Test
    public void theStoredSettingSurvivesANewQueue() {
        new DownloadCore(context).setUnmeteredOnly(false);
        assertFalse(new DownloadCore(context).isUnmeteredOnly());
        new DownloadCore(context).setUnmeteredOnly(true);
        assertTrue(new DownloadCore(context).isUnmeteredOnly());
    }

    @Test
    public void aQueueOnMobileDataParksWaitingForWifi() throws Exception {
        DownloadCore core = parkedOnMobileData();
        assertParkedForWifi(core.getStateSnapshot(), 2);
        assertEquals(0, requests.get());
    }

    @Test
    public void theMeteredReasonSurvivesARestart() throws Exception {
        parkedOnMobileData();
        JSONObject restored = new DownloadCore(context).getStateSnapshot().getJSONObject(0);
        assertEquals(DownloadJob.STATE_DEFERRED, restored.getString("state"));
        assertEquals("metered", restored.getString("reason"));
    }

    @Test
    public void aJobWaitingForWifiStaysParkedOnMobileData() throws Exception {
        DownloadCore core = parkedOnMobileData();
        assertFalse(core.resumeDeferred());
        assertEquals("metered", core.getStateSnapshot().getJSONObject(0).getString("reason"));
    }

    @Test
    public void wifiResumesAJobWaitingForIt() throws Exception {
        DownloadCore core = parkedOnMobileData();
        onNetwork(true);
        assertTrue(core.resumeDeferred());
        assertResumed(core);
    }

    @Test
    public void turningWifiOnlyOffResumesAJobWaitingForWifi() throws Exception {
        DownloadCore core = parkedOnMobileData();
        assertTrue(core.setUnmeteredOnly(false));
        assertResumed(core);
    }

    // Registering reports the metered network the jobs parked on, and that same network later counting as unmetered must still finish them
    @Test
    public void theNetworkTheQueueParkedOnResumesItOnceItCountsAsUnmetered() throws Exception {
        DownloadCore core = parkedOnMobileData();
        reportNetwork(false);
        untilIdle(core, job -> {}, () -> {
            onNetwork(true);
            reportNetwork(true);
        });
        assertFinished(core.getStateSnapshot(), 2);
    }

    // Headers are never saved, so a parked queue waits for the app to send them again
    @Test
    public void aQueueRestoredWhileWaitingForWifiResumesOnWifiOnceTheAppSendsItsHeaders() throws Exception {
        parkedOnMobileData();
        ConnectivityManager cm = context.getSystemService(ConnectivityManager.class);
        for (ConnectivityManager.NetworkCallback callback : new ArrayList<>(shadowOf(cm).getNetworkCallbacks())) {
            cm.unregisterNetworkCallback(callback);
        }
        DownloadCore restored = new DownloadCore(context);
        assertTrue("a restored job without headers cannot restart by itself", shadowOf(cm).getNetworkCallbacks().isEmpty());
        List<String> resumed = Collections.synchronizedList(new ArrayList<>());
        restored.addListener(new DownloadCore.Listener() {
            @Override
            public void onProgress(DownloadJob job) {}

            @Override
            public void onTerminal(DownloadJob job) {}

            @Override
            public void onResumed(DownloadJob job) {
                resumed.add(job.id);
            }
        });
        restored.refreshHeaders(OWNER, Collections.singletonMap("Authorization", "Bearer mtk_token"));
        assertFalse("mobile data keeps the queue parked", restored.resumeDeferred());
        reportNetwork(false);
        untilIdle(restored, job -> {}, () -> {
            onNetwork(true);
            reportNetwork(true);
        });
        assertFinished(restored.getStateSnapshot(), 2);
        assertEquals(Arrays.asList("a", "b"), resumed);
    }

    // The hook waits between two reads, since the JVM's HttpURLConnection only closes a stream that no read holds, unlike the one on Android
    @Test
    public void leavingWifiParksTheRunningTransferAndTheQueue() throws Exception {
        onNetwork(true);
        holdsSecondHalf = true;
        DownloadCore core = new DownloadCore(context);
        AtomicBoolean left = new AtomicBoolean();
        untilIdle(core, job -> {
            if (job.bytesDownloaded > 0 && left.compareAndSet(false, true)) {
                onNetwork(false);
                reportNetwork(false);
                awaitClientGone();
            }
        }, () -> {
            core.enqueue(Arrays.asList(job("a"), job("b")));
            core.start();
        });
        assertParkedForWifi(core.getStateSnapshot(), 2);
        assertEquals(1, requests.get());
    }

    // The worker checks the network before it opens a connection, and a switch in that gap must not let the file through on mobile data
    @Test
    public void turningWifiOnlyOnAsATransferStartsParksIt() throws Exception {
        onNetwork(false);
        DownloadCore core = new DownloadCore(context);
        core.setUnmeteredOnly(false);
        AtomicBoolean switched = new AtomicBoolean();
        untilIdle(core, job -> {
            if ("transferring".equals(job.phase) && switched.compareAndSet(false, true)) core.setUnmeteredOnly(true);
        }, () -> {
            core.enqueue(Collections.singletonList(job("a")));
            core.start();
        });
        assertParkedForWifi(core.getStateSnapshot(), 1);
        assertEquals(0, requests.get());
    }

    private static void assertParkedForWifi(JSONArray jobs, int count) throws JSONException {
        assertEquals(count, jobs.length());
        for (int i = 0; i < jobs.length(); i++) {
            JSONObject job = jobs.getJSONObject(i);
            assertEquals(DownloadJob.STATE_DEFERRED, job.getString("state"));
            assertEquals("metered", job.getString("reason"));
            assertTrue(job.getBoolean("retryable"));
        }
    }

    private static void assertFinished(JSONArray jobs, int count) throws JSONException {
        assertEquals(count, jobs.length());
        for (int i = 0; i < jobs.length(); i++) {
            assertEquals(DownloadJob.STATE_COMPLETED, jobs.getJSONObject(i).getString("state"));
        }
    }

    private static void assertResumed(DownloadCore core) throws JSONException {
        JSONArray jobs = core.getStateSnapshot();
        for (int i = 0; i < jobs.length(); i++) {
            assertEquals(DownloadJob.STATE_QUEUED, jobs.getJSONObject(i).getString("state"));
            assertFalse(jobs.getJSONObject(i).has("reason"));
        }
    }
}
