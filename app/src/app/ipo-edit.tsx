// Add or edit an IPO: price, lot, days, and the demats you applied from (last time's are ticked already).
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FillBox } from "../features/FillBox";
import { useMoney } from "../features/ipo";
import { friendlyError } from "../lib/errors";
import { useIpos, useSettings } from "../lib/hooks";
import { dematWord, newApp, type Demat, type Ipo, type IpoApp } from "../lib/ipo";
import { saveIpo } from "../lib/ipoStore";
import { today } from "../lib/money";
import { DateField } from "../ui/DateField";
import { Icon } from "../ui/Icon";
import { CheckMark } from "../ui/glassy";
import { Button, Card, Field, IconButton, Press, Segmented, T, Toggle, haptic } from "../ui/kit";
import { SheetScroll } from "../ui/SheetScroll";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

const num = (s: string) => { const n = parseFloat(s.replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };

function Head({ children, right, onRight }: { children: React.ReactNode; right?: string; onRight?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44, marginTop: space.s }}>
      <T v="headline" style={{ flex: 1, marginLeft: 4 }}>{children}</T>
      {right ? <Press testID="ipo-pick-all" onPress={onRight} accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}><T v="sub" c="accent">{right}</T></Press> : null}
    </View>
  );
}

export default function IpoEdit() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const money = useMoney();
  const { id, demat } = useLocalSearchParams<{ id?: string; demat?: string }>();
  const all = useIpos();
  const existing = all.find((i) => i.id === id);
  const demats = useSettings().demats || [];
  const [d, setD] = useState<Partial<Ipo>>(existing || {});
  const [price, setPrice] = useState(String(existing?.price || ""));
  const [lot, setLot] = useState(String(existing?.lot || ""));
  const [nowPrice, setNow] = useState(String(existing?.now || ""));
  // Lots per demat; none = not applied. A new IPO starts from the demats used last time, and the person it was opened from.
  const [lots, setLots] = useState<Record<string, number>>(() => ({ ...Object.fromEntries((existing || all[0])?.apps.map((a) => [a.demat, existing ? a.lots : 1]) || []), ...(demat && !existing ? { [demat]: 1 } : {}) }));
  // What the holder keeps, only for this IPO.
  const [cuts, setCuts] = useState<Record<string, { cut: string; cutIn: "percent" | "amount" }>>(() => Object.fromEntries((existing?.apps || []).filter((a) => !a.mine).map((a) => [a.demat, { cut: String(a.cut || ""), cutIn: a.cutIn || "percent" }])));
  // The day a new application was made: today, or an earlier one for an IPO written down later.
  const [on, setOn] = useState(today());
  const [busy, setBusy] = useState(false);
  const first = useRef<any>(null);
  const set = (p: Partial<Ipo>) => setD((x) => ({ ...x, ...p }));
  // Demats removed from the list still show on an IPO that used them.
  const rows = useMemo<Demat[]>(() => [...demats, ...(existing?.apps || []).filter((a) => !demats.some((x) => x.id === a.demat)).map((a) => ({ ...a, id: a.demat }))], [demats, existing]);
  // A demat added from this screen is for this IPO, so it starts ticked.
  const known = useRef(new Set(demats.map((x) => x.id)));
  useEffect(() => {
    const fresh = demats.filter((x) => !known.current.has(x.id));
    if (!fresh.length) return;
    fresh.forEach((x) => known.current.add(x.id));
    setLots((x) => ({ ...x, ...Object.fromEntries(fresh.map((f) => [f.id, 1])) }));
  }, [demats]);
  const picked = rows.filter((r) => lots[r.id]);
  const each = num(price) * num(lot);
  const total = picked.reduce((s, r) => s + each * lots[r.id], 0);

  const save = async () => {
    if (busy) return;
    if (!d.name?.trim()) return toast("Which IPO is it?", { error: true });
    if (!(num(price) > 0)) return toast("Add the price of a share.", { error: true });
    if (!(num(lot) > 0) || !Number.isInteger(num(lot))) return toast("Add how many shares are in a lot.", { error: true });
    if (!picked.length) return toast(`Pick at least one ${dematWord()}.`, { error: true });
    const gone = (existing?.apps || []).filter((a) => !lots[a.demat] && (a.result || a.got?.length));
    if (gone.length) return toast(`${gone[0].name} already has a result. Change it on the IPO page first.`, { error: true });
    const short = (existing?.apps || []).find((a) => a.result === "yes" && (a.shares || 0) > num(lot) * (lots[a.demat] || 0));
    if (short) return toast(`${short.name} was allotted ${short.shares} shares. That is more than these lots.`, { error: true });
    const apps: IpoApp[] = picked.map((r) => {
      const old = existing?.apps.find((a) => a.demat === r.id);
      const c = cuts[r.id];
      const app = old || { ...newApp(r, 1, on), id: `a${Date.now().toString(36)}${r.id}` };
      return { ...app, lots: lots[r.id], ...(c && !r.mine ? { cut: num(c.cut) || undefined, cutIn: c.cutIn } : {}) };
    });
    setBusy(true);
    try {
      const rec = await saveIpo({ ...existing, ...d, name: d.name, price: num(price), lot: num(lot), now: num(nowPrice) || undefined, apps });
      haptic.success();
      router.back();
      if (!existing) router.push({ pathname: "/ipo/[id]", params: { id: rec.id } });
    } catch (e) {
      setBusy(false);
      toast(friendlyError(e, "Could not save. Try again."), { error: true });
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <SheetScroll style={{ flex: 1 }} contentContainerStyle={{ padding: space.l, paddingTop: 24 }}>
        <T v="title3" style={{ marginBottom: space.l }}>{existing ? "Edit IPO" : "New IPO"}</T>
        {!existing ? <FillBox kind="ipo" placeholder="Write or speak: name, price, lot" onFill={(f) => {
          set(Object.fromEntries((["name", "closeOn", "allotOn", "listOn"] as const).filter((k) => f[k]).map((k) => [k, f[k]])));
          if (f.price) setPrice(String(f.price));
          if (f.lot) setLot(String(f.lot));
          if (f.lots) setLots((x) => Object.fromEntries((Object.values(x).some(Boolean) ? Object.keys(x).filter((k) => x[k]) : demats.slice(0, 1).map((r) => r.id)).map((k) => [k, f.lots])));
        }} /> : null}
        <Field ref={first} testID="ipo-name" label="Name" value={d.name || ""} onChangeText={(name) => set({ name })} autoCapitalize="words" />
        <View style={{ flexDirection: "row", gap: space.m }}>
          <View style={{ flex: 1 }}><Field testID="ipo-price" label="Price a share" keyboardType="decimal-pad" value={price} onChangeText={setPrice} /></View>
          <View style={{ flex: 1 }}><Field testID="ipo-lot" label="Shares in a lot" keyboardType="number-pad" value={lot} onChangeText={setLot} /></View>
        </View>
        {existing?.apps.some((a) => a.result === "yes") ? <Field testID="ipo-now" label="Price now" keyboardType="decimal-pad" value={nowPrice} onChangeText={setNow} /> : null}
        <Head>Days</Head>
        <View style={{ flexDirection: "row", gap: space.m }}>
          <DateField style={{ flex: 1 }} label="Closes" value={d.closeOn} onChange={(v) => set({ closeOn: v || undefined })} />
          <DateField style={{ flex: 1 }} label="Allotment" value={d.allotOn} onChange={(v) => set({ allotOn: v || undefined })} />
        </View>
        <View style={{ flexDirection: "row", gap: space.m }}>
          <DateField style={{ flex: 1 }} label="Lists on" value={d.listOn} onChange={(v) => set({ listOn: v || undefined })} />
          {!existing ? <DateField testID="ipo-on" style={{ flex: 1 }} label="Applied on" value={on} onChange={setOn} clearable={false} /> : null}
        </View>

        <Head right={rows.length > 1 ? (picked.length === rows.length ? "Clear" : "All") : undefined}
          onRight={() => { haptic.tap(); setLots(picked.length === rows.length ? {} : Object.fromEntries(rows.map((r) => [r.id, lots[r.id] || 1]))); }}>Applied from</Head>
        <Card pad={false}>
          {rows.map((r) => {
            const n = lots[r.id] || 0;
            const c = cuts[r.id] || { cut: String(r.cut || ""), cutIn: r.cutIn || "percent" };
            return (
              <View key={r.id} style={{ paddingHorizontal: space.m, paddingVertical: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Press testID={`pick-demat-${r.name}`} accessibilityRole="checkbox" accessibilityState={{ checked: !!n }} accessibilityLabel={r.name} scaleTo={0.98}
                    onPress={() => { haptic.tap(); setLots((x) => ({ ...x, [r.id]: n ? 0 : 1 })); }} onLongPress={() => router.push({ pathname: "/demat", params: { id: r.id } })}
                    style={{ flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <CheckMark on={!!n} />
                    <View style={{ flex: 1 }}>
                      <T v="callout" lines={1}>{r.name}</T>
                      <T v="caption" c="label2" lines={1}>{[r.broker, r.route === "send" ? "I send the money" : "From my bank"].filter(Boolean).join(" · ")}</T>
                    </View>
                  </Press>
                  {n ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Press accessibilityRole="button" accessibilityLabel="One lot less" disabled={n < 2} onPress={() => { haptic.tap(); setLots((x) => ({ ...x, [r.id]: n - 1 })); }} style={{ width: 40, height: 44, alignItems: "center", justifyContent: "center", opacity: n < 2 ? 0.3 : 1 }}><T v="title3">−</T></Press>
                      <T v="callout" num center style={{ minWidth: 44 }}>{n} {n === 1 ? "lot" : "lots"}</T>
                      <IconButton icon="add" label="One lot more" size={36} onPress={() => { haptic.tap(); setLots((x) => ({ ...x, [r.id]: n + 1 })); }} />
                    </View>
                  ) : <IconButton icon="edit" label={`Edit ${r.name}`} size={36} onPress={() => router.push({ pathname: "/demat", params: { id: r.id } })} />}
                </View>
                {n && existing && !r.mine ? (
                  <View style={{ paddingTop: 6 }}>
                    <Segmented value={c.cutIn} options={[["percent", "They keep %"], ["amount", "Fixed amount"]]} onChange={(cutIn) => setCuts((x) => ({ ...x, [r.id]: { ...c, cutIn } }))} />
                    <View style={{ height: 8 }} />
                    <Field testID={`cut-${r.name}`} label="What they keep of this profit" placeholder="0" keyboardType="decimal-pad" value={c.cut} onChangeText={(cut) => setCuts((x) => ({ ...x, [r.id]: { ...c, cut } }))} />
                  </View>
                ) : null}
              </View>
            );
          })}
          <Press testID="demat-add" onPress={() => router.push("/demat")} accessibilityRole="button" style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: space.m }}>
            <Icon name="add" size={22} color={t.accent} />
            <T v="callout" c="accent">Add a {dematWord()}</T>
          </Press>
        </Card>
        <View style={{ height: space.l }} />
        <Field label="Note" value={d.note || ""} onChangeText={(note) => set({ note })} multiline />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 }}>
          <T v="callout" style={{ flex: 1 }}>Write it in my khata</T>
          <Toggle testID="ipo-book" label="Write it in my khata" value={d.book !== false} onValueChange={(v) => set({ book: v ? undefined : false })} />
        </View>
      </SheetScroll>
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: insets.bottom + space.s, backgroundColor: t.bg }}>
          <Button testID="ipo-save" title={total ? `Save · ${money(total)}` : "Save"} disabled={busy} onPress={save} />
        </View>
      </KeyboardStickyView>
    </View>
  );
}
