import { useState } from "react";

// Light, dark or the system setting. The choice (not a secret) is kept in localStorage.
const KEY = "kozu-web-theme";
type Mode = "system" | "light" | "dark";
export function applyTheme(mode: Mode = (localStorage.getItem(KEY) as Mode) || "system") {
  if (mode === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", mode);
}

export function ThemeButton() {
  const [mode, setMode] = useState<Mode>(((localStorage.getItem(KEY) as Mode) || "system"));
  const next: Record<Mode, Mode> = { system: "light", light: "dark", dark: "system" };
  const icon = mode === "light" ? "☀" : mode === "dark" ? "☾" : "◐";
  return (
    <button className="btn icon sm" aria-label={`Theme: ${mode}`} title={`Theme: ${mode}`}
      onClick={() => {
        const m = next[mode];
        localStorage.setItem(KEY, m);
        applyTheme(m);
        setMode(m);
      }}>
      {icon}
    </button>
  );
}
