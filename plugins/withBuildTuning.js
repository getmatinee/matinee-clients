// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Bakes the gradle tuning into the prebuild output. Kotlin 2.1 needs 1024m of metaspace on a cold cache, twice the cap of the Expo template

const { withGradleProperties } = require('expo/config-plugins')

const PROPERTIES = [
  { key: 'kotlin.compiler.execution.strategy', value: 'in-process' },
  { key: 'org.gradle.parallel', value: 'false' },
  { key: 'org.gradle.daemon', value: 'false' },
  { key: 'org.gradle.jvmargs', value: '-Xmx2048m -XX:MaxMetaspaceSize=1024m' },
  { key: 'kotlin.daemon.jvmargs', value: '-Xmx1024m -XX:MaxMetaspaceSize=256m' },
]

module.exports = function withBuildTuning(config) {
  return withGradleProperties(config, (c) => {
    for (const { key, value } of PROPERTIES) {
      const existing = c.modResults.find((item) => item.type === 'property' && item.key === key)
      if (existing) {
        existing.value = value
      } else {
        c.modResults.push({ type: 'property', key, value })
      }
    }
    return c
  })
}
