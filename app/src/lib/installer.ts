// Download a release APK and open Android's installer for it (native side of lib/update.ts).
import Constants from "expo-constants";
import * as FS from "expo-file-system/legacy";
import type { Release } from "./update";
import { away } from "./vault";

export const currentVersion = () => Constants.expoConfig?.version || "0.0.0";

/** Downloads the APK (progress 0..1) and opens the installer. Android asks the owner to allow
 *  "install unknown apps" for Kozu the first time. */
export async function installUpdate(rel: Release, onProgress?: (p: number) => void) {
  const dest = `${FS.cacheDirectory}kozu-${rel.version}.apk`;
  const dl = FS.createDownloadResumable(rel.url, dest, {}, (e) => {
    const total = e.totalBytesExpectedToWrite || rel.size || 0;
    if (total > 0) onProgress?.(Math.min(1, e.totalBytesWritten / total));
  });
  const r = await dl.downloadAsync();
  if (!r || r.status !== 200) throw new Error("Download failed. Try again on Wi-Fi.");
  const uri = await FS.getContentUriAsync(r.uri);
  // Loaded only here: older builds without the native module still start.
  const IntentLauncher = require("expo-intent-launcher") as typeof import("expo-intent-launcher");
  await away(() => IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
    data: uri,
    type: "application/vnd.android.package-archive",
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
  }));
}

/** Remove downloaded APKs once the new version runs. */
export async function cleanUpdates() {
  try {
    const files = await FS.readDirectoryAsync(FS.cacheDirectory!);
    for (const f of files) if (/^kozu-.*\.apk$/.test(f)) await FS.deleteAsync(FS.cacheDirectory + f, { idempotent: true });
  } catch {}
}
