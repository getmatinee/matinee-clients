// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module MatineeSetupServer on Apple TV, the phone setup page on the home network address of the TV

import Darwin
import ExpoModulesCore
import Foundation
import Security

public class SetupServerModule: Module {
  private var server: SetupHTTPServer?

  public func definition() -> ModuleDefinition {
    Name("MatineeSetupServer")

    Events("onRequest")

    AsyncFunction("start") { (options: [String: Any], promise: Promise) in
      self.stopServer()
      guard let page = options["page"] as? String else {
        promise.reject("ERR_SETUP_PAGE", "The setup page is missing")
        return
      }
      guard let address = Self.lanIPv4(), let nonce = Self.newNonce() else {
        promise.reject("ERR_NO_LAN", "The TV has no address on a local network")
        return
      }
      let next = SetupHTTPServer(page: page, nonce: nonce) { [weak self] id, body in
        self?.sendEvent("onRequest", ["id": id, "body": body])
      }
      self.server = next
      next.start { port in
        guard let port else {
          promise.reject("ERR_SETUP_LISTEN", "The setup page could not start")
          return
        }
        promise.resolve(["url": "http://\(address):\(port)/s/\(nonce)"])
      }
    }

    AsyncFunction("respond") { (id: String, status: Int, body: String) in
      self.server?.respond(id: id, status: status, body: body)
    }

    AsyncFunction("stop") {
      self.stopServer()
    }

    OnDestroy {
      self.stopServer()
    }
  }

  private func stopServer() {
    server?.stop()
    server = nil
  }

  // 128 random bits as 32 hex digits, so the path cannot be guessed from the network
  private static func newNonce() -> String? {
    var bytes = [UInt8](repeating: 0, count: 16)
    guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
    return bytes.map { String(format: "%02x", $0) }.joined()
  }

  // Ethernet and Wi-Fi first, so a VPN tunnel never becomes the address the phone is sent to
  private static func lanIPv4() -> String? {
    var first: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&first) == 0, let start = first else { return nil }
    defer { freeifaddrs(first) }
    var candidates: [(name: String, address: String)] = []
    for pointer in sequence(first: start, next: { $0.pointee.ifa_next }) {
      let entry = pointer.pointee
      guard let socket = entry.ifa_addr, socket.pointee.sa_family == UInt8(AF_INET) else { continue }
      let flags = Int32(entry.ifa_flags)
      guard flags & IFF_UP != 0, flags & IFF_LOOPBACK == 0 else { continue }
      var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
      guard getnameinfo(socket, socklen_t(socket.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
      let address = String(cString: host)
      guard isPrivate(address) else { continue }
      candidates.append((String(cString: entry.ifa_name), address))
    }
    return (candidates.first { $0.name.hasPrefix("en") } ?? candidates.first)?.address
  }

  private static func isPrivate(_ address: String) -> Bool {
    let parts = address.split(separator: ".").compactMap { Int($0) }
    guard parts.count == 4 else { return false }
    return parts[0] == 10 || (parts[0] == 172 && (16...31).contains(parts[1])) || (parts[0] == 192 && parts[1] == 168)
  }
}
