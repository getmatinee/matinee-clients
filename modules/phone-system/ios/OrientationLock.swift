// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sensor landscape for the video player and portrait elsewhere on iPhone, applied through the app delegate's orientation mask

import ExpoModulesCore
import UIKit

enum OrientationLockMode {
    case free
    case landscape
    case portrait
}

final class OrientationLock {

    static let shared = OrientationLock()

    // Read by UIKit on the main thread only
    private(set) var mode = OrientationLockMode.free

    // Both landscape sides let the sensor flip the picture inside the lock, and iPad rotates freely outside the player
    static func mask(
        for mode: OrientationLockMode, idiom: UIUserInterfaceIdiom, declared: UIInterfaceOrientationMask
    ) -> UIInterfaceOrientationMask {
        switch mode {
        case .landscape:
            return .landscape
        case .portrait:
            return idiom == .pad ? declared : .portrait
        case .free:
            return declared
        }
    }

    // The Info.plist orientations, which are the mask without a lock
    static func declaredMask(idiom: UIUserInterfaceIdiom, info: [String: Any]?) -> UIInterfaceOrientationMask {
        let names: [String: UIInterfaceOrientationMask] = [
            "UIInterfaceOrientationPortrait": .portrait,
            "UIInterfaceOrientationPortraitUpsideDown": .portraitUpsideDown,
            "UIInterfaceOrientationLandscapeLeft": .landscapeLeft,
            "UIInterfaceOrientationLandscapeRight": .landscapeRight,
        ]
        let keys = idiom == .pad
            ? ["UISupportedInterfaceOrientations~ipad", "UISupportedInterfaceOrientations"]
            : ["UISupportedInterfaceOrientations"]
        for key in keys {
            let mask = (info?[key] as? [String] ?? []).reduce(into: UIInterfaceOrientationMask()) { result, name in
                if let value = names[name] { result.insert(value) }
            }
            if !mask.isEmpty { return mask }
        }
        return .allButUpsideDown
    }

    var currentMask: UIInterfaceOrientationMask {
        let idiom = UIDevice.current.userInterfaceIdiom
        return OrientationLock.mask(
            for: mode, idiom: idiom, declared: OrientationLock.declaredMask(idiom: idiom, info: Bundle.main.infoDictionary))
    }

    func apply(_ next: OrientationLockMode) {
        DispatchQueue.main.async {
            self.mode = next
            let mask = self.currentMask
            // The phone's own window scene, since with a car connected the first scene can be the CarPlay one
            for case let scene as UIWindowScene in UIApplication.shared.connectedScenes
            where scene.session.role == .windowApplication {
                for window in scene.windows {
                    var controller = window.rootViewController
                    while let current = controller {
                        current.setNeedsUpdateOfSupportedInterfaceOrientations()
                        controller = current.presentedViewController
                    }
                }
                scene.requestGeometryUpdate(.iOS(interfaceOrientations: mask)) { _ in }
            }
        }
    }
}

public class PhoneSystemAppDelegate: ExpoAppDelegateSubscriber {

    public func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        return OrientationLock.shared.currentMask
    }
}
