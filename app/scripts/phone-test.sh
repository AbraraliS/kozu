#!/usr/bin/env bash
# Run by .github/workflows/phone.yml on an emulator, from the root of the repository, with old.apk and new.apk beside it.
# PART=update: the old version is filled with data and updated. PART=first or rest: every flow, in two halves, each on its
# own emulator (the second half starts with the four flows that fill the vault).
set -u
PART="${PART:-update}"
APP=dev.criza.kosh
export MAESTRO_DRIVER_STARTUP_TIMEOUT=180000
bad=0
flow() { # name, file
  echo "::group::$1"
  if maestro test "$2" > flow.log 2>&1; then echo "PASS $1"; else
    bad=1; echo "FAIL $1"; grep -vE '^\s*$' flow.log | tail -45
    echo "--- on the screen:"; maestro hierarchy 2>/dev/null | grep -oE '"(text|accessibilityText|resource-id)" : "[^"]+"' | sort -u | head -70
    adb shell pidof $APP >/dev/null || { echo "--- Kozu is not running:"; died | tail -60; adb logcat -b events -d | grep -E "am_(proc_died|kill|crash|anr|finish_activity|destroy_activity).*$APP" | tail -8; }
    adb logcat -d -t 400 | grep -E "ReactNativeJS|AndroidRuntime|FATAL|$APP.*(Exception|Error)" | tail -25
  fi
  echo "::endgroup::"
}
# Kozu crashed (in Java or in native code), hung, or was ended by Android.
died() {
  adb logcat -b crash -d | grep -E "Process: $APP|>>> $APP" -B4 -A28 | cut -c1-220
  adb logcat -d | grep -E "ANR in $APP|lowmemorykiller.*$APP" | cut -c1-220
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


if [[ "$PART" = loop-* ]]; then
  v=${PART#loop-}; [ $v = old ] && { git worktree add -q --detach old v1.29.0; F=old/app/.maestro; } || F=app/.maestro
  adb install $v.apk
  for try in 1 2 3 4 5 6 7 8; do
    [ $v = old ] && { adb shell settings put global animator_duration_scale $((try % 2)); adb shell settings put global window_animation_scale $((try % 2)); }
    maestro test $F/01-setup-and-diary.yaml > flow.log 2>&1 && { echo "INFO old setup done on try $try"; break; }
  done
  adb shell settings put global animator_duration_scale 0; adb shell settings put global window_animation_scale 0
  for n in 1 2 3 4 5 6 7 8 9 10 11 12; do
    sed "s/home plants/plants x$n/; s/cat-Home Plants/cat-Plants X$n/" app/.maestro/14-categories.yaml > app/.maestro/loop.yaml
    sed -i '$a - assertVisible: { id: "khata" }' app/.maestro/loop.yaml
    if maestro test app/.maestro/loop.yaml > flow.log 2>&1; then echo "INFO old loop $v $n ok"; else echo "INFO old loop $v $n FAILED"; grep FAILED flow.log | head -2; adb shell pidof $APP || { echo "NOT RUNNING"; died | tail -70; adb logcat -b events -d | grep $APP | grep "am_" | tail -12; adb logcat -d | grep -E "$APP" | grep -vE "GmsClient|CXCP" | tail -25 | cut -c1-200; }; fi
  done
  died; exit 1
fi
if [ "$PART" = update ]; then
  git worktree add -q --detach old "${FROM:-v1.29.0}"
  adb install old.apk || exit 1
  # 1.29.0 often shows an empty welcome page after setup on a slow emulator (fixed in 1.30.0), so its setup may take a few
  # tries, with the phone's animations on and off in turn.
  for try in 1 2 3 4 5 6 7 8; do
    adb shell settings put global animator_duration_scale $((try % 2)); adb shell settings put global window_animation_scale $((try % 2))
    maestro test old/app/.maestro/01-setup-and-diary.yaml > flow.log 2>&1 && { echo "old setup done on try $try"; break; }
  done
  adb shell settings put global animator_duration_scale 0; adb shell settings put global window_animation_scale 0
  for f in 02-khata-and-count 03-wallet 04-notes; do flow "old $f" "old/app/.maestro/$f.yaml"; stop "the old version could not be filled with data"; done
  adb shell dumpsys package $APP | grep -E "versionName|versionCode" | head -2
  adb install -r new.apk || { echo "FAIL the update does not install"; exit 1; }
  adb shell dumpsys package $APP | grep -E "versionName|versionCode" | head -2
  flow "after the update everything is there" app/.maestro/20-after-update.yaml
else
  adb install new.apk || exit 1
  for f in app/.maestro/[0-9]*.yaml; do
    n=$(basename "$f" .yaml)
    case "$n" in 02-*) stop "a new vault could not be set up";; esac # everything after 01 needs the vault it makes
    case "$PART-$n" in *-20-after-update|first-1[1-9]-*|first-2*|rest-0[5-9]-*|rest-10-*) continue;; esac
    case "$n" in 21-*) adb shell locksettings set-pin 1234;; esac
    flow "new $n" "$f"
  done
fi
crash=$(died | head -80)
[ -n "$crash" ] && { bad=1; echo "FAIL Kozu crashed or hung:"; echo "$crash"; }
[ $bad = 0 ] && echo "ALL PHONE TESTS PASSED ($PART)"
exit $bad
