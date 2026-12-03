// Settings: security, sync, AI and data. Grouped like iOS Settings.
import { useEffect, useState } from "react";
import { Segmented, SegmentedButton, Toggle, Button, Progressbar } from "konsta/react";
import { toast } from "sonner";
import { renderSVG } from "uqr";
import { useVault, deviceUnlock, disableDevice } from "../lib/vault.js";
import { biometricAvailable, registerPasskey } from "../lib/biometric.js";
import { getMeta } from "../lib/db.js";
import { enableSync, disableSync, syncNow, linkCode, defaultServer } from "../lib/sync.js";
import { LOCAL_MODELS, aiSettings, saveAiSettings, preloadLocal, isLocalModelCached, deleteLocalModel, useAiStatus, testOllama, webgpuAvailable } from "../lib/ai.js";
import { exportBackup, importBackup } from "../lib/backup.js";
import { pickFile } from "../lib/image.js";
import { timeAgo } from "../lib/format.js";
import { FormSheet, haptic } from "../ui.jsx";
import { RecoverySheet } from "./Lock.jsx";

const field = "flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3 placeholder:text-label3";

function Group({ title, footer, children }) {
  return (
    <section className="mt-7">
      {title && <div className="section-label">{title}</div>}
      <div className="group-card mx-4">{children}</div>
      {footer && <p className="caption px-8 mt-2 leading-snug">{footer}</p>}
    </section>
  );
}
function Line({ label, children, onClick, danger, tone }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className={`w-full flex items-center gap-3 px-4 min-h-[48px] border-b hairline last:border-0 text-left ${onClick ? "active:bg-surface2" : ""}`}>
      <span className={`flex-1 text-[17px] ${danger ? "text-ios-red" : tone || ""}`}>{label}</span>
      {children}
    </Tag>
  );
}

export default function Settings({ opened, onClose }) {
  return (
    <FormSheet opened={opened} onClose={onClose} title="Settings" left={<span />}>
      {opened && <Body />}
    </FormSheet>
  );
}

function Body() {
  return (
    <>
      <Security />
      <Sync />
      <AI />
      <Data />
      <Group title="About" footer="Kosh is open source (MIT). Your data is encrypted on this device with AES-256-GCM; the key comes from your password with Argon2id. Built with React, Konsta UI, Dexie, hash-wasm, WebLLM, TipTap, Recharts and Hono.">
        <Line label="Version"><span className="text-label2">0.1.0</span></Line>
      </Group>
      <div className="h-10" />
    </>
  );
}

// ---------- Security ----------
function Security() {
  const [autolock, setAutolock] = useState(localStorage.getItem("kosh.autolock") || "5");
  const [bio, setBio] = useState(null);
  const [canBio, setCanBio] = useState(false);
  const [ask, setAsk] = useState(null); // "bio" | "password" | "recovery"
  const [recovery, setRecovery] = useState(null);
  useEffect(() => {
    deviceUnlock().then(setBio);
    biometricAvailable().then(setCanBio);
  }, []);
  const setLock = (v) => {
    setAutolock(v);
    localStorage.setItem("kosh.autolock", v);
  };
  return (
    <>
      <Group title="Security" footer="Kosh locks itself when idle, and within a minute of being in the background.">
        <Line label="Auto-lock">
          <select className="bg-transparent outline-none text-[17px] text-label2 text-right" value={autolock} onChange={(e) => setLock(e.target.value)}>
            <option value="1">After 1 minute</option>
            <option value="5">After 5 minutes</option>
            <option value="15">After 15 minutes</option>
            <option value="0">Only in background</option>
          </select>
        </Line>
        {canBio && (
          <Line label="Fingerprint unlock">
            <Toggle checked={!!bio} onChange={() => (bio ? disableDevice().then(() => setBio(null)) : setAsk("bio"))} />
          </Line>
        )}
        <Line label="Change master password" tone="text-primary" onClick={() => setAsk("password")} />
        <Line label="Make a new recovery key" tone="text-primary" onClick={() => setAsk("recovery")} />
        <Line label="Lock now" tone="text-primary" onClick={() => useVault.getState().lock()} />
      </Group>
      <PasswordSheet
        mode={ask}
        onClose={() => setAsk(null)}
        onDone={async (pw, newPw) => {
          if (ask === "bio") {
            const { credentialId, prfSalt, bytes } = await registerPasskey();
            await useVault.getState().enableDevice(pw, credentialId, prfSalt, bytes);
            setBio(await deviceUnlock());
            toast.success("Fingerprint unlock is on for this phone.");
          } else if (ask === "password") {
            await useVault.getState().changePassword(pw, newPw);
            await disableDevice();
            setBio(null);
            syncNow().catch(() => {});
            toast.success("Password changed. Turn fingerprint unlock on again if you use it.");
          } else if (ask === "recovery") {
            setRecovery(await useVault.getState().newRecoveryKey(pw));
            syncNow().catch(() => {});
          }
        }}
      />
      {recovery && <RecoverySheet code={recovery} onDone={() => setRecovery(null)} />}
    </>
  );
}

