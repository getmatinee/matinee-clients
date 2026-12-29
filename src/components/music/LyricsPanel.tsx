// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Lyrics beside the music player, centered on the playing line, where pressing a line seeks to it

import { useEffect, useMemo, useRef } from 'react'
import { ActivityIndicator, FlatList, StyleSheet } from 'react-native'
import { t } from '../../i18n'
import { colors, radius, space } from '../../theme'
import { dp } from '../../scale'
import FocusGuide from '../FocusGuide'
import FocusPressable from '../FocusPressable'
import { activeLrcIndex, parseLrc, type LrcLine } from '../../lrc'
import Txt from '../Txt'

const ROW_HEIGHT = dp(44)

export default function LyricsPanel({
  lyrics,
  loading,
  position,
  focusable,
  onSeek,
}: {
  lyrics: string
  loading: boolean
  position: number
  focusable: boolean
  onSeek: (seconds: number) => void
}) {
  const listRef = useRef<FlatList<LrcLine>>(null)
  const mountedRef = useRef(false)
  const parsed = useMemo(() => parseLrc(lyrics), [lyrics])
  const lines: LrcLine[] = useMemo(() => {
    if (parsed.synced) return parsed.lines
    return parsed.text
      .split('\n')
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text) => ({ time: -1, text }))
  }, [parsed])
  const activeIndex = parsed.synced ? activeLrcIndex(parsed.lines, position) : -1

  useEffect(() => {
    // scrollToIndex on mount runs before the list has measured its viewport, so initialScrollIndex places the first line
    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }
    if (activeIndex < 0 || activeIndex >= lines.length) return
    listRef.current?.scrollToIndex({ index: activeIndex, viewPosition: 0.5, animated: true })
  }, [activeIndex, lines.length])

  return (
    <FocusGuide autoFocus trapFocusRight style={styles.panel}>
      <Txt variant="section" style={styles.header}>
        {t('player.lyrics')}
      </Txt>
      {loading ? (
        <ActivityIndicator color={colors.primaryLight} size="large" />
      ) : lines.length === 0 ? (
        <Txt variant="secondary" style={styles.empty}>
          {t('player.noLyrics')}
        </Txt>
      ) : (
        <FlatList
          ref={listRef}
          data={lines}
          initialScrollIndex={activeIndex > 0 ? activeIndex : undefined}
          keyExtractor={(line, index) => `${index}-${line.time}`}
          getItemLayout={(_, rowIndex) => ({ length: ROW_HEIGHT, offset: space.xs + ROW_HEIGHT * rowIndex, index: rowIndex })}
          extraData={{ activeIndex, focusable }}
          contentContainerStyle={{ paddingVertical: space.xs }}
          renderItem={({ item: line, index: rowIndex }) => (
            <LyricsRow
              line={line}
              current={rowIndex === activeIndex}
              focusable={focusable}
              onPress={line.time >= 0 ? () => onSeek(line.time) : undefined}
            />
          )}
        />
      )}
    </FocusGuide>
  )
}

// Untimed lines stay focusable, since a list whose rows take no focus cannot be scrolled with a remote
function LyricsRow({
  line,
  current,
  focusable,
  onPress,
}: {
  line: LrcLine
  current: boolean
  focusable: boolean
  onPress?: () => void
}) {
  return (
    <FocusPressable onPress={onPress} focusable={focusable} style={styles.row} focusedStyle={styles.rowFocused}>
      {(focused) => (
        <Txt
          weight={current ? 'semibold' : undefined}
          color={current || focused ? 'primaryLight' : undefined}
          variant={current || focused ? undefined : 'secondary'}
          numberOfLines={2}
        >
          {line.text}
        </Txt>
      )}
    </FocusPressable>
  )
}

const styles = StyleSheet.create({
  panel: { flex: 1, alignSelf: 'stretch', paddingVertical: space.xl },
  header: { marginBottom: space.sm, paddingHorizontal: space.md },
  empty: { paddingHorizontal: space.md },
  row: {
    minHeight: ROW_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
  },
  rowFocused: { backgroundColor: colors.surface },
})
