// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Player sheet for the playlists the current track belongs to

import { addPlaylistTrack, createPlaylist, getPlaylists, removePlaylistTrack, type Membership } from '../../api'
import { t } from '../../i18n'
import MembershipSheet from '../MembershipSheet'

// Playlists shared by other accounts are view-only and no add target
async function ownPlaylists(mediaFileId: string): Promise<Membership[]> {
  const all = await getPlaylists(mediaFileId)
  return all.filter((playlist) => playlist.owner).map(({ id, name, contains }) => ({ id, name, contains }))
}

async function createPlaylistWith(name: string, mediaFileId: string): Promise<Membership> {
  const created = await createPlaylist(name)
  await addPlaylistTrack(created.id, mediaFileId)
  return { id: created.id, name: created.name, contains: true }
}

export default function PlaylistMenu({ mediaFileId, onClose }: { mediaFileId: string; onClose: () => void }) {
  return (
    <MembershipSheet
      heading={t('player.addToPlaylist')}
      emptyText={t('playlists.empty')}
      newLabel={t('playlists.new')}
      loadError={t('playlists.loadFailed')}
      load={() => ownPlaylists(mediaFileId)}
      toggle={(playlist, contains) => (contains ? addPlaylistTrack(playlist.id, mediaFileId) : removePlaylistTrack(playlist.id, mediaFileId))}
      create={(name) => createPlaylistWith(name, mediaFileId)}
      onClose={onClose}
    />
  )
}
