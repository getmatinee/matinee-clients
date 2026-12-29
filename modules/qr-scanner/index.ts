// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// QR code scanner of the Android phone app. iOS uses expo-camera instead

import type { ComponentType } from 'react'
import type { ViewProps } from 'react-native'
import { requireNativeView } from 'expo'

export type QrScannerProps = ViewProps & { onScanned: (event: { nativeEvent: { text: string } }) => void; onFailed: () => void }

let view: ComponentType<QrScannerProps> | null = null

// Looked up on first use, because only the Android phone build links the view
export function qrScannerView(): ComponentType<QrScannerProps> {
  view ??= requireNativeView<QrScannerProps>('MatineeQrScanner')
  return view
}
