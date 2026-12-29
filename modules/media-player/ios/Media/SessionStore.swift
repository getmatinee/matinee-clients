// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sole reader and writer of the media layer's credentials, so there is one answer to "are we signed in"

import Foundation
import Security

// Where the device token is kept, so a test can hand the store memory instead of the keychain
protocol TokenKeychain {
    func read() -> String?
    func write(_ token: String) -> Bool
    func delete()
}

// One generic-password item readable after the first unlock, which background downloads and CarPlay need
final class SecureTokenKeychain: TokenKeychain {

    private let query: [String: Any]

    init(service: String = "ch.matinee.mobile.media", account: String = "device-token") {
        query = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    func read() -> String? {
        var lookup = query
        lookup[kSecReturnData as String] = true
        lookup[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(lookup as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func write(_ token: String) -> Bool {
        guard let data = token.data(using: .utf8) else { return false }
        let update: [String: Any] = [kSecValueData as String: data]
        let status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
        if status == errSecSuccess { return true }
        guard status == errSecItemNotFound else { return false }
        var add = query
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    func delete() {
        SecItemDelete(query as CFDictionary)
    }
}

public final class SessionStore {

    public static let shared = SessionStore()
    public static let changed = Notification.Name("matinee.session.changed")
    static let baseUrlKey = "matinee.media.baseUrl"
    static let userIdKey = "matinee.media.userId"
    private static let deviceIdKey = "matinee.media.deviceId"
    private static let qualityKey = "matinee.media.quality"
    private static let volumeLevelingKey = "matinee.media.volumeLeveling"
    private static let kidsKey = "matinee.media.kids"

    static func isDeviceToken(_ token: String) -> Bool {
        return token.hasPrefix("mtk_")
    }

    static func normalizedBaseUrl(_ raw: String) -> String {
        var value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        while value.hasSuffix("/") {
            value.removeLast()
        }
        return value
    }

    private let defaults: UserDefaults
    private let keychain: TokenKeychain
    private let lock = NSRecursiveLock()
    private var cachedToken: String?

    // Optional only because its fetch captures the store, which init cannot do before every other member is set
    private(set) var assetTokens: AssetTokenCache?

    init(defaults: UserDefaults = .standard, keychain: TokenKeychain = SecureTokenKeychain()) {
        self.defaults = defaults
        self.keychain = keychain
        assetTokens = AssetTokenCache(fetch: { [weak self] in
            guard let store = self else { throw MediaHttp.HttpError(status: 0, body: "No server session available") }
            return try await ApiClient(store: store).send(AssetTokenCache.path)
        })
    }

    // nil when only the device token is available
    func imageToken() -> String? {
        return assetTokens?.imageToken()
    }

    var isReady: Bool {
        return credentials != nil
    }

    public struct Credentials {
        public let baseUrl: String
        public let userId: String
        public let token: String
        public let deviceId: String

        var scope: String { baseUrl + "\n" + userId }

        public func owns(_ encoded: String) -> Bool {
            guard let data = encoded.data(using: .utf8),
                  let owner = try? JSONSerialization.jsonObject(with: data) as? [String]
            else { return false }
            return owner == [baseUrl, userId]
        }
    }

    public var credentials: Credentials? {
        lock.lock()
        defer { lock.unlock() }
        let userId = defaults.string(forKey: SessionStore.userIdKey) ?? ""
        guard !baseUrl.isEmpty, !userId.isEmpty, !token.isEmpty else { return nil }
        return Credentials(baseUrl: baseUrl, userId: userId, token: token, deviceId: deviceId)
    }

    var baseUrl: String {
        return defaults.string(forKey: SessionStore.baseUrlKey) ?? ""
    }

    struct LegacySession: Equatable {
        let baseUrl: String
        let userId: String
        let token: String
        let deviceId: String
    }

    // Only a revocable device token with its server and account counts, since a session JWT would stop working a day later
    static func legacySession(baseUrl: String, userId: String, token: String, deviceId: String) -> LegacySession? {
        let origin = normalizedBaseUrl(baseUrl)
        guard isDeviceToken(token), !origin.isEmpty, !userId.isEmpty else { return nil }
        return LegacySession(baseUrl: origin, userId: userId, token: token, deviceId: deviceId)
    }

    // Reads what the Capacitor app stored. Without a session only the installation id carries over
    func legacySession() -> LegacySession? {
        lock.lock()
        defer { lock.unlock() }
        if let session = SessionStore.legacySession(
            baseUrl: baseUrl, userId: defaults.string(forKey: SessionStore.userIdKey) ?? "", token: token, deviceId: deviceId) {
            return session
        }
        return deviceId.isEmpty ? nil : LegacySession(baseUrl: "", userId: "", token: "", deviceId: deviceId)
    }

    // Downloads belong to the account, not the device token, which a rejected native request drops while the app's session stays valid
    public func ownsAccount(_ owner: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let userId = defaults.string(forKey: SessionStore.userIdKey) ?? ""
        guard !baseUrl.isEmpty, !userId.isEmpty else { return false }
        return Credentials(baseUrl: baseUrl, userId: userId, token: "", deviceId: "").owns(owner)
    }

    var token: String {
        lock.lock()
        defer { lock.unlock() }
        if let cached = cachedToken { return cached }
        let stored = keychain.read() ?? ""
        cachedToken = stored
        return stored
    }

    private func storeToken(_ token: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        cachedToken = token
        return keychain.write(token)
    }

    var deviceId: String {
        return defaults.string(forKey: SessionStore.deviceIdKey) ?? ""
    }

    var quality: String {
        let stored = defaults.string(forKey: SessionStore.qualityKey) ?? ""
        return stored.isEmpty ? "original" : stored
    }

    var volumeLeveling: Bool {
        guard defaults.object(forKey: SessionStore.volumeLevelingKey) != nil else { return true }
        return defaults.bool(forKey: SessionStore.volumeLevelingKey)
    }

    // Unknown until a context carried the account's kids mode, so a session taken over without one hides every download
    var kids: KidsPolicy {
        lock.lock()
        defer { lock.unlock() }
        guard let stored = defaults.object(forKey: SessionStore.kidsKey) else { return .unknown }
        return KidsPolicy.parse(stored)
    }

    // False when the keychain refused the token, which then lives in memory until the app ends. Nil kids keeps the stored policy
    @discardableResult
    func putContext(
        baseUrl: String?, userId: String?, token: String?, deviceId: String?, quality: String?, volumeLeveling: Bool? = nil,
        kids: KidsPolicy? = nil
    ) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        var kept = true
        if (baseUrl.map { SessionStore.normalizedBaseUrl($0) != self.baseUrl } ?? false)
            || (userId.map { $0 != defaults.string(forKey: SessionStore.userIdKey) } ?? false) {
            clearToken()
        }
        if let userId = userId { defaults.set(userId, forKey: SessionStore.userIdKey) }
        if let baseUrl = baseUrl {
            defaults.set(SessionStore.normalizedBaseUrl(baseUrl), forKey: SessionStore.baseUrlKey)
        }
        if let token = token, SessionStore.isDeviceToken(token) {
            if token != self.token {
                assetTokens?.clear()
            }
            kept = storeToken(token)
        }
        if let deviceId = deviceId, !deviceId.isEmpty {
            defaults.set(deviceId, forKey: SessionStore.deviceIdKey)
        }
        putQuality(quality)
        if let volumeLeveling = volumeLeveling {
            putVolumeLeveling(volumeLeveling)
        }
        if let kids = kids {
            defaults.set(kids.json, forKey: SessionStore.kidsKey)
        }
        NotificationCenter.default.post(name: SessionStore.changed, object: self)
        return kept
    }

    func putQuality(_ quality: String?) {
        guard let quality = quality, !quality.isEmpty else { return }
        defaults.set(quality, forKey: SessionStore.qualityKey)
    }

    func putVolumeLeveling(_ enabled: Bool) {
        defaults.set(enabled, forKey: SessionStore.volumeLevelingKey)
    }

    // Without expected this is a sign-out that forgets the account, while a rejected token keeps it so its downloads carry on
    func clearToken(ifMatching expected: Credentials? = nil) {
        lock.lock()
        defer { lock.unlock() }
        if let expected = expected, expected.scope != credentials?.scope || expected.token != token { return }
        assetTokens?.clear()
        if expected == nil {
            defaults.removeObject(forKey: SessionStore.userIdKey)
            defaults.removeObject(forKey: SessionStore.kidsKey)
        }
        cachedToken = ""
        keychain.delete()
        NotificationCenter.default.post(name: SessionStore.changed, object: self)
    }
}
