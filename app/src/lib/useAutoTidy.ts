// Runs "Tidy by itself" while the vault is open: once shortly after unlock, then every 15 minutes, only if
// something is uncategorised and the owner turned it on. Nothing runs while Kozu is closed (the vault is locked).
import { useEffect } from "react";
import { chat, extractJson } from "./ai";
import { tidyOnce, untidy } from "./aitidy";
import { addCategories, aiConfig, type Settings } from "./hooks";
import { useVault } from "./vault";

export function useAutoTidy(open: boolean, settings: Settings | undefined) {
  const on = open && !!settings?.aiAuto && !!settings && !!aiConfig(settings);
  useEffect(() => {
    if (!on || !settings) return;
    let stop = false;
    let busy = false;
    const pass = () => requestIdleCallback(async () => {
      const cfg = aiConfig(settings);
      const data = useVault.getState().data;
      const txns = Object.values(data.txn || {}) as any[];
      if (stop || busy || !cfg || !untidy(txns).length) return;
      busy = true;
      try {
        await tidyOnce(
          async (system, user) => extractJson(await chat(cfg, [{ role: "system", content: system }, { role: "user", content: user }], { json: true, maxTokens: 800 })),
          txns,
          Object.values(data.account || {}) as any[],
          async (changes) => {
            const v = useVault.getState();
            const now = v.data.txn || {};
            await addCategories(changes.map((c) => ({ name: c.category, kind: (now[c.id] as any)?.kind })).filter((c) => c.kind === "expense" || c.kind === "income"));
            await v.putMany("txn", changes.filter((c) => now[c.id]).map((c) => ({ ...(now[c.id] as any), category: c.category })) as any);
          },
        );
      } catch {
        // offline or over a free limit: try again next round
      } finally {
        busy = false;
      }
    });
    const first = setTimeout(pass, 8000);
    const every = setInterval(pass, 15 * 60_000);
    return () => { stop = true; clearTimeout(first); clearInterval(every); };
  }, [on, settings?.aiProvider, settings?.aiModel, settings?.aiToken]);
}
