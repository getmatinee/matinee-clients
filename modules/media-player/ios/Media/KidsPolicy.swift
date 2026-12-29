// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Kids mode as the app last sent it, mirroring kidsAllowsMedia in src/offline/kidsPolicy.ts so the car hides exactly the downloads the app hides

import Foundation

// Pending is an account whose kids mode the app has not sent yet, which hides every download
struct KidsPolicy: Equatable {

    let active: Bool
    let maxAge: Double?
    let libraryIds: [String]
    let pending: Bool

    static let unrestricted = KidsPolicy(active: false, maxAge: nil, libraryIds: [], pending: false)
    static let unknown = KidsPolicy(active: false, maxAge: nil, libraryIds: [], pending: true)

    // Null or anything but an object is an account without kids mode on this device, the way the app reads it
    static func parse(_ value: Any?) -> KidsPolicy {
        guard let object = value as? [String: Any] else { return .unrestricted }
        let maxAge = (object["maxAge"] as? NSNumber)?.doubleValue
        return KidsPolicy(
            active: object["active"] as? Bool == true,
            maxAge: maxAge.flatMap { $0.isFinite ? $0 : nil },
            libraryIds: (object["libraryIds"] as? [Any])?.compactMap { $0 as? String } ?? [],
            pending: object["pending"] as? Bool == true)
    }

    // The shape parse reads, which is what the session store keeps
    var json: [String: Any] {
        var json: [String: Any] = ["active": active, "libraryIds": libraryIds, "pending": pending]
        if let maxAge = maxAge {
            json["maxAge"] = maxAge
        }
        return json
    }

    // Kids mode needs a kids library, then an audio type or a known certification within the age
    func allows(mediaType: String, libraryId: String?, certificationAge: Double?) -> Bool {
        if pending { return false }
        if !active { return true }
        guard let libraryId = libraryId, !libraryId.isEmpty, libraryIds.contains(libraryId) else { return false }
        if mediaType == "music" || mediaType == "audiobook" { return true }
        guard let age = certificationAge, let maxAge = maxAge else { return false }
        return age <= maxAge
    }
}
