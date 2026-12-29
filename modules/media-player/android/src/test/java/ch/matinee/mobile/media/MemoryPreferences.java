// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// In-memory preferences for credential and persistent queue tests

package ch.matinee.mobile.media;

import android.content.SharedPreferences;
import java.lang.reflect.Proxy;
import java.util.HashMap;
import java.util.Map;

final class MemoryPreferences {
    final Map<String, Object> values = new HashMap<>();
    final SharedPreferences prefs = (SharedPreferences) Proxy.newProxyInstance(
        SharedPreferences.class.getClassLoader(), new Class<?>[] {SharedPreferences.class}, (proxy, method, args) -> {
            String name = method.getName();
            if (name.equals("edit")) return editor();
            if (name.equals("getAll")) return new HashMap<>(values);
            if (name.equals("contains")) return values.containsKey(args[0]);
            if (name.startsWith("get")) return values.getOrDefault(args[0], args[1]);
            throw new UnsupportedOperationException(name);
        });

    private SharedPreferences.Editor editor() {
        Map<String, Object> pending = new HashMap<>();
        return (SharedPreferences.Editor) Proxy.newProxyInstance(
            SharedPreferences.Editor.class.getClassLoader(), new Class<?>[] {SharedPreferences.Editor.class}, (proxy, method, args) -> {
                String name = method.getName();
                if (name.startsWith("put")) pending.put((String) args[0], args[1]);
                else if (name.equals("remove")) pending.put((String) args[0], null);
                else if (name.equals("apply") || name.equals("commit")) {
                    pending.forEach((key, value) -> { if (value == null) values.remove(key); else values.put(key, value); });
                    return name.equals("commit") ? true : null;
                } else throw new UnsupportedOperationException(name);
                return proxy;
            });
    }
}
