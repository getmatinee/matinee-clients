// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Single exit for the media layer's server calls, where a rejected token is dropped so browsing turns into a reconnect row

import Foundation

final class ApiClient {

    static let shared = ApiClient(store: SessionStore.shared)

    private let store: SessionStore
    private let session: URLSession

    init(store: SessionStore, session: URLSession = .shared) {
        self.store = store
        self.session = session
    }

    var isReady: Bool {
        return store.isReady
    }

    var credentials: SessionStore.Credentials? { store.credentials }

    @discardableResult
    func send(_ path: String, method: String = "GET", jsonBody: String? = nil, session: SessionStore.Credentials? = nil) async throws -> Data {
        guard let selected = session ?? credentials, let current = credentials,
              selected.scope == current.scope, let url = URL(string: selected.baseUrl + path) else {
            throw MediaHttp.HttpError(status: 0, body: "No server session available")
        }
        do {
            return try await MediaHttp.send(
                url: url,
                method: method,
                headers: MediaHttp.headers(token: selected.token, deviceId: selected.deviceId, accept: "application/json"),
                jsonBody: jsonBody,
                session: self.session
            )
        } catch let error as MediaHttp.HttpError {
            if error.status == 401 {
                store.clearToken(ifMatching: selected)
            }
            throw error
        }
    }

    func json(_ path: String, method: String = "GET", jsonBody: String? = nil, session: SessionStore.Credentials? = nil) async throws -> [String: Any] {
        let data = try await send(path, method: method, jsonBody: jsonBody, session: session)
        guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw MediaHttp.HttpError(status: 0, body: "Malformed response for " + path)
        }
        return object
    }

    func jsonArray(_ path: String) async throws -> [Any] {
        let data = try await send(path)
        guard let array = try? JSONSerialization.jsonObject(with: data) as? [Any] else {
            throw MediaHttp.HttpError(status: 0, body: "Malformed response for " + path)
        }
        return array
    }
}
