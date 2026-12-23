// Add or edit one entry.
import { SheetScroll } from "../ui/SheetScroll";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccounts, useSettings, useTxns, saveProposals } from "../lib/hooks";
import { addDays, nowTime, today, Txn, TxnKind } from "../lib/money";
import { parseAmount } from "../lib/parse";
import { currencyOf, formatMoney, pageCurrency, txnCurrency } from "../lib/currency";
import { loadPhoto, useVault } from "../lib/vault";
import { useDraft } from "../lib/draft";
import { readWords } from "../lib/read";
import { inIndia } from "../lib/currency";
import { FillBox } from "../features/FillBox";
import { AccountPicker } from "../features/AccountPicker";
import { CategoryPicker } from "../features/CategoryPicker";
import { SplitBox, SplitToggle, splitStateOf, splitsFor, type SplitState } from "../features/SplitBox";
import { dayTitle } from "../features/tabs/today";
import { DatePicker } from "../ui/DatePicker";
import { Icon } from "../ui/Icon";
import { Button, Chip, IconButton, Segmented, T, haptic, Press } from "../ui/kit";
import { toast } from "../ui/toast";
import { font, radius, space, useTheme } from "../ui/theme";

const REPEAT_LABEL = { never: "Once", month: "Every month", week: "Every week" } as const;
const REPEAT_NEXT = { never: "month", month: "week", week: "never" } as const;

