import { describe, expect, it } from "vitest";
import { compareVersions, findUpdate, readFeed } from "../src/lib/update";

describe("updates", () => {
  it("compares versions", () => {
    expect(compareVersions("1.10.0", "1.9.2")).toBe(1);
    expect(compareVersions("v1.10.0", "1.10.0")).toBe(0);
    expect(compareVersions("1.10", "1.10.1")).toBe(-1);
    expect(compareVersions("2.0.0-beta", "1.99.0")).toBe(1);
  });

  it("reads our feed and a GitHub release", () => {
    expect(readFeed({ version: "1.11.0", url: "https://x/kozu.apk", size: 9 })).toEqual({ version: "1.11.0", url: "https://x/kozu.apk", size: 9, notes: undefined });
    expect(readFeed({ tag_name: "v1.11.0", body: "New", assets: [{ name: "notes.txt" }, { name: "kosh-1.11.0-30.apk", browser_download_url: "https://g/a.apk", size: 5 }] }))
      .toEqual({ version: "1.11.0", url: "https://g/a.apk", size: 5, notes: "New" });
    expect(readFeed({ message: "Not Found" })).toBeNull();
  });

  it("offers a release only when newer", async () => {
    const f = (async () => ({ ok: true, json: async () => ({ tag_name: "v1.12.0", assets: [{ name: "a.apk", browser_download_url: "https://github.com/AbraraliS/kozu/releases/download/v1.12.0/a.apk" }] }) })) as any;
    expect((await findUpdate("1.10.0", f))?.version).toBe("1.12.0");
    expect(await findUpdate("1.12.0", f)).toBeNull();
    // An APK from anywhere else is never offered.
    const other = (async () => ({ ok: true, json: async () => ({ tag_name: "v9.0.0", assets: [{ name: "a.apk", browser_download_url: "https://evil.example/a.apk" }] }) })) as any;
    expect(await findUpdate("1.0.0", other)).toBeNull();
    const down = (async () => { throw new Error("offline"); }) as any;
    expect(await findUpdate("1.0.0", down)).toBeNull();
  });
});
