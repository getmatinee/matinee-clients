// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Search hits of one kind as rows, the first few with the rest behind one more row

import { useState, type ReactElement } from 'react'
import { StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { space } from '../../theme'
import ListRow from '../ListRow'
import Section from '../Section'

const SHOWN = 5

export default function ResultGroup<T>({ title, items, renderRow }: { title?: string; items: T[]; renderRow: (item: T) => ReactElement }) {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  const cut = !open && items.length > SHOWN + 1
  return (
    <View style={styles.group}>
      <Section title={title} aside={title ? String(items.length) : undefined}>
        {(cut ? items.slice(0, SHOWN) : items).map(renderRow)}
        {cut ? <ListRow title={t('phone.browseSeeAll')} icon="chevron-down" onPress={() => setOpen(true)} /> : null}
      </Section>
    </View>
  )
}

const styles = StyleSheet.create({
  group: { paddingHorizontal: space.lg },
})
