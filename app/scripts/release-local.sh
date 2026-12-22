#!/usr/bin/env bash
# Signed release APK built on this PC (Git Bash), the same way .github/workflows/android.yml does it.
#   bash app/scripts/release-local.sh <out.apk> [arm64-v8a|x86_64]
# Signing values (KOSH_STORE_FILE, KOSH_STORE_PASSWORD, KOSH_KEY_ALIAS, KOSH_KEY_PASSWORD) come from
# ~/.gradle/gradle.properties. JAVA_HOME (17) and ANDROID_HOME must be set. x86_64 is for the emulator only.
set -euo pipefail
OUT="$1"; ARCH="${2:-arm64-v8a}"
cd "$(dirname "$0")/.."
APP="$(pwd)"
export NODE_ENV=production
KEEP="$(mktemp)"; cp app.json "$KEEP"
trap 'cp "$KEEP" "$APP/app.json"; rm -f "$KEEP"' EXIT # the version code is set for the build only
node scripts/version-code.mjs
npx expo prebuild -p android --no-install
cd android
rm -f app/build/outputs/apk/release/*.apk
./gradlew assembleRelease -I "$(cygpath -m "$APP" 2>/dev/null || echo "$APP")/scripts/release-local.init.gradle" --build-cache --max-workers=3 \
  -PreactNativeArchitectures="$ARCH" -x lintVitalRelease -x lintVitalAnalyzeRelease \
  "-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g" "-Dkotlin.daemon.jvmargs=-Xmx1500m"
cp app/build/outputs/apk/release/*.apk "$OUT"
echo "APK_DONE $OUT"
