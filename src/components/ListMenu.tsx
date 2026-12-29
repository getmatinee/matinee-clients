// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sheet for the watchlists a film or a series belongs to

import { addUserListItem, createUserListWith, getUserListsFor, removeUserListItem } from '../api'
import { t } from '../i18n'
import MembershipSheet from './MembershipSheet'

export default function ListMenu({ mediaId, onClose }: { mediaId: string; onClose: () => void }) {
  return (
    <MembershipSheet
      heading={t('addToList.add')}
      emptyText={t('addToList.empty')}
      newLabel={t('watchlist.new')}
      loadError={t('watchlist.loadFailed')}
      load={() => getUserListsFor(mediaId)}
      toggle={(list, contains) => (contains ? addUserListItem(list.id, mediaId) : removeUserListItem(list.id, mediaId))}
      create={(name) => createUserListWith(name, mediaId)}
      onClose={onClose}
    />
  )
}
