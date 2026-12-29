// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Downscaled cover art for the lock screen, bluetooth and the CarPlay lists, so no oversized image reaches the system

import Foundation
import UIKit

final class ArtworkLoader {

    static let shared = ArtworkLoader(store: SessionStore.shared, catalog: .shared)

    private static let maxDimension: CGFloat = 512

    // Widths the server renders, since any other width gets the full-resolution original
    static let browseWidth = 240
    static let nowPlayingWidth = 480

    // Shown for a cover that is missing or failed to load. The resource bundle sits beside the code, inside the app or the test bundle
    static let placeholder: UIImage? = {
        guard let url = Bundle(for: ArtworkLoader.self).url(forResource: "MatineeMediaPlayer", withExtension: "bundle"),
              let resources = Bundle(url: url) else { return nil }
        return UIImage(named: "cover-placeholder", in: resources, compatibleWith: nil)
    }()

    // poster_url is a path below /api. Only the asset token goes into the URL, the device token goes into the header
    static func assetUrl(store: SessionStore, posterPath: String?, width: Int) -> URL? {
        guard let posterPath = posterPath, !posterPath.isEmpty, posterPath != "null" else { return nil }
        if posterPath.hasPrefix("http") {
            return URL(string: posterPath)
        }
        guard store.isReady else { return nil }
        let separator = posterPath.contains("?") ? "&" : "?"
        let token = store.imageToken().map { "&token=" + MediaHttp.encodeQueryValue($0) } ?? ""
        return URL(string: store.baseUrl + posterPath + separator + "w=\(width)" + token)
    }

    private let store: SessionStore
    private let catalog: OfflineCatalog
    private let cache = NSCache<NSString, UIImage>()

    init(store: SessionStore, catalog: OfflineCatalog) {
        self.store = store
        self.catalog = catalog
        cache.countLimit = 8
    }

    // Due refreshes land for the next URL, since this one must not wait on the network
    func url(for posterPath: String?, width: Int) -> URL? {
        store.assetTokens?.ensure()
        return ArtworkLoader.assetUrl(store: store, posterPath: posterPath, width: width)
    }

    // The poster saved with a download wins, since the server copy is unreachable offline
    func url(for posterPath: String?, downloadedAs mediaId: String, width: Int) -> URL? {
        if let local = catalog.poster(mediaId, owner: store.credentials) {
            return local
        }
        return url(for: posterPath, width: width)
    }

    func image(at url: URL) async -> UIImage? {
        guard let owner = store.credentials else { return nil }
        let key = (owner.scope + "\n" + url.absoluteString) as NSString
        if let cached = cache.object(forKey: key) {
            return cached
        }
        if url.isFileURL {
            guard let data = try? Data(contentsOf: url), let image = ArtworkLoader.scaled(UIImage(data: data)) else { return nil }
            cache.setObject(image, forKey: key)
            return image
        }
        let headers = url.absoluteString.hasPrefix(owner.baseUrl + "/")
            ? MediaHttp.headers(token: owner.token, deviceId: owner.deviceId, accept: nil) : [:]
        guard
            let data = try? await MediaHttp.send(url: url, method: "GET", headers: headers, jsonBody: nil),
            let image = ArtworkLoader.scaled(UIImage(data: data))
        else { return nil }
        guard owner.scope == store.credentials?.scope, owner.token == store.credentials?.token else { return nil }
        cache.setObject(image, forKey: key)
        return image
    }

    private static func scaled(_ image: UIImage?) -> UIImage? {
        guard let image = image else { return nil }
        let largest = max(image.size.width, image.size.height)
        guard largest > maxDimension, largest > 0 else { return image }
        let factor = maxDimension / largest
        let size = CGSize(width: image.size.width * factor, height: image.size.height * factor)
        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
    }
}
