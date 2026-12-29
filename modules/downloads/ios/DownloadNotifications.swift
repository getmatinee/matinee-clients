// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Opens the downloads screen through the matinee://downloads deep link when the download-finished notification is tapped

import Foundation
import UIKit
import UserNotifications

// Holds a tap that cold-started the app until JS listens, since a link sent before the navigation mounts reaches no one
struct DownloadTapRoute {

    private(set) var listening = false
    private(set) var pending = false

    // True when the link has to open now
    mutating func tapped() -> Bool {
        if listening { return true }
        pending = true
        return false
    }

    mutating func setListening(_ value: Bool) -> Bool {
        listening = value
        guard value, pending else { return false }
        pending = false
        return true
    }
}

final class DownloadNotifications: NSObject, UNUserNotificationCenterDelegate {

    static let shared = DownloadNotifications()
    static let userInfo: [String: String] = ["matinee": "downloads"]
    static let link = URL(string: "matinee://downloads")!

    static func isDownloadsTap(_ userInfo: [AnyHashable: Any]) -> Bool {
        return userInfo["matinee"] as? String == "downloads"
    }

    private var route = DownloadTapRoute()
    private weak var previous: UNUserNotificationCenterDelegate?

    // UIKit hands a launch tap only to a delegate set before launching ends
    func install() {
        let center = UNUserNotificationCenter.current()
        guard center.delegate !== self else { return }
        previous = center.delegate
        center.delegate = self
    }

    func setListening(_ listening: Bool) {
        DispatchQueue.main.async {
            if self.route.setListening(listening) {
                self.openLink()
            }
        }
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        guard DownloadNotifications.isDownloadsTap(response.notification.request.content.userInfo) else {
            if let previous = previous,
               previous.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:didReceive:withCompletionHandler:))) {
                previous.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completionHandler)
            } else {
                completionHandler()
            }
            return
        }
        DispatchQueue.main.async {
            if self.route.tapped() {
                self.openLink()
            }
            completionHandler()
        }
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        if let previous = previous,
           previous.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:willPresent:withCompletionHandler:))) {
            previous.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
            return
        }
        completionHandler([.banner, .list, .sound])
    }

    private func openLink() {
        UIApplication.shared.open(DownloadNotifications.link)
    }
}
