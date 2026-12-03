// Small shared pieces built on Konsta UI (iOS components) and Motion.
import { useEffect, useState } from "react";
import { Popup, Page, Navbar, Link } from "konsta/react";
import { motion } from "motion/react";
import { money, usePrivacy } from "./lib/format.js";

// Light tap feedback on Android (iOS Safari ignores it).
export const haptic = (ms = 8) => {
  try {
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms);
  } catch {}
};

export const spring = { type: "spring", stiffness: 420, damping: 34, mass: 0.8 };

// Full-height sheet with Cancel / title / Done, like iOS modal forms.
export function FormSheet({ opened, onClose, title, onSave, saveLabel = "Done", saveDisabled, children, left }) {
  // Keep the sheet in the page only while it is open or closing, so hidden sheets never hold
  // focusable controls.
  const [mounted, setMounted] = useState(opened);
  useEffect(() => {
    if (opened) setMounted(true);
    else {
      const t = setTimeout(() => setMounted(false), 450);
      return () => clearTimeout(t);
    }
  }, [opened]);
  if (!mounted && !opened) return null;
  return (
    <Popup opened={opened} onBackdropClick={onClose}>
      <Page className="bg-bg">
        <Navbar
          title={title}
          left={left ?? <Link onClick={onClose}>Cancel</Link>}
          right={
            onSave ? (
              <Link onClick={() => !saveDisabled && (haptic(), onSave())} className={saveDisabled ? "opacity-40" : "font-semibold"}>
                {saveLabel}
              </Link>
            ) : (
              <Link onClick={onClose} className="font-semibold">Done</Link>
            )
          }
        />
        <div className="pb-16">{opened ? children : null}</div>
      </Page>
    </Popup>
  );
}

export function Amount({ value, className = "", sign = false, colored = false }) {
  const hidden = usePrivacy((s) => s.hidden);
  const n = Number(value) || 0;
  const color = colored ? (n > 0 ? "text-ios-green" : n < 0 ? "text-ios-red" : "") : "";
  return <span className={`tnum ${color} ${className}`}>{money(n, { hidden, sign })}</span>;
}

export function Empty({ icon, title, text, action }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center text-center px-10 py-14">
      <div className="text-5xl mb-4 opacity-90">{icon}</div>
      <div className="text-[17px] font-semibold mb-1">{title}</div>
      <div className="caption mb-5">{text}</div>
      {action}
    </motion.div>
  );
}

// Chip row (horizontal scroll), iOS filter style.
export function Chips({ items, value, onChange, className = "" }) {
  return (
    <div className={`flex gap-2 overflow-x-auto no-scrollbar px-4 ${className}`}>
      {items.map(([id, label]) => (
        <button
          key={id}
          onClick={() => (haptic(), onChange(id))}
          className={`pressable shrink-0 rounded-full px-3.5 h-8 text-[14px] font-medium transition-colors ${value === id ? "bg-label text-bg" : "bg-fill text-label"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// Simple grouped row (custom where Konsta's ListItem is too heavy).
export function Row({ icon, title, subtitle, after, onClick, danger }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-4 min-h-[52px] text-left active:bg-surface2 transition-colors">
      {icon && <div className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 text-[17px]">{icon}</div>}
      <div className="flex-1 min-w-0 py-2.5 border-b hairline [button:last-child>&]:border-0">
        <div className={`text-[16px] truncate ${danger ? "text-ios-red" : ""}`}>{title}</div>
        {subtitle && <div className="caption truncate">{subtitle}</div>}
      </div>
      {after && <div className="text-label2 text-[15px] shrink-0">{after}</div>}
    </button>
  );
}

export function useNow(ms = 60000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

// Plain field used inside grouped cards.
export function Field({ label, children }) {
  return (
    <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline last:border-0">
      <span className="w-28 shrink-0 text-[16px]">{label}</span>
      <div className="flex-1 min-w-0">{children}</div>
    </label>
  );
}
export const inputCls = "w-full bg-transparent outline-none text-[16px] text-right placeholder:text-label3 py-3";
