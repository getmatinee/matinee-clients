// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Release signing. Without the MATINEE_UPLOAD_* key the phone app uses the sideload key of the Capacitor app

const { withAppBuildGradle } = require('expo/config-plugins')

const MARKER = 'matinee-release-signing'

const UPLOAD = `
// ${MARKER}, injected by plugins/withReleaseSigning.js
def matineeStoreFile = System.getenv("MATINEE_UPLOAD_KEYSTORE")
if (matineeStoreFile) {
    android {
        signingConfigs {
            matineeRelease {
                storeFile = file(matineeStoreFile)
                storePassword = System.getenv("MATINEE_UPLOAD_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("MATINEE_UPLOAD_KEY_ALIAS")
                keyPassword = System.getenv("MATINEE_UPLOAD_KEY_PASSWORD") ?: System.getenv("MATINEE_UPLOAD_KEYSTORE_PASSWORD")
            }
        }
        buildTypes {
            release {
                signingConfig = android.signingConfigs.matineeRelease
            }
        }
    }
}
`

// scripts/build-apk-container.sh of matinee-mobile writes both files. Store and key share one password
const SIDELOAD = `
// Relative MATINEE_SIDELOAD_KEYSTORE paths count from the project root, the directory above android/
def matineeSideloadPath = System.getenv("MATINEE_SIDELOAD_KEYSTORE") ?: "../matinee-mobile/android/sideload.keystore"
def matineeSideloadStore = new File(matineeSideloadPath).isAbsolute() ? new File(matineeSideloadPath) : new File(rootDir.parentFile, matineeSideloadPath)
def matineeSideloadProps = new Properties()
def matineeSideloadPropsFile = new File(matineeSideloadStore.parentFile, "sideload.properties")
if (matineeSideloadPropsFile.isFile()) {
    matineeSideloadPropsFile.withInputStream { matineeSideloadProps.load(it) }
}
if (!matineeStoreFile && matineeSideloadStore.isFile() && matineeSideloadProps["storePassword"]) {
    android {
        signingConfigs {
            matineeSideload {
                storeFile = matineeSideloadStore
                storePassword = matineeSideloadProps["storePassword"]
                keyAlias = matineeSideloadProps["keyAlias"] ?: "matinee-sideload"
                keyPassword = matineeSideloadProps["keyPassword"] ?: matineeSideloadProps["storePassword"]
            }
        }
        buildTypes {
            release {
                signingConfig = android.signingConfigs.matineeSideload
            }
        }
    }
} else if (!matineeStoreFile) {
    logger.warn("matinee: no sideload keystore with its sideload.properties at " + matineeSideloadStore + ", so this release build is debug-signed and cannot update an installed Matinee app")
}
`

function signingSnippet(target) {
  return target === 'phone' ? UPLOAD + SIDELOAD : UPLOAD
}

// EXPO_TV is the same switch app.config.js reads to pick the target
function currentTarget() {
  return process.env.EXPO_TV === '1' ? 'tv' : 'phone'
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes(MARKER)) {
      c.modResults.contents += signingSnippet(currentTarget())
    }
    return c
  })
}
module.exports.signingSnippet = signingSnippet
