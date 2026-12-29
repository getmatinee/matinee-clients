// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Accent colour of native dialogs, terracotta in light mode and gold in dark mode

const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require('expo/config-plugins')

const ACCENT = 'colorAccent'
const LIGHT = '#B5502E'
const DARK = '#E7BE72'

function setAccent(resources, value) {
  return AndroidConfig.Colors.assignColorValue(resources, { name: ACCENT, value })
}

function useAccent(styles) {
  return AndroidConfig.Styles.assignStylesValue(styles, {
    add: true,
    parent: AndroidConfig.Styles.getAppThemeGroup(),
    name: ACCENT,
    value: `@color/${ACCENT}`,
  })
}

module.exports = function withPhoneTheme(config) {
  config = withAndroidColors(config, (c) => {
    c.modResults = setAccent(c.modResults, LIGHT)
    return c
  })
  config = withAndroidColorsNight(config, (c) => {
    c.modResults = setAccent(c.modResults, DARK)
    return c
  })
  return withAndroidStyles(config, (c) => {
    c.modResults = useAccent(c.modResults)
    return c
  })
}
module.exports.setAccent = setAccent
module.exports.useAccent = useAccent
