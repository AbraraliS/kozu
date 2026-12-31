#!/usr/bin/env bash
# Run by .github/workflows/phone.yml on an emulator, from the root of the repository, with old.apk and new.apk beside it.
set -u
APP=dev.criza.kosh
export MAESTRO_DRIVER_STARTUP_TIMEOUT=180000
bad=0
flow() { # name, file
  echo "::group::$1"
  if maestro test "$2" > flow.log 2>&1; then echo "PASS $1"; else
    bad=1; echo "FAIL $1"; grep -vE '^\s*$' flow.log | tail -45
    echo "--- on the screen:"; maestro hierarchy 2>/dev/null | grep -oE '"(text|accessibilityText|resource-id)" : "[^"]+"' | sort -u | head -70
    adb logcat -d -t 400 | grep -E "ReactNativeJS|AndroidRuntime|FATAL|$APP.*(Exception|Error)" | tail -25
  fi
  echo "::endgroup::"
}
adb shell settings put secure show_ime_with_hard_keyboard 0
adb shell settings put system screen_off_timeout 1800000

git worktree add -q --detach old "${FROM:-v1.29.0}"
adb install old.apk || exit 1
for f in 01-setup-and-diary 02-khata-and-count 03-wallet 04-notes; do flow "old $f" "old/app/.maestro/$f.yaml"; done
adb shell dumpsys package $APP | grep -E "versionName|versionCode" | head -2
adb install -r new.apk || { echo "FAIL the update does not install"; exit 1; }
adb shell dumpsys package $APP | grep -E "versionName|versionCode" | head -2
flow "after the update everything is there" app/.maestro/20-after-update.yaml

for f in app/.maestro/[0-9]*.yaml; do
  case "$f" in *20-after-update*) continue;; esac
  flow "new $(basename "$f" .yaml)" "$f"
done
adb logcat -d | grep -E "FATAL EXCEPTION" -A6 | head -40
[ $bad = 0 ] && echo "ALL PHONE TESTS PASSED"
exit $bad
