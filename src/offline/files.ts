// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Offline files under the data root the Capacitor app called Directory.Data, so an update finds every path it left there

import Downloads from '../../modules/downloads'

export const OFFLINE_DIR = 'matinee'
export const OFFLINE_MEDIA_DIR = `${OFFLINE_DIR}/media`
export const OFFLINE_ART_DIR = `${OFFLINE_DIR}/art`

const stalledWrites = new Map<string, Promise<void>>()

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms)
  })
  // Late settlement of the losing promise must not become an unhandled rejection
  promise.catch(() => {})
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

// Null only for a missing file. Damaged JSON throws a SyntaxError that carries the text in raw
export async function readJsonFile<T>(path: string): Promise<T | null> {
  if (!Downloads) return null
  if (stalledWrites.has(path)) throw new Error(`write ${path} is still pending`)
  const text = await Downloads.readDocument(path)
  if (text == null) return null
  try {
    return JSON.parse(text) as T
  } catch (error) {
    throw Object.assign(new SyntaxError((error as Error).message), { raw: text })
  }
}

export async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await writeTextFile(path, JSON.stringify(value))
}

// Callers serialize writes per file, and a write that outlived its timeout blocks its path until the module settles it
export async function writeTextFile(path: string, text: string): Promise<void> {
  if (!Downloads) return
  if (stalledWrites.has(path)) throw new Error(`write ${path} is still pending`)
  const operation = Downloads.writeDocument(path, text)
  let settled = false
  const finished = () => {
    settled = true
    if (stalledWrites.get(path) === operation) stalledWrites.delete(path)
  }
  void operation.then(finished, finished)
  try {
    await withTimeout(operation, 15_000, `write ${path}`)
  } catch (error) {
    if (!settled) stalledWrites.set(path, operation)
    throw error
  }
}

// Files that are already gone count as deleted
export async function deleteFile(path: string): Promise<void> {
  if (!Downloads) return
  try {
    await Downloads.deleteDocument(path)
  } catch (error) {
    if ((await Downloads.documentInfo(path).catch(() => null))?.exists !== false) throw error
  }
}

export async function deleteFileQuiet(path: string): Promise<void> {
  try {
    await deleteFile(path)
  } catch {}
}

// Names of the plain files in one directory with their sizes, and none for a directory that does not exist yet
export async function listFiles(directory: string): Promise<{ path: string; name: string; size: number }[]> {
  if (!Downloads) return []
  const info = await Downloads.documentInfo(directory)
  if (!info.exists || !info.isDirectory) return []
  const files: { path: string; name: string; size: number }[] = []
  for (const entry of await Downloads.listDocuments(directory)) {
    const name = entry.split('/').pop() ?? entry
    if (!name) continue
    const path = `${directory}/${name}`
    const stat = await Downloads.documentInfo(path)
    if (stat.exists && !stat.isDirectory) files.push({ path, name, size: stat.sizeBytes })
  }
  return files
}

export function fileUri(path: string): string | null {
  try {
    return Downloads?.fileUri(path) ?? null
  } catch {
    return null
  }
}

// What the native downloader writes into, as a plain filesystem path
export function absolutePath(path: string): string | null {
  if (!Downloads) return null
  try {
    const root = Downloads.dataRoot().replace(/^file:\/\//, '').replace(/\/+$/, '')
    return root ? `${root}/${path}` : null
  } catch {
    return null
  }
}
