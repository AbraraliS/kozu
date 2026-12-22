// Android versionCode from the version: 1.26.0 -> 1026000. Always goes up with the version, wherever it is built.
//   node scripts/version-code.mjs [version]
import { readFileSync, writeFileSync } from "node:fs";
const file = new URL("../app.json", import.meta.url);
const j = JSON.parse(readFileSync(file, "utf8"));
if (process.argv[2]) j.expo.version = process.argv[2];
const [a, b, c] = j.expo.version.split(".").map(Number);
j.expo.android.versionCode = a * 1000000 + b * 1000 + c;
writeFileSync(file, JSON.stringify(j, null, 2));
console.log(j.expo.version, j.expo.android.versionCode);
