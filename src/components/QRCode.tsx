// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// QR code drawn as plain Views from the qrcode-generator matrix, with no SVG dependency

import { useMemo } from 'react'
import { PixelRatio, View } from 'react-native'
import qrcode from 'qrcode-generator'
import { dp } from '../scale'

const QUIET_MODULES = 4

// Each row lists its runs of dark modules by first column and length
function darkRuns(value: string): { count: number; rows: [number, number][][] } {
  const qr = qrcode(0, 'M')
  qr.addData(value)
  qr.make()
  const count = qr.getModuleCount()
  const rows: [number, number][][] = []
  for (let r = 0; r < count; r++) {
    const runs: [number, number][] = []
    for (let c = 0; c < count; c++) {
      if (!qr.isDark(r, c)) continue
      const last = runs[runs.length - 1]
      if (last && last[0] + last[1] === c) last[1] += 1
      else runs.push([c, 1])
    }
    rows.push(runs)
  }
  return { count, rows }
}

// Every module covers whole device pixels, since a fractional one leaves seams at 720p that scanners trip over. The code then stays a little inside size
export default function QRCode({ value, size = dp(220) }: { value: string; size?: number }) {
  const { count, rows } = useMemo(() => darkRuns(value), [value])
  const ratio = PixelRatio.get()
  const modules = count + QUIET_MODULES * 2
  const moduleSize = Math.floor((size * ratio) / modules) / ratio
  return (
    <View style={{ width: size, height: size, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: moduleSize * count, height: moduleSize * count }}>
        {rows.map((runs, r) =>
          runs.map(([column, length]) => (
            <View
              key={`${r}-${column}`}
              style={{ position: 'absolute', top: r * moduleSize, left: column * moduleSize, width: length * moduleSize, height: moduleSize, backgroundColor: '#000000' }}
            />
          )),
        )}
      </View>
    </View>
  )
}
