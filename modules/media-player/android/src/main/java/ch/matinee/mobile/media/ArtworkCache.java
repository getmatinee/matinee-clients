// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Session bitmap loader for the notification, lock screen, AVRCP and car, downscaled so no oversized image crosses a binder

package ch.matinee.mobile.media;

import android.content.ContentResolver;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.LruCache;
import androidx.annotation.OptIn;
import androidx.media3.common.util.BitmapLoader;
import androidx.media3.common.util.UnstableApi;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.SettableFuture;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;

@OptIn(markerClass = UnstableApi.class)
final class ArtworkCache implements BitmapLoader {

    private static final int MAX_DIMENSION = 512;

    private final Context context;
    private final ExecutorService executor;
    private final SessionStore store;
    private final LruCache<String, Bitmap> cache = new LruCache<>(4);

    ArtworkCache(Context context, ExecutorService executor, SessionStore store) {
        this.context = context.getApplicationContext();
        this.executor = executor;
        this.store = store;
    }

    @Override
    public boolean supportsMimeType(String mimeType) {
        return true;
    }

    @Override
    public ListenableFuture<Bitmap> decodeBitmap(byte[] data) {
        Bitmap bitmap = decodeScaled(data);
        if (bitmap == null) {
            return Futures.immediateFailedFuture(new IOException("Undecodable artwork"));
        }
        return Futures.immediateFuture(bitmap);
    }

    @Override
    public ListenableFuture<Bitmap> loadBitmap(Uri uri) {
        SessionStore.Credentials owner = store.credentials();
        if (owner == null) return Futures.immediateFailedFuture(new IOException("Signed out"));
        String url = uri.toString();
        String key = owner.scope() + "\n" + url;
        Bitmap cached = cache.get(key);
        if (cached != null) {
            return Futures.immediateFuture(cached);
        }
        SettableFuture<Bitmap> future = SettableFuture.create();
        executor.execute(() -> {
            Bitmap bitmap;
            Exception failure = null;
            try {
                bitmap = decodeScaled(isLocal(uri) ? readLocal(uri) : MediaHttp.get(url, null));
            } catch (Exception ex) {
                bitmap = null;
                failure = ex;
            }
            SessionStore.Credentials current = store.credentials();
            if (current == null || !owner.scope().equals(current.scope()) || !owner.token.equals(current.token)) {
                future.cancel(false);
                return;
            }
            if (bitmap != null) {
                cache.put(key, bitmap);
                future.set(bitmap);
                return;
            }
            // Left out of the cache, so the next request for this cover tries it again
            Bitmap placeholder = BitmapFactory.decodeResource(context.getResources(), R.drawable.cover_placeholder);
            if (placeholder != null) {
                future.set(placeholder);
            } else {
                future.setException(failure != null ? failure : new IOException("Undecodable artwork at " + url));
            }
        });
        return future;
    }

    private static boolean isLocal(Uri uri) {
        return ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) || ContentResolver.SCHEME_ANDROID_RESOURCE.equals(uri.getScheme());
    }

    // Offline posters come through the app's own FileProvider and the placeholder from the app's resources, so both read with no network or token
    private byte[] readLocal(Uri uri) throws IOException {
        try (InputStream in = context.getContentResolver().openInputStream(uri)) {
            if (in == null) {
                throw new IOException("Unreadable artwork at " + uri);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        }
    }

    private static Bitmap decodeScaled(byte[] data) {
        if (data == null || data.length == 0) {
            return null;
        }
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = 1;
        int largest = Math.max(bounds.outWidth, bounds.outHeight);
        while (largest / options.inSampleSize > MAX_DIMENSION) {
            options.inSampleSize *= 2;
        }
        return BitmapFactory.decodeByteArray(data, 0, data.length, options);
    }
}
