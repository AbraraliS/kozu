// Tapjacking guard: the main window ignores touches while another app's window covers it (an overlay that
// tricks the owner into tapping "Copy password" or "Allow"). Android 12+ already blocks most untrusted
// overlays; this covers older phones and the overlay types Android still lets through.
// Also blocks screenshots from the very first frame; modules/kosh-display lifts it if the owner allows them.
// Adds two lines to MainActivity.onCreate, right after super.onCreate(null).
const { withMainActivity, WarningAggregator } = require("expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");

module.exports = function withSecureWindow(config) {
  return withMainActivity(config, (c) => {
    const java = c.modResults.language === "java";
    try {
      const out = mergeContents({
        src: c.modResults.contents,
        newSrc: java ? "    getWindow().getDecorView().setFilterTouchesWhenObscured(true);\n    getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);" : "    window.decorView.filterTouchesWhenObscured = true\n    window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)",
        tag: "kozu-secure-window",
        anchor: /super\.onCreate\(/,
        offset: 1,
        comment: "    //",
      });
      if (!out.didMerge && !out.contents.includes("kozu-secure-window")) throw new Error("anchor not found");
      c.modResults.contents = out.contents;
    } catch (e) {
      WarningAggregator.addWarningAndroid("with-secure-window", `Could not add the tapjacking guard to MainActivity: ${e.message}`);
    }
    return c;
  });
};
