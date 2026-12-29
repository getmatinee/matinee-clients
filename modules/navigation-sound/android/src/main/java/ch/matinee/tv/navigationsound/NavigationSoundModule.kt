// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Plays Android's directional sound for the D-pad presses a scrolling list consumes before the system sees them

package ch.matinee.tv.navigationsound

import android.os.Build
import android.view.KeyEvent
import android.view.SoundEffectConstants
import android.view.View
import android.view.Window
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NavigationSoundModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NavigationSound")

    Function("start") { install() }

    // Each recreated activity brings a fresh window whose callback is not ours yet
    OnActivityEntersForeground { install() }
  }

  private fun install() {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      val window = activity.window ?: return@runOnUiThread
      val inner = window.callback ?: return@runOnUiThread
      if (inner !is NavigationSoundCallback) window.callback = NavigationSoundCallback(inner, window)
    }
  }
}

// Only consumed keys sound here, because the system sounds every other move itself
private class NavigationSoundCallback(
  private val inner: Window.Callback,
  private val window: Window,
) : Window.Callback by inner {
  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    val direction = if (event.action == KeyEvent.ACTION_DOWN) focusDirection(event.keyCode) else null
    val before = if (direction != null) window.currentFocus else null
    val handled = inner.dispatchKeyEvent(event)
    if (direction != null && handled) {
      val after = window.currentFocus
      if (after != null && after !== before) window.decorView.playSoundEffect(soundFor(direction, event.repeatCount > 0))
    }
    return handled
  }
}

private fun focusDirection(keyCode: Int): Int? = when (keyCode) {
  KeyEvent.KEYCODE_DPAD_UP -> View.FOCUS_UP
  KeyEvent.KEYCODE_DPAD_DOWN -> View.FOCUS_DOWN
  KeyEvent.KEYCODE_DPAD_LEFT -> View.FOCUS_LEFT
  KeyEvent.KEYCODE_DPAD_RIGHT -> View.FOCUS_RIGHT
  else -> null
}

private fun soundFor(direction: Int, repeating: Boolean): Int =
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
    SoundEffectConstants.getConstantForFocusDirection(direction, repeating)
  } else {
    @Suppress("DEPRECATION")
    SoundEffectConstants.getContantForFocusDirection(direction)
  }
