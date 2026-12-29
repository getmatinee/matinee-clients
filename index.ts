// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

import { Platform } from 'react-native'
import { registerRootComponent } from 'expo'
import App from './App'
import PhoneApp from './src/phone/PhoneApp'

registerRootComponent(Platform.isTV ? App : PhoneApp)
