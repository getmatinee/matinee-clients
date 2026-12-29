// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module MatineeSetupServer on Android TV, the phone setup page on the home network address of the TV

package ch.matinee.tv.setupserver

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.Inet4Address
import java.net.NetworkInterface
import java.security.SecureRandom

class SetupServerModule : Module() {
  private var server: SetupHttpServer? = null

  override fun definition() = ModuleDefinition {
    Name("MatineeSetupServer")

    Events("onRequest")

    AsyncFunction("start") { options: Map<String, Any?> ->
      stopServer()
      val page = options["page"] as? String ?: throw CodedException("ERR_SETUP_PAGE", "The setup page is missing", null)
      val address = lanIpv4() ?: throw CodedException("ERR_NO_LAN", "The TV has no address on a local network", null)
      val next = SetupHttpServer(page, newNonce()) { id, body ->
        sendEvent("onRequest", mapOf("id" to id, "body" to body))
      }
      next.start()
      server = next
      mapOf("url" to "http://$address:${next.port}/s/${next.nonce}")
    }

    AsyncFunction("respond") { id: String, status: Int, body: String ->
      server?.respond(id, status, body)
    }

    AsyncFunction("stop") {
      stopServer()
    }

    OnDestroy {
      stopServer()
    }
  }

  private fun stopServer() {
    server?.stop()
    server = null
  }

  // 128 random bits as 32 hex digits, so the path cannot be guessed from the network
  private fun newNonce(): String {
    val bytes = ByteArray(16)
    SecureRandom().nextBytes(bytes)
    return bytes.joinToString("") { "%02x".format(it) }
  }

  // Wi-Fi and Ethernet first, so a VPN tunnel never becomes the address the phone is sent to
  private fun lanIpv4(): String? {
    val candidates = NetworkInterface.getNetworkInterfaces().toList()
      .filter { it.isUp && !it.isLoopback && !it.isVirtual }
      .flatMap { nic -> nic.inetAddresses.toList().map { nic.name to it } }
      .filter { (_, address) -> address is Inet4Address && address.isSiteLocalAddress }
    val preferred = candidates.firstOrNull { (name, _) ->
      name.startsWith("wlan") || name.startsWith("eth") || name.startsWith("en")
    }
    return (preferred ?: candidates.firstOrNull())?.second?.hostAddress
  }
}
