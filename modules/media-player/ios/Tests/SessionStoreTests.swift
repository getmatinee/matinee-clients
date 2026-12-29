// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the media layer accepts as a credential and where it keeps it
import XCTest
@testable import MatineeMediaPlayer

final class MemoryKeychain: TokenKeychain {

    var stored: String?

    func read() -> String? {
        return stored
    }

    func write(_ token: String) -> Bool {
        stored = token
        return true
    }

    func delete() {
        stored = nil
    }
}

final class RefusingKeychain: TokenKeychain {

    func read() -> String? {
        return nil
    }

    func write(_ token: String) -> Bool {
        return false
    }

    func delete() {}
}

final class SessionStoreTests: XCTestCase {

    func testAKeychainRefusalIsReportedSoTheAppKeepsItsOwnCopy() {
        let defaults = UserDefaults(suiteName: "matinee.tests.session.refused")!
        defaults.removePersistentDomain(forName: "matinee.tests.session.refused")
        let refused = SessionStore(defaults: defaults, keychain: RefusingKeychain())
        XCTAssertFalse(refused.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_good", deviceId: "device-1", quality: nil))

        let kept = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        XCTAssertTrue(kept.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_good", deviceId: "device-1", quality: nil))
        XCTAssertTrue(kept.putContext(baseUrl: nil, userId: "test-user", token: nil, deviceId: nil, quality: "high"))
    }

    func testStoredOwnersRequireTheSameServerAndAccount() {
        let current = SessionStore.Credentials(baseUrl: "https://server.test", userId: "account-a", token: "mtk_test", deviceId: "phone")
        XCTAssertTrue(current.owns("[\"https://server.test\",\"account-a\"]"))
        XCTAssertFalse(current.owns("[\"https://server.test\",\"account-b\"]"))
        XCTAssertFalse(current.owns("[\"https://other.test\",\"account-a\"]"))
        XCTAssertFalse(current.owns(""))
        XCTAssertFalse(current.owns("broken"))
    }

    func testOnlyTheRevocableDeviceTokenIsAccepted() {
        XCTAssertTrue(SessionStore.isDeviceToken("mtk_abc123"))
        XCTAssertFalse(SessionStore.isDeviceToken("eyJhbGciOiJIUzI1NiJ9.body.sig"))
        XCTAssertFalse(SessionStore.isDeviceToken(""))
    }

    func testARefusedTokenLeavesTheStoredOneAlone() {
        let defaults = UserDefaults(suiteName: "matinee.tests.session")!
        defaults.removePersistentDomain(forName: "matinee.tests.session")
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())

        store.putContext(baseUrl: "https://media.example/", userId: "test-user", token: "mtk_good", deviceId: "device-1", quality: "high")
        store.putContext(baseUrl: nil, userId: "test-user", token: "eyJqwt", deviceId: nil, quality: nil)

        XCTAssertEqual(store.token, "mtk_good")
        XCTAssertEqual(store.deviceId, "device-1")
        XCTAssertEqual(store.quality, "high")
    }

    func testVolumeLevelingIsOnUntilTheAppSaysOtherwise() {
        let defaults = UserDefaults(suiteName: "matinee.tests.session.leveling")!
        defaults.removePersistentDomain(forName: "matinee.tests.session.leveling")
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())

        XCTAssertTrue(store.volumeLeveling)
        store.putContext(baseUrl: nil, userId: "test-user", token: nil, deviceId: nil, quality: nil, volumeLeveling: false)
        XCTAssertFalse(store.volumeLeveling)
        store.putContext(baseUrl: nil, userId: "test-user", token: nil, deviceId: nil, quality: nil)
        XCTAssertFalse(store.volumeLeveling)
    }

    func testTheOriginNeverKeepsItsTrailingSlash() {
        XCTAssertEqual(SessionStore.normalizedBaseUrl("https://media.example/"), "https://media.example")
        XCTAssertEqual(SessionStore.normalizedBaseUrl("  https://media.example//  "), "https://media.example")
        XCTAssertEqual(SessionStore.normalizedBaseUrl("https://media.example"), "https://media.example")
    }

