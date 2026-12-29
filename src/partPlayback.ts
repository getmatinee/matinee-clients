// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Plays the parts of a film as one title, from the Play button to the seek bar and the part handover

import { summarizePartsPlayback, type MediaPart, type PartPlaybackState, type PartTimeline } from './partTimeline'

// Play opens the part holding the stored position, and a film counts as watched only once every part is
export function titlePlayback(parts: MediaPart[], states: PartPlaybackState[]) {
  const summary = summarizePartsPlayback(parts, states)
  const watched = Boolean(summary?.watched)
  return {
    fileId: summary?.resumeFileId ?? parts[0]?.id,
    watched,
    resuming: !watched && (summary?.progress_percent ?? 0) > 0,
    remainingSeconds: summary?.remainingSeconds,
  }
}

export function toTimeline(timeline: PartTimeline, fileId: string, position: number, duration: number) {
  const index = timeline.indexOf(fileId)
  if (!timeline.multiPart || index < 0) return { position, duration }
  return {
    position: timeline.globalTimeOf(index, position),
    duration: timeline.duration > 0 ? timeline.duration : duration,
  }
}

export function fromTimeline(timeline: PartTimeline, fileId: string, seconds: number) {
  if (!timeline.multiPart || timeline.indexOf(fileId) < 0) return { fileId, localTime: seconds }
  const target = timeline.locate(seconds)
  return { fileId: timeline.partAt(target.index)?.id ?? fileId, localTime: target.localTime }
}

// Undefined for a file outside the parts, rather than the first part
export function partAfter(timeline: PartTimeline, fileId: string): string | undefined {
  const index = timeline.indexOf(fileId)
  return index >= 0 ? timeline.partAt(index + 1)?.id : undefined
}
