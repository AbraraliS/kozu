// Bottom sheets open and close quicker. react-native-screens has no setting for it on Android: its sheet animator
// runs for Android's default 300 ms with a slow start. This sets the time and a curve that starts at once, in the
// one file that makes the animation, before Gradle compiles it. If a new version of the library changes that
// file, prebuild says so and the sheets simply keep the library's own speed.
const fs = require("fs");
const path = require("path");
const { withDangerousMod, WarningAggregator } = require("expo/config-plugins");

const MARK = "// kozu-fast-sheets";
const STEPS = [
  [/(animatorSet\s*\.play\(slideAnimator\)[\s\S]*?\.with\(alphaAnimator\)\n)/, 240, "2f"],
  [/(animatorSet\.play\(alphaAnimator\)\.with\(slideAnimator\)\n)/, 180, "1.5f"],
];

module.exports = function withFastSheets(config) {
  return withDangerousMod(config, ["android", async (c) => {
    try {
      const root = path.dirname(require.resolve("react-native-screens/package.json", { paths: [c.modRequest.projectRoot] }));
      const file = path.join(root, "android/src/main/java/com/swmansion/rnscreens/bottomsheet/SheetAnimationCoordinator.kt");
      const src = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
      if (src.includes(MARK)) return c;
      let out = src;
      for (const [at, ms, curve] of STEPS) {
        const next = out.replace(at, `$1        animatorSet.duration = ${ms}L ${MARK}\n        animatorSet.interpolator = android.view.animation.DecelerateInterpolator(${curve})\n`);
        if (next === out) throw new Error("the animation code has changed");
        out = next;
      }
      fs.writeFileSync(file, out);
    } catch (e) {
      WarningAggregator.addWarningAndroid("with-fast-sheets", `Sheets keep their default speed: ${e.message}`);
    }
    return c;
  }]);
};
