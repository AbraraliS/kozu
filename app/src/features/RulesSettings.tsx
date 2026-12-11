// Rules (Settings › Money › Rules): "if the words contain X, set the category, page or note". Applied to every new
// entry (typed, spoken, Kozu AI, bank SMS) before review, and on demand to old entries with no category.
import { useState } from "react";
import { Switch, View } from "react-native";
import { newId } from "../lib/crypto";
import { saveSettings, useAccounts, useSettings, useTxns } from "../lib/hooks";
import { categoriseByRules, cleanRule, describeRule, type Rule, type RuleField } from "../lib/rules";
import { useVault } from "../lib/vault";
import { CategoryPicker } from "./CategoryPicker";
import { Button, Card, Chip, Field, Press, Row, Section, T, haptic } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

const FIELDS: [RuleField, string][] = [["any", "Anywhere"], ["note", "Note"], ["party", "Person or shop"], ["sender", "SMS sender"]];

export function RulesSettings() {
  const t = useTheme();
  const s = useSettings();
  const accounts = useAccounts();
  const txns = useTxns();
  const rules = s.rules || [];
  const [edit, setEdit] = useState<Partial<Rule> & { id: string } | null>(null);
  const save = async (list: Rule[]) => {
    try { await saveSettings({ rules: list }); } catch { toast("Could not save the rule. Try again.", { error: true }); }
  };
  const done = async () => {
    if (!edit) return;
    const r = cleanRule(edit);
    if (!r) return toast("Add the words to look for and what to set.", { error: true });
    const exists = rules.some((x) => x.id === r.id);
    await save(exists ? rules.map((x) => (x.id === r.id ? r : x)) : [...rules, r]);
    haptic.success();
    setEdit(null);
  };
  const sortOld = async () => {
    const fixes = categoriseByRules(rules, txns, accounts);
    if (!fixes.length) return toast("No old entries to sort.");
    const v = useVault.getState();
    const before = fixes.map((f) => v.data.txn[f.id]).filter(Boolean);
    await v.putMany("txn", fixes.map((f) => ({ ...v.data.txn[f.id], category: f.category })));
    toast(`${fixes.length} entries sorted`, { action: { label: "Undo", run: () => { void useVault.getState().putMany("txn", before); } } });
  };
  return (
    <>
      <Section title="">
        <T v="footnote" c="label2" style={{ marginHorizontal: 4, marginBottom: space.s }}>Kozu checks every new entry against these, top first, before you review it.</T>
        <Card pad={false}>
          {rules.map((r, i) => (
            <Row key={r.id} testID={`rule-${i}`} icon="filter" tint={r.off ? t.label3 : t.accent} title={describeRule(r, accounts)} last={i === rules.length - 1}
              right={<Switch value={!r.off} onValueChange={(on) => save(rules.map((x) => (x.id === r.id ? { ...x, off: !on || undefined } : x)))} />}
              onPress={() => openMenu({ title: describeRule(r, accounts), items: [
                { label: "Edit", icon: "edit", onPress: () => setEdit({ ...r }) },
                ...(i > 0 ? [{ label: "Move up", icon: "upload" as const, onPress: () => { const l = [...rules]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; void save(l); } }] : []),
                { label: "Delete", icon: "trash", danger: true, onPress: () => save(rules.filter((x) => x.id !== r.id)) },
              ] })} />
          ))}
          {!rules.length ? <T v="footnote" c="label3" style={{ padding: 16 }}>No rules yet. Example: Swiggy, Zomato → Food.</T> : null}
        </Card>
        <View style={{ flexDirection: "row", gap: 8, marginTop: space.m }}>
          <Button testID="rule-new" title="New rule" icon="add" small onPress={() => setEdit({ id: newId(), field: "any", contains: "" })} />
          {rules.length ? <Button title="Sort old entries" icon="bolt" kind="secondary" small onPress={sortOld} /> : null}
        </View>
      </Section>
      {edit ? (
        <Section title={rules.some((x) => x.id === edit.id) ? "Edit rule" : "New rule"}>
          <Card>
            <Field testID="rule-contains" label="When the words contain (comma for several)" placeholder="swiggy, zomato" autoCapitalize="none" value={edit.contains || ""} onChangeText={(v) => setEdit({ ...edit, contains: v })} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: space.m }}>
              {FIELDS.map(([k, l]) => <Chip key={k} label={l} active={(edit.field || "any") === k} onPress={() => setEdit({ ...edit, field: k })} />)}
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Field label="Amount from" keyboardType="decimal-pad" value={edit.min == null ? "" : String(edit.min)} onChangeText={(v) => setEdit({ ...edit, min: v === "" ? undefined : (v as any) })} style={{ flex: 1 }} />
              <Field label="to" keyboardType="decimal-pad" value={edit.max == null ? "" : String(edit.max)} onChangeText={(v) => setEdit({ ...edit, max: v === "" ? undefined : (v as any) })} style={{ flex: 1 }} />
            </View>
            <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 2 }}>Then set the category</T>
            <CategoryPicker kind={edit.kind || "expense"} value={edit.category} onChange={(c) => setEdit({ ...edit, category: edit.category === c ? undefined : c })} />
            <T v="caption" c="label2" style={{ marginTop: space.m, marginBottom: 6, marginLeft: 2 }}>and the page (optional)</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {accounts.filter((a) => !a.archived).slice(0, 24).map((a) => <Chip key={a.id} label={a.name} active={edit.page === a.id} onPress={() => setEdit({ ...edit, page: edit.page === a.id ? undefined : a.id })} />)}
            </View>
            <Field label="and the note (optional)" value={edit.note || ""} onChangeText={(v) => setEdit({ ...edit, note: v })} style={{ marginTop: space.m }} />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button testID="rule-save" title="Save rule" small onPress={done} />
              <Press onPress={() => setEdit(null)} style={{ justifyContent: "center", paddingHorizontal: 12 }}><T v="label" c="label2">Cancel</T></Press>
            </View>
          </Card>
        </Section>
      ) : null}
    </>
  );
}
