// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// HTTP plumbing for the media layer and the download engine, with status-carrying failures so a revoked token can be told from a server that is down

import Foundation

public enum MediaHttp {

    static let timeoutSeconds: TimeInterval = 15

    // RFC 3986 unreserved set, so a slash in a browse id or a plus in a token keeps its meaning
    static let queryValueAllowed = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

    static func encodeQueryValue(_ value: String) -> String {
        return value.addingPercentEncoding(withAllowedCharacters: queryValueAllowed) ?? value
    }

    struct HttpError: Error {
        let status: Int
        let body: String
    }

    public enum RequestError: Error { case rejected(Int), unauthorized(Int) }

    // Mirrors permanentRejection in matinee-web/lib/offline/progressQueueCore.ts, so every client stops on the same 4xx answers
    public static func rejectedForGood(_ code: Int) -> Bool {
        return (400..<500).contains(code) && ![401, 408, 429].contains(code)
    }

    // Matinee refuses with a JSON object carrying an "error" string, which a proxy page sent while the server is down never is
    static func isServerRefusal(_ body: Data) -> Bool {
        guard let object = try? JSONSerialization.jsonObject(with: body) as? [String: Any] else { return false }
        return object["error"] is String
    }

    // Same rule as the Android client, so a proxy 404 in front of a stopped server is retried instead of dropped
    public static func permanentRejection(_ code: Int, body: Data) -> Bool {
        return rejectedForGood(code) && isServerRefusal(body)
    }

    // Mirrors MediaHttp.gatewayDown on Android, a proxy whose server is down answers without Matinee's own JSON error
    static func gatewayDown(_ code: Int, body: Data) -> Bool {
        return (502...504).contains(code) && !isServerRefusal(body)
    }

    // Prepare and status are answered with a 401 once the token the job carries has expired
    public static func authFailure(_ code: Int) -> Bool {
        return code == 401
    }

    // The server pins kids mode and the "who is playing" view to the device id, and a car session without it shows up as a second device
    public static func headers(token: String, deviceId: String, accept: String?) -> [String: String] {
        var headers: [String: String] = [:]
        if !token.isEmpty {
            headers["Authorization"] = "Bearer " + token
        }
        if !deviceId.isEmpty {
            headers["X-Matinee-Device"] = deviceId
        }
        if let accept = accept, !accept.isEmpty {
            headers["Accept"] = accept
        }
        return headers
    }

    static func makeRequest(url: URL, method: String, headers: [String: String], jsonBody: String?) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = timeoutSeconds
        for (key, value) in headers {
            request.setValue(value, forHTTPHeaderField: key)
        }
        if let jsonBody = jsonBody {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = Data(jsonBody.utf8)
        }
        return request
    }

    static func send(url: URL, method: String, headers: [String: String], jsonBody: String?, session: URLSession = .shared) async throws -> Data {
        let (data, response) = try await session.data(
            for: makeRequest(url: url, method: method, headers: headers, jsonBody: jsonBody))
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status >= 400 {
            throw HttpError(status: status, body: String(data: data, encoding: .utf8) ?? "")
        }
        return data
    }

    public static func requestJson(_ urlString: String, headers: [String: String], body: String? = nil) async throws -> [String: Any] {
        guard let url = URL(string: urlString) else { throw URLError(.badURL) }
        let jsonBody = body.map { $0.isEmpty ? "{}" : $0 }
        let (data, response) = try await URLSession.shared.data(
            for: makeRequest(url: url, method: body == nil ? "GET" : "POST", headers: headers, jsonBody: jsonBody))
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        if permanentRejection(code, body: data) {
            throw RequestError.rejected(code)
        }
        if authFailure(code) {
            throw RequestError.unauthorized(code)
        }
        if gatewayDown(code, body: data) {
            throw URLError(.cannotConnectToHost)
        }
        guard code == 200 || code == 202 else { throw URLError(.badServerResponse) }
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw URLError(.cannotParseResponse)
        }
        return json
    }

    public static func postQuiet(_ urlString: String, body: String, headers: [String: String]) {
        guard let url = URL(string: urlString) else { return }
        URLSession.shared.dataTask(
            with: makeRequest(url: url, method: "POST", headers: headers, jsonBody: body.isEmpty ? "{}" : body)
        ).resume()
    }
}
