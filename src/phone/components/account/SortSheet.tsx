// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Sort choice of the playlist and watchlist overviews

import { t } from '../../../i18n'
import { COLLECTION_SORTS, type CollectionSort } from '../../api/collections'
import ListRow from '../ListRow'
import Sheet from '../Sheet'

const LABELS: Record<CollectionSort, string> = {
  title_asc: 'sortSelect.titleAsc',
  title_desc: 'sortSelect.titleDesc',
  created_at_desc: 'sortSelect.recentlyAdded',
}

export default function SortSheet({
  visible,
  value,
  onChange,
  onClose,
}: {
  visible: boolean
  value: CollectionSort
  onChange: (sort: CollectionSort) => void
  onClose: () => void
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={t('tv.libraryMenuSort')}>
      {COLLECTION_SORTS.map((sort) => (
        <ListRow
          key={sort}
          title={t(LABELS[sort])}
          selected={sort === value}
          onPress={() => {
            onChange(sort)
            onClose()
          }}
        />
      ))}
    </Sheet>
  )
}