function PasswordSheet({ mode, onClose, onDone }) {
  const [pw, setPw] = useState("");
  const [n1, setN1] = useState("");
  const [n2, setN2] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setPw("");
    setN1("");
    setN2("");
  }, [mode]);
  const change = mode === "password";
  const ok = pw && (!change || (n1.length >= 10 && n1 === n2));
  const go = async () => {
    setBusy(true);
    try {
      await onDone(pw, n1);
      onClose();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  const title = { bio: "Fingerprint Unlock", password: "Change Password", recovery: "New Recovery Key" }[mode] || "";
  return (
    <FormSheet opened={!!mode} onClose={onClose} title={title} onSave={go} saveLabel={busy ? "…" : "Continue"} saveDisabled={!ok || busy}>
      <p className="caption px-8 mt-5">{change ? "Your data is not re-encrypted; only the lock on your key changes, on every device after the next sync." : "Confirm it's you with your current master password."}</p>
      <div className="group-card mx-4 mt-3">
        <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline last:border-0">
          <span className="w-28 text-[15px] text-label2">Current</span>
          <input type="password" autoComplete="current-password" className={field} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        </label>
        {change && (
          <>
            <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
              <span className="w-28 text-[15px] text-label2">New</span>
              <input type="password" autoComplete="new-password" className={field} placeholder="10+ characters" value={n1} onChange={(e) => setN1(e.target.value)} />
            </label>
            <label className="flex items-center gap-3 px-4 min-h-[48px]">
              <span className="w-28 text-[15px] text-label2">Again</span>
              <input type="password" autoComplete="new-password" className={field} value={n2} onChange={(e) => setN2(e.target.value)} />
            </label>
          </>
        )}
      </div>
    </FormSheet>
  );
}

// ---------- Sync ----------
function Sync() {
  const [cfg, setCfg] = useState(null);
  const [url, setUrl] = useState(defaultServer());
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(null);
  const refresh = () => getMeta("sync").then(setCfg);
  useEffect(() => {
    refresh();
  }, []);
  const on = async () => {
    setBusy(true);
    try {
      await enableSync(url.trim(), invite.trim());
      toast.success("Sync is on. Only encrypted data goes to the server.");
      refresh();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  const now = async () => {
    setBusy(true);
    try {
      await syncNow();
      haptic(12);
      refresh();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (cfg?.enabled) {
    return (
      <Group title="Sync" footer="Records are encrypted on this phone before upload. The server stores only scrambled data and cannot read it. To add a device, open Kosh there, choose “I use Kosh on another device” and paste the link code.">
        <Line label="Server"><span className="text-label2 text-[15px] truncate max-w-[55%]">{cfg.url.replace(/^https?:\/\//, "")}</span></Line>
        <Line label="Last sync"><span className="text-label2">{timeAgo(cfg.lastSync)}</span></Line>
        <Line label={busy ? "Syncing…" : "Sync now"} tone="text-primary" onClick={now} />
        <Line label="Link another device" tone="text-primary" onClick={async () => setCode(await linkCode())} />
        <Line label="Turn off sync on this device" danger onClick={() => disableSync().then(refresh)} />
        {code && (
          <div className="p-4 text-center border-t hairline">
            <div className="bg-white rounded-xl p-3 w-48 mx-auto [&>svg]:w-full [&>svg]:h-auto" dangerouslySetInnerHTML={{ __html: renderSVG(code, { border: 1 }) }} />
            <div className="font-mono text-[12px] break-all mt-3 selectable">{code}</div>
            <Button small rounded tonal className="mt-3" onClick={() => navigator.clipboard.writeText(code).then(() => toast.success("Link code copied"))}>Copy Link Code</Button>
          </div>
        )}
      </Group>
    );
  }
  return (
    <Group title="Sync" footer="Keep phone, tablet and computer in step through your own Kosh server (Cloudflare, free tier). Everything is end-to-end encrypted.">
      <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
        <span className="w-28 text-[15px] text-label2">Server</span>
        <input className={field} inputMode="url" placeholder="https://kosh.example.com" value={url} onChange={(e) => setUrl(e.target.value)} />
      </label>
      <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
        <span className="w-28 text-[15px] text-label2">Invite code</span>
        <input className={field} placeholder="If the server needs one" value={invite} onChange={(e) => setInvite(e.target.value)} />
      </label>
      <Line label={busy ? "Turning on…" : "Turn on sync"} tone="text-primary" onClick={url.trim() && !busy ? on : undefined} />
    </Group>
  );
}

// ---------- AI ----------
function AI() {
  const [s, setS] = useState(aiSettings());
  const [cached, setCached] = useState(false);
  const [models, setModels] = useState(null);
  const status = useAiStatus();
  useEffect(() => {
    isLocalModelCached(s.localModel).then(setCached);
  }, [s.localModel, status.state]);
  const update = async (p) => {
    const next = { ...s, ...p };
    setS(next);
    await saveAiSettings(next);
  };
  const test = async () => {
    try {
      const list = await testOllama(s.ollamaUrl, s.ollamaKey);
      setModels(list);
      toast.success(`Connected. ${list.length} model${list.length === 1 ? "" : "s"} on your server.`);
    } catch (e) {
      toast.error(`Could not reach it: ${e.message}`);
    }
  };
  const model = LOCAL_MODELS.find((m) => m.id === s.localModel) || LOCAL_MODELS[0];
  return (
    <>
      <div className="section-label mt-7">AI (free and private)</div>
      <div className="px-4">
        <Segmented strong rounded>
          {[["off", "Off"], ["local", "This phone"], ["ollama", "My server"]].map(([id, l]) => (
            <SegmentedButton key={id} strong rounded active={s.provider === id} onClick={() => update({ provider: id })}>{l}</SegmentedButton>
          ))}
        </Segmented>
      </div>
      {s.provider === "local" && (
        <Group footer={webgpuAvailable() ? "Runs inside Kosh on your phone's graphics chip. Downloaded once, then works offline. Nothing you ask leaves the phone." : "This browser has no WebGPU. Use Chrome on Android 12 or newer, or choose My server."}>
          <Line label="Model">
            <select className="bg-transparent outline-none text-[15px] text-label2 text-right max-w-[60%]" value={s.localModel} onChange={(e) => update({ localModel: e.target.value })}>
              {LOCAL_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Line>
          {status.state === "loading" ? (
            <div className="px-4 py-3">
              <Progressbar progress={status.progress} />
              <div className="caption mt-1 truncate">{status.text}</div>
            </div>
          ) : cached ? (
            <>
              <Line label="Downloaded"><span className="text-ios-green">✓</span></Line>
              <Line label="Delete model from phone" danger onClick={() => deleteLocalModel(s.localModel).then(() => setCached(false))} />
            </>
          ) : (
            <Line label={`Download (${model.size}, use Wi-Fi)`} tone="text-primary" onClick={() => preloadLocal(s.localModel).catch((e) => toast.error(e.message))} />
          )}
        </Group>
      )}
      {s.provider === "ollama" && (
        <Group footer="Your own Ollama server, e.g. on Oracle Cloud Free Tier behind HTTPS (see the README). Questions and a summary of your money and notes go to that server only; card numbers and IDs never do.">
          <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
            <span className="w-24 text-[15px] text-label2">Address</span>
            <input className={field} inputMode="url" placeholder="https://ai.example.com" value={s.ollamaUrl} onChange={(e) => update({ ollamaUrl: e.target.value.trim() })} />
          </label>
          <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
            <span className="w-24 text-[15px] text-label2">Model</span>
            {models?.length ? (
              <select className="flex-1 bg-transparent outline-none text-[17px] text-right" value={s.ollamaModel} onChange={(e) => update({ ollamaModel: e.target.value })}>
                {[...new Set([s.ollamaModel, ...models])].map((m) => <option key={m}>{m}</option>)}
              </select>
            ) : (
              <input className={field} placeholder="qwen3:4b" value={s.ollamaModel} onChange={(e) => update({ ollamaModel: e.target.value.trim() })} />
            )}
          </label>
          <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
            <span className="w-24 text-[15px] text-label2">Token</span>
            <input type="password" className={field} placeholder="Optional" value={s.ollamaKey} onChange={(e) => update({ ollamaKey: e.target.value.trim() })} />
          </label>
          <Line label="Test connection" tone="text-primary" onClick={s.ollamaUrl ? test : undefined} />
        </Group>
      )}
    </>
  );
}

// ---------- Data ----------
function Data() {
  const restore = async () => {
    const file = await pickFile(".json,application/json");
    if (!file) return;
    try {
      const n = await importBackup(file);
      await useVault.getState().reload();
      toast.success(`Restored ${n} item${n === 1 ? "" : "s"}.`);
    } catch (e) {
      toast.error(e.message);
    }
  };
  return (
    <Group title="Your Data" footer="Backups stay encrypted and open only with your master password or recovery key. Keep one somewhere safe, like a pen drive.">
      <Line label="Save encrypted backup" tone="text-primary" onClick={() => exportBackup().then((n) => toast.success(`Backup saved (${n} items).`))} />
      <Line label="Restore from backup" tone="text-primary" onClick={restore} />
    </Group>
  );
}
