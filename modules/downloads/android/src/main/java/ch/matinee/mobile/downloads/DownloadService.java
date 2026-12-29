// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Foreground service that keeps the download queue running in the background and owns its notification

package ch.matinee.mobile.downloads;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import ch.matinee.mobile.media.R;
import java.util.Collection;

/** dataSync foreground service that keeps downloads alive in the background and behind the lock screen */
public class DownloadService extends Service implements DownloadCore.Listener {
    private static final String TAG = "MatineeDownloads";
    public static final String ACTION_CANCEL_ALL = "ch.matinee.mobile.downloads.CANCEL_ALL";
    static final String DOWNLOADS_LINK = "matinee://downloads";
    public static final String STRINGS_PREFS = "matinee.downloads.strings";
    private static final String CHANNEL_ID = "downloads";
    static final int NOTIFICATION_ID = 4210;
    private static final int DONE_NOTIFICATION_ID = 4211;
    private static final long NOTIFY_THROTTLE_MS = 900;
    static final long HOLD_MAX_MS = 30 * 60_000L;
    private static final long HOLD_RETRY_MS = 5 * 60_000L;

    private DownloadCore core;
    private NotificationManager notificationManager;
    private SharedPreferences strings;
    private PendingIntent openAppPending;
    private PendingIntent cancelAllPending;
    private long lastNotifyAt = 0;
    private boolean stopped = false;
    private int lastStartId = 0;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable holdTick = this::onHoldTick;
    private long holdStartedAt = 0;

    @Override
    public void onCreate() {
        super.onCreate();
        core = DownloadCore.getInstance(this);
        notificationManager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        strings = getSharedPreferences(STRINGS_PREFS, MODE_PRIVATE);
        createChannel();

        openAppPending = PendingIntent.getActivity(
            this,
            0,
            openDownloadsIntent(this),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        Intent cancelIntent = new Intent(this, DownloadService.class);
        cancelIntent.setAction(ACTION_CANCEL_ALL);
        cancelAllPending = PendingIntent.getService(
            this,
            1,
            cancelIntent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
    }

    // The app routes this deep link to its Downloads screen, whether it was running or not
    static Intent openDownloadsIntent(Context context) {
        return new Intent(Intent.ACTION_VIEW, Uri.parse(DOWNLOADS_LINK))
            .setPackage(context.getPackageName())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    // The service starts before the worker. When Android refuses the start, the jobs park until the app is open again
    static boolean launch(Context context, DownloadCore core) {
        if (!core.foregroundHeld()) core.takeRunOutcome();
        try {
            ContextCompat.startForegroundService(context, new Intent(context, DownloadService.class));
        } catch (IllegalStateException e) {
            Log.w(TAG, "foreground start refused: " + e);
            if (!core.isRunning() && !core.foregroundHeld()) {
                core.deferAll("fgs-start-refused");
                return false;
            }
        }
        core.start();
        return true;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        lastStartId = startId;
        if (intent != null && ACTION_CANCEL_ALL.equals(intent.getAction())) {
            Log.i(TAG, "cancel-all from notification");
            new Thread(core::cancelAll, "matinee-cancel-all").start();
            stopForegroundService();
            return START_NOT_STICKY;
        }
        stopped = false;
        if (!startForegroundOrDefer(buildProgressNotification(null))) {
            return START_NOT_STICKY;
        }
        core.removeListener(this);
        core.addListener(this);
        settle();
        return START_NOT_STICKY;
    }

    // Android 12 refuses a foreground start from the background and Android 15 once the dataSync budget is spent
    private boolean startForegroundOrDefer(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            core.setForegroundHeld(true);
            return true;
        } catch (RuntimeException e) {
            Log.w(TAG, "foreground start refused: " + e);
            core.setForegroundHeld(false);
            notificationManager.notify(NOTIFICATION_ID, notification);
            core.deferAll("fgs-start-refused");
            stopped = true;
            core.removeListener(this);
            stopSelf();
            return false;
        }
    }

    @Override
    public void onDestroy() {
        main.removeCallbacks(holdTick);
        core.setForegroundHeld(false);
        core.removeListener(this);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onTimeout(int startId) {
        parkOnTimeout();
    }

    // Android 15 calls this once the dataSync budget is spent, and a service still running seconds later takes the app down
    @Override
    public void onTimeout(int startId, int fgsType) {
        parkOnTimeout();
    }

    private void parkOnTimeout() {
        Log.w(TAG, "dataSync FGS timeout, parking downloads for later resume");
        core.failAllRetryable("fgs-timeout");
        finishRun();
    }

    @Override
    public void onProgress(DownloadJob job) {
        long now = System.currentTimeMillis();
        if (now - lastNotifyAt < NOTIFY_THROTTLE_MS) return;
        lastNotifyAt = now;
        if (!stopped) {
            notificationManager.notify(NOTIFICATION_ID, buildProgressNotification(job));
        }
    }

    // Cancelling the last parked job leaves no worker run behind to report idle
    @Override
    public void onTerminal(DownloadJob job) {
        boolean completed = DownloadJob.STATE_COMPLETED.equals(job.state);
        main.post(() -> {
            if (completed) holdStartedAt = 0;
            settle();
        });
    }

    @Override
    public void onQueueIdle() {
        main.post(this::settle);
    }

    // Main thread only. Parked jobs keep the service for a while, since Android 12 refuses to start it from the background
    private void settle() {
        if (stopped || core.hasWork()) return;
        long now = SystemClock.elapsedRealtime();
        if (core.waitsForNetwork() && holdsForNetwork(holdStartedAt, now)) {
            if (holdStartedAt == 0) holdStartedAt = now;
            notificationManager.notify(NOTIFICATION_ID, buildWaitingNotification(core.waitsForWifi(), true));
            main.removeCallbacks(holdTick);
            main.postDelayed(holdTick, HOLD_RETRY_MS);
            return;
        }
        finishRun();
    }

    // Also catches a server that comes back on the same network, which the network callback never reports
    private void onHoldTick() {
        if (stopped || core.hasWork()) return;
        if (!core.retryParked()) settle();
    }

    // Zero means no hold has started yet
    static boolean holdsForNetwork(long holdStartedAt, long now) {
        return holdStartedAt == 0 || now - holdStartedAt < HOLD_MAX_MS;
    }

    // Jobs still waiting for Wi-Fi keep their notice once the service lets go, posted without a service behind it like a refused start, and never read as finished
    private void finishRun() {
        boolean forWifi = core.waitsForWifi();
        int[] outcome = idleOutcome(core.takeRunOutcome());
        if (outcome[1] > 0) {
            notificationManager.notify(DONE_NOTIFICATION_ID, buildIncompleteNotification(outcome[1]));
        } else if (outcome[0] > 0 && !forWifi) {
            notificationManager.notify(DONE_NOTIFICATION_ID, buildDoneNotification());
        }
        stopForegroundService();
        if (forWifi) notificationManager.notify(NOTIFICATION_ID, buildWaitingNotification(true, false));
    }

    // Completed and unfinished counts over the last state of each job in the run. A parked job is unfinished
    static int[] idleOutcome(Collection<String> states) {
        int completed = 0;
        int unfinished = 0;
        for (String state : states) {
            if (DownloadJob.STATE_COMPLETED.equals(state)) {
                completed++;
            } else if (DownloadJob.STATE_FAILED.equals(state) || DownloadJob.STATE_DEFERRED.equals(state)) {
                unfinished++;
            }
        }
        return new int[] {completed, unfinished};
    }

    static String incompleteBody(SharedPreferences strings, int unfinished) {
        if (unfinished == 1) {
            return localized(strings, "incompleteBodyOne", "1 download could not finish.");
        }
        return localized(strings, "incompleteBody", "{count} downloads could not finish.")
            .replace("{count}", String.valueOf(unfinished));
    }

    private String str(String key, String fallback) {
        return localized(strings, key, fallback);
    }

    // Translation synced through setStrings, or the English fallback on an install that never synced
    static String localized(SharedPreferences strings, String key, String fallback) {
        String value = strings.getString(key, null);
        return value == null || value.isEmpty() ? fallback : value;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                str("channelName", "Downloads"),
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription(str("channelDesc", "Offline download progress"));
            notificationManager.createNotificationChannel(channel);
        }
    }

    private Notification buildProgressNotification(DownloadJob job) {
        String title = job != null && !job.itemTitle.isEmpty() ? job.itemTitle : str("downloadingTitle", "Downloading");
        String text;
        int percent = job != null ? (int) Math.round(job.progress * 100) : 0;
        boolean indeterminate = job == null;
        if (job == null) {
            text = str("starting", "Starting...");
        } else {
            // The catalog values carry no trailing space, so the separator lives here
            String position = job.totalFiles > 1
                ? str("filePrefix", "file {n}/{m}:")
                    .replace("{n}", String.valueOf(job.fileIndex))
                    .replace("{m}", String.valueOf(job.totalFiles)) + " "
                : "";
            String phase = "preparing".equals(job.phase) ? str("preparingPrefix", "preparing") + " " : "";
            text = position + phase + percent + "%";
        }

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_matinee)
            .setColor(getColor(R.color.matinee_accent))
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, percent, indeterminate)
            .setContentIntent(openAppPending)
            .addAction(0, str("cancel", "Cancel"), cancelAllPending)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build();
    }

