// Review what Kozu understood before it goes in the book. Tap an entry to fix it; one button adds all.
import { Logo } from "../ui/Logo";
import { markSmsDone } from "../lib/capture";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ScrollView, TextInput, View, Pressable } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useDraft } from "../lib/draft";
import { applyProposals, accountName, useBalances, useDiary } from "../lib/hooks";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, TxnKind, today } from "../lib/money";
import type { Proposal } from "../lib/parse";
import { parseAmount } from "../lib/parse";
import { savePhoto, useVault } from "../lib/vault";
import { AccountPicker } from "../features/AccountPicker";
import { CATEGORY_ICON, Icon } from "../ui/Icon";
import { Button, Card, Chip, IconButton, Segmented, T, haptic, Amount } from "../ui/kit";
import { txnLook } from "../ui/money";
import { toast } from "../ui/toast";
import { font, radius, space, useTheme } from "../ui/theme";

export default function Review() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const draft = useDraft();
  const { accounts } = useBalances();
  const [list, setList] = useState<Proposal[]>(draft.proposals);
  // When Kozu AI's better reading arrives, take it unless the owner already changed something.
  const touched = useRef(false);
  useEffect(() => { if (!touched.current) setList(draft.proposals); }, [draft.proposals]);
  const [open, setOpen] = useState<number | null>(list.length === 1 ? 0 : null);
  const [busy, setBusy] = useState(false);
  const diary = useDiary(draft.proposals[0]?.date || useDraft.getState().day);
  const update = (i: number, p: Partial<Proposal>) => { touched.current = true; setList((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x))); };
  const ready = list.filter((p) =>
    p.action === "balance" ? !!p.to && Number.isFinite(p.amount)
    : p.action === "fix" ? !!p.target && p.amount > 0
    : p.action === "delete" ? !!p.target
    : p.action === "repeat" ? p.amount > 0 && (p.kind === "income" ? p.to : p.kind === "expense" ? p.from : p.from && p.to)
    : p.amount > 0 && (p.kind === "income" ? p.to : p.kind === "expense" ? p.from : p.from && p.to));

  const save = async () => {
    setBusy(true);
    try {
      let photoId: string | undefined;
      if (draft.photo) photoId = await savePhoto(draft.photo);
      const { saved, undo } = await applyProposals(ready.map((p) => ({ ...p })), draft.source === "diary" ? "diary" : draft.source);
      if (photoId) for (const s of saved) await useVault.getState().put("txn", { ...s, photoId });
      // Words that were not money stay as the day's diary text.
      if (draft.source === "diary" || draft.source === "voice") {
        const date = list[0]?.date || useDraft.getState().day;
        const keep = draft.words.join(". ");
        if (keep) await useVault.getState().put("diary", { ...(diary || {}), date, text: [diary?.text, keep].filter(Boolean).join("\n") });
      }
      await markSmsDone(draft.pendingIds.map((id) => (useVault.getState().data.pending[id] as any)?.smsId));
      for (const id of draft.pendingIds) await useVault.getState().remove("pending", id);
      haptic.success();
      const n = ready.length;
      toast(n === 1 ? (ready[0].action === "delete" ? "Removed" : ready[0].action ? "Updated" : "Added") : `${n} changes saved`, { action: { label: "Undo", run: undo } });
      router.back();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <KeyboardAwareScrollView nestedScrollEnabled bottomOffset={32} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: 28, paddingBottom: 140 }}>
        <T v="title">{list.length ? (list.length === 1 ? "1 change" : `${list.length} changes`) : draft.refining ? "Reading your story" : "Nothing to book"}</T>
        {draft.text ? <T v="sub" c="label2" style={{ marginTop: 4 }} lines={3}>“{draft.text}”</T> : null}
        {draft.refining ? (
          <Animated.View entering={FadeIn} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: space.s }}>
            <Logo size={20} loading shadow={false} />
            <T v="footnote" c="label2" style={{ flex: 1 }}>{list.length ? "Kozu AI is checking. You can add these now." : "Kozu AI is reading it all, in order. Entries show here when it is done."}</T>
          </Animated.View>
        ) : null}
        {draft.aiNote && !draft.aiAlt?.length ? (
          <Animated.View entering={FadeIn} style={{ marginTop: space.m, padding: 12, borderRadius: radius.m, backgroundColor: t.fill, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Icon name="info" size={18} color={t.label2} />
            <T v="footnote" c="label2" style={{ flex: 1 }}>{draft.aiNote}</T>
          </Animated.View>
        ) : null}
        {draft.aiAlt?.length ? (
          <Animated.View entering={FadeIn} style={{ marginTop: space.m, padding: 12, borderRadius: radius.m, backgroundColor: t.accentSoft, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Icon name="ask" size={18} color={t.accent} />
            <T v="footnote" style={{ flex: 1 }}>Kozu AI read it as {draft.aiAlt.length === 1 ? "1 entry" : `${draft.aiAlt.length} entries`}.</T>
            <Button testID="use-ai" title="Use it" small onPress={() => { touched.current = true; setList(draft.aiAlt!); useDraft.getState().set({ aiAlt: undefined }); haptic.tap(); }} />
          </Animated.View>
        ) : null}
        <View style={{ gap: 10, marginTop: space.l }}>
          {list.map((p, i) => (
            <Animated.View key={i} layout={LinearTransition.duration(200)} entering={FadeIn.delay(i * 40)}>
              <ProposalCard p={p} accounts={accounts} open={open === i} onToggle={() => setOpen(open === i ? null : i)} onChange={(x) => update(i, x)} onRemove={() => { setList((l) => l.filter((_, j) => j !== i)); setOpen(null); }} testID={`proposal-${i}`} />
            </Animated.View>
          ))}
        </View>
        {draft.words.length ? (
          <View style={{ marginTop: space.l, flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
            <Icon name="today" size={18} color={t.label2} />
            <T v="footnote" c="label2" style={{ flex: 1 }}>Kept in today's diary: {draft.words.join(". ")}</T>
          </View>
        ) : null}
        <Button title="Add another" kind="secondary" icon="add" small style={{ alignSelf: "flex-start", marginTop: space.l }}
          onPress={() => { setList((l) => [...l, { kind: "expense", amount: 0, from: accounts.find((a) => a.kind === "cash")?.id, category: "Other", note: "", date: list[0]?.date || useDraft.getState().day, confidence: "high", text: "" }]); setOpen(list.length); }} />
      </KeyboardAwareScrollView>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: space.l, paddingBottom: insets.bottom + space.l, backgroundColor: t.bg }}>
        <Button testID="review-save" title={ready.length ? (ready.length === 1 ? "Save to book" : `Save ${ready.length} to book`) : "Save diary"} loading={busy}
          disabled={!ready.length && !draft.words.length} onPress={save} />
      </View>
    </View>
  );
}

type CardProps = { p: Proposal; accounts: any[]; open: boolean; onToggle: () => void; onChange: (p: Partial<Proposal>) => void; onRemove: () => void; testID?: string };

/** Balance, fix and remove: what changes, before and after, in one line each. */
function ActionCard({ p, accounts, open, onToggle, onChange, onRemove, testID }: CardProps) {
  const t = useTheme();
  const { bal } = useBalances();
  const name = accountName(accounts, p.to) || "Pick a place";
  const now = p.to && !p.to.startsWith("new:") ? bal[p.to] || 0 : 0;
  const isNew = !!p.to?.startsWith("new:");
  const look = p.action === "balance"
    ? { icon: "bank" as const, tint: t.blue, title: `${name}${isNew ? " (new page)" : ""}`, sub: isNew ? "Starts with this balance" : `Now ₹${now.toLocaleString("en-IN")} · ${p.amount - now >= 0 ? "+" : "−"}₹${Math.abs(p.amount - now).toLocaleString("en-IN")}` }
    : p.action === "repeat"
      ? { icon: "sync" as const, tint: t.purple, title: p.note || `${accountName(accounts, p.from)} → ${accountName(accounts, p.to)}`, sub: `${p.every === "week" ? "Every week" : `Every month on the ${p.repeatDay}`} · from ${p.date.slice(8)}/${p.date.slice(5, 7)}` }
    : p.action === "fix"
      ? { icon: "edit" as const, tint: t.orange, title: p.note || "Entry", sub: `Was ₹${(p.was || 0).toLocaleString("en-IN")} · ${p.date.slice(8)}/${p.date.slice(5, 7)}` }
      : { icon: "trash" as const, tint: t.red, title: p.note || "Entry", sub: `Remove · ${p.date.slice(8)}/${p.date.slice(5, 7)}` };
  return (
    <Card pad={false} style={{ borderWidth: p.confidence === "low" ? 1.5 : 0, borderColor: t.orange }}>
      <Pressable testID={testID} onPress={() => { haptic.tap(); onToggle(); }} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}>
        <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: look.tint + "22", alignItems: "center", justifyContent: "center" }}>
          <Icon name={look.icon} size={20} color={look.tint} />
        </View>
        <View style={{ flex: 1 }}>
          <T v="callout" lines={1}>{look.title}</T>
          <T v="footnote" c="label2" lines={1}>{look.sub}</T>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <T v="caption" c="label2">{p.action === "balance" ? "Balance" : p.action === "fix" ? "Now" : p.action === "repeat" ? "Repeats" : ""}</T>
          <Amount value={p.amount} c={p.action === "delete" ? "label3" : "label"} style={{ fontFamily: font.semibold, textDecorationLine: p.action === "delete" ? "line-through" : "none" }} />
        </View>
        <Icon name={open ? "down" : "right"} size={16} color={t.label3} />
      </Pressable>
      {open ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
          {p.action !== "delete" ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <T v="title" c="label2">₹</T>
              <TextInput testID="amount" keyboardType="numbers-and-punctuation" defaultValue={String(p.amount)}
                onChangeText={(s) => { const neg = /^\s*-/.test(s); const v = parseAmount(s)?.value || 0; onChange({ amount: neg ? -v : v }); }}
                style={{ flex: 1, fontFamily: font.bold, fontSize: 32, color: t.label, padding: 0, fontVariant: ["tabular-nums"] }} />
            </View>
          ) : null}
          {p.action === "balance" ? <AccountPicker label="Place" value={p.to} accounts={accounts} onChange={(id) => onChange({ to: id, newKind: undefined })} /> : null}
          <Button title="Leave out" kind="danger" icon="close" small onPress={onRemove} style={{ alignSelf: "flex-start", marginTop: space.m }} />
        </View>
      ) : null}
    </Card>
  );
}

