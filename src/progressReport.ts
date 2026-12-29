// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sends playback progress and queues it when the server gives no answer

import { currentConnection, request, type PlaybackVerdict } from './api'
import { apiErrorStatus } from './apiError'
import { markServerUnreachable } from './connectivity'
import { queueProgress } from './progressQueue'
import { permanentRejection } from './progressQueueCore'

export function reportProgress(
  mediaFileId: string,
  currentTimeSeconds: number,
  watched: boolean,
  opts?: { paused?: boolean; stopped?: boolean; attemptId?: string },
): Promise<PlaybackVerdict | null> {
  const active = currentConnection()
  if (!active) return Promise.resolve(null)
  return request<PlaybackVerdict>('/playback/state', {
    method: 'PUT',
    body: JSON.stringify({
      media_file_id: mediaFileId,
      current_time_seconds: currentTimeSeconds,
      watched,
      paused: opts?.paused ?? false,
      stopped: opts?.stopped ?? false,
      ...(opts?.attemptId ? { attempt_id: opts.attemptId } : {}),
    }),
  }, active).catch(async (err) => {
    const status = apiErrorStatus(err)
    if (permanentRejection(err)) return null
    // The batch sync writes every entry as an ended session, so a stop needs no flag in the queue
    await queueProgress({
      media_file_id: mediaFileId,
      current_time_seconds: currentTimeSeconds,
      watched,
      ...(opts?.paused ? { paused: true } : {}),
      ...(opts?.attemptId ? { attempt_id: opts.attemptId } : {}),
    }, active)
    // Any answer proves the server reachable, unless a gateway in front of it answered for it
    if ((status == null || status >= 500) && currentConnection() === active) markServerUnreachable()
    return null
  })
}
