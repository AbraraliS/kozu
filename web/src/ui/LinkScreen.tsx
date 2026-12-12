import { useEffect, useRef, useState, type FormEvent } from "react";
import { renderSVG } from "uqr";
import { ApiError, HERE, getKeyinfo, type KeyInfo } from "../lib/api";
import { parseLinkCode } from "../lib/link";
import { startPairing, waitForPhone, type Pairing } from "../lib/pair";
import * as session from "../lib/session";
import { openKeyinfo } from "../lib/unlock";
import { Logo } from "./Logo";
import { GlassChoices, Loading } from "./GlassControls";

const LINK_MODES = [
  { value: "phone", label: "Scan with phone" },
  { value: "code", label: "Link code" },
] as const;

/** Open Kozu on the web. On a Kozu server's own web app the default is "Scan with your phone" (nothing to type);
 *  the link code + master password (+ the code from the authenticator or the Kozu app) is the other way. */
export function LinkScreen({ reason }: { reason?: string }) {
  const [mode, setMode] = useState<"phone" | "code">(HERE ? "phone" : "code");
  const [stay, setStay] = useState(true);
  const remembered = session.isRemembered();
  const [reopening, setReopening] = useState(false);
  const reopen = async () => {
    setReopening(true);
    const ok = await session.resume();
    setReopening(false);
    if (!ok) setMode(HERE ? "phone" : "code");
  };

  return (
    <main className="gate">
      <div className="gate-card">
        <div className="brand">
          <Logo size={64} />
          <div>
            <h1>Kozu</h1>
            <div className="muted">{reason || "Your diary, khata and notes, on the web."}</div>
          </div>
        </div>

        <div className="gate-content">
          {remembered && HERE ? (
            <div className="card">
              <button className="btn primary" style={{ width: "100%" }} disabled={reopening} onClick={reopen}>{reopening ? "Opening…" : "Open Kozu"}</button>
              <button className="btn" style={{ width: "100%", marginTop: 10 }} onClick={() => session.signOut()}>Sign out of this browser</button>
            </div>
          ) : (
            <>
              {HERE ? (
                <GlassChoices options={LINK_MODES} value={mode} onChange={setMode} panelId="link-panel" label="Sign-in method" />
              ) : null}
              <div id="link-panel" className="link-panel" role={HERE ? "tabpanel" : undefined}
                aria-label={HERE ? (mode === "phone" ? "Phone pairing" : "Unlock form") : undefined}
                tabIndex={HERE ? 0 : undefined}>
                {mode === "phone" ? <PhonePair stay={stay} /> : <CodeForm stay={stay} />}
              </div>
              {HERE ? (
                <label className="check-row note-small">
                  <input type="checkbox" aria-label="Stay signed in" aria-describedby="stay-detail" checked={stay} onChange={(e) => setStay(e.target.checked)} />
                  <span>Stay signed in <span id="stay-detail">on this browser for 30 days</span></span>
                </label>
              ) : null}
            </>
          )}
          <p className="note-small">
            Cards and passwords stay on the phone. Your password and keys never leave this browser.{" "}
            <a href="https://github.com/AbraraliS/kozu" target="_blank" rel="noreferrer">Source</a>
          </p>
        </div>
      </div>
    </main>
  );
}

/** Show a QR; the phone scans it in Kozu (Settings › Sync › Link a browser) and the browser opens. */
function PhonePair({ stay }: { stay: boolean }) {
  const [p, setP] = useState<Pairing | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "expired" | "error" | "opening">("loading");
  const [error, setError] = useState("");
  const stayRef = useRef(stay);
  stayRef.current = stay;
  const [round, setRound] = useState(0);
  useEffect(() => {
    let stop = () => {};
    let gone = false;
    setState("loading");
    startPairing()
      .then((np) => {
        if (gone) return;
        setP(np);
        setState("ready");
        stop = waitForPhone(np, async (linked) => {
          setState("opening");
          try { await session.open(linked, { keepDays: stayRef.current ? 30 : 0 }); }
          catch (e: any) { setError(String(e?.message || e)); setState("error"); }
        }, () => setState("expired"));
      })
      .catch((e) => { if (!gone) { setError(String(e?.message || e)); setState("error"); } });
    return () => { gone = true; stop(); };
  }, [round]);

  return (
    <div className="card phone-pair view-enter">
      {state === "ready" && p ? (
        <>
          <div className="qr" aria-label="Link code to scan with the Kozu app"
            dangerouslySetInnerHTML={{ __html: renderSVG(p.text, { border: 1 }) }} />
          <div className="muted" style={{ fontSize: 14 }}>On your phone open <b>Kozu › Settings › Sync › Link a browser</b> and scan this.</div>
        </>
      ) : state === "expired" ? (
        <>
          <div className="muted" style={{ margin: "24px 0 16px" }}>This code expired.</div>
          <button className="btn primary" onClick={() => setRound((n) => n + 1)}>Show a new code</button>
        </>
      ) : state === "error" ? (
        <>
          <div className="error" role="alert">{error || "Could not start linking."}</div>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => setRound((n) => n + 1)}>Try again</button>
        </>
      ) : (
        <div className="qr-wait">
          <div className="qr-placeholder" aria-hidden="true" />
          <Loading>{state === "opening" ? "Opening…" : "Getting a code…"}</Loading>
        </div>
      )}
    </div>
  );
}

/** Link like a new phone: link code + master password (+ the 6-digit code with two-step login). The form uses
 *  username/password fields so the browser's own password manager can offer to keep them, if you want. */
function CodeForm({ stay }: { stay: boolean }) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [needOtp, setNeedOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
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
      // "Stay signed in" works when this page is served by the same server the link code points to.
      await session.open(linked, { keepDays: stay && HERE && parsed.url.replace(/\/$/, "") === HERE ? 30 : 0 });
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
    <form className="card code-form view-enter" onSubmit={submit} autoComplete="on" aria-busy={busy}>
      <label className="lbl" htmlFor="code">Link code</label>
      <input id="code" name="username" className="field" autoComplete="username" spellCheck={false} placeholder="kosh:https://…" value={code} onChange={(e) => setCode(e.target.value)} />
      <label className="lbl" htmlFor="pw">Master password</label>
      <input id="pw" name="password" type="password" className="field" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      {needOtp ? (
        <>
          <label className="lbl" htmlFor="otp">Login code</label>
          <input id="otp" className="field num" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" value={otp} onChange={(e) => setOtp(e.target.value)} autoFocus />
          <div className="note-small" style={{ marginTop: 6 }}>From your authenticator, or in the Kozu app: Settings › Sync › Login code.</div>
        </>
      ) : null}
      {error ? <div className="error" role="alert">{error}</div> : null}
      <button className="btn primary" style={{ width: "100%", marginTop: 18 }} disabled={busy}>
        {busy ? (progress > 0 ? "Opening…" : "Checking…") : "Unlock"}
      </button>
      {busy && progress > 0 ? <div className="progress" aria-hidden><i style={{ width: `${Math.round(progress * 100)}%` }} /></div> : null}
      <p className="note-small">On your phone: Settings › Sync › Copy link code.</p>
    </form>
  );
}
