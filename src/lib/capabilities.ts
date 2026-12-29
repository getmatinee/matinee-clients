// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Reads the native codec report into the block the server expects, apart from the module so it tests without a native runtime

export interface ClientCapabilities {
  video_codecs: string[]
  audio_codecs: string[]
  containers: string[]
  hls_audio_codecs: string[]
  video_limits: string[]
}

export interface CodecSupportNative {
  getDecodableVideoCodecs(): string[]
  getDecodableAudioCodecs(): string[]
  getSupportedContainers(): string[]
  getVideoLimits(): string[]
}

const BASELINE: ClientCapabilities = { video_codecs: ['h264'], audio_codecs: ['aac'], containers: ['mp4'], hls_audio_codecs: [], video_limits: [] }

// The two codecs an HLS session can hand on untouched, which the players of both platforms take from a transport stream
const HLS_COPY_CODECS = ['ac3', 'eac3']

// Without the native module the device claims what every client plays, and a probe that fails costs only its own list
export function readCapabilities(module: CodecSupportNative | null): ClientCapabilities {
  if (!module) return BASELINE
  const audio = readList(() => module.getDecodableAudioCodecs(), BASELINE.audio_codecs)
  return {
    video_codecs: readList(() => module.getDecodableVideoCodecs(), BASELINE.video_codecs),
    audio_codecs: audio,
    containers: readList(() => module.getSupportedContainers(), BASELINE.containers),
    hls_audio_codecs: HLS_COPY_CODECS.filter((codec) => audio.includes(codec)),
    video_limits: readList(() => module.getVideoLimits(), BASELINE.video_limits),
  }
}

function readList(read: () => string[], fallback: string[]): string[] {
  try {
    const values = read()
    return values && values.length > 0 ? values : fallback
  } catch {
    return fallback
  }
}
