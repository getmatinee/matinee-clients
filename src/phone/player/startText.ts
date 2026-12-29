// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the player says while a stream waits for its first picture and once the picture never came

// Direct play waits for the network alone, so only a stream the server converts names the conversion. Null leaves the spinner without words
export function waitingKey({ hls, slow, pictured }: { hls: boolean; slow: boolean; pictured: boolean }): string | null {
  return hls && slow && !pictured ? 'player.converting' : null
}

// Some decoders play the sound without ever announcing a picture, and the cover must not hide the player for good then
export const PICTURE_DUE_SECONDS = 2

// Adds up what played so far. The jump to the resume point is no playback
export function secondsHeard(heard: number, from: number, to: number): number {
  const step = to - from
  return step > 0 && step <= PICTURE_DUE_SECONDS ? heard + step : heard
}

// Without the server nothing says that the conversion is at fault
export function giveUpKey(hls: boolean, online: boolean): string {
  return hls && online ? 'player.transcodeFailed' : 'player.startFailed'
}
