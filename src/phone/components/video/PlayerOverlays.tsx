// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Prompts that float over the picture, the skip and up next offers, the double tap jump and the padlock of a locked player

import { useEffect, useRef, useState } from 'react'
import { Animated, AppState, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native'
import { t } from '../../../i18n'
import { leftHoldArea, nextHold, UNLOCK_HOLD_MS, type HoldEvent, type HoldPhase } from '../../player/holdToUnlock'
import { radius, space } from '../../theme'
import { useColors } from '../../ThemeContext'
import Button from '../Button'
import Icon from '../Icon'
import Txt from '../Txt'
import { ChromeText, useChrome } from './PlayerChrome'

export function SkipButton({ label, onPress }: { label: string; onPress: () => void }) {
  const chrome = useChrome()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.skip, { backgroundColor: pressed ? chrome.fill3 : chrome.overlay, borderColor: chrome.borderStrong }]}
    >
      <ChromeText variant="button">{label}</ChromeText>
      <Icon name="skip-forward" size={18} tint={chrome.text} />
    </Pressable>
  )
}

export function UpNextCard({ label, countdown, onPlayNow, onDismiss }: { label: string; countdown: number; onPlayNow: () => void; onDismiss: () => void }) {
  const colors = useColors()
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]} accessibilityLiveRegion="polite">
      <Txt variant="caption" tabular>{t('player.upNextIn', { seconds: Math.max(0, countdown) })}</Txt>
      <Txt variant="body" weight="semibold" numberOfLines={2}>{label}</Txt>
      <View style={styles.cardButtons}>
        <Button label={t('player.playNow')} icon="play" compact onPress={onPlayNow} />
        <Button label={t('common.dismiss')} kind="ghost" compact onPress={onDismiss} />
      </View>
    </View>
  )
}

export function Notice({ text }: { text: string }) {
  const chrome = useChrome()
  return (
    <View pointerEvents="none" style={[styles.notice, { backgroundColor: chrome.overlay, borderColor: chrome.border }]}>
      <ChromeText variant="label" weight="semibold">{text}</ChromeText>
    </View>
  )
}

// offset is the gathered jump in seconds, negative for back. The bubble sits on the side the finger tapped
export function SeekFeedback({ offset }: { offset: number }) {
  const chrome = useChrome()
  if (offset === 0) return null
  const back = offset < 0
  return (
    <View pointerEvents="none" style={[styles.feedbackSide, back ? styles.feedbackLeft : styles.feedbackRight]}>
      <View style={[styles.feedback, { backgroundColor: chrome.scrim }]}>
        <Icon name={back ? 'chevrons-left' : 'chevrons-right'} size={28} tint={chrome.text} />
        <ChromeText variant="numeral" tabular>{Math.abs(offset)}</ChromeText>
      </View>
    </View>
  )
}

// Only a hold for the full time released over the padlock unlocks. Drifting away, a system gesture or leaving the app cancels it
export function UnlockButton({ visible, onHold, onUnlock }: { visible: boolean; onHold: () => void; onUnlock: () => void }) {
  const chrome = useChrome()
  const [phase, setPhase] = useState<HoldPhase>('idle')
  const phaseRef = useRef<HoldPhase>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const box = useRef({ width: 0, height: 0 })
  const start = useRef({ x: 0, y: 0, pageX: 0, pageY: 0 })
  const fill = useRef(new Animated.Value(0)).current
  const callbacks = useRef({ onHold, onUnlock })
  callbacks.current = { onHold, onUnlock }

  const apply = (event: HoldEvent) => {
    const before = phaseRef.current
    const step = nextHold(before, event)
    phaseRef.current = step.phase
    setPhase(step.phase)
    if (before === 'idle' && step.phase === 'holding') {
      fill.setValue(0)
      Animated.timing(fill, { toValue: 1, duration: UNLOCK_HOLD_MS, useNativeDriver: false }).start()
      timer.current = setTimeout(() => apply('elapsed'), UNLOCK_HOLD_MS)
    }
    if (step.phase === 'idle') {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      fill.stopAnimation()
      fill.setValue(0)
    }
    if (step.unlock) callbacks.current.onUnlock()
  }
  const applyRef = useRef(apply)
  applyRef.current = apply

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state !== 'active') applyRef.current('cancel') })
    return () => {
      subscription.remove()
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  const moved = (event: GestureResponderEvent) => {
    const { pageX, pageY } = event.nativeEvent
    const x = start.current.x + pageX - start.current.pageX
    const y = start.current.y + pageY - start.current.pageY
    if (leftHoldArea(x, y, box.current.width, box.current.height)) apply('cancel')
  }

  const ready = phase === 'ready'
  const shown = visible || phase !== 'idle'
  return (
    <View
      pointerEvents={shown ? 'auto' : 'none'}
      style={[styles.unlock, { opacity: shown ? 1 : 0, backgroundColor: chrome.overlay, borderColor: chrome.borderStrong }]}
      onLayout={(event) => { box.current = event.nativeEvent.layout }}
      accessible
      accessibilityRole="button"
      accessibilityLabel={t(ready ? 'player.unlockReleaseHint' : 'player.unlockHint')}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => {
        const { locationX, locationY, pageX, pageY } = event.nativeEvent
        start.current = { x: locationX, y: locationY, pageX, pageY }
        callbacks.current.onHold()
        apply('press')
      }}
      onResponderMove={moved}
      onResponderRelease={() => apply('release')}
      onResponderTerminate={() => apply('cancel')}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.unlockFill, { backgroundColor: chrome.primary, width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
      />
      <View pointerEvents="none" style={styles.unlockContent}>
        <Icon name="lock" size={20} tint={chrome.text} />
        <ChromeText variant="button">{t(ready ? 'player.unlockReleaseHint' : 'player.unlockHint')}</ChromeText>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  skip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.lg, borderRadius: radius.control, borderWidth: 1 },
  card: { width: 300, gap: space.xs, padding: space.md, borderRadius: radius.dialog, borderWidth: StyleSheet.hairlineWidth },
  cardButtons: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
  notice: { paddingVertical: space.sm, paddingHorizontal: space.lg, borderRadius: radius.control, borderWidth: StyleSheet.hairlineWidth },
  feedbackSide: { position: 'absolute', top: 0, bottom: 0, width: '35%', alignItems: 'center', justifyContent: 'center' },
  feedbackLeft: { left: 0 },
  feedbackRight: { right: 0 },
  feedback: { width: 96, height: 96, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  unlock: { minHeight: 56, borderRadius: radius.pill, borderWidth: 1, overflow: 'hidden', justifyContent: 'center' },
  unlockFill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  unlockContent: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
})
