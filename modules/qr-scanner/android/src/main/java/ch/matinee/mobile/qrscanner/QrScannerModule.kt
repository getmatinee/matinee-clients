// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Expo module MatineeQrScanner of the Android phone app, the camera view that reads the QR code a TV shows

package ch.matinee.mobile.qrscanner

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class QrScannerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MatineeQrScanner")

    View(QrScannerView::class) {
      Events("onScanned", "onFailed")
    }
  }
}
