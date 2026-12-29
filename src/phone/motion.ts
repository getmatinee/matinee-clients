// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Timing of every animation in the phone app and the system's reduce-motion setting that turns them off

import { useSyncExternalStore } from 'react'
import { AccessibilityInfo } from 'react-native'
import { Easing, withRepeat, withSequence, withSpring, withTiming, type WithTimingConfig } from 'react-native-reanimated'

// Milliseconds. Feedback stays within 120 to 220, pictures take 200 to 600
export const durations = {
  press: 120,
  focus: 120,
  content: 180,
  image: 200,
  enter: 260,
  ambiance: 400,
  pulse: 2000,
}

export const PRESSED_SCALE = 0.96
export const ENTER_RISE = 8

const easeOut = Easing.out(Easing.quad)
const releaseSpring = { damping: 14, stiffness: 320, mass: 1 }

let reduced = false
const listeners = new Set<() => void>()
let watching = false

function publish(next: boolean): void {
  if (next === reduced) return
  reduced = next
  listeners.forEach((listener) => listener())
}

function watch(): void {
  if (watching) return
  watching = true
  AccessibilityInfo.isReduceMotionEnabled().then(publish).catch(() => {})
  AccessibilityInfo.addEventListener('reduceMotionChanged', publish)
}

function subscribe(listener: () => void): () => void {
  watch()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// Follows the setting while the app runs, so turning it on in the system settings stops the next animation
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => reduced)
}

// The value lands at once under reduced motion, otherwise it eases there
export function ease(to: number, isReduced: boolean, duration: number, config: Omit<WithTimingConfig, 'duration'> = {}): number {
  return isReduced ? to : withTiming(to, { duration, easing: easeOut, ...config })
}

export function release(to: number, isReduced: boolean): number {
  return isReduced ? to : withSpring(to, releaseSpring)
}

// Swells to peak and settles back, the beat of a finished download
export function pop(peak: number, isReduced: boolean): number {
  return isReduced ? 1 : withSequence(withTiming(peak, { duration: durations.press, easing: easeOut }), withSpring(1, releaseSpring))
}

// Opacity from 1 down to low and back over one period, forever, and a steady middle under reduced motion
export function pulse(low: number, isReduced: boolean): number {
  if (isReduced) return (1 + low) / 2
  const half = { duration: durations.pulse / 2, easing: Easing.bezier(0.4, 0, 0.6, 1) }
  return withRepeat(withSequence(withTiming(low, half), withTiming(1, half)), -1)
}
