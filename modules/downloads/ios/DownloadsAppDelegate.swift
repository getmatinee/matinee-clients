// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Starts the download and audio engines on every launch, including the background relaunch iOS makes for a finished transfer with no window and no JS

import ExpoModulesCore
import MatineeMediaPlayer
import UIKit

public class DownloadsAppDelegate: ExpoAppDelegateSubscriber {

    public func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        DownloadNotifications.shared.install()
        _ = DownloadCore.shared
        MediaPlayerLaunch.start()
        return true
    }

    // The engine calls the handler once the session's events are drained, which lets iOS suspend the app again
    public func application(
        _ application: UIApplication,
        handleEventsForBackgroundURLSession identifier: String,
        completionHandler: @escaping () -> Void
    ) {
        if identifier == DownloadCore.sessionIdentifier {
            DownloadCore.shared.backgroundCompletionHandler = completionHandler
        } else {
            completionHandler()
        }
    }
}
