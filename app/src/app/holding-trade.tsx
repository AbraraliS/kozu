// Bought more, sold some, or money paid out (a dividend, interest). The holding's units and cost follow by themselves.
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { friendlyError } from "../lib/errors";
import { addTrade, tradeProblem, type Holding, type Trade } from "../lib/invest";
import { today } from "../lib/money";
import { useVault } from "../lib/vault";
import { DateField } from "../ui/DateField";
import { Button, Field, T, haptic, rupees } from "../ui/kit";
import { SheetScroll } from "../ui/SheetScroll";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

const num = (s: string) => { const n = parseFloat(s.replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };

export default function HoldingTrade() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, kind } = useLocalSearchParams<{ id: string; kind: Trade["kind"] }>();
  const h = useVault((s) => s.data.holding[id] as unknown as Holding | undefined);
  const [units, setUnits] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const first = useRef<any>(null);
  if (!h) return null;
  const draft = { kind, date, amount: num(amount), units: kind === "income" ? undefined : num(units) };
  const each = draft.units && draft.amount ? draft.amount / draft.units : 0;
  const gain = kind === "sell" && each && h.units ? draft.amount - (h.invested * Math.min(draft.units!, h.units)) / h.units : 0;
  const save = async () => {
    if (busy) return;
    const wrong = tradeProblem(h, draft);
    if (wrong) return toast(wrong, { error: true });
    setBusy(true);
    try {
      const before = { ...h };
      await useVault.getState().put("holding", addTrade(h, { ...draft, id: `t${Date.now().toString(36)}` }) as any);
      haptic.success();
      router.back();
      toast("Saved", { action: { label: "Undo", run: () => { useVault.getState().put("holding", before as any).catch(() => {}); } } });
    } catch (e) {
      setBusy(false);
      toast(friendlyError(e, "Could not save. Try again."), { error: true });
    }
  };
  return (
    <View style={{ flex: 1 }}>
      <SheetScroll focus={first} style={{ flex: 1 }} contentContainerStyle={{ padding: space.l, paddingTop: 24 }}>
        <T v="title3">{kind === "buy" ? "Bought more" : kind === "sell" ? "Sold some" : "Money paid out"}</T>
        <T v="footnote" c="label2" style={{ marginTop: 2, marginBottom: space.l }}>{h.name}{h.units ? ` · you hold ${h.units}` : ""}</T>
        {kind !== "income" ? <Field ref={first} testID="trade-units" label={h.asset === "gold" ? "Grams" : h.asset === "mf" ? "Units" : h.asset === "crypto" ? "Coins" : "Shares"} keyboardType="decimal-pad" value={units} onChangeText={setUnits} /> : null}
        <Field ref={kind === "income" ? first : undefined} testID="trade-amount" label={kind === "buy" ? "Paid in all" : kind === "sell" ? "Received in all, after charges" : "Amount"} keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
        <DateField label="Day" value={date} onChange={setDate} clearable={false} />
        {each ? <T v="callout" c="label2" style={{ marginLeft: 4 }}>{rupees(Math.round(each * 100) / 100)} each</T> : null}
        {gain ? <T testID="trade-gain" v="callout" c={gain > 0 ? "green" : "red"} style={{ marginLeft: 4, marginTop: 4 }}>{gain > 0 ? "Profit" : "Loss"} {rupees(Math.abs(Math.round(gain * 100) / 100))}</T> : null}
      </SheetScroll>
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: insets.bottom + space.s, backgroundColor: t.bg }}>
          <Button testID="trade-save" title="Save" disabled={busy} onPress={save} />
        </View>
      </KeyboardStickyView>
    </View>
  );
}
