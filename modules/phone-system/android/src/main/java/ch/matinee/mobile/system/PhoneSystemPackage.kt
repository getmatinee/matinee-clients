// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Process-wide hooks of the phone-system module, the cookie store of the HTTP clients and the activity's home orientation

package ch.matinee.mobile.system

import android.app.Activity
import android.app.Application
import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration
import android.os.Bundle
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

class PhoneSystemPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(HttpCookies())

  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(HomeOrientation())
}

// Runs before the first React instance builds its HTTP clients
private class HttpCookies : ApplicationLifecycleListener {
  override fun onCreate(application: Application) {
    MemoryCookieJar.install()
  }
}

private class HomeOrientation : ReactActivityLifecycleListener {
  private var callbacks: ComponentCallbacks? = null

  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    val configuration = activity.resources.configuration
    if ((configuration.uiMode and Configuration.UI_MODE_TYPE_MASK) == Configuration.UI_MODE_TYPE_TELEVISION) {
      return
    }
    OrientationLock.applyHome(activity, configuration.smallestScreenWidthDp)
    // Folding or unfolding crosses the tablet width, but the player's landscape lock must survive it
    val watcher = object : ComponentCallbacks {
      override fun onConfigurationChanged(newConfig: Configuration) {
        if (OrientationLock.isHomeOrientation(activity.requestedOrientation)) {
          OrientationLock.applyHome(activity, newConfig.smallestScreenWidthDp)
        }
      }

      @Deprecated("Deprecated in Java")
      override fun onLowMemory() {}
    }
    activity.registerComponentCallbacks(watcher)
    callbacks = watcher
  }

  override fun onDestroy(activity: Activity) {
    callbacks?.let { activity.unregisterComponentCallbacks(it) }
    callbacks = null
  }
}
