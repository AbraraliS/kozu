// Signs release builds with your own key when these Gradle properties are set (keep them in
// ~/.gradle/gradle.properties, never in the repo): KOSH_STORE_FILE, KOSH_STORE_PASSWORD,
// KOSH_KEY_ALIAS, KOSH_KEY_PASSWORD. Without them the release build falls back to the debug key.
const { withAppBuildGradle } = require("expo/config-plugins");

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    let g = c.modResults.contents;
    if (g.includes("KOSH_STORE_FILE")) return c;
    g = g.replace(
      /signingConfigs \{/,
      `signingConfigs {
        release {
            if (project.hasProperty('KOSH_STORE_FILE')) {
                storeFile file(KOSH_STORE_FILE)
                storePassword KOSH_STORE_PASSWORD
                keyAlias KOSH_KEY_ALIAS
                keyPassword KOSH_KEY_PASSWORD
            }
        }`,
    );
    g = g.replace(
      /(release \{[^{}]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig project.hasProperty('KOSH_STORE_FILE') ? signingConfigs.release : signingConfigs.debug`,
    );
    c.modResults.contents = g;
    return c;
  });
};
