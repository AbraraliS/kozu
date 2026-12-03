// First run, unlock, join from another device, and the one-time recovery key sheet.
import { useEffect, useState } from "react";
import { Button, Preloader } from "konsta/react";
import { motion, AnimatePresence } from "motion/react";
import { Fingerprint, ShieldCheck, Lock as LockIcon, KeyRound, Smartphone, Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { useVault, deviceUnlock } from "../lib/vault.js";
import { evalPrf } from "../lib/biometric.js";
import { joinVault, parseLinkCode, defaultServer, syncNow } from "../lib/sync.js";
import { importBackup } from "../lib/backup.js";
import { pickFile } from "../lib/image.js";
import { haptic, spring, FormSheet } from "../ui.jsx";

const inputCls =
  "w-full h-[52px] rounded-xl bg-surface px-4 text-[17px] outline-none placeholder:text-label3 focus:ring-2 focus:ring-primary/60 transition-shadow";

function Shell({ children }) {
  return (
    <div className="absolute inset-0 overflow-y-auto bg-bg">
      <div className="min-h-full flex flex-col px-6 pt-[max(64px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))] max-w-md mx-auto">{children}</div>
    </div>
  );
}

function Mark() {
  return (
    <motion.img
      src="/icon.svg"
      alt=""
      className="w-[76px] h-[76px] rounded-[18px] shadow-xl"
      initial={{ scale: 0.8, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={spring}
    />
  );
}

export default function Lock() {
  const status = useVault((s) => s.status);
  const [mode, setMode] = useState(status === "new" ? "welcome" : "unlock");
  useEffect(() => setMode(status === "new" ? "welcome" : "unlock"), [status]);
  return (
    <AnimatePresence mode="wait">
      <motion.div key={mode} className="absolute inset-0" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.22 }}>
        {mode === "welcome" && <Welcome onNew={() => setMode("create")} onJoin={() => setMode("join")} />}
        {mode === "create" && <Create onBack={() => setMode("welcome")} />}
        {mode === "join" && <Join onBack={() => setMode("welcome")} onJoined={() => setMode("unlock")} />}
        {mode === "unlock" && <Unlock onRecover={() => setMode("recover")} />}
        {mode === "recover" && <Recover onBack={() => setMode("unlock")} />}
      </motion.div>
    </AnimatePresence>
  );
}

function Welcome({ onNew, onJoin }) {
  const points = [
    [ShieldCheck, "Locked on your phone", "Cards, IDs, notes and money are encrypted before they are saved."],
    [KeyRound, "Only you hold the key", "Sync sends only scrambled data. Nobody else can read it, not even the server."],
    [Smartphone, "Free AI that stays private", "Runs on your phone, or on your own server."],
  ];
  return (
    <Shell>
      <Mark />
      <h1 className="large-title mt-6">Kosh</h1>
      <p className="text-[17px] text-label2 mt-1">Your wallet, money and notes, in one private place.</p>
      <div className="mt-10 space-y-6">
        {points.map(([Icon, t, d], i) => (
          <motion.div key={t} className="flex gap-4" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + i * 0.07 }}>
            <Icon className="w-7 h-7 text-primary shrink-0 mt-0.5" strokeWidth={1.8} />
            <div>
              <div className="headline">{t}</div>
              <div className="text-[15px] text-label2 leading-snug">{d}</div>
            </div>
          </motion.div>
        ))}
      </div>
      <div className="mt-auto pt-10 space-y-3">
        <Button large rounded onClick={onNew}>Set Up Kosh</Button>
        <Button large rounded clear onClick={onJoin}>I Use Kosh on Another Device</Button>
      </div>
    </Shell>
  );
}

function strength(p) {
  let s = 0;
  if (p.length >= 10) s++;
  if (p.length >= 14) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p) || p.split(" ").length >= 3) s++;
  return Math.min(4, s);
}