    private Notification buildDoneNotification() {
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_matinee)
            .setColor(getColor(R.color.matinee_accent))
            .setContentTitle(str("doneTitle", "Downloads finished"))
            .setContentText(str("doneBody", "Your offline media is ready."))
            .setAutoCancel(true)
            .setContentIntent(openAppPending)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build();
    }

    private Notification buildWaitingNotification(boolean forWifi, boolean held) {
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_matinee)
            .setColor(getColor(R.color.matinee_accent))
            .setContentTitle(forWifi ? str("waitingWifi", "Waiting for Wi-Fi") : str("waitingTitle", "Waiting for the connection"))
            .setContentText(forWifi ? null : str("waitingBody", "Downloads continue on their own once the server can be reached again."))
            .setOngoing(held)
            .setOnlyAlertOnce(true)
            .setContentIntent(openAppPending)
            .addAction(0, str("cancel", "Cancel"), cancelAllPending)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build();
    }

    private Notification buildIncompleteNotification(int unfinished) {
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_matinee)
            .setColor(getColor(R.color.matinee_accent))
            .setContentTitle(str("incompleteTitle", "Not all downloads finished"))
            .setContentText(incompleteBody(strings, unfinished))
            .setAutoCancel(true)
            .setContentIntent(openAppPending)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build();
    }

    private void stopForegroundService() {
        stopped = true;
        main.removeCallbacks(holdTick);
        holdStartedAt = 0;
        core.setForegroundHeld(false);
        core.removeListener(this);
        stopForeground(STOP_FOREGROUND_REMOVE);
        // The parked notification was posted without a foreground start, so stopForeground leaves it
        notificationManager.cancel(NOTIFICATION_ID);
        stopSelf(lastStartId);
    }
}
