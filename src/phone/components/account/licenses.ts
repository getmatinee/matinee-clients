// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The app's own license and the third-party software it ships with, as the about section lists them

// packages names the package.json dependencies an entry covers, so a test catches a dependency nobody listed
export interface LicenseEntry {
  name: string
  license: string
  packages: string[]
}

export const SOURCE_URL = 'https://github.com/getmatinee/matinee'

export const licenses: LicenseEntry[] = [
  { name: 'Matinee', license: 'AGPL-3.0-or-later', packages: [] },
  { name: 'React', license: 'MIT', packages: ['react'] },
  { name: 'React Native', license: 'MIT', packages: ['react-native'] },
  { name: 'Expo', license: 'MIT', packages: ['expo', 'expo-build-properties', 'expo-font', 'expo-haptics', 'expo-linear-gradient', 'expo-splash-screen'] },
  { name: 'React Navigation', license: 'MIT', packages: ['@react-navigation/bottom-tabs', '@react-navigation/native', '@react-navigation/native-stack'] },
  { name: 'react-native-video', license: 'MIT', packages: ['react-native-video'] },
  { name: 'expo-image-picker', license: 'MIT', packages: ['expo-image-picker'] },
  { name: 'expo-camera', license: 'MIT', packages: ['expo-camera'] },
  { name: 'react-native-webview', license: 'MIT', packages: ['react-native-webview'] },
  { name: 'react-native-screens', license: 'MIT', packages: ['react-native-screens'] },
  { name: 'React Native Reanimated', license: 'MIT', packages: ['react-native-reanimated', 'react-native-worklets'] },
  { name: 'react-native-svg', license: 'MIT', packages: ['react-native-svg'] },
  { name: 'react-native-safe-area-context', license: 'MIT', packages: ['react-native-safe-area-context'] },
  { name: 'AsyncStorage', license: 'MIT', packages: ['@react-native-async-storage/async-storage'] },
  { name: 'qrcode-generator', license: 'MIT', packages: ['qrcode-generator'] },
  { name: 'Feather icons', license: 'MIT', packages: ['@expo/vector-icons'] },
  { name: 'Material Icons', license: 'Apache-2.0', packages: ['@expo/vector-icons'] },
  { name: 'AndroidX Media3', license: 'Apache-2.0', packages: [] },
  { name: 'AndroidX CameraX', license: 'Apache-2.0', packages: [] },
  { name: 'ZXing', license: 'Apache-2.0', packages: [] },
  { name: 'Source Sans 3', license: 'OFL-1.1', packages: [] },
]