function Create({ onBack }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const s = strength(pw);
  const ok = pw.length >= 10 && pw === pw2;
  const go = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      await useVault.getState().createVault(pw);
      haptic(20);
    } catch (e) {
      toast.error(e.message);
      setBusy(false);
    }
  };
  return (
    <Shell>
      <button onClick={onBack} className="text-primary text-[17px] self-start -ml-1 mb-6 min-h-11">‹ Back</button>
      <h1 className="large-title">Master Password</h1>
      <p className="text-[15px] text-label2 mt-2 leading-snug">
        This password unlocks everything. It never leaves this phone and cannot be reset by anyone. Use at least 10 characters; a short sentence works well.
      </p>
      <div className="mt-8 space-y-3">
        <input className={inputCls} type="password" autoComplete="new-password" placeholder="Master password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        <div className="flex gap-1.5 px-1" aria-label={`Strength ${s} of 4`}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${i < s ? (s < 2 ? "bg-ios-red" : s < 3 ? "bg-ios-orange" : "bg-ios-green") : "bg-fill"}`} />
          ))}
        </div>
        <input className={inputCls} type="password" autoComplete="new-password" placeholder="Type it again" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} />
        {pw2 && pw !== pw2 && <div className="caption text-ios-red px-1">The two passwords are different.</div>}
      </div>
      <div className="mt-auto pt-10">
        <Button large rounded disabled={!ok || busy} onClick={go}>
          {busy ? <Preloader className="w-5 h-5" /> : "Create My Vault"}
        </Button>
        <p className="caption text-center mt-3">Making the key takes a second; that slowness protects you.</p>
      </div>
    </Shell>
  );
}

function Unlock({ onRecover }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const [device, setDevice] = useState(null);
  useEffect(() => {
    deviceUnlock().then((d) => {
      setDevice(d);
      if (d) bio(d);
    });
  }, []);
  const bio = async (d = device) => {
    try {
      const bytes = await evalPrf(d.credentialId, d.prfSalt);
      await useVault.getState().unlockDevice(bytes);
      haptic(15);
      syncNow().catch(() => {});
    } catch (e) {
      if (e.name !== "NotAllowedError") toast.error(e.message);
    }
  };
  const go = async () => {
    if (!pw) return;
    setBusy(true);
    try {
      await useVault.getState().unlockPassword(pw);
      haptic(15);
      syncNow().catch(() => {});
    } catch (e) {
      haptic([30, 40, 30]);
      setShake((n) => n + 1);
      toast.error(e.message);
      setBusy(false);
    }
  };
  return (
    <Shell>
      <div className="flex-1 flex flex-col items-center justify-center text-center">
        <Mark />
        <LockIcon className="w-5 h-5 text-label2 mt-6" />
        <h1 className="title2 mt-2">Kosh is locked</h1>
        <motion.div key={shake} animate={shake ? { x: [0, -10, 10, -6, 6, 0] } : {}} transition={{ duration: 0.35 }} className="w-full mt-8">
          <input
            className={inputCls + " text-center"}
            type="password"
            autoComplete="current-password"
            placeholder="Master password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && go()}
            autoFocus={!device}
          />
        </motion.div>
        <div className="w-full mt-4">
          <Button large rounded disabled={!pw || busy} onClick={go}>
            {busy ? <Preloader className="w-5 h-5" /> : "Unlock"}
          </Button>
        </div>
        {device && (
          <button onClick={() => bio()} className="mt-6 flex flex-col items-center gap-1 text-primary min-h-11" aria-label="Unlock with fingerprint">
            <Fingerprint className="w-10 h-10" strokeWidth={1.5} />
            <span className="text-[15px]">Use Fingerprint</span>
          </button>
        )}
      </div>
      <button onClick={onRecover} className="text-[15px] text-primary mx-auto min-h-11">Forgot password? Use recovery key</button>
    </Shell>
  );
}

function Recover({ onBack }) {
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await useVault.getState().unlockRecovery(code, pw);
      toast.success("New password set.");
    } catch (e) {
      toast.error(e.message);
      setBusy(false);
    }
  };
  return (
    <Shell>
      <button onClick={onBack} className="text-primary text-[17px] self-start -ml-1 mb-6 min-h-11">‹ Back</button>
      <h1 className="large-title">Recovery Key</h1>
      <p className="text-[15px] text-label2 mt-2">Type the 40-character key you saved when you set up Kosh, then choose a new password.</p>
      <div className="mt-8 space-y-3">
        <textarea className={inputCls + " h-24 py-3 font-mono uppercase tracking-wider"} placeholder="XXXXX-XXXXX-…" value={code} onChange={(e) => setCode(e.target.value)} />
        <input className={inputCls} type="password" autoComplete="new-password" placeholder="New master password (10+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
      </div>
      <div className="mt-auto pt-10">
        <Button large rounded disabled={busy || pw.length < 10 || code.replace(/[^a-z0-9]/gi, "").length < 40} onClick={go}>
          {busy ? <Preloader className="w-5 h-5" /> : "Unlock and Set Password"}
        </Button>
      </div>
    </Shell>
  );
}

