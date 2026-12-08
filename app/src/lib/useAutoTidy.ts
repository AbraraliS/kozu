// Runs "Tidy by itself" while the vault is open: once shortly after unlock, then every 15 minutes, only if
// something is uncategorised and the owner turned it on. Nothing runs while Kozu is closed (the vault is locked).
import { useEffect } from "react";
import { AppState } from "react-native";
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
      if (stop || busy || AppState.currentState !== "active" || useVault.getState().status !== "open" || !cfg || !untidy(txns).length) return;
      busy = true;
      try {
        await tidyOnce(
          async (system, user) => extractJson(await chat(cfg, [{ role: "system", content: system }, { role: "user", content: user }], { json: true, maxTokens: 800 })),
          txns,
          Object.values(data.account || {}) as any[],
          async (changes) => {
            const active = () => !stop && AppState.currentState === "active" && useVault.getState().status === "open";
            if (!active()) return;
            const eligible = () => changes.filter(({ id }) => {
              const current = useVault.getState().data.txn[id];
              return current && current === data.txn[id] && !current.category;
            });
            await addCategories(eligible().map(({ id, category }) => ({ name: category, kind: data.txn[id].kind })));
            if (!active()) return;
            const rows = eligible().map(({ id, category }) => ({ ...data.txn[id], category }));
            if (rows.length) await useVault.getState().putMany("txn", rows);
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
  }, [on, settings?.aiProvider, settings?.aiModel, settings?.aiToken, settings?.aiUrl, settings?.aiUrls, settings?.aiModels, settings?.aiKeys]);
}
