#!/usr/bin/env bash
# Copyright (C) 2024-2026 Swissmakers GmbH
# Author: Michael André Reber
# License: AGPL-3.0-or-later
# https://github.com/getmatinee/matinee

# Runs the XCTest suites of the downloads, media-player and phone-system modules on an iPhone simulator, built from the test_spec of each podspec
set -euo pipefail
cd "$(dirname "$0")/.."

pods=(MatineeMediaPlayer MatineeDownloads MatineePhoneSystem)
dirs=(media-player downloads phone-system)

if [ ! -f ios/Podfile ] || grep -q 'platform :tvos' ios/Podfile; then
  echo "==> Generating the native phone project"
  env -u EXPO_TV npx expo prebuild --platform ios --clean
fi

mkdir -p ios/build

# The Expo Podfile links the module pods without their test specs, and a pod named before use_expo_modules! keeps the options given here
if ! grep -q ":testspecs => \['Tests'\]" ios/Podfile; then
  block=""
  for i in "${!pods[@]}"; do
    block+="  pod '${pods[$i]}', :path => '../modules/${dirs[$i]}/ios', :testspecs => ['Tests']\n"
  done
  awk -v block="$block" '/^[[:space:]]*use_expo_modules!/ && !done { printf "%s", block; done = 1 } { print }' ios/Podfile > ios/Podfile.tests
  mv ios/Podfile.tests ios/Podfile
fi
echo "==> Installing the module test specs"
(cd ios && pod install > build/pod-install-tests.log 2>&1) || { tail -40 ios/build/pod-install-tests.log >&2; exit 1; }

simulator="${MATINEE_IOS_SIMULATOR:-$(xcrun simctl list devices available -j | node -e '
const { devices } = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
const version = (runtime) => (runtime.match(/iOS-([\d-]+)$/)?.[1] ?? "").split("-").map(Number)
const newer = (a, b) => { for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (b[i] ?? 0) - (a[i] ?? 0); return 0 }
const phones = Object.keys(devices).filter((runtime) => runtime.includes(".iOS-")).sort((a, b) => newer(version(a), version(b)))
  .flatMap((runtime) => devices[runtime].filter((device) => device.name.startsWith("iPhone")))
const pick = phones.find((device) => device.name === "iPhone 15") ?? phones[0]
if (!pick) process.exit(1)
console.log(pick.udid)
')}"
if [ -z "$simulator" ]; then
  echo "No iPhone simulator is installed. Set MATINEE_IOS_SIMULATOR to a device id." >&2
  exit 1
fi

for pod in "${pods[@]}"; do
  echo "==> Testing $pod"
  log="ios/build/test-$pod.log"
  if ! xcodebuild test \
    -workspace ios/Matinee.xcworkspace \
    -scheme "$pod-Unit-Tests" \
    -destination "id=$simulator" \
    -derivedDataPath ios/build \
    CODE_SIGNING_ALLOWED=NO > "$log" 2>&1; then
    grep -E 'error:|failed|\*\* TEST' "$log" | tail -40 >&2
    echo "The $pod tests failed, the full log is $log" >&2
    exit 1
  fi
  grep -E 'Executed [0-9]+ tests?' "$log" | tail -1
done
echo "==> All module tests passed"
