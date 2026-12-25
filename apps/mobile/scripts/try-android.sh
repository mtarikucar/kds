#!/usr/bin/env bash
# Starts the release build and then the tour build on the running emulator.
#   try-android.sh <release.apk> <tour.apk> <output folder>
set -euo pipefail
release=$1 tour=$2 out=$3
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"

# Drawing the 3D room without a graphics card keeps the emulator so busy that
# adb can lose it for a moment.
connected() {
  adb reconnect offline >/dev/null 2>&1 || true
  timeout 90 adb wait-for-device
}

start() {
  connected
  adb shell am force-stop com.hummytummy.app || true
  sleep 3
  connected
  adb uninstall com.hummytummy.app >/dev/null 2>&1 || true
  adb install --no-streaming "$1"
  adb logcat -c
  adb shell am start -W -n com.hummytummy.app/.MainActivity
}
adb shell settings put system accelerometer_rotation 0
adb shell settings put global window_animation_scale 0
# "Pixel Launcher isn't responding" would lie over every picture.
adb shell settings put global hide_error_dialogs 1
# That setting does not take away one that is open already, from the slow
# start of the emulator. Nothing here needs the launcher, so it goes.
adb shell pm disable-user --user 0 com.google.android.apps.nexuslauncher || true
adb shell cmd alarm set-timezone Europe/Istanbul
# A tidy status bar, as the store pictures want it.
demo() { adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null; }
adb shell settings put global sysui_demo_allowed 1
demo enter
demo clock -e hhmm 0941
demo battery -e level 100 -e plugged false
demo notifications -e visible false

start "$release"
sleep 40
adb exec-out screencap -p > "$out/01-login.png"
adb logcat -d > "$out/release.log"
adb shell pidof com.hummytummy.app || { echo "::error::The app is not running any more"; exit 1; }

start "$tour"
"$here/pictures.sh" android "$out" 02-dashboard 03-tables 04-kitchen 05-menu 06-reports 07-profile
adb logcat -d > "$out/tour.log"
adb shell pidof com.hummytummy.app || { echo "::error::The app is not running any more"; exit 1; }
