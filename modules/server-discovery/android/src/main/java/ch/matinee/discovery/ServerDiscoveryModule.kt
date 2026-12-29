// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module MatineeServerDiscovery, browsing for _matinee._tcp with the system's NsdManager, which needs no permission beyond the network

package ch.matinee.discovery

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ServerDiscoveryModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var manager: NsdManager? = null
  private var listener: NsdManager.DiscoveryListener? = null
  private val pending = ArrayDeque<NsdServiceInfo>()
  private var resolving = false

  override fun definition() = ModuleDefinition {
    Name("MatineeServerDiscovery")

    Events("onServiceFound", "onServiceLost")

    AsyncFunction("startBrowsing") {
      main.post { start() }
    }

    AsyncFunction("stopBrowsing") {
      main.post { stop() }
    }

    OnDestroy {
      main.post { stop() }
    }
  }

  private fun start() {
    if (listener != null) return
    val context = appContext.reactContext ?: return
    val nsd = context.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return
    val discovery = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(serviceType: String) {}

      override fun onDiscoveryStopped(serviceType: String) {}

      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
        Log.w(TAG, "Could not browse the network, error $errorCode")
        main.post { if (listener === this) listener = null }
      }

      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}

      override fun onServiceFound(info: NsdServiceInfo) {
        main.post { enqueue(info) }
      }

      override fun onServiceLost(info: NsdServiceInfo) {
        sendEvent("onServiceLost", mapOf("name" to info.serviceName, "interfaceName" to ""))
      }
    }
    manager = nsd
    listener = discovery
    try {
      nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discovery)
    } catch (error: RuntimeException) {
      Log.w(TAG, "Could not browse the network", error)
      listener = null
    }
  }

  private fun stop() {
    val discovery = listener ?: return
    listener = null
    pending.clear()
    try {
      manager?.stopServiceDiscovery(discovery)
    } catch (error: RuntimeException) {
      Log.w(TAG, "Could not stop browsing", error)
    }
  }

  // Android before 14 resolves one service at a time and refuses a second request while one runs
  private fun enqueue(info: NsdServiceInfo) {
    if (listener == null) return
    pending.removeAll { it.serviceName == info.serviceName }
    pending.addLast(info)
    resolveNext()
  }

  @Suppress("DEPRECATION")
  private fun resolveNext() {
    if (resolving || listener == null) return
    val nsd = manager ?: return
    val next = pending.removeFirstOrNull() ?: return
    resolving = true
    nsd.resolveService(next, object : NsdManager.ResolveListener {
      override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) {
        main.post {
          resolving = false
          if (errorCode == NsdManager.FAILURE_ALREADY_ACTIVE) pending.addLast(info)
          resolveNext()
        }
      }

      override fun onServiceResolved(info: NsdServiceInfo) {
        found(info)
        main.post {
          resolving = false
          resolveNext()
        }
      }
    })
  }

  @Suppress("DEPRECATION")
  private fun found(info: NsdServiceInfo) {
    val addresses = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      info.hostAddresses.mapNotNull { it.hostAddress }
    } else {
      listOfNotNull(info.host?.hostAddress)
    }
    val txt = info.attributes.mapValues { (_, value) -> value?.toString(Charsets.UTF_8) ?: "" }
    sendEvent(
      "onServiceFound",
      mapOf(
        "name" to info.serviceName,
        "interfaceName" to "",
        "host" to (addresses.firstOrNull() ?: ""),
        "addresses" to addresses,
        "port" to info.port,
        "txt" to txt,
      ),
    )
  }

  private companion object {
    const val TAG = "MatineeDiscovery"
    const val SERVICE_TYPE = "_matinee._tcp"
  }
}