export default function EntrySheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, kind, note, amount } = useLocalSearchParams<{ id?: string; kind?: TxnKind; note?: string; amount?: string }>();
  const existing = useVault((s) => (id ? (s.data.txn[id] as unknown as Txn) : null));
  const fromIpo = useVault((s) => (existing?.ipo ? s.data.ipo[existing.ipo] : undefined));
  const amountRef = useRef<any>(null);
  const accounts = useAccounts();
  const txns = useTxns();
  const settings = useSettings();
  const rankedAccounts = useMemo(() => {
    const rank = (side: "from" | "to") => {
      const counts = new Map<string, number>();
      for (const txn of txns) {
        const id = txn[side];
        if (id) counts.set(id, (counts.get(id) || 0) + 1);
      }
      return [...accounts].sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0));
    };
    return { from: rank("from"), to: rank("to") };
  }, [accounts, txns]);
  const day = useDraft((s) => s.day);
  const cash = accounts.find((a) => a.kind === "cash")?.id;
  const [picking, setPicking] = useState(false);
  const [d, setD] = useState<Partial<Txn>>(
    existing || { kind: kind || "expense", from: kind === "income" ? undefined : cash, to: kind === "income" ? cash : undefined, category: "Other", date: day, note: note || "", amount: Number(amount) || 0 },
  );
  const [photo, setPhoto] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [repeat, setRepeat] = useState<"never" | "month" | "week">("never");
  // Split with people (Spent only): their shares go on their pages, my share is the spending.
  const [split, setSplit] = useState<SplitState>(() => splitStateOf(existing?.splits));
  const [splitOn, setSplitOn] = useState(!!existing?.splits?.length);
  useEffect(() => {
    if (existing?.photoId) loadPhoto(existing.photoId).then(setPhoto);
  }, [existing?.photoId]);
  const set = (p: Partial<Txn>) => setD((x) => ({ ...x, ...p }));
  // Amounts are in the page's currency; a move between pages in two currencies also asks what arrived.
  const cur = txnCurrency(d as Txn, accounts);
  const toCur = d.kind === "transfer" && d.to ? pageCurrency(accounts.find((a) => a.id === d.to)) : cur;
  const cross = d.kind === "transfer" && !!d.from && !!d.to && toCur !== cur;
  const parts = splitOn && d.kind === "expense" ? splitsFor(split, d.amount || 0) : [];
  const splitOk = parts.reduce((s, p) => s + p.amount, 0) <= (d.amount || 0) + 0.001;
  const valid = splitOk && (d.amount || 0) > 0 && (d.kind === "income" ? !!d.to : d.kind === "expense" ? !!d.from : !!d.from && !!d.to && d.from !== d.to);

  const [filled, setFilled] = useState(0);
  /** One entry fills this form; more than one goes to the check screen. */
  const readWordsHere = async (text: string) => {
    const r = await readWords(text, accounts, d.date || day, settings);
    const list = r.entries.filter((e) => !(e as any).action);
    if (!r.entries.length) return false;
    if (r.entries.length > 1 || !list.length) {
      useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, proposals: r.entries, words: r.words, text, source: "diary", photo: undefined, pendingIds: [], refining: !!(r as any).refining });
      router.replace("/review");
      return true;
    }
    const e = list[0];
    set({ kind: e.kind, amount: e.amount, from: e.from, to: e.to, category: e.category, note: e.note, date: e.date || d.date });
    setFilled((n) => n + 1);
    return true;
  };

  const save = async () => {
    const clean = { ...d, from: d.kind === "income" ? undefined : d.from, to: d.kind === "expense" ? undefined : d.to, category: d.kind === "transfer" ? undefined : d.category, splits: parts.length ? parts : undefined, toAmount: cross && (d.toAmount || 0) > 0 ? d.toAmount : undefined };
    if (existing) {
      if (clean.from?.startsWith("new:") || clean.to?.startsWith("new:")) {
        await useVault.getState().remove("txn", existing.id, { forever: true }); // replaced by the saved copy
        await saveProposals([{ ...(clean as any), confidence: "high", text: "" }], existing.source || "manual");
      } else await useVault.getState().put("txn", clean as any);
      toast("Saved");
    } else {
      const [saved] = await saveProposals([{ ...(clean as any), time: d.date === today() ? nowTime() : undefined, confidence: "high", text: "" }], "manual");
      if (repeat !== "never") {
        const dt = new Date(d.date + "T00:00:00");
        await useVault.getState().put("recurring", {
          kind: saved.kind, amount: saved.amount, from: saved.from, to: saved.to, category: saved.category, note: saved.note || "",
          every: repeat, day: repeat === "month" ? dt.getDate() : dt.getDay(), start: d.date!, last: d.date!,
        } as any);
      }
      toast(repeat === "never" ? "Added" : "Added. Kozu will ask again next time.");
    }
    haptic.success();
    router.back();
  };

  // The IPO tracker keeps this entry in step with its record: change it there, or the edit would be lost.
  if (fromIpo) return (
    <View style={{ flex: 1, padding: space.l, paddingTop: 28 }}>
      <T v="hero" num>{formatMoney(existing!.amount, cur)}</T>
      <T v="callout" style={{ marginTop: 4 }}>{existing!.note}</T>
      <T v="footnote" c="label2" style={{ marginTop: 4, marginBottom: space.l }}>{dayTitle(existing!.date)} · Kept up to date by your IPO</T>
      <Button testID="entry-ipo" title={`Open ${fromIpo.name}`} icon="invest" onPress={() => { router.back(); router.push({ pathname: "/ipo/[id]", params: { id: String(fromIpo.id) } }); }} />
    </View>
  );
  return (
    <View style={{ flex: 1 }}>
      <SheetScroll focus={!existing && !filled && amountRef} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: 28, paddingBottom: insets.bottom + 130 }}>
        {!existing ? <FillBox placeholder={inIndia() ? "Petrol 450 cash" : "Fuel 45 cash"} read={readWordsHere} /> : null}
        <Segmented<TxnKind> value={d.kind!} options={[["expense", "Spent"], ["income", "Got"], ["transfer", "Moved"]]}
          onChange={(k) => set({ kind: k, category: k === "transfer" ? undefined : "Other", to: k === "income" ? d.to || d.from || cash : d.to, from: k === "income" ? undefined : d.from || cash })} />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: space.xxl, gap: 6 }}>
          <T style={{ fontFamily: font.semibold, fontSize: 34, color: t.label2 }}>{currencyOf(cur).symbol}</T>
          <TextInput
            testID="entry-amount"
            key={filled}
            ref={amountRef}
            keyboardType="decimal-pad"
            defaultValue={d.amount ? String(d.amount) : ""}
            onChangeText={(s) => set({ amount: parseAmount(s)?.value || 0 })}
            placeholder="0"
            placeholderTextColor={t.label3}
            style={{ minWidth: 80, fontFamily: font.bold, fontSize: 52, color: t.label, padding: 0, fontVariant: ["tabular-nums"], letterSpacing: -1.5 }}
          />
        </View>
        {d.kind !== "income" ? <AccountPicker testID="entry-from" label={d.kind === "transfer" ? "From" : "Paid from"} value={d.from} accounts={rankedAccounts.from} onChange={(x) => set({ from: x })} /> : null}
        {d.kind !== "expense" ? <AccountPicker testID="entry-to" label={d.kind === "transfer" ? "To" : "Into"} value={d.to} accounts={rankedAccounts.to} onChange={(x) => set({ to: x })} /> : null}
        {cross ? (
          <View style={{ marginTop: space.l, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            <T v="callout" style={{ flex: 1 }}>Arrived</T>
            <T v="callout" c="label2">{currencyOf(toCur).symbol}</T>
            <TextInput testID="entry-to-amount" keyboardType="decimal-pad" defaultValue={d.toAmount ? String(d.toAmount) : ""}
              onChangeText={(s) => set({ toAmount: parseAmount(s)?.value || undefined })} placeholder={String(d.amount || 0)} placeholderTextColor={t.label3}
              style={{ minWidth: 100, minHeight: 44, fontFamily: font.semibold, fontSize: 20, color: t.label, padding: 0, textAlign: "right", fontVariant: ["tabular-nums"] }} />
          </View>
        ) : null}
        {d.kind !== "transfer" ? (
          <View style={{ marginTop: space.l }}>
            <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 2 }}>Category</T>
            <CategoryPicker kind={d.kind || "expense"} value={d.category} onChange={(name) => set({ category: name })} />
          </View>
        ) : null}
        {d.kind === "expense" ? (
          <View style={{ marginTop: space.l }}>
            <SplitToggle on={splitOn} onPress={() => setSplitOn(!splitOn)} />
            {splitOn ? <SplitBox value={split} onChange={setSplit} accounts={accounts} amount={d.amount || 0} /> : null}
          </View>
        ) : null}
        <View style={{ marginTop: space.l, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <IconButton icon="left" label="Day before" size={44} onPress={() => set({ date: addDays(d.date!, -1) })} />
          <Press testID="entry-date" onPress={() => { haptic.tap(); setPicking(true); }} scaleTo={0.97} accessibilityRole="button" accessibilityLabel={`${dayTitle(d.date!)}. Choose a date`} style={{ flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <T v="callout">{dayTitle(d.date!)}</T>
            <Icon name="down" size={16} color={t.label2} />
          </Press>
          <DatePicker visible={picking} onClose={() => setPicking(false)} mode="day" value={d.date!} onPick={(date) => set({ date })} />
          <IconButton icon="right" label="Day after" size={44} onPress={() => d.date! < today() && set({ date: addDays(d.date!, 1) })} />
        </View>
        {!existing ? (
          <View style={{ flexDirection: "row", justifyContent: "center", marginTop: space.s }}>
            <Chip testID="repeat" label={REPEAT_LABEL[repeat]} icon="repeat" active={repeat !== "never"}
              onPress={() => { haptic.tap(); setRepeat(REPEAT_NEXT[repeat]); }} />
          </View>
        ) : null}
        <TextInput
          testID="entry-note"
          defaultValue={d.note}
          onChangeText={(s) => set({ note: s })}
          placeholder="Note"
          placeholderTextColor={t.label3}
          style={{ marginTop: space.l, height: 50, borderRadius: radius.m, backgroundColor: t.surface, paddingHorizontal: 16, color: t.label, fontFamily: font.regular, fontSize: 17 }}
        />
        {photo ? <Image source={{ uri: photo }} style={{ marginTop: space.l, height: 240, borderRadius: radius.l }} contentFit="cover" /> : null}
        {existing?.rev?.length ? (
          <View testID="entry-history" style={{ marginTop: space.l, padding: space.m, borderRadius: radius.l, backgroundColor: t.surface, gap: 6 }}>
            <T v="caption" c="label2">Edited {existing.rev.length} time{existing.rev.length === 1 ? "" : "s"}. Before:</T>
            {existing.rev.slice().reverse().slice(0, 5).map((r, i) => (
              <T key={i} v="footnote" c="label2">
                {new Date(r.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · {formatMoney(r.amount, cur)}{r.category ? ` · ${r.category}` : ""}{r.note ? ` · ${r.note}` : ""}{r.date !== existing.date ? ` · ${r.date}` : ""}
              </T>
            ))}
          </View>
        ) : null}
        {existing ? (
          <Button title={confirmDel ? "Tap again to delete" : "Delete entry"} kind="danger" icon="trash" small style={{ alignSelf: "flex-start", marginTop: space.xl }}
            onPress={async () => {
              if (!confirmDel) return setConfirmDel(true);
              const copy = { ...existing };
              await useVault.getState().remove("txn", existing.id);
              toast("Deleted", { action: { label: "Undo", run: () => useVault.getState().put("txn", copy as any) } });
              router.back();
            }} />
        ) : null}
      </SheetScroll>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: space.l, paddingBottom: insets.bottom + space.l, backgroundColor: t.bg }}>
        <Button testID="entry-save" title={existing ? "Save" : "Add"} disabled={!valid} onPress={save} />
      </View>
    </View>
  );
}
