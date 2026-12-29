// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Picks the skip prompt the video player offers from the detected recap, intro and outro segments

interface SegmentMarker {
  start: number
  end: number
}

export interface PlaybackMarkers {
  recap: SegmentMarker | null
  intro: SegmentMarker | null
  outro: SegmentMarker | null
}

type SkipPrompt = 'recap' | 'intro' | 'outro'

// Recap wins over intro and both over the outro, in the order the web player checks them
export function activeSkipPrompt(markers: PlaybackMarkers | null, position: number, duration: number): SkipPrompt | null {
  if (duration <= 0) return null
  const { recap, intro, outro } = markers ?? {}
  if (recap && position >= recap.start && position < recap.end - 1) return 'recap'
  if (intro && position >= intro.start && position < intro.end - 1) return 'intro'
  if (outro && position >= outro.start && position < Math.min(outro.end, duration)) return 'outro'
  return null
}
