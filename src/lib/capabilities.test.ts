// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The cases that matter are a missing module, a probe that throws and an empty answer

import assert from 'node:assert/strict'
import test from 'node:test'

import { readCapabilities } from './capabilities.ts'

const legacy = { video_codecs: ['h264'], audio_codecs: ['aac'], containers: ['mp4'], hls_audio_codecs: [], video_limits: [] }

test('a missing native module leaves the legacy set', () => {
  assert.deepEqual(readCapabilities(null), legacy)
})

test('one call throwing does not cost the other two', () => {
  const caps = readCapabilities({
    getDecodableVideoCodecs: () => ['h264', 'hevc'],
    getDecodableAudioCodecs: () => {
      throw new Error('OEM build refused')
    },
    getSupportedContainers: () => ['mp4', 'mkv'],
    getVideoLimits: () => [],
  })
  assert.deepEqual(caps.video_codecs, ['h264', 'hevc'])
  assert.deepEqual(caps.audio_codecs, ['aac'])
  assert.deepEqual(caps.containers, ['mp4', 'mkv'])
})

test('an empty answer is read as no answer', () => {
  const caps = readCapabilities({
    getDecodableVideoCodecs: () => [],
    getDecodableAudioCodecs: () => [],
    getSupportedContainers: () => [],
    getVideoLimits: () => [],
  })
  assert.deepEqual(caps, legacy)
})

test('a full answer is passed through untouched', () => {
  const caps = readCapabilities({
    getDecodableVideoCodecs: () => ['h264', 'hevc', 'av1'],
    getDecodableAudioCodecs: () => ['aac', 'ac3', 'eac3', 'dts'],
    getSupportedContainers: () => ['mp4', 'mkv', 'webm', 'mpegts'],
    getVideoLimits: () => [],
  })
  assert.deepEqual(caps.audio_codecs, ['aac', 'ac3', 'eac3', 'dts'])
  assert.ok(caps.containers.includes('mkv'), 'the TV must be able to demux mkv')
})

test('an HLS session is offered the Dolby codecs the device decodes, and nothing a transport stream of HLS does not carry', () => {
  const report = (audio: string[]) => readCapabilities({
    getDecodableVideoCodecs: () => ['h264'],
    getDecodableAudioCodecs: () => audio,
    getSupportedContainers: () => ['mp4'],
    getVideoLimits: () => [],
  }).hls_audio_codecs
  assert.deepEqual(report(['aac', 'eac3', 'dts', 'truehd', 'ac3']), ['ac3', 'eac3'])
  assert.deepEqual(report(['aac', 'ac3', 'flac']), ['ac3'])
  assert.deepEqual(report(['aac', 'dts', 'opus']), [])
})

test('the limits of the decoders reach the server as the device spells them', () => {
  const report = (getVideoLimits: () => string[]) => readCapabilities({
    getDecodableVideoCodecs: () => ['h264', 'av1'],
    getDecodableAudioCodecs: () => ['aac'],
    getSupportedContainers: () => ['mp4'],
    getVideoLimits,
  }).video_limits
  assert.deepEqual(report(() => ['av1:3840x2160:60:10']), ['av1:3840x2160:60:10'])
  assert.deepEqual(report(() => { throw new Error('an older native build') }), [])
})
