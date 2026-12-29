// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The chapters of every part of a film on the player's one seek bar, and of a single file on its own timeline

import { timelineChapters, type Chapter, type TimelineChapter } from '../../chapters'
import type { PartTimeline } from '../../partTimeline'

// Parts whose chapters have not arrived yet add none, so the list grows as the parts answer
export function playerChapters(timeline: PartTimeline, currentFileId: string, byFile: Readonly<Record<string, Chapter[]>>): TimelineChapter[] {
  if (!timeline.multiPart || timeline.indexOf(currentFileId) < 0) {
    return timelineChapters([{ fileId: currentFileId, offset: 0, chapters: byFile[currentFileId] ?? [] }])
  }
  return timelineChapters(timeline.parts.map((part, index) => ({ fileId: part.id, offset: timeline.offsetOf(index), chapters: byFile[part.id] ?? [] })))
}
