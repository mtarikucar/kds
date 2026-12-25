#!/usr/bin/env bash
# Pictures of the tour (scripts/tour.mjs), in step with it.
#   pictures.sh android|ios <output folder> <name of the first page> <name> ...
set -euo pipefail
phone=$1 out=$2
shift 2
mkdir -p "$out"

take() {
  if [ "$phone" = android ]; then adb exec-out screencap -p > "$out/$1.png"
  else xcrun simctl io booted screenshot "$out/$1.png" >/dev/null 2>&1; fi
  echo "$1"
}

first=$((${TOUR_FIRST:-45000} / 1000)) step=$((${TOUR_STEP:-12000} / 1000))
start=$(date +%s)
[ -n "${TOUR_AT:-}" ] && start=$((TOUR_AT / 1000 - first))
i=0
for name in "$@"; do
  # Shortly before the guide goes on to the next page. iOS takes its time.
  at=$((start + first + i * step - (step + 5) / 8))
  [ "$phone" = ios ] && at=$((at - 6))
  now=$(date +%s)
  [ "$at" -gt "$now" ] && sleep $((at - now))
  take "$name"
  i=$((i + 1))
done