function ProposalCard(props: CardProps) {
  if (props.p.action) return <ActionCard {...props} />;
  return <MoveCard {...props} />;
}

function MoveCard({ p, accounts, open, onToggle, onChange, onRemove, testID }: CardProps) {
  const t = useTheme();
  const look = txnLook(p, accounts);
  const cats = p.kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const missing = p.kind === "income" ? !p.to : p.kind === "expense" ? !p.from : !p.from || !p.to;
  return (
    <Card pad={false} style={{ borderWidth: missing || p.confidence === "low" ? 1.5 : 0, borderColor: t.orange }}>
      <Pressable testID={testID} onPress={() => { haptic.tap(); onToggle(); }} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}>
        <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: look.tint + "22", alignItems: "center", justifyContent: "center" }}>
          <Icon name={look.icon as any} size={20} color={look.tint} />
        </View>
        <View style={{ flex: 1 }}>
          <T v="callout" lines={1}>{look.title}</T>
          <T v="footnote" c={missing ? "orange" : "label2"} lines={1}>{missing ? "Pick where it came from or went" : `${p.date !== today() ? `${Number(p.date.slice(8))}/${Number(p.date.slice(5, 7))} · ` : ""}${look.sub}`}</T>
        </View>
        <Amount value={p.kind === "expense" ? -p.amount : p.amount} sign={p.kind !== "transfer"} c={p.kind === "income" ? "green" : "label"} style={{ fontFamily: font.semibold }} />
        <Icon name={open ? "down" : "right"} size={16} color={t.label3} />
      </Pressable>
      {open ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
          <Segmented<TxnKind> value={p.kind} options={[["expense", "Spent"], ["income", "Got"], ["transfer", "Moved"]]} onChange={(k) => onChange({ kind: k, category: k === "transfer" ? undefined : (k === "income" ? "Other" : p.category || "Other") })} />
          <View style={{ flexDirection: "row", alignItems: "center", marginTop: 14, gap: 4 }}>
            <T v="title" c="label2">₹</T>
            <TextInput
              testID="amount"
              keyboardType="decimal-pad"
              defaultValue={p.amount ? String(p.amount) : ""}
              onChangeText={(s) => onChange({ amount: parseAmount(s)?.value || 0 })}
              placeholder="0"
              placeholderTextColor={t.label3}
              style={{ flex: 1, fontFamily: font.bold, fontSize: 32, color: t.label, padding: 0, fontVariant: ["tabular-nums"] }}
            />
          </View>
          {p.kind !== "income" ? <AccountPicker label={p.kind === "transfer" ? "From" : "Paid from"} value={p.from} accounts={accounts} onChange={(id) => onChange({ from: id })} /> : null}
          {p.kind !== "expense" ? <AccountPicker label={p.kind === "transfer" ? "To" : "Into"} value={p.to} accounts={accounts} onChange={(id) => onChange({ to: id })} /> : null}
          {p.kind !== "transfer" ? (
            <View style={{ marginTop: space.m }}>
              <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 2 }}>Category</T>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {cats.map(([name]) => <Chip key={name} label={name} icon={CATEGORY_ICON[name]} active={p.category === name} onPress={() => onChange({ category: name })} />)}
              </View>
            </View>
          ) : null}
          <TextInput
            defaultValue={p.note}
            onChangeText={(s) => onChange({ note: s })}
            placeholder="Note"
            placeholderTextColor={t.label3}
            style={{ marginTop: space.m, height: 46, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 14, color: t.label, fontFamily: font.regular, fontSize: 16 }}
          />
          <Button title="Remove" kind="danger" icon="trash" small onPress={onRemove} style={{ alignSelf: "flex-start", marginTop: space.m }} />
        </View>
      ) : null}
    </Card>
  );
}
