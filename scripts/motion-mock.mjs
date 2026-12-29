// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Stands in for the Reanimated motion primitives, so a screen renders under the node test runner with every animation already at its end

import React from 'react'

export const motionState = { reduceMotion: false }

const host = (type) => ({ children, ...props }) => React.createElement(type, props, children)

export function mockMotion(test) {
  test.mock.module(new URL('../src/components/motion.tsx', import.meta.url).href, { exports: {
    useReduceMotion: () => motionState.reduceMotion,
    FocusGrow: host('FocusGrow'),
    Pulse: host('Pulse'),
    CrossFadeImage: host('CrossFadeImage'),
    Fade: function Fade({ visible, onHidden, children, ...props }) {
      React.useEffect(() => {
        if (!visible) onHidden?.()
      }, [visible])
      return React.createElement('Fade', { visible, ...props }, children)
    },
    Slide: function Slide({ active, onDone, children, ...props }) {
      React.useEffect(() => {
        if (active) onDone?.()
      }, [active])
      return React.createElement('Slide', { active, ...props }, children)
    },
  } })
}
