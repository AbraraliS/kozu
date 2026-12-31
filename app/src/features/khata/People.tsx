// Khata › People: who owes whom, with what is due first, a search and a filter.
import { inIndia } from "../../lib/currency";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { dues, dueText } from "../../lib/khata";
import { isParty, kindOf, today, type Account } from "../../lib/money";
import { KIND_ICON } from "../../ui/Icon";
import { Avatar } from "../../ui/glassy";
import { Amount, Card, Chip, Empty, Field, Row, T, haptic } from "../../ui/kit";
import { SearchField } from "../../ui/SearchField";
import { font, space } from "../../ui/theme";

type Show = "all" | "in" | "out" | "due" | "done";
export function People({ accounts, bal }: { accounts: Account[]; bal: Record<string, number> }) {
  const [show, setShow] = useState<Show>("all");
  const [q, setQ] = useState("");
  const people = useMemo(() => accounts.filter((a) => isParty(a) && !a.archived).sort((a, b) => Math.abs(bal[b.id] || 0) - Math.abs(bal[a.id] || 0)), [accounts, bal]);
  const due = useMemo(() => new Map(dues(accounts, bal, today()).map((d) => [d.id, d])), [accounts, bal]);
  const list = useMemo(() => {
    const w = q.trim().toLowerCase();
    const l = people.filter((a) => { const v = bal[a.id] || 0; return (show === "all" || (show === "in" ? v > 0 : show === "out" ? v < 0 : show === "due" ? due.has(a.id) : !v)) && (!w || `${a.name} ${a.aliases || ""}`.toLowerCase().includes(w)); });
    // Late and soon-due people come first; the rest stay by amount.
    const rank = (a: Account) => { const d = due.get(a.id); return d && (show === "due" || d.days <= 3) ? d.days : 1e6; };
    return [...l].sort((a, b) => rank(a) - rank(b));
  }, [people, bal, due, show, q]);
  if (!people.length) return <Card style={{ marginTop: space.m }}><Empty icon="people" title="No people yet" sub={`Try: ${inIndia() ? "Rahul ko 500 diye" : "lent Sam 50"}`} /></Card>;
  const chips: [Show, string][] = [["all", "All"], ["in", "Owe me"], ["out", "I owe"], ...(due.size ? [["due", `Due ${due.size}`] as [Show, string]] : []), ["done", "Settled"]];
  return (
    <View style={{ marginTop: space.m }}>
      {people.length > 8 ? <SearchField testID="people-search" placeholder="Search people" value={q} onChange={setQ} /> : null}
      {people.length > 2 ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: space.m }}>{chips.map(([k, l]) => <Chip key={k} testID={`people-${k}`} label={l} active={show === k} onPress={() => { haptic.tap(); setShow(k); }} />)}</View> : null}
      {list.length ? (
        <Card pad={false}>
          {list.map((a, i) => {
            const v = bal[a.id] || 0, d = due.get(a.id);
            const sub = v > 0 ? "owes you" : v < 0 ? (a.kind === "business" ? "you hold" : "you owe") : "settled";
            return <Row key={a.id} testID={`person-${a.name}`} lead={<Avatar name={a.name} size={38} />} title={a.name} sub={d ? `${sub} · ${dueText(d.days).toLowerCase()}` : sub}
              right={<Amount currency={a.currency} value={Math.abs(v)} c={d && d.days < 0 ? "orange" : v > 0 ? "green" : v < 0 ? "red" : "label2"} style={{ fontFamily: font.semibold }} />} last={i === list.length - 1} chevron
              onPress={() => router.push({ pathname: "/page/[id]", params: { id: a.id } })} />;
          })}
        </Card>
      ) : <T v="sub" c="label2" center style={{ marginTop: space.l }}>Nobody here.</T>}
    </View>
  );
}
