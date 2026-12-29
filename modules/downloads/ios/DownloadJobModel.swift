// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One background download job and its JSON form, whose headers stay in memory and never reach the disk

import Foundation
import MatineeMediaPlayer

final class DownloadJob: @unchecked Sendable {
    static let stateQueued = "queued"
    static let statePreparing = "preparing"
    static let stateTransferring = "transferring"
    static let stateCompleted = "completed"
    static let stateFailed = "failed"
    static let stateCancelled = "cancelled"

    static let reasonStorageFull = "storage_full"
    static let reasonNetwork = "network"
    static let reasonInterrupted = "interrupted"
    static let reasonAuth = "auth"
    static let reasonServer = "server"
    static let reasonRenderFailed = "render_failed"
    static let reasonMetered = "metered"

    let id: String
    let mediaId: String
    let owner: String
    let itemTitle: String
    let fileIndex: Int
    let totalFiles: Int
    let statusUrl: String
    let downloadUrl: String
    let cancelUrl: String
    let cancelBody: String
    let prepareUrl: String
    let prepareBody: String
    var headers: [String: String]
    let destDir: String
    var container: String
    var needsPolling: Bool
    var artwork = false

    var state = DownloadJob.stateQueued
    var phase = "preparing"
    var progress: Double = 0
    var bytesDownloaded: Int64 = 0
    var totalBytes: Int64 = 0
    var error: String?
    var reason: String?
    var retryable = false
    var finalPath: String?
    var sizeBytes: Int64 = 0
    var cancelRequested = false
    var keepPartialOnCancel = false
    var prepareCycles = 0
    var storedHeadersRejected = false

    private init(
        id: String, mediaId: String, owner: String, itemTitle: String,
        fileIndex: Int, totalFiles: Int, statusUrl: String, downloadUrl: String,
        cancelUrl: String, cancelBody: String, prepareUrl: String, prepareBody: String,
        headers: [String: String], destDir: String, container: String, needsPolling: Bool
    ) {
        self.id = id
        self.mediaId = mediaId
        self.owner = owner
        self.itemTitle = itemTitle
        self.fileIndex = fileIndex
        self.totalFiles = totalFiles
        self.statusUrl = statusUrl
        self.downloadUrl = downloadUrl
        self.cancelUrl = cancelUrl
        self.cancelBody = cancelBody
        self.prepareUrl = prepareUrl
        self.prepareBody = prepareBody
        self.headers = headers
        self.destDir = destDir
        self.container = container
        self.needsPolling = needsPolling
    }

    var isTerminal: Bool {
        return state == DownloadJob.stateCompleted
            || state == DownloadJob.stateFailed
            || state == DownloadJob.stateCancelled
    }

    var targetPath: String {
        let ext = container.isEmpty ? "mp4" : container
        return DownloadJob.resolvedPath(destDir, documents: DownloadJob.documentsPath) + "/" + id + "." + ext
    }

    static var documentsPath: String {
        return OfflineCatalog.rootDirectory.path
    }

    // The container path changes with an app update, so jobs.json keeps paths inside Documents relative to it
    static func storedPath(_ path: String, documents: String) -> String {
        let plain = path.hasPrefix("file://") ? (URL(string: path)?.path ?? String(path.dropFirst("file://".count))) : path
        guard plain.hasPrefix("/") else { return plain }
        let root = documents.hasSuffix("/") ? String(documents.dropLast()) : documents
        for prefix in [root, "/private" + root] where plain == prefix || plain.hasPrefix(prefix + "/") {
            return String(plain.dropFirst(min(plain.count, prefix.count + 1)))
        }
        let parts = plain.split(separator: "/", omittingEmptySubsequences: false)
        guard let app = parts.indices.first(where: { index in
            index > 0 && parts[index] == "Application" && parts[index - 1] == "Data"
                && index + 2 < parts.count && parts[index + 2] == "Documents"
        }) else { return plain }
        return parts[(app + 3)...].joined(separator: "/")
    }

    static func resolvedPath(_ stored: String, documents: String) -> String {
        if stored.hasPrefix("/") {
            return stored
        }
        return stored.isEmpty ? documents : documents + "/" + stored
    }

    var resumeDataPath: String {
        return DownloadCore.resumeDataDir + "/" + id + variantSuffix + ".resume"
    }

