// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The TV app's motion, built once on Reanimated and animating only transform and opacity

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, type ImageResizeMode, type StyleProp, type ViewStyle } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { colors, motion } from '../theme'
import { dp } from '../scale'

const KEN_BURNS_SCALE = 1.06

export function useReduceMotion(): boolean {
  return useReducedMotion()
}

// Grows its child on focus. The glow sits on this wrapper because the child clips at its frame
export function FocusGrow({
  focused,
  scale,
  glowRadius,
  style,
  children,
}: {
  focused: boolean
  scale: number
  glowRadius?: number
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  const grow = useSharedValue(1)
  const glow = useSharedValue(0)
  useEffect(() => {
    grow.value = withTiming(focused ? scale : 1, { duration: motion.focus, easing: Easing.out(Easing.cubic) })
    glow.value = withTiming(focused ? 1 : 0, { duration: motion.glow })
  }, [focused, scale, grow, glow])
  const growStyle = useAnimatedStyle(() => ({ transform: [{ scale: grow.value }] }))
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }))
  return (
    <Animated.View style={[growStyle, style]}>
      {glowRadius !== undefined && (
        <Animated.View pointerEvents="none" style={[styles.glow, { borderRadius: glowRadius }, glowStyle]} />
      )}
      {children}
    </Animated.View>
  )
}

// appear fades in on mount, onHidden runs after a full fade out, layered fades a picture together with its scrims
export function Fade({
  visible,
  floor = 0,
  duration = motion.picture,
  appear = false,
  layered = false,
  onHidden,
  style,
  pointerEvents,
  children,
}: {
  visible: boolean
  floor?: number
  duration?: number
  appear?: boolean
  layered?: boolean
  onHidden?: () => void
  style?: StyleProp<ViewStyle>
  pointerEvents?: 'none' | 'box-none'
  children?: ReactNode
}) {
  const target = visible ? 1 : floor
  const opacity = useSharedValue(appear ? floor : target)
  const hiddenRef = useRef(onHidden)
  hiddenRef.current = onHidden
  const hidden = useCallback(() => hiddenRef.current?.(), [])
  useEffect(() => {
    opacity.value = withTiming(target, { duration, easing: Easing.out(Easing.cubic) }, (finished) => {
      'worklet'
      if (finished && !visible) scheduleOnRN(hidden)
    })
  }, [target, visible, duration, opacity, hidden])
  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Animated.View
      pointerEvents={pointerEvents}
      needsOffscreenAlphaCompositing={layered}
      renderToHardwareTextureAndroid={layered}
      style={[style, fadeStyle]}
    >
      {children}
    </Animated.View>
  )
}

// Loops the opacity between the floor and full, or holds it full under reduce motion
export function Pulse({
  floor = 0.55,
  duration = motion.pulse,
  style,
  children,
}: {
  floor?: number
  duration?: number
  style?: StyleProp<ViewStyle>
  children?: ReactNode
}) {
  const reduce = useReduceMotion()
  const opacity = useSharedValue(reduce ? 1 : floor)
  useEffect(() => {
    if (reduce) return
    opacity.value = withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true)
    return () => cancelAnimation(opacity)
  }, [reduce, floor, duration, opacity])
  const pulseStyle = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return <Animated.View style={[style, pulseStyle]}>{children}</Animated.View>
}

// Moves by translateX once active and reports when it has arrived. Under reduce motion it reports at once and stays put
export function Slide({
  active,
  to,
  duration = motion.curtain,
  onDone,
  style,
  children,
}: {
  active: boolean
  to: number
  duration?: number
  onDone?: () => void
  style?: StyleProp<ViewStyle>
  children?: ReactNode
}) {
  const reduce = useReduceMotion()
  const shift = useSharedValue(0)
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  const finish = useCallback(() => doneRef.current?.(), [])
  useEffect(() => {
    if (!active) return
    if (reduce) {
      finish()
      return
    }
    shift.value = withTiming(to, { duration, easing: Easing.inOut(Easing.cubic) }, (finished) => {
      'worklet'
      if (finished) scheduleOnRN(finish)
    })
  }, [active, reduce, to, duration, shift, finish])
  const slideStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value }] }))
  return <Animated.View style={[style, slideStyle]}>{children}</Animated.View>
}

interface Layer {
  key: number
  uri: string
  blurRadius: number
}

// Fades a new picture in once it has loaded. At most two pictures are decoded at a time
export function CrossFadeImage({
  uri,
  blurRadius = 0,
  duration = motion.hero,
  kenBurns = false,
  resizeMode = 'cover',
  style,
}: {
  uri: string
  blurRadius?: number
  duration?: number
  kenBurns?: boolean
  resizeMode?: ImageResizeMode
  style?: StyleProp<ViewStyle>
}) {
  const [layers, setLayers] = useState<{ back: Layer | null; front: Layer }>(() => ({
    back: null,
    front: { key: 0, uri, blurRadius },
  }))
  useEffect(() => {
    setLayers((current) => {
      if (current.front.uri === uri && current.front.blurRadius === blurRadius) return current
      return { back: current.front, front: { key: current.front.key + 1, uri, blurRadius } }
    })
  }, [uri, blurRadius])
  const settle = useCallback((key: number) => {
    setLayers((current) => (current.front.key === key && current.back ? { ...current, back: null } : current))
  }, [])
  return (
    <Animated.View pointerEvents="none" style={[styles.frame, style]}>
      {layers.back && (
        <PictureLayer key={layers.back.key} layer={layers.back} resizeMode={resizeMode} duration={duration} kenBurns={kenBurns} />
      )}
      <PictureLayer
        key={layers.front.key}
        layer={layers.front}
        resizeMode={resizeMode}
        duration={duration}
        kenBurns={kenBurns}
        onShown={settle}
      />
    </Animated.View>
  )
}

function PictureLayer({
  layer,
  resizeMode,
  duration,
  kenBurns,
  onShown,
}: {
  layer: Layer
  resizeMode: ImageResizeMode
  duration: number
  kenBurns: boolean
  onShown?: (key: number) => void
}) {
  const reduce = useReduceMotion()
  const opacity = useSharedValue(0)
  const zoom = useSharedValue(1)
  const shownRef = useRef(onShown)
  shownRef.current = onShown
  const shown = useCallback((key: number) => shownRef.current?.(key), [])
  useEffect(() => {
    if (!kenBurns || reduce) return
    zoom.value = withRepeat(withTiming(KEN_BURNS_SCALE, { duration: motion.kenBurns, easing: Easing.inOut(Easing.sin) }), -1, true)
    return () => cancelAnimation(zoom)
  }, [kenBurns, reduce, zoom])
  const layerStyle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: zoom.value }] }))
  const reveal = () => {
    const key = layer.key
    opacity.value = withTiming(1, { duration, easing: Easing.out(Easing.cubic) }, (finished) => {
      'worklet'
      if (finished) scheduleOnRN(shown, key)
    })
  }
  return (
    <Animated.Image
      source={{ uri: layer.uri }}
      blurRadius={layer.blurRadius}
      resizeMode={resizeMode}
      onLoad={reveal}
      style={[StyleSheet.absoluteFill, layerStyle]}
    />
  )
}

const styles = StyleSheet.create({
  frame: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  glow: {
    ...StyleSheet.absoluteFill,
    boxShadow: [{ offsetX: 0, offsetY: dp(12), blurRadius: dp(32), color: colors.glow }],
  },
})
