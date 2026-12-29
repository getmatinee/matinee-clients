// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Leaves react-native-webview out of the tvOS build, because it has no tvOS class and the generated component list crashes on the missing one

const isTV = process.env.EXPO_TV === '1'

module.exports = isTV ? { dependencies: { 'react-native-webview': { platforms: { ios: null } } } } : {}