function Join({ onBack, onJoined }) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const restore = async () => {
    const file = await pickFile(".json,application/json");
    if (!file) return;
    try {
      const n = await importBackup(file);
      await useVault.getState().init();
      toast.success(`Backup loaded (${n} items). Unlock it with your master password.`);
      onJoined();
    } catch (e) {
      toast.error(e.message);
    }
  };
  const go = async () => {
    const parsed = parseLinkCode(link) || (link.match(/^[0-9a-f-]{36}$/i) && { url: defaultServer(), vaultId: link.trim() });
    if (!parsed?.url) return toast.error("Paste the link code from Settings › Sync on your other device.");
    setBusy(true);
    try {
      await joinVault(parsed.url, parsed.vaultId);
      await useVault.getState().init();
      toast.success("Found your vault. Unlock it with your master password.");
      onJoined();
    } catch (e) {
      toast.error(e.message);
      setBusy(false);
    }
  };
  return (
    <Shell>
      <button onClick={onBack} className="text-primary text-[17px] self-start -ml-1 mb-6 min-h-11">‹ Back</button>
      <h1 className="large-title">Add This Device</h1>
      <p className="text-[15px] text-label2 mt-2">On your other device open Settings › Sync and copy the link code. Paste it here, then unlock with your master password.</p>
      <textarea className={inputCls + " mt-8 h-28 py-3 font-mono text-[14px]"} placeholder="kosh:https://…#…" value={link} onChange={(e) => setLink(e.target.value)} />
      <button onClick={restore} className="text-primary text-[15px] min-h-11 mt-4 self-start">Or restore from a backup file</button>
      <div className="mt-auto pt-10">
        <Button large rounded disabled={!link || busy} onClick={go}>
          {busy ? <Preloader className="w-5 h-5" /> : "Continue"}
        </Button>
      </div>
    </Shell>
  );
}

export function RecoverySheet({ code, onDone }) {
  const [saved, setSaved] = useState(false);
  const download = () => {
    const text = `Kosh recovery key\n\n${code}\n\nKeep this somewhere safe and offline (printed, or in another password manager).\nAnyone with this key and your device data can open your vault.\nMade ${new Date().toLocaleString()}\n`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "kosh-recovery-key.txt";
    a.click();
    setSaved(true);
  };
  return (
    <FormSheet opened title="Recovery Key" left={<span />} onSave={onDone} saveLabel="Done" saveDisabled={!saved}>
      <div className="px-5 pt-4">
        <KeyRound className="w-10 h-10 text-primary" strokeWidth={1.6} />
        <h2 className="title2 mt-3">Save your recovery key</h2>
        <p className="text-[15px] text-label2 mt-2 leading-snug">If you forget your master password, this key is the only way back in. It is shown once.</p>
        <div className="group-card mt-6 p-5 font-mono text-[17px] leading-8 tracking-wider text-center selectable break-all">{code}</div>
        <div className="grid grid-cols-2 gap-3 mt-4">
          <Button rounded tonal onClick={() => navigator.clipboard.writeText(code).then(() => (setSaved(true), toast.success("Copied")))}>
            <Copy className="w-4 h-4 mr-2" /> Copy
          </Button>
          <Button rounded tonal onClick={download}>
            <Download className="w-4 h-4 mr-2" /> Save File
          </Button>
        </div>
        <label className="flex items-center gap-3 mt-6 min-h-11">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="w-5 h-5 accent-[var(--color-primary)]" />
          <span className="text-[15px]">I have saved it somewhere safe</span>
        </label>
      </div>
    </FormSheet>
  );
}
