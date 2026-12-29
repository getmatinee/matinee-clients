// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module that finds Matinee servers through Bonjour on iOS and tvOS

import ExpoModulesCore
import Foundation
import Network
import dnssd

public class ServerDiscoveryModule: Module {
    private let queue = DispatchQueue(label: "ch.matinee.discovery")
    private var browser: NWBrowser?
    private var resolving: [String: Resolution] = [:]

    public func definition() -> ModuleDefinition {
        Name("MatineeServerDiscovery")

        Events("onServiceFound", "onServiceLost")

        AsyncFunction("startBrowsing") {
            self.queue.async { self.start() }
        }

        AsyncFunction("stopBrowsing") {
            self.queue.async { self.stop() }
        }

        OnDestroy {
            self.queue.async { self.stop() }
        }
    }

    // The first browse asks for local network access, which is why only the connect screen starts it
    private func start() {
        guard browser == nil else { return }
        let parameters = NWParameters()
        parameters.includePeerToPeer = false
        let next = NWBrowser(for: .bonjourWithTXTRecord(type: "_matinee._tcp", domain: "local."), using: parameters)
        next.browseResultsChangedHandler = { [weak self] _, changes in
            guard let self = self else { return }
            for change in changes {
                switch change {
                case .added(let result):
                    self.resolveAll(result)
                case .changed(old: _, new: let result, flags: _):
                    self.resolveAll(result)
                case .removed(let result):
                    self.lost(result)
                default:
                    break
                }
            }
        }
        next.start(queue: queue)
        browser = next
    }

    private func stop() {
        browser?.cancel()
        browser = nil
        resolving.values.forEach { $0.cancel() }
        resolving.removeAll()
    }

    private func lost(_ result: NWBrowser.Result) {
        guard case let .service(name, _, _, interface) = result.endpoint else { return }
        for key in resolving.keys where key.hasPrefix("\(name)|") {
            resolving.removeValue(forKey: key)?.cancel()
        }
        sendEvent("onServiceLost", ["name": name, "interfaceName": interface?.name ?? ""])
    }

    // Each interface the service was seen on is resolved on its own, so a LAN address never waits on the route a VPN tunnel would pick
    private func resolveAll(_ result: NWBrowser.Result) {
        guard browser != nil, case let .service(name, type, domain, interface) = result.endpoint else { return }
        var txt: [String: String] = [:]
        if case let .bonjour(record) = result.metadata {
            txt = record.dictionary
        }
        let interfaces = interface.map { [$0] } ?? result.interfaces
        let targets: [NWInterface?] = interfaces.isEmpty ? [nil] : interfaces
        for target in targets {
            let key = "\(name)|\(target?.name ?? "")"
            resolving.removeValue(forKey: key)?.cancel()
            let resolution = Resolution(
                name: name,
                type: type,
                domain: domain,
                interface: target,
                txt: txt,
                queue: queue,
                report: { [weak self] service in
                    self?.resolving.removeValue(forKey: key)
                    self?.sendEvent("onServiceFound", service)
                },
                giveUp: { [weak self] in
                    self?.resolving.removeValue(forKey: key)
                    NSLog("Matinee discovery could not resolve %@ on %@", name, target?.name ?? "any interface")
                }
            )
            resolving[key] = resolution
            resolution.start()
        }
    }
}

// One service on one interface, resolved to host, port and TXT and then to addresses, each step bounded in time
private final class Resolution {
    private let name: String
    private let type: String
    private let domain: String
    private let interfaceName: String
    private let interfaceIndex: UInt32
    private var txt: [String: String]
    private let queue: DispatchQueue
    private let report: ([String: Any]) -> Void
    private let giveUp: () -> Void
    private var attempts = 0
    private var serviceRef: DNSServiceRef?
    private var addressRef: DNSServiceRef?
    private var timer: DispatchWorkItem?
    private var host = ""
    private var port = 0
    private var addresses: [String] = []
    private var finished = false

    init(
        name: String,
        type: String,
        domain: String,
        interface: NWInterface?,
        txt: [String: String],
        queue: DispatchQueue,
        report: @escaping ([String: Any]) -> Void,
        giveUp: @escaping () -> Void
    ) {
        self.name = name
        self.type = type
        self.domain = domain
        self.interfaceName = interface?.name ?? ""
        self.interfaceIndex = interface.map { UInt32($0.index) } ?? 0
        self.txt = txt
        self.queue = queue
        self.report = report
        self.giveUp = giveUp
    }

