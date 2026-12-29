// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module over the background download engine and the offline documents, with the method and event names of the Android module

import ExpoModulesCore
import MatineeMediaPlayer
import UserNotifications

public class DownloadsModule: Module {

    private let documents = OfflineDocuments(root: OfflineCatalog.rootDirectory)
    private let storageQueue = DispatchQueue(label: "ch.matinee.mobile.offline.storage")

    public func definition() -> ModuleDefinition {
        Name("MatineeDownloads")

        Events("downloadProgress", "downloadCompleted", "downloadFailed", "downloadCancelled", "downloadResumed", "openDownloads")

        OnCreate {
            DownloadCore.shared.addListener(self)
        }

        OnStartObserving("openDownloads") {
            DownloadNotifications.shared.setListening(true)
        }

        OnStopObserving("openDownloads") {
            DownloadNotifications.shared.setListening(false)
        }

        AsyncFunction("enqueue") { (raw: [[String: Any]]) -> [String: Bool] in
            guard !raw.isEmpty else { throw Exception(name: "ERR_JOBS", description: "jobs array required") }
            var jobs: [DownloadJob] = []
            for dict in raw {
                guard let job = DownloadJob.from(dict) else {
                    throw Exception(name: "ERR_JOBS", description: "invalid job payload")
                }
                jobs.append(job)
            }
            DownloadCore.shared.enqueue(jobs)
            return ["deferred": false]
        }

        // iOS has no deferred state, so this only hands the account's unfinished jobs fresh credentials
        AsyncFunction("refreshHeaders") { (owner: String, raw: [String: Any]) -> [String: Bool] in
            DownloadCore.shared.refreshHeaders(owner: owner, headers: raw.compactMapValues { $0 as? String })
            return ["deferred": false]
        }

        AsyncFunction("getFreeSpace") { (path: String) -> Int64 in
            self.documents.freeSpace(path)
        }

        AsyncFunction("cancel") { (id: String, keepPartial: Bool) in
            DownloadCore.shared.cancel(id: id, keepPartial: keepPartial)
        }

        AsyncFunction("getState") { (promise: Promise) in
            DownloadCore.shared.snapshot { running, jobs in
                promise.resolve(["running": running, "jobs": jobs])
            }
        }

        AsyncFunction("acknowledge") { (ids: [String]) in
            DownloadCore.shared.acknowledge(ids: ids)
        }

        // Kept in the defaults so the done notification can be worded after JS is gone
        AsyncFunction("setStrings") { (raw: [String: Any]) in
            UserDefaults.standard.set(raw.compactMapValues { $0 as? String }, forKey: DownloadCore.stringsDefaultsKey)
        }

        AsyncFunction("setUnmeteredOnly") { (enabled: Bool) in
            DownloadCore.shared.setUnmeteredOnly(enabled)
        }

        AsyncFunction("isUnmeteredOnly") { () -> Bool in
            DownloadCore.storedUnmeteredOnly(UserDefaults.standard)
        }

        AsyncFunction("requestNotificationPermission") { (promise: Promise) in
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
                promise.resolve(granted)
            }
        }

        AsyncFunction("readDocument") { (path: String) -> String? in
            try self.storageQueue.sync { try self.documents.read(path) }
        }

        AsyncFunction("writeDocument") { (path: String, data: String) in
            try self.storageQueue.sync { try self.documents.write(path, data: data) }
        }

        AsyncFunction("deleteDocument") { (path: String) in
            try self.storageQueue.sync { try self.documents.delete(path) }
        }

        AsyncFunction("listDocuments") { (path: String) -> [String] in
            try self.documents.list(path)
        }

        AsyncFunction("documentInfo") { (path: String) -> [String: Any] in
            let info = try self.documents.info(path)
            return ["exists": info.exists, "isDirectory": info.isDirectory, "sizeBytes": info.sizeBytes]
        }

        Function("fileUri") { (path: String) -> String in
            try self.documents.url(path).absoluteString
        }

        Function("dataRoot") { () -> String in
            self.documents.root.path
        }
    }
}

extension DownloadsModule: DownloadCoreListener {

    func onProgress(_ job: DownloadJob) {
        sendEvent("downloadProgress", [
            "id": job.id,
            "mediaId": job.mediaId,
            "phase": job.phase,
            "progress": job.progress,
            "bytes": Int(job.bytesDownloaded),
            "total": Int(job.totalBytes),
        ])
    }

    func onTerminal(_ job: DownloadJob) {
        switch job.state {
        case DownloadJob.stateCompleted:
            sendEvent("downloadCompleted", [
                "id": job.id,
                "mediaId": job.mediaId,
                "finalPath": job.finalPath.map { DownloadJob.resolvedPath($0, documents: DownloadJob.documentsPath) } ?? "",
                "sizeBytes": Int(job.sizeBytes),
                "container": job.container,
            ])
        case DownloadJob.stateCancelled:
            sendEvent("downloadCancelled", [
                "id": job.id,
                "mediaId": job.mediaId,
                "retryable": job.retryable,
            ])
        default:
            sendEvent("downloadFailed", failure(job))
        }
    }

    // The job stays with the queue and runs again on its own, so acknowledging it changes nothing
    func onParked(_ job: DownloadJob) {
        sendEvent("downloadFailed", failure(job))
    }

    func onResumed(_ job: DownloadJob) {
        sendEvent("downloadResumed", ["id": job.id, "mediaId": job.mediaId])
    }

    private func failure(_ job: DownloadJob) -> [String: Any?] {
        var data: [String: Any?] = [
            "id": job.id,
            "mediaId": job.mediaId,
            "error": job.error ?? "download failed",
            "retryable": job.retryable,
        ]
        if let reason = job.reason {
            data["reason"] = reason
        }
        return data
    }
}
