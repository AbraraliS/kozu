// Add or edit one investment: pick the kind, then only the fields that kind needs. Funds and coins can be
// found by name (their code fills itself); FD/RD values are computed from rate and dates.
import { SheetScroll } from "../ui/SheetScroll";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScrollView, View } from "react-native";
import { useHoldings } from "../lib/hooks";
import { TYPE_INFO, holdingValue, type Compound, type Holding, type HoldingType } from "../lib/invest";
import { searchCoins, searchFunds } from "../lib/prices";
import { today } from "../lib/money";
import { useVault } from "../lib/vault";
import { Button, Chip, Field, Press, T, haptic, rupees } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

const WHERE: Record<HoldingType, string[]> = {
  stock: ["Zerodha", "Groww", "Upstox", "Angel One", "ICICI Direct"],
  mf: ["Groww", "Zerodha Coin", "Kuvera", "Paytm Money", "Direct with AMC"],
  fd: ["SBI", "HDFC", "ICICI", "Post Office"],
  rd: ["SBI", "HDFC", "ICICI", "Post Office"],
  crypto: ["WazirX", "CoinDCX", "Binance", "Own wallet"],
  gold: ["Physical", "Digital gold", "SGB", "Gold ETF"],
  ppf: ["SBI", "Post Office", "EPFO"],
  nps: ["NSDL", "KFintech"],
  bond: ["RBI Retail Direct", "Zerodha"],
  other: [],
};
const num = (s: string) => { const v = parseFloat(s.replace(/,/g, "")); return Number.isFinite(v) ? v : undefined; };

