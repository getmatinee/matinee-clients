// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Which files a download fetches, since a playlist links each track another download of the account holds in the same variant

import type { DownloadRequest, DownloadedFile, DownloadedItem } from './types'

export type Variant = Pick<DownloadRequest, 'maxHeight' | 'audioLang' | 'audioKbps'>

type Holding = Pick<DownloadedItem, 'mediaId' | 'files'>

// The request's quality and language are the default, and a file that names its own is fetched in that
export function fileVariant(request: Variant, file: Variant): Variant {
  return {
    maxHeight: file.maxHeight ?? request.maxHeight,
    audioLang: file.audioLang ?? request.audioLang,
    audioKbps: file.audioKbps ?? request.audioKbps,
  }
}

function sameVariant(a: Variant, b: Variant): boolean {
  return (a.maxHeight || 0) === (b.maxHeight || 0) && (a.audioLang || '') === (b.audioLang || '') && (a.audioKbps || 0) === (b.audioKbps || 0)
}

// Downloads are those of the account. Only a copy on the device that another download lists is linked
export function linkedCopies<F extends Variant & { mediaFileId: string }>(
  target: Variant & Pick<DownloadRequest, 'mediaId' | 'mediaType'>,
  files: F[],
  downloads: Holding[],
): Array<{ file: F; copy: DownloadedFile }> {
  if (target.mediaType !== 'playlist') return []
  const held = new Map<string, DownloadedFile[]>()
  for (const item of downloads) {
    if (item.mediaId === target.mediaId) continue
    for (const file of item.files) {
      if (file.localPath) held.set(file.mediaFileId, [...(held.get(file.mediaFileId) ?? []), file])
    }
  }
  return files.flatMap((file) => {
    const variant = fileVariant(target, file)
    const copy = held.get(file.mediaFileId)?.find((candidate) => sameVariant(candidate, variant))
    return copy ? [{ file, copy }] : []
  })
}

// Leaves out the files the request's own download already lists and the tracks a playlist links
export function filesToFetch(request: Variant & Pick<DownloadRequest, 'mediaId' | 'mediaType' | 'files'>, downloads: Holding[]): string[] {
  const listed = new Set(downloads.find((item) => item.mediaId === request.mediaId)?.files.map((file) => file.mediaFileId))
  const unlisted = request.files.filter((file) => !listed.has(file.mediaFileId))
  const linked = new Set(linkedCopies(request, unlisted, downloads).map(({ file }) => file.mediaFileId))
  return unlisted.filter((file) => !linked.has(file.mediaFileId)).map((file) => file.mediaFileId)
}
