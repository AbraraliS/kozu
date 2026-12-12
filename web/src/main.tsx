import "@fontsource-variable/inter";
import "./styles.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import * as session from "./lib/session";
import { parseShareHash, parseSharePath } from "./lib/share";
import { HERE } from "./lib/api";
import { LinkScreen } from "./ui/LinkScreen";
import { ShareView } from "./ui/ShareView";
import { Shell } from "./ui/Shell";
import { applyTheme } from "./ui/theme";
import { Loading } from "./ui/GlassControls";

applyTheme();

// A remembered browser opens by itself on load (Stay signed in).
// A share link page never opens the vault.
const sharePath = parseSharePath(location.pathname, location.hash);
let boot: Promise<boolean> | null = !sharePath && session.isRemembered() ? session.resume() : null;

function App() {
  const [hash, setHash] = useState(location.hash);
  const [starting, setStarting] = useState(!!boot);
  useEffect(() => { boot?.finally(() => { boot = null; setStarting(false); }); }, []);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const s = session.useSession();
  if (sharePath) return <ShareView server={HERE} id={sharePath.id} k={parseSharePath(location.pathname, hash)?.key} />;
  const share = parseShareHash(hash);
  if (share) return <ShareView server={share.server} id={share.id} k={share.key} />;
  if (starting && !s.open) return <main className="gate"><div className="card"><Loading>Opening Kozu…</Loading></div></main>;
  return s.open ? <Shell /> : <LinkScreen reason={s.lockedReason} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
