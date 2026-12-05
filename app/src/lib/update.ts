// In-app updates: find a newer signed APK, download it, and hand it to Android's installer.
// Feed: the public repo's GitHub Releases (each tag v* carries the signed APK built by CI).
// Android itself refuses an APK not signed with the same key, so a bad download cannot replace Kozu.

export type Release = { version: string; url: string; size?: number; notes?: string };

export const FEEDS = [
  "https://api.github.com/repos/AbraraliS/kozu/releases/latest",
];

/** -1, 0 or 1 for dotted versions ("1.10.0" > "1.9.2"). Leading "v" and build suffixes are ignored. */
export function compareVersions(a: string, b: string) {
  const p = (v: string) => v.replace(/^v/i, "").split(/[-+]/)[0].split(".").map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Reads either feed's JSON: our latest.json, or a GitHub release with an .apk asset. */
export function readFeed(j: any): Release | null {
  if (!j || typeof j !== "object") return null;
  if (j.version && j.url) return { version: String(j.version), url: String(j.url), size: j.size, notes: j.notes };
  const apk = (j.assets || []).find((a: any) => /\.apk$/i.test(a?.name || ""));
  if (j.tag_name && apk?.browser_download_url) return { version: String(j.tag_name).replace(/^v/i, ""), url: apk.browser_download_url, size: apk.size, notes: j.body || "" };
  return null;
}

/** Only APKs from Kozu's own releases are downloaded (over HTTPS). Android also checks the signature. */
export const trustedApk = (url: string) => /^https:\/\/github\.com\/AbraraliS\/kozu\/releases\/download\/[^?#]+\.apk$/i.test(url);

/** The newest release any feed offers, if it is newer than `current`. */
export async function findUpdate(current: string, fetcher: typeof fetch = fetch): Promise<Release | null> {
  let best: Release | null = null;
  for (const url of FEEDS) {
    try {
      const r = await fetcher(url, { headers: { accept: "application/json" } });
      if (!r.ok) continue;
      const rel = readFeed(await r.json());
      if (rel && trustedApk(rel.url) && (!best || compareVersions(rel.version, best.version) > 0)) best = rel;
    } catch {
      // offline or feed not set up yet: try the next one
    }
  }
  return best && compareVersions(best.version, current) > 0 ? best : null;
}
