import { useSyncExternalStore } from "react";

// The display preference is browser-local.
const KEY = "kozu-web-theme";
type Mode = "system" | "light" | "dark";
const pref = (): Mode => {
  const saved = localStorage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
};
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function applyTheme(mode: Mode = pref()) {
  if (mode === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", mode);
  const dark = mode === "dark" || (mode === "system" && systemDark.matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#17181c" : "#dedfe2");
}

function setMode(mode: Mode) {
  localStorage.setItem(KEY, mode);
  applyTheme(mode);
  listeners.forEach((listener) => listener());
}

systemDark.addEventListener("change", () => applyTheme());
window.addEventListener("storage", (event) => {
  if (event.key === KEY || event.key === null) {
    applyTheme();
    listeners.forEach((listener) => listener());
  }
});

export function ThemeSelect({ id }: { id?: string }) {
  const mode = useSyncExternalStore(subscribe, pref);
  return <select id={id} className="field" aria-label="Theme" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
    <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
  </select>;
}

export function ThemeButton() {
  const mode = useSyncExternalStore(subscribe, pref);
  const next: Record<Mode, Mode> = { system: "light", light: "dark", dark: "system" };
  const icon = mode === "light" ? "☀" : mode === "dark" ? "☾" : "◐";
  return <button className="btn icon sm" aria-label={`Theme: ${mode}`} title={`Theme: ${mode}`} onClick={() => setMode(next[mode])}>{icon}</button>;
}
