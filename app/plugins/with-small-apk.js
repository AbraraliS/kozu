// Smaller APK without changing what the app does:
// - The text reader (ML Kit) ships Chinese, Japanese and Korean models that Kosh never asks for (it reads
//   Latin text; Devanagari stays). Leaving them out saves several MB.
// - Old JNI libraries are packed compressed instead of stored, so the download is smaller.
const { withAppBuildGradle } = require("expo/config-plugins");

const DROP = ["text-recognition-chinese", "text-recognition-japanese", "text-recognition-korean"];

module.exports = function withSmallApk(config) {
  return withAppBuildGradle(config, (c) => {
    let g = c.modResults.contents;
    if (g.includes("kosh-small-apk")) return c;
    g += `
// kosh-small-apk
configurations.all {
${DROP.map((m) => `    exclude group: 'com.google.mlkit', module: '${m}'`).join("\n")}
}
`;
    c.modResults.contents = g;
    return c;
  });
};
