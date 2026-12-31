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
stop() { [ $bad = 0 ] || { echo "Stopped: $1"; exit 1; }; }
# The keyboard on the screen, as on a phone: the flows close it with Back, which would leave Kozu if it never showed.
adb shell settings put secure show_ime_with_hard_keyboard 1
# A slow test machine makes the emulator's own home screen hang, and its "isn't responding" box covers Kozu. Those boxes
# are switched off; a crash or hang of Kozu itself is read from the log at the end, and fails the run.
adb shell settings put global hide_error_dialogs 1
adb logcat -G 16M
sleep 45; adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1
adb shell settings put system screen_off_timeout 1800000

git worktree add -q --detach old "${FROM:-v1.29.0}"
adb install old.apk || exit 1
# 1.29.0 sometimes shows an empty welcome page after setup (fixed in 1.30.0), so its setup may take a few tries.
for try in 1 2 3; do maestro test old/app/.maestro/01-setup-and-diary.yaml > flow.log 2>&1 && break; echo "old setup, try $try did not finish"; done
for f in 02-khata-and-count 03-wallet 04-notes; do flow "old $f" "old/app/.maestro/$f.yaml"; stop "the old version could not be filled with data"; done
adb shell dumpsys package $APP | grep -E "versionName|versionCode" | head -2
adb install -r new.apk || { echo "FAIL the update does not install"; exit 1; }
adb shell dumpsys package $APP | grep -E "versionName|versionCode" | head -2
flow "after the update everything is there" app/.maestro/20-after-update.yaml; stop "the update lost something"

for f in app/.maestro/[0-9]*.yaml; do
  # Everything after the first flow needs the vault that flow makes.
  case "$f" in *02-*) stop "a new vault could not be set up";; esac
  case "$f" in *20-after-update*) continue;; esac
  flow "new $(basename "$f" .yaml)" "$f"
done
crash=$(adb logcat -d | grep -E "ANR in $APP|Process: $APP" -B1 -A9 | head -60)
[ -n "$crash" ] && { bad=1; echo "FAIL Kozu crashed or hung:"; echo "$crash"; }
[ $bad = 0 ] && echo "ALL PHONE TESTS PASSED"
exit $bad
