// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Handle on the navigation tree for code that sits above the tabs or outside every screen

import { StackActions, createNavigationContainerRef, type NavigationAction } from '@react-navigation/native'
import type { RootStackParamList } from './navigation'

export const navigationRef = createNavigationContainerRef<RootStackParamList>()

// The players sit above the tabs and cannot reach a page themselves. This closes them first, then the action lands in the tab in front
export function leaveForPage(action: NavigationAction): void {
  if (!navigationRef.isReady()) return
  navigationRef.dispatch(StackActions.popTo('Tabs'))
  navigationRef.dispatch(action)
}
