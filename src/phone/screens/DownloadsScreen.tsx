// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The media downloaded to this device in one list, running and failed downloads first, and the storage they use at the foot of the page

import { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { t } from '../../i18n'
import { useCatalogItems } from '../../offline'
import type { TabScreenProps } from '../navigation'
import { space } from '../theme'
import DownloadRow from '../components/downloads/DownloadRow'
import StorageFooter from '../components/downloads/StorageFooter'
import { downloadsOrder } from '../components/downloads/downloadText'
import Screen from '../components/Screen'
import Section from '../components/Section'
import { EmptyState, useRestingTop } from '../components/StateView'

export default function DownloadsScreen({ navigation }: TabScreenProps) {
  const items = useCatalogItems()
  const ordered = useMemo(() => downloadsOrder(items), [items])
  const fingerprint = items.map((item) => `${item.storageId}:${item.status}:${item.files.length}`).join(',')
  const top = useRestingTop(space.sm)

  return (
    <Screen title={t('common.downloads')} back={false} fill>
      <View style={styles.page}>
        {items.length === 0 ? (
          <EmptyState
            top={top}
            art="emptyDownloads"
            title={t('downloads.empty')}
            message={t('phone.downloadsEmptyHint', { button: t('common.download') })}
            action={{ label: t('phone.browseBrowseLibraries'), onPress: () => navigation.navigate('Libraries') }}
          />
        ) : (
          <Section>
            {ordered.map((item) => <DownloadRow key={item.mediaId} item={item} />)}
          </Section>
        )}
        <StorageFooter fingerprint={fingerprint} />
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: space.xl, paddingTop: space.sm },
})
