// Khata: what is mine, then places, people, the ledger and the month. Each part is its own file in features/khata.
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useBalances, useHoldings, useIpos } from "../../lib/hooks";
import { summary } from "../../lib/invest";
import { ipoTotals } from "../../lib/ipo";
import { today, totals } from "../../lib/money";
import { usePullRefresh } from "../../lib/refresh";
import { Amount, Card, Press, Segmented, T, haptic } from "../../ui/kit";
import { Screen } from "../../ui/Screen";
import { space, useTheme } from "../../ui/theme";
import { Month } from "../khata/Month";
import { People } from "../khata/People";
import { Places } from "../khata/Places";
import { TrialBalance } from "../khata/Trial";

export default function Khata() {
  const pull = usePullRefresh();
  const t = useTheme();
  const { accounts, txns, bal } = useBalances();
  const [tab, setTab] = useState<"places" | "people" | "month" | "ledger">("places");
  const tot = totals(accounts, bal);
  const holdings = useHoldings();
  const ipos = useIpos();
  const ipo = useMemo(() => ipoTotals(ipos), [ipos]);
  const inv = useMemo(() => ({ count: holdings.filter((h) => !h.closed).length, current: summary(holdings, today()).current }), [holdings]);
  const live = accounts.filter((a) => !a.archived);
  return (
    <Screen topButtons={3} testID="khata" title="Khata" {...pull}>
      <Card pad={false}>
        <LinearGradient colors={[t.accentSoft, t.surface]} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ padding: space.l }}>
        <T v="footnote" c="label2">Mine, after dues and others' money</T>
        <Amount testID="mine" value={tot.mine + inv.current} v="hero" />
        {tot.missing.length ? <T testID="no-rate" v="footnote" c="label3">Not counted (no rate): {tot.missing.map((a) => a.name).join(", ")}</T> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: space.l, rowGap: 14 }}>
          <Mini label="In hand" value={tot.inHand} onPress={() => setTab("places")} />
          <Mini label="Savings & gold" value={tot.other + inv.current} onPress={() => router.push("/invest")} />
          <Mini label="Others owe me" value={tot.owedToMe} c="green" onPress={() => setTab("people")} />
          <Mini label="I owe / hold" value={tot.iOwe} c="red" onPress={() => setTab("people")} />
          {tot.dues ? <Mini label="Card & loan dues" value={tot.dues} c="red" onPress={() => setTab("ledger")} /> : null}
        </View>
        </LinearGradient>
      </Card>
      <View style={{ marginTop: space.l }}>
        <Segmented value={tab} options={[["places", "Places"], ["people", "People"], ["ledger", "Ledger"], ["month", "Month"]]} onChange={(v) => { haptic.tap(); setTab(v); }} />
      </View>
      {tab === "places" ? <Places live={live} bal={bal} inv={inv} ipo={ipo} /> : null}
      {tab === "people" ? <People accounts={accounts} bal={bal} /> : null}
      {tab === "month" ? <Month accounts={accounts} txns={txns} /> : null}
      {tab === "ledger" ? <TrialBalance pages={live} bal={bal} /> : null}
    </Screen>
  );
}

function Mini({ label, value, c, onPress }: { label: string; value: number; c?: "green" | "red"; onPress?: () => void }) {
  return (
    <Press onPress={() => { haptic.tap(); onPress?.(); }} scaleTo={0.96} style={{ width: "50%" }}>
      <T v="caption" c="label2">{label}</T>
      <Amount value={value} v="headline" c={value ? c : undefined} />
    </Press>
  );
}
