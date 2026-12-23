// One application, edited on its own: lots, the day, the bank, how the money went and what the holder keeps.
// The saved demat is not changed; the khata entries follow.
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AccountPicker } from "../features/AccountPicker";
import { useMoney } from "../features/ipo";
import { friendlyError } from "../lib/errors";
import { useAccounts } from "../lib/hooks";
import { appProblem, patchApp, type Ipo, type IpoApp } from "../lib/ipo";
import { saveIpo } from "../lib/ipoStore";
import { isLiquid } from "../lib/money";
import { useVault } from "../lib/vault";
import { DateField } from "../ui/DateField";
import { Button, Field, IconButton, Segmented, T, haptic } from "../ui/kit";
import { SheetScroll } from "../ui/SheetScroll";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

export default function IpoAppSheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const money = useMoney();
  const { id, app } = useLocalSearchParams<{ id: string; app: string }>();
  const ipo = useVault((s) => s.data.ipo[id] as unknown as Ipo | undefined);
  const was = ipo?.apps.find((x) => x.id === app);
  const accounts = useAccounts();
  const banks = accounts.filter((a) => a.kind === "bank" || (isLiquid(a) && a.kind !== "cash"));
  const [a, setA] = useState<IpoApp | undefined>(was);
  const [cut, setCut] = useState(String(was?.cut || ""));
  const [busy, setBusy] = useState(false);
  if (!ipo || !was || !a) return null;
  const set = (p: Partial<IpoApp>) => setA({ ...a, ...p });
  const lots = (n: number) => { haptic.tap(); set({ lots: Math.max(1, n) }); };
  const cap = { marginBottom: 6, marginLeft: 4 };

  const save = async () => {
    if (busy) return;
    const p = { lots: a.lots, on: a.on, resultOn: a.resultOn, bank: a.bank, route: a.route, cutIn: a.cutIn, cut: a.mine ? undefined : parseFloat(cut.replace(/,/g, "")) || undefined };
    const wrong = appProblem(ipo, { ...a, ...p });
    if (wrong) return toast(wrong, { error: true });
    setBusy(true);
    try {
      await saveIpo(patchApp(ipo, a.id, p));
      haptic.success();
      router.back();
      toast(`${a.name} updated`, { action: { label: "Undo", run: () => { saveIpo(ipo).catch(() => {}); } } });
    } catch (e) {
      setBusy(false);
      toast(friendlyError(e, "Could not save. Try again."), { error: true });
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <SheetScroll style={{ flex: 1 }} contentContainerStyle={{ padding: space.l, paddingTop: 24 }}>
        <T v="title3">{a.name}</T>
        <T v="footnote" c="label2" style={{ marginTop: 2, marginBottom: space.l }}>{ipo.name}{a.broker ? ` · ${a.broker}` : ""}</T>
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 52, marginBottom: space.m }}>
          <View style={{ flex: 1, marginLeft: 4 }}>
            <T v="callout">Lots</T>
            <T v="footnote" c="label2">{money(a.lots * ipo.lot * ipo.price)}</T>
          </View>
          <Button testID="app-lots-less" title="−" kind="secondary" small disabled={a.lots < 2} onPress={() => lots(a.lots - 1)} />
          <T testID="app-lots" v="headline" num center style={{ minWidth: 48 }}>{a.lots}</T>
          <IconButton testID="app-lots-more" icon="add" label="One lot more" onPress={() => lots(a.lots + 1)} />
        </View>
        <View style={{ flexDirection: "row", gap: space.m }}>
          <DateField testID="app-on" style={{ flex: 1 }} label="Applied on" value={a.on} onChange={(on) => set({ on })} clearable={false} />
          {a.result ? <DateField style={{ flex: 1 }} label="Result on" value={a.resultOn} onChange={(resultOn) => set({ resultOn })} clearable={false} /> : null}
        </View>
        {!a.mine ? (
          <View style={{ marginBottom: space.s }}>
            <T v="caption" c="label2" style={cap}>How the money went</T>
            <Segmented value={a.route} options={[["block", "From my bank"], ["send", "I sent it to them"]]} onChange={(route) => set({ route })} />
          </View>
        ) : null}
        <AccountPicker testID="app-bank" label="My bank" value={a.bank} accounts={banks} allowNew={false} onChange={(bank) => set({ bank })} />
        {!a.mine ? (
          <View style={{ marginTop: space.l }}>
            <T v="caption" c="label2" style={cap}>What they keep of this profit</T>
            <Segmented value={a.cutIn || "percent"} options={[["percent", "Percent"], ["amount", "Fixed amount"]]} onChange={(cutIn) => set({ cutIn })} />
            <View style={{ height: space.m }} />
            <Field testID="app-cut" label={a.cutIn === "amount" ? "Amount" : "Percent"} placeholder="0" keyboardType="decimal-pad" value={cut} onChangeText={setCut} />
          </View>
        ) : null}
      </SheetScroll>
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: insets.bottom + space.s, backgroundColor: t.bg }}>
          <Button testID="app-save" title="Save" disabled={busy} onPress={save} />
        </View>
      </KeyboardStickyView>
    </View>
  );
}
