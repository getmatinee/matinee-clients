// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Evaluates the build configuration for one target the way expo prebuild does with EXPO_TV set or unset

import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function evaluated(file, target) {
  const configPath = require.resolve(file)
  const before = process.env.EXPO_TV
  if (target === 'tv') process.env.EXPO_TV = '1'
  else delete process.env.EXPO_TV
  try {
    delete require.cache[configPath]
    return require(configPath)
  } finally {
    if (before === undefined) delete process.env.EXPO_TV
    else process.env.EXPO_TV = before
  }
}

export const appConfig = (target) => evaluated('../app.config.js', target)
export const linkingConfig = (target) => evaluated('../react-native.config.js', target)
