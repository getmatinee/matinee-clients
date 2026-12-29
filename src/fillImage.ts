// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Style for a bundled picture that has to cover its parent

import { StyleSheet } from 'react-native'

// Bundled pictures carry their own width and height, and those win over the four edges
export const fillImage = { ...StyleSheet.absoluteFill, width: '100%', height: '100%' } as const
