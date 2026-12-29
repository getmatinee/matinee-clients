// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// What the device alone knows of a downloaded file, which the pages show while the server is out of reach

import { downloadProgress, type KnownProgress } from '../../offline'
import { getQueuedProgress } from '../../progressQueue'

// The unsent report comes first, the order the player resumes in
export async function deviceProgress(mediaFileId: string): Promise<KnownProgress | null> {
  const queued = await getQueuedProgress(mediaFileId).catch(() => undefined)
  if (queued) {
    const at = Date.parse(queued.client_timestamp)
    return { media_file_id: mediaFileId, current_time_seconds: queued.current_time_seconds, watched: queued.watched, at: Number.isFinite(at) ? at : 0 }
  }
  return (await downloadProgress(mediaFileId).catch(() => undefined)) ?? null
}

export async function deviceProgressOf(mediaFileIds: string[]): Promise<Record<string, KnownProgress | null>> {
  const known = await Promise.all(mediaFileIds.map(deviceProgress))
  return Object.fromEntries(mediaFileIds.map((id, index) => [id, known[index]]))
}
