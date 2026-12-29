// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// One of the line drawings in the palette's link colour, at a stroke that stays the same weight at any size

import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { useColors } from '../ThemeContext'
import { GRID, drawings, type IllustrationName, type Shape } from './illustrations'

// Rendered line weight in points
const LINE = 2

function draw(shape: Shape, index: number, ink: string) {
  const paint = shape.fill === 'line' ? { fill: ink, stroke: 'none' } : null
  if (shape.d) return <Path key={index} d={shape.d} {...paint} />
  if (shape.rect) {
    const [x, y, width, height, rx] = shape.rect
    return <Rect key={index} x={x} y={y} width={width} height={height} rx={rx} {...paint} />
  }
  if (shape.circle) {
    const [cx, cy, r] = shape.circle
    return <Circle key={index} cx={cx} cy={cy} r={r} {...paint} />
  }
  return null
}

export default function Illustration({ name, size = 120 }: { name: IllustrationName; size?: number }) {
  const ink = useColors().primaryText
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${GRID} ${GRID}`}
      fill="none"
      stroke={ink}
      strokeWidth={(LINE * GRID) / size}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {drawings[name].map((shape, index) => draw(shape, index, ink))}
    </Svg>
  )
}
