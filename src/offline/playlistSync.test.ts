// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Playlist passes count as done only once they asked for every download of their account, and a profile switch during one never costs the next account its pass

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

let scope: string | null = null
const asked: string[] = []
const gates = new Map<string, Promise<void>>()
const items: { owner: string; storageId: string; mediaId: string; mediaType: string; title: string; status: string; files: unknown[]; artwork: object; detail: unknown }[] = []
const track = (id: string) => ({ media_file_id: id, track_title: id, album_id: 'alb', album_title: 'Alb' })

Object.assign(globalThis, {
  playlistSyncTest: {
    scope: () => scope,
    detail: async (id: string) => {
      asked.push(`${scope}:${id}`)
      await gates.get(id)
      return { playlist: { id, name: id, is_public: false, owner: true, track_count: 1 }, tracks: [track(`${id}-t`)] }
    },
    owned: () => items.filter((item) => item.owner === scope),
    item: async (mediaId: string, owner: string) => items.find((item) => item.mediaId === mediaId && item.owner === owner),
  },
})
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/offline/')) {
      const t = 'globalThis.playlistSyncTest'
      const modules: Record<string, string> = {
        '../api': `export const connectionScope=()=>${t}.scope(),getAccount=async()=>({}),FAVORITES_ID='favorites',getFavoriteTracks=async()=>[]`,
        '../phone/api/collections': `export const getPlaylistDetail=(id)=>${t}.detail(id),listPlaylists=async()=>${t}.owned().map((item)=>({id:item.mediaId}))`,
        './catalog': `export const getOwnedSnapshot=()=>${t}.owned(),getItem=(id,owner)=>${t}.item(id,owner),updateItem=async()=>{}`,
        './downloadManager': 'export const enqueueDownload=async()=>{},playlistDownloadRequest=()=>null,removeDownload=async()=>{},removeDownloadFiles=async()=>{}',
        './kidsPolicy': 'export const getKidsPolicy=()=>null,rememberAccountKids=()=>{}',
      }
      if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const { syncPlaylistDownloads } = await import('./playlistSync.ts')
hooks.deregister()

const held = (owner: string, mediaId: string) => items.push({
  owner, storageId: `${owner}-${mediaId}`, mediaId, mediaType: 'playlist', title: mediaId, status: 'ready', artwork: {},
  files: [{ mediaFileId: `${mediaId}-t`, localPath: `matinee/media/${mediaId}-t.m4a`, sizeBytes: 1, container: 'm4a' }],
  detail: { playlist: { id: mediaId, name: mediaId }, tracks: [track(`${mediaId}-t`)] },
})

test('a pass a profile switch broke off is not stamped as done, and the account switched to gets its pass once it ends', async () => {
  held('anna', 'road')
  held('anna', 'later')
  held('ben', 'kids')
  let release!: () => void
  gates.set('road', new Promise<void>((resolve) => { release = resolve }))
  scope = 'anna'
  const first = syncPlaylistDownloads(1_000)
  while (!asked.includes('anna:road')) await new Promise((resolve) => setImmediate(resolve))
  scope = 'ben'
  await syncPlaylistDownloads(1_000)
  release()
  await first
  assert.deepEqual(asked, ['anna:road', 'ben:kids'], 'the pass of the first account stops at the switch and the second account follows')

  gates.clear()
  asked.length = 0
  scope = 'anna'
  await syncPlaylistDownloads(2_000)
  assert.deepEqual(asked, ['anna:road', 'anna:later'], 'the broken pass leaves the next one free to run at once')
  asked.length = 0
  await syncPlaylistDownloads(3_000)
  assert.deepEqual(asked, [], 'a pass that asked for every download waits its ten minutes')
})

test('switching back to an account whose pass a switch broke off runs that pass again', async () => {
  held('dora', 'mix')
  let release!: () => void
  gates.set('mix', new Promise<void>((resolve) => { release = resolve }))
  asked.length = 0
  scope = 'dora'
  const first = syncPlaylistDownloads(60 * 60_000)
  while (!asked.includes('dora:mix')) await new Promise((resolve) => setImmediate(resolve))
  scope = 'eve'
  release()
  await first
  gates.clear()
  asked.length = 0
  scope = 'dora'
  await syncPlaylistDownloads(60 * 60_000 + 1_000)
  assert.deepEqual(asked, ['dora:mix'])
})
