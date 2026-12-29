#!/usr/bin/env bash
# Copyright (C) 2024-2026 Swissmakers GmbH
# Author: Michael André Reber
# License: AGPL-3.0-or-later
# https://github.com/getmatinee/matinee

# Builds the release APK and AAB of one target on this machine into dist/, tv by default or phone. MATINEE_BUILD sets the build part of the version code
set -euo pipefail
cd "$(dirname "$0")/.."

TARGET="${1:-tv}"
case "$TARGET" in
  tv)
    export EXPO_TV=1
    APP=matinee-tv
    MODULE_TESTS=":codec-support:testDebugUnitTest :setup-server:testDebugUnitTest"
    ;;
  phone)
    unset EXPO_TV
    APP=matinee-mobile
    MODULE_TESTS=":downloads:testDebugUnitTest :media-player:testDebugUnitTest :phone-system:testDebugUnitTest :qr-scanner:testDebugUnitTest"
    ;;
  *)
    echo "error: unknown target $TARGET, expected tv or phone" >&2
    exit 1
    ;;
esac

if [ ! -d node_modules ]; then
  echo "==> Installing dependencies"
  npm install
  npx expo install --fix
fi

if [ -z "${ANDROID_HOME:-}" ]; then
  for sdk in "$HOME/Library/Android/sdk" "$HOME/Android/Sdk"; do
    if [ -d "$sdk/platform-tools" ]; then
      export ANDROID_HOME="$sdk"
      break
    fi
  done
fi
if [ -z "${ANDROID_HOME:-}" ]; then
  echo "error: no Android SDK found, set ANDROID_HOME to its directory" >&2
  exit 1
fi

echo "==> Generating the native Android project for $TARGET"
npx expo prebuild --platform android --clean --no-install

echo "==> Running the module tests and building the release APK and AAB"
cd android
./gradlew $MODULE_TESTS assembleRelease bundleRelease

mkdir -p ../dist
cp app/build/outputs/apk/release/app-release.apk "../dist/$APP.apk"
cp app/build/outputs/bundle/release/app-release.aab "../dist/$APP.aab"
echo
echo "==> Done: dist/$APP.apk + dist/$APP.aab"
if [ "$TARGET" = "tv" ]; then
  echo "    Install on your TV with: adb connect <tv-ip>:5555 && adb install -r dist/$APP.apk"
else
  echo "    Install with: adb install -r dist/$APP.apk"
fi
