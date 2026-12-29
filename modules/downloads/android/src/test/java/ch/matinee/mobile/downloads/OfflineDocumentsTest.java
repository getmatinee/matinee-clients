// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Offline document replacement preserves complete JSON, leaves the old target intact on failure and never leaves the data root

package ch.matinee.mobile.downloads;

import static org.junit.Assert.*;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class OfflineDocumentsTest {
    @Rule public TemporaryFolder temporary = new TemporaryFolder();

    @Test public void readersOnlySeeCompleteDocuments() throws Exception {
        File root = temporary.getRoot();
        File target = new File(root, "matinee/catalog.json");
        OfflineDocuments.write(root, "matinee/catalog.json", "{\"items\":[]}");
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread reader = new Thread(() -> {
            try {
                for (int i = 0; i < 100; i++) {
                    new JSONObject(new String(Files.readAllBytes(target.toPath()), StandardCharsets.UTF_8)).getJSONArray("items");
                }
            } catch (Throwable error) { failure.set(error); }
        });
        reader.start();
        for (int i = 0; i < 100; i++) OfflineDocuments.write(root, "matinee/catalog.json", "{\"items\":[\"\u00e9pisode\"]}");
        reader.join();
        assertNull(failure.get());
        assertEquals(1, target.getParentFile().list().length);
        assertEquals("{\"items\":[\"\u00e9pisode\"]}", OfflineDocuments.read(root, "matinee/catalog.json"));
    }

    @Test public void rejectedReplacementLeavesItsTargetAndNoTemporaryFile() throws Exception {
        File root = temporary.getRoot();
        File directory = new File(root, "matinee/catalog.json");
        assertTrue(directory.mkdirs());
        File kept = new File(directory, "kept");
        assertTrue(kept.createNewFile());
        assertThrows(IOException.class, () -> OfflineDocuments.write(root, "matinee/catalog.json", "{}"));
        assertTrue(kept.exists());
        assertEquals(1, directory.getParentFile().list().length);
    }

    @Test public void noPathReachesOutsideTheDataRoot() throws Exception {
        File root = temporary.newFolder("data");
        for (String path : new String[] {"../outside.json", "matinee/../../outside.json", "/etc/hosts", "", "..", "."}) {
            assertThrows(path, IOException.class, () -> OfflineDocuments.write(root, path, "{}"));
            assertThrows(path, IOException.class, () -> OfflineDocuments.read(root, path));
            assertThrows(path, IOException.class, () -> OfflineDocuments.delete(root, path));
        }
        assertFalse(new File(temporary.getRoot(), "outside.json").exists());
    }

    @Test public void subtitlesAndCorruptCopiesAreDocumentsToo() throws Exception {
        File root = temporary.getRoot();
        OfflineDocuments.write(root, "matinee/media/m1-en.vtt", "WEBVTT");
        OfflineDocuments.write(root, "matinee/catalog.json.corrupt", "{");
        assertEquals("WEBVTT", OfflineDocuments.read(root, "matinee/media/m1-en.vtt"));
        assertEquals(Arrays.asList("catalog.json.corrupt", "media"), OfflineDocuments.list(root, "matinee"));
    }

    @Test public void aMissingDocumentReadsAsNullAndListsAsEmpty() throws Exception {
        File root = temporary.getRoot();
        assertNull(OfflineDocuments.read(root, "matinee/progress.json"));
        assertEquals(Collections.emptyList(), OfflineDocuments.list(root, "matinee/art"));
        OfflineDocuments.delete(root, "matinee/progress.json");
    }

    @Test public void deletingADirectoryTakesItsFilesAlong() throws Exception {
        File root = temporary.getRoot();
        OfflineDocuments.write(root, "matinee/media/a.mp4.part", "x");
        OfflineDocuments.write(root, "matinee/media/b.vtt", "y");
        OfflineDocuments.delete(root, "matinee/media");
        assertFalse(new File(root, "matinee/media").exists());
        assertTrue(new File(root, "matinee").isDirectory());
    }
}
