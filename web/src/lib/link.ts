// Link codes, the same ones a new phone uses (app/src/lib/sync.ts linkCode):
//   kosh:<server url>#<vault id>.<join secret>
// The join secret only lets the holder ask the server for the password-wrapped key info; it cannot read, change
// or delete anything. The password (and with 2FA, the authenticator code) is still needed.
export function parseLinkCode(text: string) {
  const m = String(text || "").trim().match(/^kosh:(https?:\/\/[^#\s]+)#([0-9a-f-]{36})(?:\.([A-Za-z0-9_-]{43}))?$/i);
  return m ? { url: m[1].replace(/\/$/, ""), vaultId: m[2], join: m[3] || undefined } : null;
}
