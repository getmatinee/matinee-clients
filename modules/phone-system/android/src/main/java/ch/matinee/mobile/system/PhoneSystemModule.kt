// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module for orientation, screen pinning, navigation bar buttons and network changes

package ch.matinee.mobile.system

import android.app.Activity
import android.app.ActivityManager
import android.content.pm.ActivityInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import android.view.ViewTreeObserver
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest
import java.security.SecureRandom

class PhoneSystemModule : Module() {
  private var pinning: ScreenPinningController? = null
  private var pinnedActivity: Activity? = null
  private var focusListener: ViewTreeObserver.OnWindowFocusChangeListener? = null
  private var networkWatch: ConnectivityManager.NetworkCallback? = null
  private val main = Handler(Looper.getMainLooper())

  private val activity: Activity
    get() = appContext.currentActivity ?: throw Exceptions.MissingActivity()

  override fun definition() = ModuleDefinition {
    Name("MatineePhoneSystem")

    Events("networkChange")

    OnStartObserving("networkChange") {
      watchNetwork()
    }

    OnStopObserving("networkChange") {
      unwatchNetwork()
    }

    AsyncFunction("lockLandscape") {
      activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("lockPortrait") {
      val current = activity
      OrientationLock.applyHome(current, current.resources.configuration.smallestScreenWidthDp)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("unlockOrientation") {
      activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }.runOnQueue(Queues.MAIN)

    // React Native sets the button colour of the transparent navigation bar once from the system theme, so the app's palette sets it again
    AsyncFunction("setNavigationBarStyle") { dark: Boolean ->
      val window = activity.window
      WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = !dark
    }.runOnQueue(Queues.MAIN)

    // False when Android refused to show its confirmation, which leaves the controls lock in charge alone
    AsyncFunction("requestPinning") {
      try {
        controller().request().active()
      } catch (error: RuntimeException) {
        Log.w(TAG, "Could not pin the screen", error)
        false
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("releasePinning") {
      pinning?.release()
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("isPinned") {
      activity.getSystemService(ActivityManager::class.java).lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
    }.runOnQueue(Queues.MAIN)

    // The challenge is the base64url SHA-256 of the verifier, which the server checks when the sign-in returns
    AsyncFunction("signInSecret") {
      val flags = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
      val verifier = Base64.encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) }, flags)
      val digest = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII))
      mapOf("verifier" to verifier, "challenge" to Base64.encodeToString(digest, flags))
    }

    OnActivityEntersForeground {
      pinning?.resume()
    }

    OnActivityEntersBackground {
      pinning?.pause()
    }

    OnActivityDestroys {
      dropPinning()
    }

    // The JS runtime is reloading with no player open, so a pin it left behind goes too
    OnDestroy {
      unwatchNetwork()
      main.post { dropPinning() }
    }
  }

  private fun connectivity(): ConnectivityManager? =
    appContext.reactContext?.getSystemService(ConnectivityManager::class.java)

  private fun watchNetwork() {
    if (networkWatch != null) return
    val callback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) = sendEvent("networkChange")
      override fun onLost(network: Network) = sendEvent("networkChange")
    }
    try {
      connectivity()?.registerDefaultNetworkCallback(callback) ?: return
      networkWatch = callback
    } catch (error: RuntimeException) {
      Log.w(TAG, "Could not watch the network", error)
    }
  }

  private fun unwatchNetwork() {
    val callback = networkWatch ?: return
    networkWatch = null
    try {
      connectivity()?.unregisterNetworkCallback(callback)
    } catch (error: RuntimeException) {
      Log.w(TAG, "Could not stop watching the network", error)
    }
  }

  // One controller per activity, created on the first request while the player is in front
  private fun controller(): ScreenPinningController {
    val current = activity
    pinning?.let { if (pinnedActivity === current) return it }
    dropPinning()
    val created = ScreenPinningController(current, main) {}
    val listener = ViewTreeObserver.OnWindowFocusChangeListener { focused -> created.windowFocusChanged(focused) }
    current.window.decorView.viewTreeObserver.addOnWindowFocusChangeListener(listener)
    if ((current as? LifecycleOwner)?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED) == true) {
      created.resume()
    }
    pinning = created
    pinnedActivity = current
    focusListener = listener
    return created
  }

  private fun dropPinning() {
    val listener = focusListener
    if (listener != null) {
      pinnedActivity?.window?.decorView?.viewTreeObserver?.removeOnWindowFocusChangeListener(listener)
    }
    pinning?.destroy()
    pinning = null
    pinnedActivity = null
    focusListener = null
  }

  private companion object {
    const val TAG = "MatineePhoneSystem"
  }
}
