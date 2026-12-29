// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

import AudioToolbox
import AVFoundation
import ExpoModulesCore
import VideoToolbox

public class CodecSupportModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CodecSupport")

    Function("getDecodableVideoCodecs") { () -> [String] in
      var codecs = ["h264"]
      if VTIsHardwareDecodeSupported(kCMVideoCodecType_HEVC) {
        codecs.append("hevc")
      }
      return codecs
    }

    Function("getDecodableAudioCodecs") { () -> [String] in
      decodableAudioCodecs()
    }

    // AVFoundation has no Matroska demuxer, so an Apple device only ever direct-plays the mp4 family
    Function("getSupportedContainers") { () -> [String] in
      ["mp4"]
    }

    Function("getVideoLimits") { () -> [String] in
      videoLimits()
    }
  }

  // Codec, size, frame rate, bits per color and HDR. Every supported device decodes 4K except the Apple TV HD, and AVPlayer opens no VP9 file
  private func videoLimits() -> [String] {
    var system = utsname()
    uname(&system)
    let machine = withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    guard machine != "AppleTV5,3" else { return [] }
    let hdr = AVPlayer.eligibleForHDRPlayback ? ":hdr" : ""
    var limits = ["h264:3840x2160:30:8", "h264:2160x3840:30:8"]
    if VTIsHardwareDecodeSupported(kCMVideoCodecType_HEVC) {
      limits += ["hevc:3840x2160:60:10\(hdr)", "hevc:2160x3840:60:10\(hdr)"]
    }
    if VTIsHardwareDecodeSupported(kCMVideoCodecType_AV1) {
      limits += ["av1:3840x2160:60:10\(hdr)", "av1:2160x3840:60:10\(hdr)"]
    }
    return limits
  }

  // Asks AudioToolbox rather than assuming a codec set per tvOS version
  private func decodableAudioCodecs() -> [String] {
    let names: [AudioFormatID: String] = [
      kAudioFormatMPEG4AAC: "aac",
      kAudioFormatAC3: "ac3",
      kAudioFormatEnhancedAC3: "eac3",
      kAudioFormatAppleLossless: "alac",
      kAudioFormatFLAC: "flac",
      kAudioFormatMPEGLayer3: "mp3",
      kAudioFormatOpus: "opus",
    ]
    var size: UInt32 = 0
    guard AudioFormatGetPropertyInfo(kAudioFormatProperty_DecodeFormatIDs, 0, nil, &size) == noErr else {
      return ["aac"]
    }
    var ids = [AudioFormatID](repeating: 0, count: Int(size) / MemoryLayout<AudioFormatID>.size)
    guard AudioFormatGetProperty(kAudioFormatProperty_DecodeFormatIDs, 0, nil, &size, &ids) == noErr else {
      return ["aac"]
    }
    var codecs = ["aac"]
    for id in ids {
      if let name = names[id], !codecs.contains(name) {
        codecs.append(name)
      }
    }
    return codecs
  }
}
