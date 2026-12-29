// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module for orientation, the sign-in secret, network changes and the Keychain. iOS has no pinning

import CryptoKit
import ExpoModulesCore
import Network
import Security

public class PhoneSystemModule: Module {
    private var pathMonitor: NWPathMonitor?

    private static func base64url(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    // NWPathMonitor cannot start again after a cancel, so each subscription gets its own
    private func watchNetwork() {
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] _ in
            self?.sendEvent("networkChange")
        }
        monitor.start(queue: .main)
        pathMonitor?.cancel()
        pathMonitor = monitor
    }

    public func definition() -> ModuleDefinition {
        Name("MatineePhoneSystem")

        Events("networkChange")

        OnStartObserving("networkChange") {
            self.watchNetwork()
        }

        OnStopObserving("networkChange") {
            self.pathMonitor?.cancel()
            self.pathMonitor = nil
        }

        AsyncFunction("lockLandscape") {
            OrientationLock.shared.apply(.landscape)
        }

        AsyncFunction("lockPortrait") {
            OrientationLock.shared.apply(.portrait)
        }

        AsyncFunction("unlockOrientation") {
            OrientationLock.shared.apply(.free)
        }

        AsyncFunction("requestPinning") { () -> Bool in
            false
        }

        AsyncFunction("releasePinning") {}

        AsyncFunction("isPinned") { () -> Bool in
            false
        }

        AsyncFunction("writeProfileToken") { (key: String, token: String) in
            guard ProfileKeychain.write(key, token: token) else {
                throw Exception(name: "ERR_KEYCHAIN", description: "Could not store the profile token")
            }
        }

        AsyncFunction("readProfileToken") { (key: String) -> String? in
            ProfileKeychain.read(key)
        }

        AsyncFunction("removeProfileToken") { (key: String) in
            ProfileKeychain.remove(key)
        }

        // The challenge is the base64url SHA-256 of the verifier, which the server checks when the sign-in returns
        AsyncFunction("signInSecret") { () -> [String: String] in
            var bytes = [UInt8](repeating: 0, count: 32)
            guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
                throw Exception(name: "ERR_RANDOM", description: "No random bytes available")
            }
            let verifier = Self.base64url(Data(bytes))
            let challenge = Self.base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
            return ["verifier": verifier, "challenge": challenge]
        }
    }
}
