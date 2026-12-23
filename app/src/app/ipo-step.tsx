// One small step of an application: shares allotted, a sale, or money that came back. Also edits or removes one.
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMoney } from "../features/ipo";
import { friendlyError } from "../lib/errors";
import { calc, patchApp, sellProblem, setResult, type Ipo } from "../lib/ipo";
import { saveIpo } from "../lib/ipoStore";
import { today } from "../lib/money";
import { useVault } from "../lib/vault";
import { DateField } from "../ui/DateField";
import { Button, Field, T, haptic } from "../ui/kit";
import { SheetScroll } from "../ui/SheetScroll";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

const num = (s: string) => { const n = parseFloat(s.replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };

export default function IpoStep() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const money = useMoney();
  const { id, app, kind, item } = useLocalSearchParams<{ id: string; app: string; kind: "sell" | "got" | "allot" | "now"; item?: string }>();
  const ipo = useVault((s) => s.data.ipo[id] as unknown as Ipo | undefined);
  const a = ipo?.apps.find((x) => x.id === app);
  const sell = a?.sells?.find((s) => s.id === item);
  const got = a?.got?.find((g) => g.id === item);
  const c = ipo && a ? calc(ipo, a) : null;
  const [date, setDate] = useState(sell?.date || got?.date || today());
  const [shares, setShares] = useState(String(sell?.shares ?? (kind === "allot" ? "" : c?.left || "")));
  const [price, setPrice] = useState(String(sell?.price ?? (kind === "now" ? ipo?.now ?? "" : "")));
  const [charges, setCharges] = useState(String(sell?.charges || ""));
  const [amount, setAmount] = useState(String(got?.amount ?? (c && c.due > 0 ? c.due : "")));
  const [busy, setBusy] = useState(false);
  const first = useRef<any>(null);
  if (!ipo || !a || !c) return null;

  const draft = { shares: num(shares), price: num(price), charges: num(charges) };
  const net = draft.shares * draft.price - draft.charges;
  const gain = net - draft.shares * ipo.price;
  const save = async (next: Ipo) => {
    if (busy) return;
    setBusy(true);
    try {
      await saveIpo(next);
      haptic.success();
      router.back();
    } catch (e) {
      setBusy(false);
      toast(friendlyError(e, "Could not save. Try again."), { error: true });
    }
  };
  const done = () => {
    const key = item || `${kind[0]}${Date.now().toString(36)}`;
    const put = <T extends { id: string }>(l: T[] | undefined, x: T) => (l?.some((y) => y.id === x.id) ? l.map((y) => (y.id === x.id ? x : y)) : [...(l || []), x]);
    if (kind === "now") return save({ ...ipo, now: draft.price > 0 ? draft.price : undefined });
    if (kind === "allot") {
      const max = a.lots * ipo.lot;
      if (!(draft.shares > 0) || !Number.isInteger(draft.shares)) return toast("How many shares came?", { error: true });
      if (draft.shares > max) return toast(`You applied for ${max} shares.`, { error: true });
      return save(setResult(ipo, a.id, draft.shares, date));
    }
    if (kind === "sell") {
      const wrong = sellProblem(ipo, a, draft, item);
      if (wrong) return toast(wrong, { error: true });
      return save(patchApp(ipo, a.id, { sells: put(a.sells, { id: key, date, ...draft, charges: draft.charges || undefined }) }));
    }
    if (!(num(amount) > 0)) return toast("How much came back?", { error: true });
    return save(patchApp(ipo, a.id, { got: put(a.got, { id: key, date, amount: num(amount) }) }));
  };
  const remove = () => save(patchApp(ipo, a.id, kind === "sell" ? { sells: a.sells?.filter((s) => s.id !== item) } : { got: a.got?.filter((g) => g.id !== item) }));

  return (
    <View style={{ flex: 1 }}>
      <SheetScroll focus={!item && first} style={{ flex: 1 }} contentContainerStyle={{ padding: space.l, paddingTop: 24 }}>
        <T v="title3">{kind === "sell" ? "Sold shares" : kind === "got" ? "Money that came back" : kind === "now" ? "Price now" : "Shares allotted"}</T>
        <T v="footnote" c="label2" style={{ marginTop: 2, marginBottom: space.l }}>{ipo.name}{kind === "now" ? "" : ` · ${a.name}`}</T>
        {kind === "got" ? (
          <Field ref={first} testID="step-amount" label="Amount" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
        ) : (
          <>
            {kind === "sell" || kind === "now" ? <Field ref={first} testID="step-price" label="Price a share" keyboardType="decimal-pad" value={price} onChangeText={setPrice} /> : null}
            {kind === "now" ? null : <Field ref={kind === "allot" ? first : undefined} testID="step-shares" label="Shares" keyboardType="number-pad" value={shares} onChangeText={setShares} />}
            {kind === "sell" ? <Field testID="step-charges" label="Brokerage and charges (optional)" keyboardType="decimal-pad" value={charges} onChangeText={setCharges} /> : null}
          </>
        )}
        {kind === "now" ? null : <DateField label="Day" value={date} onChange={setDate} clearable={false} />}
        {kind === "sell" && draft.shares > 0 && draft.price > 0 ? (
          <T testID="step-gain" v="callout" c={gain >= 0 ? "green" : "red"} style={{ marginLeft: 4 }}>{gain >= 0 ? "Profit" : "Loss"} {money(Math.abs(gain))}</T>
        ) : null}
        {item ? <Button title="Remove" kind="danger" icon="trash" small style={{ alignSelf: "flex-start", marginTop: space.l }} onPress={remove} /> : null}
      </SheetScroll>
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: insets.bottom + space.s, backgroundColor: t.bg }}>
          <Button testID="step-save" title="Save" disabled={busy} onPress={done} />
        </View>
      </KeyboardStickyView>
    </View>
  );
}
