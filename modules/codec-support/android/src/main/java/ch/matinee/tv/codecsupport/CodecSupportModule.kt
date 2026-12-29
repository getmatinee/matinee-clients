// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Reports hardware decoding and direct audio playback capabilities

package ch.matinee.tv.codecsupport

import android.content.Context
import android.hardware.display.DisplayManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.media.MediaCodecInfo
import android.media.MediaCodecInfo.CodecProfileLevel
import android.media.MediaCodecList
import android.os.Build
import android.view.Display
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CodecSupportModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CodecSupport")

    Function("getDecodableVideoCodecs") {
      decodableVideoCodecs()
    }

    Function("getDecodableAudioCodecs") {
      decodableAudioCodecs()
    }

    // media3 ships these extractors on every device, and FLV stays out because its extractor cannot seek
    Function("getSupportedContainers") {
      listOf("mp4", "mkv", "webm", "mpegts", "avi", "ogg")
    }

    Function("getVideoLimits") {
      videoLimits(screenShowsHdr())
    }
  }

  // The screen behind the HDMI cable, on a box or a stick
  private fun screenShowsHdr(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      return false
    }
    val displays = appContext.reactContext?.getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager
    return displays?.getDisplay(Display.DEFAULT_DISPLAY)?.isHdr == true
  }

  // Decoders plus sink passthrough, since a box wired to an AVR plays formats it cannot decode
  private fun decodableAudioCodecs(): List<String> {
    val codecs = linkedSetOf("aac")
    val probes = linkedMapOf(
      "audio/ac3" to "ac3",
      "audio/eac3" to "eac3",
      "audio/eac3-joc" to "eac3",
      "audio/vnd.dts" to "dts",
      "audio/vnd.dts.hd" to "dts",
      "audio/true-hd" to "truehd",
      "audio/flac" to "flac",
      "audio/opus" to "opus",
      "audio/vorbis" to "vorbis",
      "audio/mpeg" to "mp3",
      "audio/alac" to "alac",
      "audio/raw" to "pcm",
    )
    try {
      val infos = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
      for ((mime, name) in probes) {
        val supported = infos.any { info ->
          !info.isEncoder && info.supportedTypes.any { it.equals(mime, ignoreCase = true) }
        }
        if (supported) {
          codecs.add(name)
        }
      }
      codecs.addAll(passthroughAudioCodecs())
    } catch (e: Exception) {
      return listOf("aac")
    }
    return codecs.toList()
  }

  private fun passthroughAudioCodecs(): List<String> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      return emptyList()
    }
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
      .build()
    val encodings = linkedMapOf(
      AudioFormat.ENCODING_AC3 to "ac3",
      AudioFormat.ENCODING_E_AC3 to "eac3",
      AudioFormat.ENCODING_E_AC3_JOC to "eac3",
      AudioFormat.ENCODING_DTS to "dts",
      AudioFormat.ENCODING_DTS_HD to "dts",
      AudioFormat.ENCODING_DOLBY_TRUEHD to "truehd",
    )
    val out = mutableListOf<String>()
    for ((encoding, name) in encodings) {
      val format = AudioFormat.Builder()
        .setEncoding(encoding)
        .setSampleRate(48000)
        .setChannelMask(AudioFormat.CHANNEL_OUT_5POINT1)
        .build()
      val supported = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        AudioManager.getDirectPlaybackSupport(format, attributes) != AudioManager.DIRECT_PLAYBACK_NOT_SUPPORTED
      } else {
        @Suppress("DEPRECATION")
        AudioTrack.isDirectPlaybackSupported(format, attributes)
      }
      if (supported) {
        out.add(name)
      }
    }
    return out
  }

  // What a hardware decoder keeps up with, as codec, size, frame rate, bits per color and HDR. The software decoders of Android drop frames on a TV stick
  private fun videoLimits(hdrScreen: Boolean): List<String> {
    val codecs = linkedMapOf(
      "video/avc" to ("h264" to emptyList()),
      "video/hevc" to ("hevc" to listOf(CodecProfileLevel.HEVCProfileMain10, CodecProfileLevel.HEVCProfileMain10HDR10, CodecProfileLevel.HEVCProfileMain10HDR10Plus)),
      "video/av01" to ("av1" to listOf(CodecProfileLevel.AV1ProfileMain10, CodecProfileLevel.AV1ProfileMain10HDR10, CodecProfileLevel.AV1ProfileMain10HDR10Plus)),
      "video/x-vnd.on2.vp9" to ("vp9" to listOf(CodecProfileLevel.VP9Profile2, CodecProfileLevel.VP9Profile2HDR)),
    )
    val sizes = listOf(1920 to 1080, 2560 to 1440, 3840 to 2160).flatMap { (long, short) -> listOf(long to short, short to long) }
    val decoders = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { !it.isEncoder && runsInHardware(it) }
    val limits = linkedSetOf<String>()
    for ((mime, codec) in codecs) {
      val (name, tenBitProfiles) = codec
      for (info in decoders) {
        if (info.supportedTypes.none { it.equals(mime, ignoreCase = true) }) continue
        val capabilities = info.getCapabilitiesForType(mime)
        val video = capabilities.videoCapabilities ?: continue
        val depth = if (capabilities.profileLevels.any { it.profile in tenBitProfiles }) 10 else 8
        for ((width, height) in sizes) {
          val rate = listOf(60, 30).firstOrNull { video.areSizeAndRateSupported(width, height, it.toDouble()) } ?: continue
          limits.add("$name:${width}x$height:$rate:$depth" + if (hdrScreen && depth == 10) ":hdr" else "")
        }
      }
    }
    return limits.toList()
  }

  private fun runsInHardware(info: MediaCodecInfo): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      return info.isHardwareAccelerated
    }
    return listOf("omx.google.", "omx.ffmpeg.", "c2.android.", "c2.google.").none { info.name.lowercase().startsWith(it) }
  }

  private fun decodableVideoCodecs(): List<String> {
    val codecs = mutableListOf("h264")
    val probes = linkedMapOf(
      "video/hevc" to "hevc",
      "video/av01" to "av1",
      "video/x-vnd.on2.vp9" to "vp9",
    )
    val infos = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
    for ((mime, name) in probes) {
      val supported = infos.any { info ->
        !info.isEncoder && info.supportedTypes.any { it.equals(mime, ignoreCase = true) }
      }
      if (supported) {
        codecs.add(name)
      }
    }
    return codecs
  }
}
