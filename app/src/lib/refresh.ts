// Pull down on any home tab: sync (if it is on) and look for new bank messages, with the logo spinner.
import { useState } from "react";
import { checkSms } from "./capture";
import { useBalances, useSettings } from "./hooks";
import { Txn } from "./money";
import { syncNow } from "./sync";
import { useVault } from "./vault";
import { toast } from "../ui/toast";

export function usePullRefresh() {
  const settings = useSettings();
  const { accounts } = useBalances();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    const t0 = Date.now();
    try {
      const txns = Object.values(useVault.getState().data.txn) as unknown as Txn[];
      const [, n] = await Promise.all([syncNow()?.catch(() => null), checkSms(settings, accounts, txns).catch(() => 0)]);
      if (n) toast(`${n} new from bank messages`);
    } finally {
      // Long enough to see the logo turn once, so a pull always feels answered.
      const wait = 700 - (Date.now() - t0);
      if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
      setRefreshing(false);
    }
  };
  return { refreshing, onRefresh };
}
