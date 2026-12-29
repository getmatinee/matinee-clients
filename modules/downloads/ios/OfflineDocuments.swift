// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Files of the offline layer under the data root, the catalog, the progress queue, artwork and subtitles beside the downloads

import Foundation

struct OfflineDocuments {

    enum PathError: Error, Equatable {
        case outsideRoot(String)
    }

    struct Info: Equatable {
        let exists: Bool
        let isDirectory: Bool
        let sizeBytes: Int64
    }

    let root: URL

    // Relative paths and absolute ones inside the root are accepted, and an empty path is the root itself
    static func relativePath(_ path: String, root: String) throws -> String {
        let stored = DownloadJob.storedPath(path, documents: root)
        let parts = stored.split(separator: "/", omittingEmptySubsequences: true)
        guard !stored.hasPrefix("/"), !parts.contains(where: { $0 == ".." || $0 == "." }) else {
            throw PathError.outsideRoot(path)
        }
        return parts.joined(separator: "/")
    }

    func url(_ path: String) throws -> URL {
        let relative = try OfflineDocuments.relativePath(path, root: root.path)
        return relative.isEmpty ? root : root.appendingPathComponent(relative)
    }

    // nil only for a missing file, since the caller writes a fresh catalog over one that reads as missing
    func read(_ path: String) throws -> String? {
        let target = try url(path)
        guard FileManager.default.fileExists(atPath: target.path) else { return nil }
        let data = try Data(contentsOf: target)
        guard let text = String(data: data, encoding: .utf8) else {
            throw CocoaError(.fileReadInapplicableStringEncoding)
        }
        return text
    }

    // Atomic, so a crash mid-write leaves the previous catalog rather than half of the new one
    func write(_ path: String, data: String) throws {
        let target = try url(path)
        guard target != root else { throw PathError.outsideRoot(path) }
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(data.utf8).write(to: target, options: .atomic)
    }

    func delete(_ path: String) throws {
        let target = try url(path)
        guard target != root else { throw PathError.outsideRoot(path) }
        guard FileManager.default.fileExists(atPath: target.path) else { return }
        try FileManager.default.removeItem(at: target)
    }

    func list(_ path: String) throws -> [String] {
        let target = try url(path)
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: target.path) else { return [] }
        return names.sorted()
    }

    func info(_ path: String) throws -> Info {
        let target = try url(path)
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: target.path, isDirectory: &isDirectory) else {
            return Info(exists: false, isDirectory: false, sizeBytes: 0)
        }
        if isDirectory.boolValue {
            return Info(exists: true, isDirectory: true, sizeBytes: 0)
        }
        let size = ((try? FileManager.default.attributesOfItem(atPath: target.path))?[.size] as? NSNumber)?.int64Value ?? 0
        return Info(exists: true, isDirectory: false, sizeBytes: size)
    }

    // Free bytes as the system counts them for data the user asked for, or -1 when unreadable
    func freeSpace(_ path: String) -> Int64 {
        var target = (try? url(path)) ?? root
        while !FileManager.default.fileExists(atPath: target.path) && target.path != root.path && target.pathComponents.count > 1 {
            target.deleteLastPathComponent()
        }
        guard let values = try? target.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]),
              let capacity = values.volumeAvailableCapacityForImportantUsage else { return -1 }
        return capacity
    }
}
