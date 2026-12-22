// Smaller APK without changing what the app does:
// - The text reader (ML Kit) ships Chinese, Japanese and Korean models that Kozu never asks for (it reads
//   Latin text; Devanagari stays). Leaving them out saves several MB.
// - Latin and Devanagari text and barcodes use Google Play services' copy of the same reader (same classes, same results) instead of
//   bundling it (~13 MB). Play services fetches the model once, at install (the meta-data below), so scanning still
//   works offline after that.
const { withAndroidManifest, withAppBuildGradle } = require("expo/config-plugins");

const DROP = ["text-recognition-chinese", "text-recognition-japanese", "text-recognition-korean"];
const SWAP = {
  "com.google.mlkit:text-recognition": "com.google.android.gms:play-services-mlkit-text-recognition:19.0.1",
  "com.google.mlkit:text-recognition-devanagari": "com.google.android.gms:play-services-mlkit-text-recognition-devanagari:16.0.1",
  // Camera barcode/QR reading (expo-camera): same swap, ~5 MB.
  "com.google.mlkit:barcode-scanning": "com.google.android.gms:play-services-mlkit-barcode-scanning:18.3.1",
};

function withGradle(config) {
  return withAppBuildGradle(config, (c) => {
    let g = c.modResults.contents;
    if (g.includes("kosh-small-apk")) return c;
    g += `
// kosh-small-apk
configurations.all {
${DROP.map((m) => `    exclude group: 'com.google.mlkit', module: '${m}'`).join("\n")}
    resolutionStrategy.dependencySubstitution {
${Object.entries(SWAP).map(([from, to]) => `        substitute module('${from}') using module('${to}')`).join("\n")}
    }
}
`;
    // Compress the app's own code inside the APK (~6 MB less to download; Android unpacks it at install).
    // smartcard_list.txt names card chips for EmvTemplate's readAt, which Kozu's reader leaves off.
    g += `
android {
    packagingOptions {
        dex { useLegacyPackaging = true }
        resources { excludes += ['**/smartcard_list.txt'] }
    }
}
`;
    c.modResults.contents = g;
    return c;
  });
}

function withModelDownload(config) {
  return withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application?.[0];
    if (!app) return c;
    app["meta-data"] = (app["meta-data"] || []).filter((m) => m.$["android:name"] !== "com.google.mlkit.vision.DEPENDENCIES");
    // expo-camera declares the same key ("barcode_ui"); keep its value too and tell the merger ours wins.
    c.modResults.manifest.$["xmlns:tools"] = c.modResults.manifest.$["xmlns:tools"] || "http://schemas.android.com/tools";
    app["meta-data"].push({ $: { "android:name": "com.google.mlkit.vision.DEPENDENCIES", "android:value": "ocr,ocr_devanagari,barcode,barcode_ui", "tools:replace": "android:value" } });
    return c;
  });
}

module.exports = function withSmallApk(config) {
  return withModelDownload(withGradle(config));
};