    func testARejectedTokenIsDroppedButTheOriginSurvives() {
        let defaults = UserDefaults(suiteName: "matinee.tests.session.clear")!
        defaults.removePersistentDomain(forName: "matinee.tests.session.clear")
        let keychain = MemoryKeychain()
        let store = SessionStore(defaults: defaults, keychain: keychain)

        store.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_good", deviceId: "device-1", quality: nil)
        store.clearToken()

        XCTAssertEqual(store.token, "")
        XCTAssertNil(keychain.stored)
        XCTAssertEqual(store.baseUrl, "https://media.example")
        XCTAssertFalse(store.isReady)
    }

    // Native requests answered 401 drop only the device token, so the account's downloads keep running
    func testARejectedTokenKeepsTheAccountAndSigningOutDropsIt() {
        let name = "matinee.tests.session.account"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        defer { defaults.removePersistentDomain(forName: name) }
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        let owner = "[\"https://media.example\",\"test-user\"]"
        store.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_car", deviceId: nil, quality: nil)
        store.clearToken(ifMatching: store.credentials)
        XCTAssertFalse(store.isReady)
        XCTAssertTrue(store.ownsAccount(owner))
        store.clearToken()
        XCTAssertFalse(store.ownsAccount(owner))
    }

    func testTheTokenLivesInTheKeychainAndNeverInUserDefaults() {
        let defaults = UserDefaults(suiteName: "matinee.tests.session.keychain")!
        defaults.removePersistentDomain(forName: "matinee.tests.session.keychain")
        let keychain = MemoryKeychain()
        let store = SessionStore(defaults: defaults, keychain: keychain)

        store.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_good", deviceId: nil, quality: nil)

        XCTAssertEqual(keychain.stored, "mtk_good")
        XCTAssertFalse(defaults.dictionaryRepresentation().values.contains { ($0 as? String) == "mtk_good" })
        XCTAssertEqual(SessionStore(defaults: defaults, keychain: keychain).token, "mtk_good")
    }

    func testOnlyACompleteDeviceTokenSessionCarriesOverFromTheCapacitorApp() {
        XCTAssertNil(SessionStore.legacySession(baseUrl: "https://media.example", userId: "test-user", token: "", deviceId: "device"))
        XCTAssertNil(SessionStore.legacySession(baseUrl: "https://media.example", userId: "test-user", token: "eyJjwt", deviceId: "device"))
        XCTAssertNil(SessionStore.legacySession(baseUrl: "", userId: "test-user", token: "mtk_good", deviceId: "device"))
        XCTAssertNil(SessionStore.legacySession(baseUrl: "https://media.example", userId: "", token: "mtk_good", deviceId: "device"))
        XCTAssertEqual(
            SessionStore.legacySession(baseUrl: "https://media.example/", userId: "test-user", token: "mtk_good", deviceId: ""),
            SessionStore.LegacySession(baseUrl: "https://media.example", userId: "test-user", token: "mtk_good", deviceId: ""))
    }

    // The keys are the ones the Capacitor app wrote, so renaming one would sign every updated phone out
    func testTheLegacySessionIsReadFromTheCapacitorAppKeys() {
        let name = "matinee.tests.session.legacy"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        defer { defaults.removePersistentDomain(forName: name) }
        let keychain = MemoryKeychain()
        let store = SessionStore(defaults: defaults, keychain: keychain)
        XCTAssertNil(store.legacySession())

        defaults.set("https://media.example", forKey: "matinee.media.baseUrl")
        defaults.set("test-user", forKey: "matinee.media.userId")
        defaults.set("device-1", forKey: "matinee.media.deviceId")
        keychain.stored = "mtk_legacy"
        XCTAssertEqual(
            SessionStore(defaults: defaults, keychain: keychain).legacySession(),
            SessionStore.LegacySession(baseUrl: "https://media.example", userId: "test-user", token: "mtk_legacy", deviceId: "device-1"))

        keychain.stored = "eyJjwt"
        XCTAssertEqual(
            SessionStore(defaults: defaults, keychain: keychain).legacySession(),
            SessionStore.LegacySession(baseUrl: "", userId: "", token: "", deviceId: "device-1"))

        defaults.removeObject(forKey: "matinee.media.deviceId")
        XCTAssertNil(SessionStore(defaults: defaults, keychain: keychain).legacySession())
    }

