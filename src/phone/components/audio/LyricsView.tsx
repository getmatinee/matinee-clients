// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Lyrics of the now playing screen. Synced lines follow the song and seek on a tap, plain lyrics just scroll

import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { activeLrcIndex, parseLrc } from '../../../lrc'
import { space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Txt from '../Txt'

// After the user drags, the lines stop following the song for this long
const MANUAL_HOLD_MS = 3000

export default function LyricsView({ lyrics, loading, position, onSeek }: { lyrics: string; loading: boolean; position: number; onSeek: (seconds: number) => void }) {
  const colors = useColors()
  const parsed = useMemo(() => parseLrc(lyrics), [lyrics])
  const synced = parsed.synced ? parsed.lines : null
  const active = synced ? activeLrcIndex(synced, position) : -1
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const lineTops = useRef<number[]>([])
  const [viewport, setViewport] = useState(0)
  const manualUntil = useRef(0)

  useEffect(() => {
    if (active < 0 || viewport === 0 || Date.now() < manualUntil.current) return
    const top = lineTops.current[active]
    if (top == null) return
    scrollRef.current?.scrollTo({ y: Math.max(0, top - viewport / 2 + 20), animated: true })
  }, [active, viewport])

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.textMuted} />
      </View>
    )
  }
  if (!lyrics.trim()) {
    return (
      <View style={styles.center}>
        <Txt variant="secondary" style={styles.centerText}>{t('player.noLyrics')}</Txt>
      </View>
    )
  }
  if (!parsed.synced) {
    return (
      <ScrollView contentContainerStyle={styles.plain}>
        <Txt variant="body" color="textMuted">{parsed.text}</Txt>
      </ScrollView>
    )
  }
  return (
    <ScrollView
      ref={scrollRef}
      onLayout={(event) => setViewport(event.nativeEvent.layout.height)}
      onScrollBeginDrag={() => {
        manualUntil.current = Date.now() + MANUAL_HOLD_MS
      }}
      contentContainerStyle={[styles.synced, { paddingVertical: viewport / 3 }]}
    >
      {parsed.lines.map((line, index) => (
        <Pressable
          key={`${line.time}-${index}`}
          onLayout={(event) => {
            lineTops.current[index] = event.nativeEvent.layout.y
          }}
          onPress={() => onSeek(line.time)}
          accessibilityRole="button"
          style={styles.line}
        >
          <Txt
            variant={index === active ? 'heading' : 'section'}
            color={index === active ? 'text' : 'textSubtle'}
            style={styles.centerText}
          >
            {line.text || ' '}
          </Txt>
        </Pressable>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl },
  centerText: { textAlign: 'center' },
  plain: { paddingHorizontal: space.xl, paddingVertical: space.lg },
  synced: { paddingHorizontal: space.lg, gap: space.sm },
  line: { paddingVertical: space.xs },
})
