// Split a payment with people: pick who shared it, then equal shares or your own amounts. Each person's share
// goes on their page as money they owe you; only your share counts as your spending (lib/postings).
import { useMemo } from "react";
import { TextInput, View } from "react-native";
import { isParty, type Account } from "../lib/money";
import type { Split } from "../lib/postings";
import { Chip, T, haptic, rupees } from "../ui/kit";
import { font, radius, space, useTheme } from "../ui/theme";

export type SplitState = { people: string[]; equal: boolean; includeMe: boolean; custom: Record<string, number> };
export const emptySplit: SplitState = { people: [], equal: true, includeMe: true, custom: {} };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The splits to save for this state (empty when no one is picked). The rest stays my share. */
export function splitsFor(s: SplitState, amount: number): Split[] {
  if (!s.people.length || amount <= 0) return [];
  if (!s.equal) return s.people.map((acct) => ({ acct, amount: r2(s.custom[acct] || 0) })).filter((x) => x.amount > 0);
  const n = s.people.length + (s.includeMe ? 1 : 0);
  const share = Math.floor((amount / n) * 100) / 100;
  const out = s.people.map((acct) => ({ acct, amount: share }));
  // Without me, the paise left over go to the last person so the shares add up exactly.
  if (!s.includeMe) out[out.length - 1].amount = r2(amount - share * (out.length - 1));
  return out;
}
/** Back from saved splits to the editor state (custom amounts, so nothing shifts). */
export const splitStateOf = (splits?: Split[]): SplitState =>
  splits?.length ? { people: splits.filter((x) => x.acct).map((x) => x.acct!), equal: false, includeMe: true, custom: Object.fromEntries(splits.filter((x) => x.acct).map((x) => [x.acct!, x.amount])) } : emptySplit;

export function SplitBox({ value, onChange, accounts, amount }: { value: SplitState; onChange: (s: SplitState) => void; accounts: Account[]; amount: number }) {
  const t = useTheme();
  const people = useMemo(() => accounts.filter((a) => isParty(a) && !a.archived), [accounts]);
  const parts = splitsFor(value, amount);
  const others = r2(parts.reduce((s, p) => s + p.amount, 0));
  const mine = r2(amount - others);
  const over = mine < -0.001;
  const toggle = (id: string) => {
    const on = value.people.includes(id);
    onChange({ ...value, people: on ? value.people.filter((x) => x !== id) : [...value.people, id] });
  };
  if (!people.length) return <T v="footnote" c="label3" style={{ marginTop: 8 }}>Add people in Khata to split with them.</T>;
  return (
    <View testID="split-box" style={{ marginTop: 10, padding: space.m, borderRadius: radius.l, backgroundColor: t.surface, gap: 10 }}>
      <T v="caption" c="label2">Shared with</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {people.map((p) => <Chip key={p.id} testID={`split-${p.name}`} label={p.name} icon="person" active={value.people.includes(p.id)} onPress={() => toggle(p.id)} />)}
      </View>
      {value.people.length ? (
        <>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Chip testID="split-equal" label="Equal" active={value.equal} onPress={() => onChange({ ...value, equal: true })} />
            <Chip testID="split-custom" label="Amounts" active={!value.equal} onPress={() => onChange({ ...value, equal: false, custom: Object.fromEntries(parts.map((x) => [x.acct!, x.amount])) })} />
            {value.equal ? <Chip testID="split-me" label={value.includeMe ? "Me too" : "Not me"} icon="person" active={value.includeMe} onPress={() => onChange({ ...value, includeMe: !value.includeMe })} /> : null}
          </View>
          {value.people.map((id) => {
            const p = people.find((x) => x.id === id);
            const share = parts.find((x) => x.acct === id)?.amount || 0;
            return (
              <View key={id} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
                <T v="callout" style={{ flex: 1 }} lines={1}>{p?.name || "?"} owes you</T>
                {value.equal ? <T v="headline">{rupees(share)}</T> : (
                  <TextInput testID={`split-amt-${p?.name}`} keyboardType="decimal-pad" defaultValue={share ? String(share) : ""} placeholder="0" placeholderTextColor={t.label3}
                    onChangeText={(s) => onChange({ ...value, custom: { ...value.custom, [id]: Number(s.replace(/[^\d.]/g, "")) || 0 } })}
                    style={{ width: 110, height: 44, textAlign: "right", borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 12, color: t.label, fontFamily: font.semibold, fontSize: 17 }} />
                )}
              </View>
            );
          })}
          <View style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 0.5, borderColor: t.sep, paddingTop: 10 }}>
            <T v="callout" c={over ? "red" : "label2"}>{over ? "Shares are more than the total" : "Your share (spending)"}</T>
            <T v="headline" c={over ? "red" : "label"}>{rupees(Math.max(0, mine))}</T>
          </View>
        </>
      ) : null}
    </View>
  );
}

/** A small toggle that opens the split box. */
export function SplitToggle({ on, onPress }: { on: boolean; onPress: () => void }) {
  return <Chip testID="entry-split" label={on ? "Split" : "Split with people"} icon="people" active={on} onPress={() => { haptic.tap(); onPress(); }} />;
}