export default function HoldingEdit() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const all = useHoldings();
  const existing = id ? all.find((h) => h.id === id) : undefined;
  const [h, setH] = useState<Partial<Holding>>(existing || { asset: "mf", compound: "quarterly", start: today() });
  const set = (k: keyof Holding, v: any) => setH((x) => ({ ...x, [k]: v }));
  // Number fields show exactly what was typed ("7." while typing 7.1); the number is stored alongside.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const shown = (k: keyof Holding) => typed[k as string] ?? (h[k] != null ? String(h[k]) : "");
  const type_ = (k: keyof Holding, v: string) => { setTyped((x) => ({ ...x, [k]: v })); return num(v); };
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ code: string; name: string }[]>([]);
  const type = (h.asset || "mf") as HoldingType;
  const isDeposit = type === "fd" || type === "rd" || type === "bond";
  const searchable = type === "mf" || type === "crypto";

  const saving = useRef(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setFound([]);
    const query = q.trim();
    if (!searchable || query.length < 2) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const results = await (type === "mf" ? searchFunds(query) : searchCoins(query));
        if (current) setFound(results);
      } catch {
        if (current) setFound([]);
      }
    }, 400);
    return () => { current = false; clearTimeout(timer); };
  }, [q, type, searchable]);

  const save = async () => {
    if (saving.current) return;
    if (!h.name?.trim()) return toast("Give it a name", { error: true });
    if (!(Number(h.invested) > 0) && h.value == null) return toast(type === "rd" ? "Add the monthly amount" : "Add how much you put in", { error: true });
    saving.current = true;
    setIsSaving(true);
    try {
      await useVault.getState().put("holding", { ...h, name: h.name.trim(), invested: Number(h.invested) || 0 } as any);
    } catch {
      saving.current = false;
      setIsSaving(false);
      toast("Could not save the investment. Try again.", { error: true });
      return;
    }
    haptic.success();
    router.back();
  };

  const preview = h.invested ? holdingValue({ id: "x", name: "", asset: type, invested: Number(h.invested), ...h } as Holding, today()) : 0;

  return (
    <View style={{ flex: 1 }}>
    <SheetScroll style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.l, paddingTop: 24, paddingBottom: space.l }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: space.l }}>
        <T v="title3" style={{ flex: 1 }}>{existing ? "Edit investment" : "New investment"}</T>
      </View>
      {!existing ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginBottom: space.l }}>
          {(Object.keys(TYPE_INFO) as HoldingType[]).map((k) => <Chip key={k} label={TYPE_INFO[k].label} active={type === k} onPress={() => { set("asset", k); setFound([]); }} />)}
        </ScrollView>
      ) : null}

      {searchable ? (
        <>
          <Field testID="h-search" label={type === "mf" ? "Find the fund" : "Find the coin"} placeholder={type === "mf" ? "Parag Parikh Flexi Cap" : "Bitcoin"} value={q} onChangeText={setQ} />
          {found.map((f) => (
            <Press key={f.code} onPress={() => { haptic.tap(); setH((x) => ({ ...x, name: x.name || f.name, code: f.code })); setQ(""); setFound([]); }}
              style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: t.surface, marginBottom: 6 }}>
              <T v="callout" lines={2}>{f.name}</T>
              <T v="caption" c="label3">{f.code}</T>
            </Press>
          ))}
        </>
      ) : null}

      <Field testID="h-name" label="Name" placeholder={type === "stock" ? "Reliance Industries" : type === "fd" ? "SBI FD 2 years" : "Name"} value={h.name || ""} onChangeText={(v) => set("name", v)} autoCapitalize="words" />
      {type === "stock" ? <Field testID="h-code" label="NSE symbol (optional)" placeholder="RELIANCE" value={h.code || ""} onChangeText={(v) => set("code", v.toUpperCase())} autoCapitalize="characters" /> : null}
      {searchable && h.code ? <T v="footnote" c="label3" style={{ marginTop: -6, marginBottom: 10, marginLeft: 4 }}>Code {h.code} (for live price)</T> : null}

      <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 4 }}>Held at</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: space.s }}>
        {WHERE[type].map((w) => <Chip key={w} label={w} active={h.where === w} onPress={() => set("where", h.where === w ? "" : w)} />)}
      </View>
      <Field testID="h-where" label="Account / platform" value={h.where || ""} onChangeText={(v) => set("where", v)} autoCapitalize="words" />

      <Field testID="h-invested" label={type === "rd" ? "Monthly amount" : "Money put in (total)"} keyboardType="decimal-pad" value={shown("invested")} onChangeText={(v) => set("invested", type_("invested", v))} />
      {TYPE_INFO[type].priced || type === "gold" || type === "stock" ? (
        <Field testID="h-units" label={type === "gold" ? "Grams" : type === "mf" ? "Units" : type === "crypto" ? "Coins" : "Shares"} keyboardType="decimal-pad" value={shown("units")} onChangeText={(v) => set("units", type_("units", v))} />
      ) : null}
      {type === "gold" || type === "stock" || type === "mf" || type === "crypto" ? (
        <Field label={type === "gold" ? "Price per gram now (optional)" : type === "stock" ? "Price per share now" : "Price now (optional, Update fills it)"} keyboardType="decimal-pad" value={shown("price")} onChangeText={(v) => { const n = type_("price", v); setH((x) => ({ ...x, price: n, priceAt: Date.now() })); }} />
      ) : null}

      {isDeposit ? (
        <>
          <Field testID="h-rate" label="Interest rate % a year" keyboardType="decimal-pad" value={shown("rate")} onChangeText={(v) => set("rate", type_("rate", v))} />
          <Field label="Started on" placeholder="YYYY-MM-DD" value={h.start || ""} onChangeText={(v) => set("start", v)} />
          <Field label="Matures on" placeholder="YYYY-MM-DD" value={h.maturity || ""} onChangeText={(v) => set("maturity", v)} />
          {type !== "rd" ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: space.m }}>
              {([["quarterly", "Quarterly"], ["monthly", "Monthly"], ["half", "Half-yearly"], ["yearly", "Yearly"], ["simple", "Simple"]] as [Compound, string][]).map(([k, l]) => (
                <Chip key={k} label={l} active={(h.compound || "quarterly") === k} onPress={() => set("compound", k)} />
              ))}
            </View>
          ) : null}
        </>
      ) : null}
      {type === "ppf" || type === "nps" || type === "other" || type === "gold" ? (
        <Field label="Value now (from passbook or statement)" keyboardType="decimal-pad" value={shown("value")} onChangeText={(v) => set("value", type_("value", v))} />
      ) : null}
      <Field label="Note" value={h.note || ""} onChangeText={(v) => set("note", v)} multiline />

      {preview ? <T v="callout" c="label2" style={{ marginTop: space.s, marginLeft: 4 }}>Worth now: <T v="headline">{rupees(preview)}</T></T> : null}

      {existing ? (
        <View style={{ flexDirection: "row", gap: 10, marginTop: space.xl }}>
          <Button title={existing.closed ? "Reopen" : "Sold / closed"} kind="secondary" small onPress={async () => { await useVault.getState().put("holding", { ...existing, closed: !existing.closed } as any); router.back(); }} />
          <Button title="Delete" kind="danger" icon="trash" small onPress={() => openMenu({ title: `Delete ${existing.name}?`, items: [{ label: "Delete", icon: "trash", danger: true, onPress: async () => { await useVault.getState().remove("holding", existing.id); router.back(); } }] })} />
        </View>
      ) : null}
    </SheetScroll>
    <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: insets.bottom + space.s, backgroundColor: t.bg }}>
        <Button testID="holding-save" disabled={isSaving} title={isSaving ? "Saving..." : "Save"} onPress={save} />
      </View>
    </KeyboardStickyView>
    </View>
  );
}