    private var variantSuffix: String {
        guard let queryStart = downloadUrl.firstIndex(of: "?"),
              downloadUrl.index(after: queryStart) < downloadUrl.endIndex
        else { return "" }
        let query = String(downloadUrl[downloadUrl.index(after: queryStart)...])
        var hash: UInt32 = 0
        for byte in query.utf8 {
            hash = hash &* 31 &+ UInt32(byte)
        }
        return "-v" + String(hash, radix: 16)
    }

    static func from(_ dict: [String: Any]) -> DownloadJob? {
        guard
            let id = dict["id"] as? String,
            let mediaId = dict["mediaId"] as? String,
            let downloadUrl = dict["downloadUrl"] as? String,
            let destDir = dict["destDir"] as? String
        else { return nil }
        var headers: [String: String] = [:]
        if let rawHeaders = dict["headers"] as? [String: Any] {
            for (key, value) in rawHeaders {
                if let str = value as? String { headers[key] = str }
            }
        }
        let container = dict["container"] as? String ?? "mp4"
        let job = DownloadJob(
            id: id,
            mediaId: mediaId,
            owner: dict["owner"] as? String ?? "",
            itemTitle: dict["itemTitle"] as? String ?? "",
            fileIndex: intValue(dict["fileIndex"]) ?? 1,
            totalFiles: intValue(dict["totalFiles"]) ?? 1,
            statusUrl: dict["statusUrl"] as? String ?? "",
            downloadUrl: downloadUrl,
            cancelUrl: dict["cancelUrl"] as? String ?? "",
            cancelBody: dict["cancelBody"] as? String ?? "",
            prepareUrl: dict["prepareUrl"] as? String ?? "",
            prepareBody: dict["prepareBody"] as? String ?? "",
            headers: headers,
            destDir: storedPath(destDir, documents: documentsPath),
            container: container.isEmpty ? "mp4" : container,
            needsPolling: dict["needsPolling"] as? Bool ?? false
        )
        job.artwork = dict["artwork"] as? Bool ?? false
        job.state = dict["state"] as? String ?? DownloadJob.stateQueued
        job.phase = dict["phase"] as? String ?? "preparing"
        job.progress = doubleValue(dict["progress"]) ?? 0
        job.bytesDownloaded = int64Value(dict["bytesDownloaded"]) ?? 0
        job.totalBytes = int64Value(dict["totalBytes"]) ?? 0
        job.error = dict["error"] as? String
        job.reason = dict["reason"] as? String
        job.retryable = dict["retryable"] as? Bool ?? false
        job.finalPath = (dict["finalPath"] as? String).map { storedPath($0, documents: documentsPath) }
        job.sizeBytes = int64Value(dict["sizeBytes"]) ?? 0
        return job
    }

    // The disk form keeps paths relative to Documents, the form handed to JS resolves them for this launch
    func toDictionary(forDisk: Bool = false) -> [String: Any] {
        let documents = DownloadJob.documentsPath
        let path = { (stored: String) in forDisk ? stored : DownloadJob.resolvedPath(stored, documents: documents) }
        var dict: [String: Any] = [
            "id": id,
            "mediaId": mediaId,
            "owner": owner,
            "itemTitle": itemTitle,
            "fileIndex": fileIndex,
            "totalFiles": totalFiles,
            "statusUrl": statusUrl,
            "downloadUrl": downloadUrl,
            "cancelUrl": cancelUrl,
            "cancelBody": cancelBody,
            "prepareUrl": prepareUrl,
            "prepareBody": prepareBody,
            "destDir": path(destDir),
            "container": container,
            "needsPolling": needsPolling,
            "artwork": artwork,
            "state": state,
            "phase": phase,
            "progress": progress,
            "bytesDownloaded": Int(bytesDownloaded),
            "totalBytes": Int(totalBytes),
            "retryable": retryable,
            "sizeBytes": Int(sizeBytes),
        ]
        if let error = error { dict["error"] = error }
        if let reason = reason { dict["reason"] = reason }
        if let finalPath = finalPath { dict["finalPath"] = path(finalPath) }
        return dict
    }

    private static func intValue(_ value: Any?) -> Int? {
        if let number = value as? NSNumber { return number.intValue }
        return nil
    }

    private static func int64Value(_ value: Any?) -> Int64? {
        if let number = value as? NSNumber { return number.int64Value }
        return nil
    }

    private static func doubleValue(_ value: Any?) -> Double? {
        if let number = value as? NSNumber { return number.doubleValue }
        return nil
    }
}
