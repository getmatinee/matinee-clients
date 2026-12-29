// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module MatineeMediaPlayer, the JS face of MatineeMediaService and its session store

package ch.matinee.mobile.media

import expo.modules.core.arguments.ReadableArguments
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MediaPlayerModule : Module() {
  private var bridge: MediaPlayerBridge? = null

  private val player: MediaPlayerBridge
    get() = bridge ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("MatineeMediaPlayer")

    Events("state", "queue", "sleepElapsed", "favorite")

    OnCreate {
      val context = appContext.reactContext ?: return@OnCreate
      bridge = MediaPlayerBridge(context) { event, body -> sendEvent(event, body) }
    }

    OnDestroy {
      bridge?.release()
      bridge = null
    }

    AsyncFunction("setQueue") { tracks: List<Map<String, Any?>>, startIndex: Int, startTimeSeconds: Double, paused: Boolean ->
      player.setQueue(tracks, startIndex, startTimeSeconds, paused)
    }

    AsyncFunction("play") { player.play() }

    AsyncFunction("pause") { player.pause() }

    AsyncFunction("stop") { promise: Promise ->
      player.stop { promise.resolve(null) }
    }

    AsyncFunction("seek") { positionSeconds: Double -> player.seek(positionSeconds) }

    AsyncFunction("skipTo") { index: Int, restart: Boolean -> player.skipTo(index, restart) }

    AsyncFunction("setRepeatMode") { mode: String -> player.setRepeatMode(mode) }

    AsyncFunction("setShuffleMode") { mode: String -> player.setShuffleMode(mode) }

    AsyncFunction("setPlaybackRate") { rate: Double -> player.setPlaybackRate(rate.toFloat()) }

    AsyncFunction("setVolume") { volume: Double, muted: Boolean -> player.setVolume(volume, muted) }

    AsyncFunction("setGain") { factor: Double -> player.setGain(factor) }

    AsyncFunction("setFavorite") { favorite: Boolean? -> player.setFavorite(favorite) }

    AsyncFunction("setSleepTimer") { kind: String, endsAt: Double -> player.setSleepTimer(kind, endsAt.toLong()) }

    AsyncFunction("setQuality") { quality: String -> player.setQuality(quality) }

    AsyncFunction("getState") { promise: Promise ->
      player.getState { snapshot -> promise.resolve(snapshot) }
    }

    AsyncFunction("rememberedPosition") { albumId: String -> player.rememberedPosition(albumId) }

    // Expo converts a Map argument with a converter that throws on a null nested in kids, and a record cannot tell a kids key sent as null from one never sent
    AsyncFunction("setSessionContext") { context: ReadableArguments -> player.setSessionContext(context) }

    AsyncFunction("clearSessionContext") { player.clearSessionContext() }

    AsyncFunction("legacySession") { player.legacySession() }

    AsyncFunction("readSecureToken") { player.readSecureToken() }
  }
}
