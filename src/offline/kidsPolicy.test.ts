// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Kids mode hides downloads by the server's own rule and keeps doing so after an offline cold start

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { progressScope } from '../progressQueueCore.ts'
import type { KidsPolicy } from './kidsPolicy.ts'

const values = new Map<string, string>()
let document: string | null = null
let scope: string | null = null
Object.assign(globalThis, {
  kidsTest: {
    storage: {
      getItem: async (key: string) => values.get(key) ?? null,
      setItem: async (key: string, value: string) => { values.set(key, value) },
    },
    downloads: {
      readDocument: async () => document,
      writeDocument: async (_path: string, data: string) => { document = data },
      deleteDocument: async () => {},
    },
    scope: () => scope,
  },
})
let serial = 0
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/offline/')) {
      const modules: Record<string, string> = {
        '@react-native-async-storage/async-storage': 'export default globalThis.kidsTest.storage',
        '../../modules/downloads': 'export default globalThis.kidsTest.downloads',
        '../api': 'export const connectionScope=()=>globalThis.kidsTest.scope()',
      }
      if (modules[specifier]) return { url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
// Fresh copies of the module are what a cold start of the app sees
const coldStart = () => import(`./kidsPolicy.ts?cold=${++serial}`) as Promise<typeof import('./kidsPolicy.ts')>
const kids = await import('./kidsPolicy.ts')
const catalog = await import('./catalog.ts')
const { loadAccountKids } = await import('./accountKids.ts')
test.after(() => hooks.deregister())

const signIn = (user: string) => progressScope('https://kids.test', user)!
const active: KidsPolicy = { profileEnabled: true, active: true, maxAge: 12, libraryIds: ['kids-lib'] }

test('kids mode follows the server predicate for library, age and audio', () => {
  const cases: [string, KidsPolicy | null, Parameters<typeof kids.kidsAllowsMedia>[1], boolean][] = [
    ['everything shows while kids mode is off', { ...active, active: false }, { mediaType: 'movie', libraryId: 'adult-lib', certificationAge: 18 }, true],
    ['no stored policy means kids mode was never seen on', null, { mediaType: 'movie' }, true],
    ['a film under the age limit in a kids library shows', active, { mediaType: 'movie', libraryId: 'kids-lib', certificationAge: 6 }, true],
    ['the age limit itself is allowed', active, { mediaType: 'tv_series', libraryId: 'kids-lib', certificationAge: 12 }, true],
    ['a film over the age limit is hidden', active, { mediaType: 'movie', libraryId: 'kids-lib', certificationAge: 16 }, false],
    ['a video without a known certification is hidden', active, { mediaType: 'documentary', libraryId: 'kids-lib', certificationAge: null }, false],
    ['a video with no certification field is hidden', active, { mediaType: 'movie', libraryId: 'kids-lib' }, false],
    ['music needs no certification inside a kids library', active, { mediaType: 'music', libraryId: 'kids-lib' }, true],
    ['an audiobook outside the kids libraries is hidden', active, { mediaType: 'audiobook', libraryId: 'adult-lib' }, false],
    ['a download with no known library is hidden', active, { mediaType: 'music', certificationAge: 0 }, false],
    ['without a known age limit every video is hidden', { ...active, maxAge: null }, { mediaType: 'movie', libraryId: 'kids-lib', certificationAge: 0 }, false],
    ['an account whose kids mode is not known yet hides even music in a kids library', { ...active, active: false, pending: true }, { mediaType: 'music', libraryId: 'kids-lib' }, false],
  ]
  for (const [name, policy, media, expected] of cases) assert.equal(kids.kidsAllowsMedia(policy, media), expected, name)
})

test('the policy is stored per account and survives a cold start', async () => {
  const first = signIn('kids-first')
  const second = signIn('kids-second')
  kids.rememberKidsPolicy(first, { profileEnabled: true, active: true, maxAge: 9, libraryIds: ['a'] })
  kids.rememberKidsPolicy(second, { profileEnabled: true })
  assert.deepEqual(kids.getKidsPolicy(first), { profileEnabled: true, active: true, maxAge: 9, libraryIds: ['a'] })
  assert.equal(kids.getKidsPolicy(second)?.active, false)
  kids.rememberKidsPolicy(first, { active: false })
  assert.deepEqual(kids.getKidsPolicy(first), { profileEnabled: true, active: false, maxAge: 9, libraryIds: ['a'] }, 'a partial update keeps the limits')
  await new Promise((resolve) => setImmediate(resolve))
  const cold = await coldStart()
  assert.equal(cold.getKidsPolicy(first), null, 'nothing is known before the stored policies are read')
  await cold.loadKidsPolicies()
  assert.equal(cold.getKidsPolicy(first)?.maxAge, 9, 'a cold start reads the stored policies again')
  const stored = values.get('matinee.kidsPolicy')!
  values.set('matinee.kidsPolicy', '{broken')
  const broken = await coldStart()
  await broken.loadKidsPolicies()
  assert.equal(broken.getKidsPolicy(first), null)
  values.set('matinee.kidsPolicy', stored)
})

test('the marker of an account not known yet survives a cold start and never covers a policy already stored', async () => {
  const unknown = signIn('kids-unknown')
  await kids.hideDownloadsUntilAccount(unknown)
  const cold = await coldStart()
  await cold.loadKidsPolicies()
  assert.equal(cold.getKidsPolicy(unknown)?.pending, true)
  assert.equal(cold.kidsAllowsMedia(cold.getKidsPolicy(unknown), { mediaType: 'movie', libraryId: 'any', certificationAge: 0 }), false)
  cold.rememberKidsPolicy(unknown, { active: false })
  assert.equal(cold.getKidsPolicy(unknown)?.pending, true, 'a kids mode switch alone is not the account answer')
  cold.rememberAccountKids(unknown, { kids_profile_enabled: false, kids_mode_active: false })
  assert.deepEqual(cold.getKidsPolicy(unknown), { profileEnabled: false, active: false, maxAge: null, libraryIds: [] })
  const known = signIn('kids-known')
  kids.rememberKidsPolicy(known, { profileEnabled: true, active: false })
  await kids.hideDownloadsUntilAccount(known)
  assert.equal(kids.getKidsPolicy(known)?.pending, undefined)
})

test('a policy remembered before the stored ones were read keeps every other account on the disk', async () => {
  const parent = signIn('early-parent')
  const kid = signIn('early-kid')
  values.set('matinee.kidsPolicy', JSON.stringify({ [kid]: active }))
  const cold = await coldStart()
  cold.rememberAccountKids(parent, { kids_profile_enabled: true, kids_mode_active: false })
  await cold.loadKidsPolicies()
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve))
  const next = await coldStart()
  await next.loadKidsPolicies()
  assert.deepEqual(next.getKidsPolicy(kid), active, 'the kid stays filtered after the next offline cold start')
  assert.equal(next.getKidsPolicy(parent)?.active, false)
})

