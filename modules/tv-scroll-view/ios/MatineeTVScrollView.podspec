# Copyright (C) 2024-2026 Swissmakers GmbH
# Author: Michael André Reber
# License: AGPL-3.0-or-later
# https://github.com/getmatinee/matinee

# CocoaPods spec for the tv-scroll-view Expo module, which only the Apple TV app links

require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'MatineeTVScrollView'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.author         = 'Matinee'
  s.homepage       = 'https://github.com/getmatinee/matinee'
  s.platforms      = { :tvos => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  install_modules_dependencies(s)

  s.source_files = '**/*.mm'
end
