// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Adds the CarPlay scene. It never connects until Apple grants the carplay-audio entitlement

const { withInfoPlist } = require('expo/config-plugins')

const WINDOW_ROLE = 'UIWindowSceneSessionRoleApplication'
const CARPLAY_ROLE = 'CPTemplateApplicationSceneSessionRoleApplication'

// The Objective-C name of CarPlaySceneDelegate in modules/media-player, which lives outside the app module
const CARPLAY_DELEGATE = 'MatineeCarPlaySceneDelegate'

const WINDOW_SCENE = {
  UISceneConfigurationName: 'Default Configuration',
  UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
}

const CARPLAY_SCENE = {
  UISceneConfigurationName: 'CarPlay Configuration',
  UISceneDelegateClassName: CARPLAY_DELEGATE,
}

function addCarPlayScene(infoPlist) {
  const manifest = { ...(infoPlist.UIApplicationSceneManifest ?? {}) }
  const configurations = { ...(manifest.UISceneConfigurations ?? {}) }
  if (!Array.isArray(configurations[WINDOW_ROLE]) || configurations[WINDOW_ROLE].length === 0) {
    configurations[WINDOW_ROLE] = [WINDOW_SCENE]
  }
  configurations[CARPLAY_ROLE] = [CARPLAY_SCENE]
  // One window scene only, because a second iPad window would start a second React surface beside the first
  manifest.UIApplicationSupportsMultipleScenes = false
  manifest.UISceneConfigurations = configurations
  return { ...infoPlist, UIApplicationSceneManifest: manifest }
}

module.exports = function withCarPlay(config) {
  if (process.env.EXPO_TV === '1') return config
  return withInfoPlist(config, (c) => {
    c.modResults = addCarPlayScene(c.modResults)
    return c
  })
}
module.exports.addCarPlayScene = addCarPlayScene
module.exports.CARPLAY_DELEGATE = CARPLAY_DELEGATE
