// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps the modules only the phone app uses out of the Android TV build, where their libraries would ship unused

const { withSettingsGradle } = require('expo/config-plugins')

const PHONE_ONLY = ['qr-scanner']
const START = 'expoAutolinking.useExpoModules()'

// Autolinking reads the list when it starts, so the line goes ahead of the call that starts it
function excludePhoneModules(settings) {
  const line = `expoAutolinking.exclude = [${PHONE_ONLY.map((name) => `"${name}"`).join(', ')}]`
  if (settings.includes(line)) return settings
  if (!settings.includes(START)) throw new Error('settings.gradle does not start Expo autolinking')
  return settings.replace(START, `${line}\n${START}`)
}

module.exports = function withTvAutolinking(config) {
  return withSettingsGradle(config, (c) => {
    c.modResults.contents = excludePhoneModules(c.modResults.contents)
    return c
  })
}
module.exports.excludePhoneModules = excludePhoneModules
