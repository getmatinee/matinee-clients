// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for reloading a title page

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import React, { act } from 'react'
import { createRoot } from 'test-renderer'

const focus = new Set<() => void>()
const asked: string[] = []
const followed: [string, string[]][] = []
let files = [{ id: 'old' }]
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  React,
  returnTest: {
    followed,
    useFocusEffect: (effect: () => void) => React.useEffect(() => {
      effect()
      focus.add(effect)
      return () => { focus.delete(effect) }
    }, [effect]),
    getAudioMedia: async (id: string) => {
      asked.push(id)
      return { id, title: 'Album', media_type: 'music', files }
    },
  },
})

const stubs: Record<string, string> = {
  '@react-navigation/native': 'export const useFocusEffect=(e)=>globalThis.returnTest.useFocusEffect(e)',
  '../../../audio': 'export const useMusicPlayer=()=>({currentTrack:null,isPlaying:false})',
  '../../../../modules/media-player': 'export default null',
  '../../../offline': 'export const useLocalArtwork=()=>null,useOfflineItem=()=>undefined,useOnline=()=>true,followReplacedFiles=async(id,detail)=>{globalThis.returnTest.followed.push([id,detail.files.map((f)=>f.id)])}',
  '../../../offline/deviceStates': 'export const offlineBookStates=()=>({})',
  '../../api/audio': 'export const getAudioMedia=(id)=>globalThis.returnTest.getAudioMedia(id),getFileStates=async()=>({})',
  '../../player/deviceProgress': 'export const deviceProgressOf=async()=>({})',
}
registerHooks({
  resolve(specifier, context, next) {
    const stub = stubs[specifier]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(specifier, context)
  },
})

const { useAlbumDetail } = await import('./components/audio/useAlbumDetail.ts')

test('a page asks for its title once when it opens and again each time it comes back into view', async () => {
  const seen: { status: string; ids: string[] }[] = []
  function Page() {
    const detail = useAlbumDetail('album')
    seen.push({ status: detail.status, ids: detail.files.map((file) => file.id) })
    return null
  }
  const root = createRoot()
  await act(async () => root.render(React.createElement(Page)))
  assert.deepEqual(asked, ['album'], 'the first showing is the load itself')
  assert.deepEqual(seen.at(-1), { status: 'ready', ids: ['old'] })
  files = [{ id: 'new' }]
  const before = seen.length
  await act(async () => { for (const effect of [...focus]) effect() })
  assert.deepEqual(asked, ['album', 'album'])
  assert.deepEqual(seen.at(-1), { status: 'ready', ids: ['new'] }, 'a file replaced meanwhile is the one that plays')
  assert.deepEqual(followed, [['album', ['old']], ['album', ['new']]], 'and the download hears of every list the server answered')
  assert.ok(seen.slice(before).every((entry) => entry.status === 'ready'), 'the page stays up while it asks')
  await act(async () => root.unmount())
})
