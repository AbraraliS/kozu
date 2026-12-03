import { lazy, Suspense, useEffect, useState } from "react";
import { App as KApp, Tabbar, TabbarLink } from "konsta/react";
import { Toaster } from "sonner";
import { AnimatePresence, motion } from "motion/react";
import { House, WalletCards, ChartNoAxesColumn, NotebookPen, Sparkles } from "lucide-react";
import { useVault } from "./lib/vault.js";
import { startAutoSync } from "./lib/sync.js";
import { haptic } from "./ui.jsx";
import Lock, { RecoverySheet } from "./screens/Lock.jsx";
import Home from "./screens/Home.jsx";
import Money from "./screens/Money.jsx";

// Heavier screens load on demand, then are warmed up right after unlock so tabs open instantly.
const loaders = {
  wallet: () => import("./screens/Wallet.jsx"),
  notes: () => import("./screens/Notes.jsx"),
  ai: () => import("./screens/Assistant.jsx"),
};
const Wallet = lazy(loaders.wallet);
const Notes = lazy(loaders.notes);
const Assistant = lazy(loaders.ai);
const warmUp = () => Object.values(loaders).forEach((l) => l().catch(() => {}));

const TABS = [
  ["home", "Home", House],
  ["wallet", "Wallet", WalletCards],
  ["money", "Money", ChartNoAxesColumn],
  ["notes", "Notes", NotebookPen],
  ["ai", "Ask", Sparkles],
];

function useDark() {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const [dark, setDark] = useState(mq.matches);
  useEffect(() => {
    const on = (e) => setDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#000000" : "#f2f2f7");
  }, [dark]);
  return dark;
}

export default function App() {
  const status = useVault((s) => s.status);
  const recovery = useVault((s) => s.recoveryToShow);
  const dark = useDark();
  useEffect(() => {
    useVault.getState().init();
  }, []);
  useAutoLock(status === "open");
  useEffect(() => (status === "open" ? startAutoSync() : undefined), [status]);

  return (
    <KApp theme="ios" dark={dark} safeAreas className="bg-bg">
      <Toaster
        theme={dark ? "dark" : "light"}
        position="bottom-center"
        offset={{ bottom: "calc(100px + env(safe-area-inset-bottom))" }}
        mobileOffset={{ bottom: "calc(100px + env(safe-area-inset-bottom))" }}
        duration={2200}
        toastOptions={{ style: { borderRadius: 16, border: "none", background: "var(--k-surface2)", color: "var(--k-label)", fontSize: 15 } }}
      />
      {status === "loading" ? null : status === "open" ? <Main /> : <Lock />}
      {status === "open" && recovery && <RecoverySheet code={recovery} onDone={() => useVault.setState({ recoveryToShow: null })} />}
    </KApp>
  );
}

function Main() {
  const params = new URLSearchParams(location.search);
  const [tab, setTab] = useState(params.get("tab") || (params.get("add") === "note" ? "notes" : params.get("add") === "txn" ? "money" : "home"));
  const [intent, setIntent] = useState(params.get("add"));
  useEffect(() => {
    if (location.search) history.replaceState(null, "", "/");
    const t = setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(warmUp) : warmUp()), 800);
    return () => clearTimeout(t);
  }, []);
  const go = (t, i = null) => {
    haptic();
    setIntent(i);
    setTab(t);
  };
  const screens = { home: Home, wallet: Wallet, money: Money, notes: Notes, ai: Assistant };
  const Screen = screens[tab];
  return (
    <>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }}>
          <Suspense fallback={null}>
            <Screen go={go} intent={intent} clearIntent={() => setIntent(null)} />
          </Suspense>
        </motion.div>
      </AnimatePresence>
      {/* Scroll edge effect: content fades out under the floating tab bar instead of colliding with it. */}
      <div className="scroll-edge-bottom" aria-hidden />
      <Tabbar labels icons className="left-0 bottom-0 fixed z-30">
        {TABS.map(([id, label, Icon]) => (
          <TabbarLink key={id} active={tab === id} onClick={() => go(id)} icon={<Icon className="w-6 h-6" strokeWidth={tab === id ? 2.3 : 1.8} />} label={label} />
        ))}
      </Tabbar>
    </>
  );
}

// Lock after the chosen idle time, and soon after the app goes to the background.
function useAutoLock(active) {
  useEffect(() => {
    if (!active) return;
    const minutes = () => Number(localStorage.getItem("kosh.autolock") || 5);
    let last = Date.now();
    let hiddenAt = 0;
    const touch = () => (last = Date.now());
    const check = () => {
      const m = minutes();
      if (m > 0 && Date.now() - last > m * 60000) useVault.getState().lock();
    };
    const vis = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > Math.min(minutes(), 1) * 60000) useVault.getState().lock();
    };
    const iv = setInterval(check, 15000);
    ["pointerdown", "keydown"].forEach((e) => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearInterval(iv);
      ["pointerdown", "keydown"].forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener("visibilitychange", vis);
    };
  }, [active]);
}
