# Copyright (C) 2024-2026 Swissmakers GmbH
# Author: Michael André Reber
# License: AGPL-3.0-or-later
# https://github.com/getmatinee/matinee

# CocoaPods spec for the media-player Expo module, iOS only since the audio engine serves CarPlay and the lock screen

require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'MatineeMediaPlayer'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.author         = 'Matinee'
  s.homepage       = 'https://github.com/getmatinee/matinee'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.0'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'CarPlay', 'MediaPlayer', 'Security'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.swift'
  s.exclude_files = 'Tests/**/*'
  # Static framework code has no bundle of its own at runtime, so the pictures travel in a resource bundle beside it
  s.resource_bundles = { 'MatineeMediaPlayer' => ['Resources/*.png'] }

  s.test_spec 'Tests' do |test_spec|
    test_spec.source_files = 'Tests/**/*.swift'
    # The bundle has no Objective-C++ of its own, yet the React pods it links need the C++ runtime
    test_spec.libraries = 'c++'
  end
end
