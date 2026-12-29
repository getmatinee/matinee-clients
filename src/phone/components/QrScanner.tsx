// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Camera that reads a QR code on the device, the module of this app on Android and the system reader on iOS

import { PermissionsAndroid, Platform, type StyleProp, type ViewStyle } from 'react-native'
import { qrScannerView } from '../../../modules/qr-scanner'

// False when the system refuses without asking, which only its settings can change
export async function requestCamera(): Promise<boolean> {
  if (Platform.OS === 'android') {
    return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)) === PermissionsAndroid.RESULTS.GRANTED
  }
  const { Camera } = require('expo-camera') as typeof import('expo-camera')
  return (await Camera.requestCameraPermissionsAsync()).granted
}

// Looks the permission up without asking for it
export async function cameraAllowed(): Promise<boolean> {
  if (Platform.OS === 'android') return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA)
  const { Camera } = require('expo-camera') as typeof import('expo-camera')
  return (await Camera.getCameraPermissionsAsync()).granted
}

export default function QrScanner({ onScanned, onFailed, style }: { onScanned: (text: string) => void; onFailed: () => void; style?: StyleProp<ViewStyle> }) {
  if (Platform.OS === 'android') {
    const Scanner = qrScannerView()
    return <Scanner style={style} onScanned={(event) => onScanned(event.nativeEvent.text)} onFailed={onFailed} />
  }
  // Android leaves the package out of its build and both apps share one bundle, so it loads only when an iPhone opens the camera
  const { CameraView } = require('expo-camera') as typeof import('expo-camera')
  return (
    <CameraView
      style={style}
      facing="back"
      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
      onBarcodeScanned={(found) => onScanned(found.data)}
      onMountError={onFailed}
    />
  )
}
