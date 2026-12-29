// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Client for the server's /api/car/browse catalog, handing the native player the same opaque media ids the Android browse tree uses

import Foundation

// coverAlbumId names the album whose saved cover shows. group and category are keys from the server
struct CarPlayBrowseItem {
    let mediaId: String
    let title: String
    let subtitle: String?
    let posterUrl: String?
    let playable: Bool
    var coverAlbumId: String? = nil
    var group: String? = nil
    var category = false

    // Albums, audiobooks and their tracks carry the id of their download, a playlist only on its own row
    var downloadId: String {
        let parts = mediaId.split(separator: "/", omittingEmptySubsequences: false)
        if parts.count == 1 && parts[0] == "favorites" {
            return "favorites"
        }
        guard parts.count >= 2 else { return "" }
        if parts[0] == "playlist" {
            return parts.count == 2 ? String(parts[1]) : ""
        }
        return parts[0] == "album" || parts[0] == "audiobook" ? String(parts[1]) : ""
    }

    var artworkId: String {
        return coverAlbumId ?? downloadId
    }

    // Albums, audiobooks, playlists and their tracks show the placeholder without a cover, while categories, genres and artists show none
    var showsCover: Bool {
        guard !category, let kind = mediaId.split(separator: "/", omittingEmptySubsequences: false).first else { return false }
        return ["album", "audiobook", "playlist", "favorites"].contains(String(kind))
    }
}

// The account and kids mode the car's lists were built for, so a session change that keeps both, such as a renewed token, redraws nothing
struct CarPlayAudience: Equatable {
    let scope: String?
    let kids: KidsPolicy

    init(_ store: SessionStore) {
        scope = store.credentials?.scope
        kids = store.kids
    }
}

// Why a list came back empty, since a car that cannot tell an auth failure from an empty library misleads its user
enum CarPlayBrowseResult {
    case items([CarPlayBrowseItem])
    case offline([CarPlayBrowseItem])
    case failed
    case signedOut
}

enum CarPlayBrowse {

    static let rootId = "root"
    static let recentId = "recent"
    static let continueGroup = "continue"

    static func parse(_ response: [String: Any]) -> [CarPlayBrowseItem] {
        let entries = response["items"] as? [[String: Any]] ?? []
        return entries.compactMap { entry in
            guard let id = entry["id"] as? String, !id.isEmpty else { return nil }
            let key = entry["key"] as? String
            return CarPlayBrowseItem(
                mediaId: id,
                title: CarPlayStrings.title(key: key, serverTitle: entry["title"] as? String ?? ""),
                subtitle: entry["subtitle"] as? String,
                posterUrl: entry["poster_url"] as? String,
                playable: entry["playable"] as? Bool ?? false,
                group: entry["group"] as? String,
                category: !(key ?? "").isEmpty
            )
        }
    }

    // Neighbouring rows with the same title share a section. A row without a known group takes the fallback, which only an offline list has
    static func sections(_ items: [CarPlayBrowseItem], fallback: String?) -> [(header: String?, items: [CarPlayBrowseItem])] {
        var sections: [(header: String?, items: [CarPlayBrowseItem])] = []
        for item in items {
            let header = CarPlayStrings.group(item.group) ?? fallback
            if let last = sections.last, last.header == header {
                sections[sections.count - 1].items.append(item)
            } else {
                sections.append((header, [item]))
            }
        }
        return sections
    }

    // CarPlay refuses more tabs than its maximum, so categories past the last direct tab share a final list tab
    static func directTabCount(categories: Int, maximum: Int) -> Int {
        return categories <= maximum ? categories : max(maximum - 1, 0)
    }

    static func children(of parentId: String) async -> CarPlayBrowseResult {
        guard ApiClient.shared.isReady else { return .signedOut }
        let encoded = MediaHttp.encodeQueryValue(parentId)
        do {
            let response = try await ServerReachability.shared.attempt { () async throws -> [String: Any] in
                // The rows need the asset token. Without an answer the attempt ends here instead of waiting for a second timeout
                try await SessionStore.shared.assetTokens?.refresh()
                return try await ApiClient.shared.json("/api/car/browse?parent=" + encoded)
            }
            guard let response = response else {
                return offline(parentId, in: OfflineLibrary.current())
            }
            return .items(parse(response))
        } catch {
            return ApiClient.shared.isReady ? .failed : .signedOut
        }
    }

    // Only a list holding downloads, so a phone without any keeps the unreachable message
    static func offline(_ parentId: String, in library: OfflineLibrary?) -> CarPlayBrowseResult {
        guard let items = library?.children(parentId) else { return .failed }
        return .offline(items)
    }
}

// Keys without an entry here keep the title the server sent
enum CarPlayStrings {

    // Each one is a tab title, which the car cuts after about ten characters
    private static let roots: [String: [String: String]] = [
        "recent": ["en": "Recent", "de": "Zuletzt", "de_CH": "Zletscht", "fr": "Récents", "it": "Recenti", "es": "Recientes"],
        "albums": ["en": "Albums", "de": "Alben", "de_CH": "Albe", "fr": "Albums", "it": "Album", "es": "Álbumes"],
        "artists": ["en": "Artists", "de": "Künstler", "de_CH": "Künschtler", "fr": "Artistes", "it": "Artisti", "es": "Artistas"],
        "genres": ["en": "Genres", "de": "Genres", "de_CH": "Genres", "fr": "Genres", "it": "Generi", "es": "Géneros"],
        "playlists": ["en": "Playlists", "de": "Playlists", "de_CH": "Playlists", "fr": "Playlists", "it": "Playlist",
                      "es": "Playlists"],
        "audiobooks": ["en": "Audiobooks", "de": "Hörbücher", "de_CH": "Hörbüecher", "fr": "Livres audio",
                       "it": "Audiolibri", "es": "Audiolibros"],
        "favorites": ["en": "Favorites", "de": "Favoriten", "de_CH": "Favorite", "fr": "Favoris", "it": "Preferiti",
                      "es": "Favoritos"],
    ]

