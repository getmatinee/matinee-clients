// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module MatineeTVKeychain, the Keychain behind the signed-in account and the saved profiles of the Apple TV app

import ExpoModulesCore

public class TVKeychainModule: Module {
    public func definition() -> ModuleDefinition {
        Name("MatineeTVKeychain")

        AsyncFunction("write") { (key: String, token: String) in
            guard TVKeychain.write(key, token: token) else {
                throw Exception(name: "ERR_KEYCHAIN", description: "Could not store the token")
            }
        }

        AsyncFunction("read") { (key: String) -> String? in
            TVKeychain.read(key)
        }

        AsyncFunction("remove") { (key: String) in
            TVKeychain.remove(key)
        }
    }
}
