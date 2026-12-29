// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Subtitle offsets changed while the server could not be reached, kept per account and file until they are saved

import durable from '../../durableStorage'

const KEY = 'matinee.phone.subtitleOffsets'

type Pending = Record<string, number>

const entry = (scope: string, fileId: string) => JSON.stringify([scope, fileId])

async function read(): Promise<Pending> {
  try {
    const parsed: unknown = JSON.parse((await durable.get(KEY)) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Pending) : {}
  } catch {
    return {}
  }
}

async function write(pending: Pending): Promise<void> {
  await durable.set(KEY, JSON.stringify(pending)).catch(() => {})
}

export async function pendingOffset(scope: string, fileId: string): Promise<number | undefined> {
  const value = (await read())[entry(scope, fileId)]
  return typeof value === 'number' ? value : undefined
}

export async function keepOffset(scope: string, fileId: string, offsetMs: number): Promise<void> {
  const pending = await read()
  pending[entry(scope, fileId)] = offsetMs
  await write(pending)
}

export async function forgetOffset(scope: string, fileId: string): Promise<void> {
  const pending = await read()
  if (!(entry(scope, fileId) in pending)) return
  delete pending[entry(scope, fileId)]
  await write(pending)
}

// Saves what this account changed offline. A network failure keeps the rest for later, and a file the account cannot see is dropped
export async function flushOffsets(scope: string, save: (fileId: string, offsetMs: number) => Promise<unknown>, gone: (error: unknown) => boolean): Promise<void> {
  const pending = await read()
  for (const [key, offsetMs] of Object.entries(pending)) {
    const [owner, fileId] = JSON.parse(key) as [string, string]
    if (owner !== scope) continue
    try {
      await save(fileId, offsetMs)
      await forgetOffset(scope, fileId)
    } catch (error) {
      if (gone(error)) await forgetOffset(scope, fileId)
      else return
    }
  }
}
