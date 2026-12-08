import { useRef, useState, type FormEvent } from "react";
import { ApiError, getKeyinfo, type KeyInfo } from "../lib/api";
import { parseLinkCode } from "../lib/link";
import * as session from "../lib/session";
import { openKeyinfo } from "../lib/unlock";
import { Logo } from "./Logo";

/** Link this browser like a new phone: link code + master password (+ the authenticator code with 2FA). The form
 *  uses username/password fields so the browser's own password manager can offer to keep them, if you want. */
export function LinkScreen({ reason }: { reason?: string }) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [needOtp, setNeedOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(reason ? "" : "");
  // Key info already fetched for this code (with 2FA, each fetch uses up a code), kept only while this screen is up.
  const info = useRef<{ code: string; keyinfo: KeyInfo } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const parsed = parseLinkCode(code);
    if (!parsed) return setError("That is not a Kozu link code. On the phone: Settings › Sync › Copy link code.");
    if (!parsed.join) return setError("This link code is from an older Kozu. Make a new one on the phone.");
    if (!password) return setError("Enter your master password.");
    setBusy(true);
    setProgress(0);
    try {
      if (info.current?.code !== code.trim()) {
        const r = await getKeyinfo(parsed.url, parsed.vaultId, parsed.join, needOtp ? otp : undefined);
        info.current = { code: code.trim(), keyinfo: r.keyinfo };
      }
      const linked = await openKeyinfo(parsed.url, info.current.keyinfo, password, setProgress, parsed.vaultId);
      info.current = null;
      setPassword("");
      await session.open(linked);
    } catch (err: any) {
      if (err instanceof ApiError && err.needCode) {
        setNeedOtp(true);
        setError(otp ? err.message : "");
      } else setError(String(err?.message || err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="gate">
      <form className="gate-card" onSubmit={submit} autoComplete="on">
        <div className="brand">
          <Logo size={64} />
          <div>
            <h1>Kozu</h1>
            <div className="muted">{reason || "Your diary, khata and notes, on the web."}</div>
          </div>
        </div>
        <div className="card">
          <label className="lbl" htmlFor="code">Link code</label>
          <input id="code" name="username" className="field" autoComplete="username" spellCheck={false} placeholder="kosh:https://…" value={code} onChange={(e) => setCode(e.target.value)} />
          <label className="lbl" htmlFor="pw">Master password</label>
          <input id="pw" name="password" type="password" className="field" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {needOtp ? (
            <>
              <label className="lbl" htmlFor="otp">Authenticator code</label>
              <input id="otp" className="field num" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" value={otp} onChange={(e) => setOtp(e.target.value)} autoFocus />
            </>
          ) : null}
          {error ? <div className="error" role="alert">{error}</div> : null}
          <button className="btn primary" style={{ width: "100%", marginTop: 18 }} disabled={busy}>
            {busy ? (progress > 0 ? "Opening…" : "Checking…") : needOtp ? "Unlock" : "Unlock"}
          </button>
          {busy && progress > 0 ? <div className="progress" aria-hidden><i style={{ width: `${Math.round(progress * 100)}%` }} /></div> : null}
        </div>
        <p className="note-small">
          On your phone: Settings › Sync › Copy link code. Your password never leaves this browser.
          Cards and passwords stay on the phone.
        </p>
      </form>
    </main>
  );
}
