// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Offline documents under the data root, written through a synced sibling file so readers never see a partial document

package ch.matinee.mobile.downloads;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

final class OfflineDocuments {
    private OfflineDocuments() {}

    // Throws for an absolute path or one that climbs out of the root, so JS can never reach another app directory
    static File resolve(File root, String path) throws IOException {
        if (path == null || path.isEmpty() || path.startsWith("/") || path.contains("\0")) {
            throw new IOException("Invalid offline path");
        }
        File base = root.getCanonicalFile();
        File target = new File(base, path).getCanonicalFile();
        if (!target.getPath().startsWith(base.getPath() + File.separator)) {
            throw new IOException("Offline path outside the data root");
        }
        return target;
    }

    static void write(File root, String path, String data) throws IOException {
        if (data == null) throw new IOException("Invalid offline document");
        File target = resolve(root, path);
        File parent = target.getParentFile();
        if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("Could not create offline directory");
        File temporary = File.createTempFile(target.getName(), ".tmp", parent);
        try {
            try (FileOutputStream output = new FileOutputStream(temporary)) {
                output.write(data.getBytes(StandardCharsets.UTF_8));
                output.getFD().sync();
            }
            if (!temporary.renameTo(target)) throw new IOException("Could not replace offline document");
        } finally {
            temporary.delete();
        }
    }

    // Null only for a missing file, while a directory or an unreadable file throws
    static String read(File root, String path) throws IOException {
        File target = resolve(root, path);
        if (!target.exists()) return null;
        return new String(Files.readAllBytes(target.toPath()), StandardCharsets.UTF_8);
    }

    // Removes a directory with everything below it, and a missing path is already gone
    static void delete(File root, String path) throws IOException {
        File target = resolve(root, path);
        if (!target.exists()) return;
        deleteTree(target);
    }

    private static void deleteTree(File file) throws IOException {
        File[] children = file.isDirectory() ? file.listFiles() : null;
        if (children != null) {
            for (File child : children) deleteTree(child);
        }
        if (!file.delete() && file.exists()) throw new IOException("Could not delete " + file.getName());
    }

    // Entry names in name order, empty for a missing directory
    static List<String> list(File root, String path) throws IOException {
        File target = path == null || path.isEmpty() ? root : resolve(root, path);
        String[] names = target.list();
        if (names == null) return Collections.emptyList();
        List<String> sorted = new ArrayList<>(Arrays.asList(names));
        Collections.sort(sorted);
        return sorted;
    }
}
