// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Which file the player may ask for seek previews and with which token, since a stream token opens its own file only

export interface StreamSource {
  fileId: string
  url: string
}

function streamToken(url: string): string | null {
  const match = /[?&]token=([^&#]+)/.exec(url)
  return match ? decodeURIComponent(match[1]) : null
}

// Null while the stream on screen belongs to a file the player has already moved past
export function trickplaySource(stream: StreamSource | null, currentFileId: string): { fileId: string; token: string } | null {
  if (!stream || stream.fileId !== currentFileId) return null
  const token = streamToken(stream.url)
  return token ? { fileId: stream.fileId, token } : null
}