    func testTheKeychainItemIsTheOneTheCapacitorAppWrote() {
        let keychain = SecureTokenKeychain()
        let mirror = Mirror(reflecting: keychain)
        let query = mirror.children.first { $0.label == "query" }?.value as? [String: Any]
        XCTAssertEqual(query?[kSecAttrService as String] as? String, "ch.matinee.mobile.media")
        XCTAssertEqual(query?[kSecAttrAccount as String] as? String, "device-token")
    }

    func testAContextThatNeverCarriedKidsModeHidesEveryDownload() {
        let name = "matinee.tests.session.kids.unknown"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        defer { defaults.removePersistentDomain(forName: name) }
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        store.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_good", deviceId: "device-1", quality: nil)
        XCTAssertEqual(store.kids, .unknown)
        XCTAssertFalse(store.kids.allows(mediaType: "music", libraryId: "any", certificationAge: nil))

        store.putContext(baseUrl: nil, userId: "test-user", token: nil, deviceId: nil, quality: nil, kids: KidsPolicy.parse(NSNull()))
        XCTAssertEqual(store.kids, .unrestricted, "null is an account without kids mode")
        let kids = KidsPolicy.parse(["active": true, "maxAge": 6, "libraryIds": ["kids-lib"]])
        store.putContext(baseUrl: nil, userId: "test-user", token: nil, deviceId: nil, quality: nil, kids: kids)
        store.putContext(baseUrl: nil, userId: "test-user", token: nil, deviceId: nil, quality: "high")
        XCTAssertEqual(store.kids, kids, "a context without the key keeps the stored policy")
        XCTAssertEqual(SessionStore(defaults: defaults, keychain: MemoryKeychain()).kids, kids, "the policy outlives the app process")
    }

    func testSignOutForgetsTheKidsPolicy() {
        let name = "matinee.tests.session.kids.signout"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        defer { defaults.removePersistentDomain(forName: name) }
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        let kids = KidsPolicy.parse(["active": true, "maxAge": 6, "libraryIds": ["kids-lib"]])
        store.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_good", deviceId: nil, quality: nil, kids: kids)
        store.clearToken(ifMatching: store.credentials)
        XCTAssertEqual(store.kids, kids, "a rejected token keeps the account and its kids mode")
        store.clearToken()
        XCTAssertEqual(store.kids, .unknown)

        store.putContext(baseUrl: "https://media.example", userId: "test-user", token: "mtk_good", deviceId: nil, quality: nil, kids: kids)
        store.putContext(baseUrl: "https://media.example", userId: "other-user", token: "mtk_other", deviceId: nil, quality: nil)
        XCTAssertEqual(store.kids, .unknown, "another account never inherits kids mode")
    }

    func testLateRejectionKeepsReplacementAndSnapshotsKeepTheirOwner() {
        let name = "matinee.tests.session.owners"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        defer { defaults.removePersistentDomain(forName: name) }
        let store = SessionStore(defaults: defaults, keychain: MemoryKeychain())
        store.putContext(baseUrl: "https://first.test", userId: "first", token: "mtk_first", deviceId: "device", quality: nil)
        let first = store.credentials!
        store.putContext(baseUrl: "https://second.test", userId: "second", token: "mtk_second", deviceId: "device", quality: nil)
        store.clearToken(ifMatching: first)
        XCTAssertEqual(first.baseUrl, "https://first.test")
        XCTAssertEqual(first.userId, "first")
        XCTAssertEqual(first.token, "mtk_first")
        XCTAssertEqual(store.credentials?.token, "mtk_second")
        store.putContext(baseUrl: "https://second.test", userId: "third", token: "invalid-jwt", deviceId: "device", quality: nil)
        XCTAssertNil(store.credentials)
    }
}
