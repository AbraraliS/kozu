# Building and self-hosting Kozu

This page covers building the Android app yourself and running your own servers. You do not need any of
it to use Kozu: the signed APK is on [GitHub Releases](https://github.com/AbraraliS/kozu/releases/latest).

A build you make is signed with your key, not Kozu's. Android will not install it over the official app
(or the other way round), so uninstall one first, after saving an encrypted backup.

If you share a changed version, the AGPL and [NOTICE](../NOTICE) apply: publish its source, give it your
own name and icon, and change the app id (`android.package` in `app/app.json`).

## Before you start

- Node.js 24 and npm.
- Run the checks first:

```bash
cd app
npm ci
npm test            # vitest
npx tsc --noEmit    # typecheck
```

## Option 1: build in your fork with GitHub Actions (recommended)

No Android tools on your computer. `.github/workflows/android.yml` runs the tests, makes the native
project, builds a release APK and signs it.

1. Fork the repository.
2. Make a signing key once, and keep it safe. Every update must be signed with the same key.

   ```bash
   keytool -genkeypair -v -keystore kozu.jks -alias kosh -keyalg RSA -keysize 4096 -validity 10000
   base64 -w0 kozu.jks > kozu.jks.b64       # macOS: base64 -i kozu.jks -o kozu.jks.b64
   ```

   The workflow uses the alias `kosh` and the same password for the store and the key.
3. In your fork: Settings › Secrets and variables › Actions › New repository secret:

   | Secret | Value |
   | --- | --- |
   | `KOSH_KEYSTORE_B64` | the contents of `kozu.jks.b64` |
   | `KOSH_STORE_PASSWORD` | the keystore password |

4. Actions › Android › Run workflow (or push to `main`). The APK is in the run's Artifacts.
5. Push a tag like `v1.2.3` to also publish the APK as a GitHub Release in your fork.

Delete `kozu.jks.b64` afterwards and never commit the `.jks` file (it is git-ignored).

Tick "emulator" when you run the workflow by hand to also get an x86_64 debug APK that loads code from
Metro (`npm start` in `app/`).

## Option 2: build on your computer

Needs JDK 17 and the Android SDK (Android Studio installs both). Builds are heavy; on Windows, keep the
repository in a short path (for example `C:\k`) or the native build fails on path length.

```bash
cd app
npm ci
npx expo prebuild -p android --clean
cd android
./gradlew assembleDebug              # debug APK: app/android/app/build/outputs/apk/debug/
```

For a release APK signed with your own key, put these in `~/.gradle/gradle.properties` (never in the
repository), then run `./gradlew assembleRelease`:

```properties
KOSH_STORE_FILE=/full/path/to/kozu.jks
KOSH_STORE_PASSWORD=...
KOSH_KEY_ALIAS=kosh
KOSH_KEY_PASSWORD=...
```

Without them the release build is signed with the debug key (`app/plugins/with-release-signing.js`).

End-to-end tests: install [Maestro](https://maestro.mobile.dev), start an emulator, install the app, then
`maestro test app/.maestro`.

## Self-host the sync server

Ready-made script and full guide: [deploy/sync](../deploy/sync/README.md). In short, from the repository
root:

```bash
bash deploy/sync/deploy.sh
```

It creates a D1 database in your Cloudflare account, applies `worker/schema.sql` and deploys
`worker/index.js` with its own config file, so the root `wrangler.jsonc` stays untouched. The root
`wrangler.jsonc` points at the project's own database; do not deploy with it.

The Worker reads:

| Name | Kind | What it is |
| --- | --- | --- |
| `DB` | D1 binding | vaults and encrypted records |
| `API_LIMIT` | rate limit binding | 120 calls a minute per address |
| `REGISTER_LIMIT` | rate limit binding | 5 new vaults a minute per address |
| `INVITE_CODE` | optional secret | only phones that send this code can make a new vault |
| `ALLOWED_ORIGINS` | optional variable | comma-separated web addresses allowed to call the API from a browser (your web app) |

Then in the app: Settings › Sync › your Worker address.

## Self-host the AI server

Docker Compose or a one-script Linux setup: [deploy/ai](../deploy/ai/README.md). Background and
timings: [AI-SERVER.md](AI-SERVER.md).

## Web app

Coming: [deploy/web](../deploy/web/README.md).