    func start() {
        attempts += 1
        var ref: DNSServiceRef?
        let context = Unmanaged.passUnretained(self).toOpaque()
        let error = DNSServiceResolve(&ref, 0, interfaceIndex, name, type, domain, resolveReply, context)
        guard error == kDNSServiceErr_NoError, let ref else {
            retryOrGiveUp()
            return
        }
        DNSServiceSetDispatchQueue(ref, queue)
        serviceRef = ref
        arm(seconds: 5) { [weak self] in self?.retryOrGiveUp() }
    }

    func resolved(error: DNSServiceErrorType, host target: String, port number: UInt16, txt record: [String: String]) {
        guard error == kDNSServiceErr_NoError, !target.isEmpty else {
            retryOrGiveUp()
            return
        }
        release(&serviceRef)
        host = target
        port = Int(number)
        if txt.isEmpty {
            txt = record
        }
        var ref: DNSServiceRef?
        let context = Unmanaged.passUnretained(self).toOpaque()
        let families = DNSServiceProtocol(kDNSServiceProtocol_IPv4 | kDNSServiceProtocol_IPv6)
        guard DNSServiceGetAddrInfo(&ref, 0, interfaceIndex, families, target, addressReply, context) == kDNSServiceErr_NoError, let ref else {
            finish()
            return
        }
        DNSServiceSetDispatchQueue(ref, queue)
        addressRef = ref
        arm(seconds: 3) { [weak self] in self?.finish() }
    }

    // The wrapper takes an IPv4 address first, so one ends the wait unless more answers are already queued
    func addressed(flags: DNSServiceFlags, error: DNSServiceErrorType, address: String?) {
        guard error == kDNSServiceErr_NoError, flags & kDNSServiceFlagsAdd != 0, let address, !address.isEmpty else { return }
        if !addresses.contains(address) {
            addresses.append(address)
        }
        if flags & kDNSServiceFlagsMoreComing == 0 && addresses.contains(where: { !$0.contains(":") }) {
            finish()
        }
    }

    // Without an address the host name goes alone, which the wrapper turns into a .local URL
    private func finish() {
        guard !finished else { return }
        finished = true
        cancel()
        report(["name": name, "interfaceName": interfaceName, "host": host, "addresses": addresses, "port": port, "txt": txt])
    }

    private func retryOrGiveUp() {
        cancel()
        if attempts < 2 {
            start()
        } else {
            finished = true
            giveUp()
        }
    }

    private func arm(seconds: Double, _ action: @escaping () -> Void) {
        timer?.cancel()
        let item = DispatchWorkItem(block: action)
        timer = item
        queue.asyncAfter(deadline: .now() + seconds, execute: item)
    }

    private func release(_ ref: inout DNSServiceRef?) {
        if let current = ref {
            DNSServiceRefDeallocate(current)
        }
        ref = nil
    }

    func cancel() {
        timer?.cancel()
        timer = nil
        release(&serviceRef)
        release(&addressRef)
    }
}

private let resolveReply: DNSServiceResolveReply = { _, _, _, error, _, host, port, txtLength, txtRecord, context in
    guard let context else { return }
    let resolution = Unmanaged<Resolution>.fromOpaque(context).takeUnretainedValue()
    resolution.resolved(
        error: error,
        host: host.map { String(cString: $0) } ?? "",
        port: UInt16(bigEndian: port),
        txt: txtDictionary(txtRecord, txtLength)
    )
}

private let addressReply: DNSServiceGetAddrInfoReply = { _, flags, _, error, _, address, _, context in
    guard let context else { return }
    let resolution = Unmanaged<Resolution>.fromOpaque(context).takeUnretainedValue()
    resolution.addressed(flags: flags, error: error, address: address.flatMap(numericHost))
}

// Scoped IPv6 addresses lose their zone, which no URL can carry
private func numericHost(_ address: UnsafePointer<sockaddr>) -> String? {
    var buffer = [CChar](repeating: 0, count: Int(NI_MAXHOST))
    guard getnameinfo(address, socklen_t(address.pointee.sa_len), &buffer, socklen_t(buffer.count), nil, 0, NI_NUMERICHOST) == 0 else {
        return nil
    }
    return String(cString: buffer).split(separator: "%", maxSplits: 1).first.map(String.init)
}

// TXT data is a run of length-prefixed key=value strings
private func txtDictionary(_ bytes: UnsafePointer<UInt8>?, _ length: UInt16) -> [String: String] {
    guard let bytes else { return [:] }
    var result: [String: String] = [:]
    var offset = 0
    let total = Int(length)
    while offset < total {
        let size = Int(bytes[offset])
        offset += 1
        guard offset + size <= total else { break }
        let entry = String(decoding: UnsafeBufferPointer(start: bytes + offset, count: size), as: UTF8.self)
        offset += size
        let parts = entry.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
        if let key = parts.first, !key.isEmpty {
            result[String(key).lowercased()] = parts.count > 1 ? String(parts[1]) : ""
        }
    }
    return result
}
