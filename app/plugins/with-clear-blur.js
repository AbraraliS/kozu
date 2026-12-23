// The blur library lays a fine grain over every blurred area. Glass should be clear, and the water lens (LensView.kt)
// would pull that grain into streaks. expo-blur has no setting for it, so this turns it off in the one call that sets
// the blur up, before Gradle compiles it (package.json builds expo-blur from source for that). If a new version changes
// the call, prebuild says so and the grain simply stays.
const fs = require("fs");
const path = require("path");
const { withDangerousMod, WarningAggregator } = require("expo/config-plugins");

const WAS = "blurView.setupWith(dimezisBlurTarget)";
const NOW = "blurView.setupWith(dimezisBlurTarget, 4f, false)";

module.exports = function withClearBlur(config) {
  return withDangerousMod(config, ["android", async (c) => {
    try {
      const root = path.dirname(require.resolve("expo-blur/package.json", { paths: [c.modRequest.projectRoot] }));
      const file = path.join(root, "android/src/main/java/expo/modules/blur/ExpoBlurView.kt");
      const src = fs.readFileSync(file, "utf8");
      if (src.includes(NOW)) return c;
      if (!src.includes(WAS)) throw new Error("the setup call has changed");
      fs.writeFileSync(file, src.replace(WAS, NOW));
    } catch (e) {
      WarningAggregator.addWarningAndroid("with-clear-blur", `Blur keeps its grain: ${e.message}`);
    }
    return c;
  }]);
};