    private static let groups: [String: [String: String]] = [
        "continue": ["en": "Continue listening", "de": "Weiterhören", "de_CH": "Witerlose", "fr": "Reprendre l'écoute",
                     "it": "Continua ad ascoltare", "es": "Seguir escuchando"],
        "recent": ["en": "Recently played", "de": "Zuletzt gespielt", "de_CH": "Zletscht gspilt", "fr": "Écoutés récemment",
                   "it": "Riprodotti di recente", "es": "Reproducido recientemente"],
        "all": ["en": "All", "de": "Alle", "de_CH": "Aui", "fr": "Tous", "it": "Tutti", "es": "Todos"],
    ]

    private static let states: [String: [String: String]] = [
        "emptyTitle": ["en": "Nothing here yet", "de": "Noch nichts da", "de_CH": "No nüt da", "fr": "Rien pour le moment",
                       "it": "Ancora niente", "es": "Aún no hay nada"],
        "emptyBody": ["en": "This category has no entries.", "de": "Diese Kategorie ist leer.",
                      "de_CH": "Die Kategorie isch läär.",
                      "fr": "Cette catégorie est vide.", "it": "Questa categoria è vuota.",
                      "es": "Esta categoría está vacía."],
        "failedTitle": ["en": "Matinee is unreachable", "de": "Matinee ist nicht erreichbar",
                        "de_CH": "Matinee isch nid erreichbar",
                        "fr": "Matinee est injoignable", "it": "Matinee non è raggiungibile",
                        "es": "No se puede acceder a Matinee"],
        "failedBody": ["en": "Check the server connection on your phone.",
                       "de": "Prüfe die Serververbindung auf deinem Handy.",
                       "de_CH": "Prüef d Serververbindig uf dim Handy.",
                       "fr": "Vérifie la connexion au serveur sur ton téléphone.",
                       "it": "Controlla la connessione al server sul telefono.",
                       "es": "Comprueba la conexión al servidor en tu teléfono."],
        "signedOutTitle": ["en": "Sign in on your phone", "de": "Melde dich auf deinem Handy an",
                           "de_CH": "Mäld di uf dim Handy a",
                           "fr": "Connecte-toi sur ton téléphone", "it": "Accedi dal telefono",
                           "es": "Inicia sesión en tu teléfono"],
        "signedOutBody": ["en": "Open Matinee and sign in again to browse here.",
                          "de": "Öffne Matinee und melde dich erneut an, um hier zu blättern.",
                          "de_CH": "Mach Matinee uf u mäld di nomau a, zum hie blättere.",
                          "fr": "Ouvre Matinee et reconnecte-toi pour parcourir ici.",
                          "it": "Apri Matinee e accedi di nuovo per sfogliare qui.",
                          "es": "Abre Matinee e inicia sesión de nuevo para navegar aquí."],
        "offline": ["en": "Offline, downloads", "de": "Offline, Downloads", "de_CH": "Offline, Downloads",
                    "fr": "Hors ligne, Downloads", "it": "Offline, download", "es": "Sin conexión, Downloads"],
        "more": ["en": "More", "de": "Mehr", "de_CH": "Meh", "fr": "Plus", "it": "Altro", "es": "Más"],
        "upNext": ["en": "Up next", "de": "Als Nächstes", "de_CH": "Als Nächschts", "fr": "À suivre", "it": "In coda",
                   "es": "A continuación"],
    ]

    // The head unit follows the phone, which is the only language CarPlay knows
    static var language: String {
        return language(for: Locale.preferredLanguages.first ?? "en")
    }

    // German set to Switzerland reads the Bernese column, the way the app picks its de_CH catalog
    static func language(for identifier: String) -> String {
        let parts = identifier.replacingOccurrences(of: "_", with: "-").split(separator: "-").map { String($0) }
        let code = parts.first?.lowercased() ?? "en"
        if code == "de", parts.dropFirst().contains(where: { $0.uppercased() == "CH" }) {
            return "de_CH"
        }
        return shippedLanguages.contains(code) ? code : "en"
    }

    static let shippedLanguages = ["en", "de", "de_CH", "fr", "it", "es"]

    static var rootKeys: [String] {
        roots.keys.sorted()
    }

    static var groupKeys: [String] {
        groups.keys.sorted()
    }

    static var stateKeys: [String] {
        states.keys.sorted()
    }

    static func name(_ key: String, in language: String) -> String {
        roots[key]?[language] ?? ""
    }

    static func groupName(_ key: String, in language: String) -> String {
        groups[key]?[language] ?? ""
    }

    static func stateName(_ key: String, in language: String) -> String {
        states[key]?[language] ?? ""
    }

    static func title(key: String?, serverTitle: String) -> String {
        guard let key = key, let row = roots[key], let value = row[language] else { return serverTitle }
        return value
    }

    static func state(_ key: String) -> String {
        states[key]?[language] ?? states[key]?["en"] ?? ""
    }

    // nil for a missing group and for one this app does not know
    static func group(_ key: String?) -> String? {
        guard let key = key, let row = groups[key] else { return nil }
        return row[language] ?? row["en"]
    }
}
