// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the car prints for a browse category or a section of rows, in every language the string tables ship

package ch.matinee.mobile.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.res.Configuration;
import android.content.res.Resources;
import androidx.media3.common.MediaItem;
import java.io.File;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import javax.xml.parsers.DocumentBuilderFactory;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class BrowseLabelsTest {

    // Android Auto cuts a tab label after about ten characters
    private static final int TAB_CHARACTERS = 10;

    // Words the language has no shorter form for, pinned so that any other long label still fails
    private static final Map<String, String> LONGER_WORDS = new HashMap<>();

    static {
        LONGER_WORDS.put("values-fr/media_browse_audiobooks", "Livres audio");
        LONGER_WORDS.put("values-es/media_browse_audiobooks", "Audiolibros");
    }

    private final Context context = RuntimeEnvironment.getApplication();
    private final Resources resources = context.getResources();

    private static Map<String, Map<String, String>> tables() throws Exception {
        Map<String, Map<String, String>> tables = new TreeMap<>();
        File[] folders = new File("src/main/res").listFiles((dir, name) -> name.equals("values") || name.startsWith("values-"));
        for (File folder : folders == null ? new File[0] : folders) {
            File strings = new File(folder, "strings.xml");
            if (!strings.isFile()) continue;
            Map<String, String> table = new HashMap<>();
            NodeList nodes = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(strings).getElementsByTagName("string");
            for (int i = 0; i < nodes.getLength(); i++) {
                Element node = (Element) nodes.item(i);
                table.put(node.getAttribute("name"), node.getTextContent().replace("\\'", "'").replace("\\\"", "\""));
            }
            tables.put(folder.getName(), table);
        }
        assertTrue("the string tables were not found",
            tables.keySet().containsAll(Arrays.asList("values", "values-de", "values-b+de+CH", "values-fr", "values-it", "values-es")));
        return tables;
    }

    private BrowseTree tree() {
        SessionStore store = new SessionStore(new MemoryPreferences().prefs);
        ServerReachability reachability = ServerReachabilityTest.reachable();
        return new BrowseTree(context, store, new ApiClient(store, reachability), reachability, new OfflineCatalog(context),
            new PositionMemory(new MemoryPreferences().prefs));
    }

    private static String rows(JSONObject... entries) throws Exception {
        JSONArray items = new JSONArray();
        for (JSONObject entry : entries) items.put(entry);
        return new JSONObject().put("items", items).toString();
    }

    private static JSONObject row(String id, Object group) throws Exception {
        JSONObject row = new JSONObject().put("id", id).put("title", id).put("playable", true);
        return group == null ? row : row.put("group", group);
    }

    private static String sectionTitle(MediaItem item) {
        return item.mediaMetadata.extras == null ? null : item.mediaMetadata.extras.getString("android.media.browse.CONTENT_STYLE_GROUP_TITLE_HINT");
    }

    @Test
    public void everyRootCategoryLabelFitsATabInEveryShippedLanguage() throws Exception {
        for (Map.Entry<String, Map<String, String>> table : tables().entrySet()) {
            for (int id : BrowseTree.CATEGORY_TITLES.values()) {
                String name = resources.getResourceEntryName(id);
                String label = table.getValue().get(name);
                assertNotNull(name + " is missing from " + table.getKey(), label);
                if (label.equals(LONGER_WORDS.get(table.getKey() + "/" + name))) continue;
                assertTrue(table.getKey() + " " + name + " \"" + label + "\" is cut off in a car tab", label.codePointCount(0, label.length()) <= TAB_CHARACTERS);
            }
        }
    }

    @Test
    public void theGroupLabelsExistInEveryShippedLanguage() throws Exception {
        assertEquals(new HashSet<>(Arrays.asList("continue", "recent", "all")), BrowseTree.GROUP_TITLES.keySet());
        for (Map.Entry<String, Map<String, String>> table : tables().entrySet()) {
            for (int id : BrowseTree.GROUP_TITLES.values()) {
                String name = resources.getResourceEntryName(id);
                String label = table.getValue().get(name);
                assertNotNull(name + " is missing from " + table.getKey(), label);
                assertFalse(name + " is empty in " + table.getKey(), label.trim().isEmpty());
            }
        }
    }

    @Test
    public void aSwissGermanPhoneReadsEveryStringFromTheBerneseTable() throws Exception {
        Map<String, Map<String, String>> tables = tables();
        Configuration swiss = new Configuration(resources.getConfiguration());
        swiss.setLocale(Locale.forLanguageTag("de-CH"));
        Context bernese = context.createConfigurationContext(swiss);
        for (String name : tables.get("values-de").keySet()) {
            String expected = tables.get("values-b+de+CH").get(name);
            assertNotNull(name + " has no Bernese form", expected);
            assertEquals(name, expected, bernese.getString(R.string.class.getField(name).getInt(null)));
        }
    }

    @Test
    public void aBrowseItemsGroupBecomesItsSectionTitle() throws Exception {
        List<MediaItem> items = tree().parse(rows(row("audiobook/b1", "continue"), row("album/a1", "recent"), row("audiobook/b2", "all")));
        assertEquals(context.getString(R.string.media_browse_group_continue), sectionTitle(items.get(0)));
        assertEquals(context.getString(R.string.media_browse_group_recent), sectionTitle(items.get(1)));
        assertEquals(context.getString(R.string.media_browse_group_all), sectionTitle(items.get(2)));
    }

    @Test
    public void anUnknownOrMissingGroupGivesNoSectionTitle() throws Exception {
        List<MediaItem> items = tree().parse(rows(row("album/a1", "bestsellers"), row("album/a2", null), row("album/a3", JSONObject.NULL), row("album/a4", "")));
        for (MediaItem item : items) {
            assertNull(item.mediaId, sectionTitle(item));
        }
    }
}
