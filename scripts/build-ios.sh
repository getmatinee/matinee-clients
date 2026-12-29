#!/usr/bin/env bash
# Copyright (C) 2024-2026 Swissmakers GmbH
# Author: Michael André Reber
# License: AGPL-3.0-or-later
# https://github.com/getmatinee/matinee

# Builds an unsigned simulator app of the TV or the phone target, Release by default so the JS bundle is inside. MATINEE_BUILD sets the build number
set -euo pipefail
cd "$(dirname "$0")/.."

usage() {
  echo "Usage: $0 tv|phone [Debug|Release]" >&2
  exit 2
}

target="${1:-}"
configuration="${2:-Release}"
case "$configuration" in
  Debug|Release) ;;
  *) usage ;;
esac
case "$target" in
  tv)
    export EXPO_TV=1
    sdk=appletvsimulator
    destination='generic/platform=tvOS Simulator'
    ;;
  phone)
    unset EXPO_TV
    sdk=iphonesimulator
    destination='generic/platform=iOS Simulator'
    ;;
  *) usage ;;
esac

if [ ! -d node_modules ]; then
  echo "==> Installing dependencies"
  npm ci
fi

echo "==> Generating the native $target project"
npx expo prebuild --platform ios --clean

if [ "$target" = phone ] && [ "${MATINEE_SKIP_TESTS:-0}" != 1 ]; then
  scripts/test-ios-modules.sh
fi

echo "==> Building $configuration for the $sdk SDK"
xcodebuild \
  -workspace ios/Matinee.xcworkspace \
  -scheme Matinee \
  -configuration "$configuration" \
  -sdk "$sdk" \
  -destination "$destination" \
  -derivedDataPath ios/build \
  CODE_SIGNING_ALLOWED=NO \
  build

app="ios/build/Build/Products/$configuration-$sdk/Matinee.app"
echo
echo "==> Done: $app"
echo "    Install on a booted simulator with: xcrun simctl install booted $app"