test('an account answer that lands after a profile switch is kept for the account that asked for it', async () => {
  const parent = signIn('late-parent')
  const kid = signIn('late-kid')
  kids.rememberKidsPolicy(kid, active)
  let release!: (account: { kids_profile_enabled: boolean; kids_mode_active: boolean }) => void
  scope = parent
  const loading = loadAccountKids(() => new Promise<{ kids_profile_enabled: boolean; kids_mode_active: boolean }>((resolve) => { release = resolve }))
  scope = kid
  release({ kids_profile_enabled: true, kids_mode_active: false })
  await loading
  assert.deepEqual(kids.getKidsPolicy(kid), active, 'the kid keeps its own kids mode')
  assert.equal(kids.getKidsPolicy(parent)?.active, false)
  scope = null
})

test('the account answer stores kids mode with the limits it carries', () => {
  const scope = signIn('kids-account')
  kids.rememberAccountKids(scope, { kids_profile_enabled: true, kids_mode_active: false, kids_max_age: 7, kids_library_ids: ['kids-lib'] })
  assert.deepEqual(kids.getKidsPolicy(scope), { profileEnabled: true, active: false, maxAge: 7, libraryIds: ['kids-lib'] })
  kids.rememberAccountKids(scope, { kids_profile_enabled: true, kids_mode_active: true })
  assert.deepEqual(kids.getKidsPolicy(scope), { profileEnabled: true, active: true, maxAge: 7, libraryIds: ['kids-lib'] }, 'an account without limits keeps the stored ones')
})

test('the catalog hides what kids mode refuses from every lookup but keeps it for download maintenance', async () => {
  scope = signIn('kids-catalog')
  const owner = scope
  const base = { owner, artwork: {}, status: 'ready' as const, progress: 100 }
  const file = (id: string) => [{ mediaFileId: id, localPath: id + '.mp4', sizeBytes: 1, container: 'mp4' }]
  await catalog.loadCatalog()
  await catalog.upsertItem({ ...base, storageId: 's1', mediaId: 'cartoon', mediaType: 'movie', title: 'Cartoon', libraryId: 'kids-lib', certificationAge: 6, files: file('cartoon-file') })
  await catalog.upsertItem({ ...base, storageId: 's2', mediaId: 'thriller', mediaType: 'movie', title: 'Thriller', libraryId: 'kids-lib', certificationAge: 16, files: file('thriller-file') })
  await catalog.upsertItem({ ...base, storageId: 's3', mediaId: 'older', mediaType: 'movie', title: 'Older download', detail: { library_id: 'kids-lib', certification_age: 0 }, files: file('older-file') })
  await catalog.upsertItem({ ...base, storageId: 's4', mediaId: 'unrated', mediaType: 'movie', title: 'Unrated', libraryId: 'kids-lib', files: file('unrated-file') })
  assert.equal(catalog.getCatalogSnapshot().length, 4)

  let notified = 0
  const unsubscribe = catalog.subscribeCatalog(() => notified++)
  kids.rememberKidsPolicy(owner, active)
  unsubscribe()
  assert.ok(notified > 0, 'switching kids mode re-renders the catalog readers')
  assert.deepEqual(catalog.getCatalogSnapshot().map((item) => item.mediaId), ['cartoon', 'older'])
  assert.equal(catalog.getItemSnapshot('thriller'), undefined, 'the detail page fallback cannot fill itself from a hidden download')
  assert.equal(catalog.getLocalFileSnapshot('thriller-file'), undefined, 'local playback cannot open a hidden download')
  assert.equal(catalog.getLocalFileSnapshot('unrated-file'), undefined)
  assert.equal(catalog.getLocalFileSnapshot('cartoon-file')?.item.mediaId, 'cartoon')
  assert.equal(catalog.getOwnedSnapshot().length, 4, 'resume and repair still see every download of the account')

  kids.rememberKidsPolicy(owner, { active: false })
  assert.equal(catalog.getCatalogSnapshot().length, 4)
})
