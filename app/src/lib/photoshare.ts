// Share or save a wallet photo. Inside Kozu photos are encrypted; a shared or saved copy is a normal picture,
// so the copy written for sharing is deleted right after the share sheet closes.
import * as FS from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { away } from "./vault";

const b64 = (dataUrl: string) => dataUrl.replace(/^data:image\/\w+;base64,/, "");
const safe = (name: string) => (name || "photo").replace(/[^\w\- ]+/g, "").trim().slice(0, 40) || "photo";

export async function sharePhoto(dataUrl: string, name = "Kozu photo") {
  const uri = `${FS.cacheDirectory}${safe(name)}.jpg`;
  await FS.writeAsStringAsync(uri, b64(dataUrl), { encoding: FS.EncodingType.Base64 });
  try {
    await away(() => Sharing.shareAsync(uri, { mimeType: "image/jpeg", dialogTitle: name }));
  } finally {
    await FS.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

/** Save into a folder the owner picks (Downloads, Pictures...). Returns false if they cancel. */
export async function downloadPhoto(dataUrl: string, name = "Kozu photo") {
  const SAF = FS.StorageAccessFramework;
  const perm = await away(() => SAF.requestDirectoryPermissionsAsync());
  if (!perm.granted) return false;
  const file = await SAF.createFileAsync(perm.directoryUri, `${safe(name)}-${Date.now()}`, "image/jpeg");
  await FS.writeAsStringAsync(file, b64(dataUrl), { encoding: FS.EncodingType.Base64 });
  return true;
}
