// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Libraries tab, the libraries this account may open, as picture tiles that lead to their grids

import { useCallback, useEffect, useRef, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { connectionScope, getLibraries, type Library } from '../../api'
import { onServerRecovered } from '../../connectivity'
import { t } from '../../i18n'
import { rememberLibraries, useOnline } from '../../offline'
import type { TabScreenProps } from '../navigation'
import { space } from '../theme'
import Banner from '../components/browse/Banner'
import LibraryTile from '../components/browse/LibraryTile'
import { GRID_GAP, gridCellWidth, gridColumns, libraryParams } from '../components/browse/model'
import { useLibraryPreviews } from '../components/browse/useLibraryPreviews'
import Screen from '../components/Screen'
import { EmptyState, ErrorState, Loading, OfflineState, useRestingTop } from '../components/StateView'

export default function LibrariesScreen({ navigation }: TabScreenProps) {
  const online = useOnline()
  const top = useRestingTop()
  const [libraries, setLibraries] = useState<Library[] | null>(null)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const generation = useRef(0)
  const previewOf = useLibraryPreviews(libraries)
  const { width } = useWindowDimensions()
  const cell = gridCellWidth(width, gridColumns(width, 'cover'))

  const load = useCallback(async (pulled = false) => {
    const ticket = ++generation.current
    if (pulled) setRefreshing(true)
    const scope = connectionScope()
    try {
      const list = (await getLibraries()) || []
      if (ticket !== generation.current) return
      setLibraries(list)
      setError('')
      void rememberLibraries(scope, list)
    } catch {
      if (ticket === generation.current) setError(t('libraryActions.loadFailed'))
    } finally {
      if (ticket === generation.current) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void load()
    return onServerRecovered(() => void load())
  }, [load])

  return (
    <Screen title={t('nav.libraries')} back={false} scroll={online} refreshing={refreshing} onRefresh={online ? () => void load(true) : undefined} ambiance>
      {!online ? (
        <OfflineState top={top} onDownloads={() => navigation.navigate('Downloads')} />
      ) : libraries === null ? (
        error ? <ErrorState top={top} message={error} onRetry={() => void load()} /> : <Loading />
      ) : libraries.length === 0 ? (
        <EmptyState top={top} art="homeEmpty" title={t('home.noLibrariesAvailable')} />
      ) : (
        <View style={styles.page}>
          {error ? <Banner tone="danger" message={error} actionLabel={t('common.retry')} onAction={() => void load()} /> : null}
          <View style={styles.grid}>
            {libraries.map((library) => (
              <LibraryTile key={library.id} library={library} preview={previewOf(library)} width={cell} onPress={() => navigation.navigate('Library', libraryParams(library))} />
            ))}
          </View>
        </View>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  page: { gap: space.lg, paddingTop: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: GRID_GAP, rowGap: space.lg },
})
