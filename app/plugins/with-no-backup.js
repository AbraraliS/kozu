// No copy of Kozu's data leaves the phone through Android itself. allowBackup=false (app.json) stops Google
// Drive backups, but on Android 12+ a phone-to-phone transfer (setup of a new phone, a cable copy) ignores it;
// these data extraction rules exclude every file from both. The vault is encrypted and bound to this phone's
// Keystore anyway; this keeps even the ciphertext and the settings files where they are.
const fs = require("fs");
const path = require("path");
const { withAndroidManifest, withDangerousMod, AndroidConfig } = require("expo/config-plugins");

const NAME = "kozu_data_extraction_rules";
const DOMAINS = ["root", "file", "database", "sharedpref", "external", "device_root", "device_file", "device_database", "device_sharedpref"];
const excludes = DOMAINS.map((d) => `    <exclude domain="${d}" path="." />`).join("\n");
const XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by plugins/with-no-backup.js: nothing is backed up or moved to another phone. -->
<data-extraction-rules>
  <cloud-backup>
${excludes}
  </cloud-backup>
  <device-transfer>
${excludes}
  </device-transfer>
</data-extraction-rules>
`;

module.exports = function withNoBackup(config) {
  config = withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.$["android:allowBackup"] = "false";
    app.$["android:fullBackupContent"] = "false";
    app.$["android:dataExtractionRules"] = `@xml/${NAME}`;
    return c;
  });
  return withDangerousMod(config, ["android", async (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, "app", "src", "main", "res", "xml");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${NAME}.xml`), XML);
    return c;
  }]);
};
