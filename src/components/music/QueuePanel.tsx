// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Track queue list beside the music player, centered on the playing track

import { useEffect, useRef } from 'react'
import { FlatList, StyleSheet, View } from 'react-native'
import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { t } from '../../i18n'
import { colors, radius, space } from '../../theme'
import { dp } from '../../scale'
import FocusGuide from '../FocusGuide'
import FocusPressable from '../FocusPressable'
import { formatDuration } from '../../format'
import type { QueueTrack } from '../../queueTrack'
import Txt from '../Txt'

const ROW_HEIGHT = dp(56)

export default function QueuePanel({
  queue,
  currentIndex,
  focusable,
  onSelect,
}: {
  queue: QueueTrack[]
  currentIndex: number
  focusable: boolean
  onSelect: (index: number) => void
}) {
  const listRef = useRef<FlatList<QueueTrack>>(null)
  const mountedRef = useRef(false)

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }
    if (currentIndex < 0 || currentIndex >= queue.length) return
    listRef.current?.scrollToIndex({ index: currentIndex, viewPosition: 0.5, animated: true })
  }, [currentIndex, queue.length])

  return (
    <FocusGuide autoFocus trapFocusRight style={styles.panel}>
      <Txt variant="section" style={styles.header}>
        {t('common.queue')}
      </Txt>
      <FlatList
        ref={listRef}
        data={queue}
        initialScrollIndex={currentIndex > 0 ? currentIndex : undefined}
        keyExtractor={(track) => track.mediaFileId}
        getItemLayout={(_, rowIndex) => ({ length: ROW_HEIGHT, offset: space.xs + ROW_HEIGHT * rowIndex, index: rowIndex })}
        extraData={{ currentIndex, focusable }}
        contentContainerStyle={{ paddingVertical: space.xs }}
        renderItem={({ item: track, index: rowIndex }) => (
          <QueueRow
            track={track}
            number={rowIndex + 1}
            current={rowIndex === currentIndex}
            focusable={focusable}
            onPress={() => onSelect(rowIndex)}
          />
        )}
      />
    </FocusGuide>
  )
}

function QueueRow({
  track,
  number,
  current,
  focusable,
  onPress,
}: {
  track: QueueTrack
  number: number
  current: boolean
  focusable: boolean
  onPress: () => void
}) {
  return (
    <FocusPressable
      onPress={onPress}
      focusable={focusable}
      style={[styles.row, current && styles.rowCurrent]}
      focusedStyle={styles.rowFocused}
    >
      {(focused) => (
        <>
          {current ? (
            <View style={styles.marker}>
              <MaterialIcons name="play-arrow" size={dp(18)} color={colors.primaryLight} />
            </View>
          ) : (
            <Txt variant="secondary" tabular style={styles.number}>
              {number}
            </Txt>
          )}
          <View style={styles.middle}>
            <Txt
              weight={current ? 'semibold' : undefined}
              color={current || focused ? 'primaryLight' : undefined}
              numberOfLines={1}
            >
              {track.title}
            </Txt>
            {!!(track.artist || track.album) && (
              <Txt variant="caption" numberOfLines={1} style={styles.subtitle}>
                {track.artist || track.album}
              </Txt>
            )}
          </View>
          {track.durationSeconds > 0 && (
            <Txt variant="secondary" tabular style={styles.duration}>
              {formatDuration(track.durationSeconds)}
            </Txt>
          )}
        </>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  panel: { flex: 1, alignSelf: 'stretch', paddingVertical: space.xl },
  header: { marginBottom: space.sm, paddingHorizontal: space.md },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
  },
  rowCurrent: { backgroundColor: colors.surface },
  rowFocused: { backgroundColor: colors.surface },
  marker: { width: dp(34), alignItems: 'flex-start' },
  number: { width: dp(34) },
  middle: { flex: 1 },
  subtitle: { marginTop: dp(2) },
  duration: { marginLeft: space.md },
})
