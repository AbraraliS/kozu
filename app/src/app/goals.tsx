// Savings goals: a target, by a day if you like, filled from a page's balance or by what you put aside.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { friendlyError } from "../lib/errors";
import { checkGoal, goalState, type Goal } from "../lib/goals";
import { saveSettings, useBalances, useSettings } from "../lib/hooks";
import { dayText } from "../lib/khata";
import { isParty, today } from "../lib/money";
import { newRecId } from "../lib/vault";
import { useFill } from "../lib/fillai";
import { FillBox } from "../features/FillBox";
import { DateField } from "../ui/DateField";
import { KIND_ICON } from "../ui/Icon";
import { Progress } from "../ui/glassy";
import { Button, Card, Chip, Empty, Field, IconButton, T, haptic, rupees, usePrivacy } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { Page } from "../ui/Page";
import { space, useTheme } from "../ui/theme";
import { toast } from "../ui/toast";

const num = (s: string) => Math.round(Number(s.replace(/[^\d.]/g, "")) * 100) / 100;

export default function Goals() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { accounts, bal } = useBalances();
  const goals = useSettings().goals || [];
  const hide = usePrivacy((s) => s.hide);
  const m = (n: number) => (hide ? "••••" : rupees(n));
  const [edit, setEdit] = useState<(Partial<Goal> & { text: string }) | null>(null);
  const [put, setPut] = useState<{ id: string; text: string } | null>(null);
  // Goals count home money, so only pages kept in the home currency can fill one.
  const places = accounts.filter((a) => !a.archived && !isParty(a) && !a.currency && a.kind !== "card" && a.kind !== "loan");
  const store = (next: Goal[]) => saveSettings({ goals: next }).catch((e) => toast(friendlyError(e, "Could not save the goal."), { error: true }));
  const save = async () => {
    if (!edit) return;
    const g = { ...edit, target: num(edit.text) };
    const bad = checkGoal(g);
    if (bad) return toast(bad, { error: true });
    const { text: _, ...rest } = g;
    const next: Goal = { ...rest, name: g.name!.trim(), id: g.id || newRecId(), at: g.at || Date.now() } as Goal;
    await store(goals.some((x) => x.id === next.id) ? goals.map((x) => (x.id === next.id ? next : x)) : [...goals, next]);
    haptic.success();
    setEdit(null);
  };
  const fill = (f: any) => setEdit((x) => ({ ...(x || { text: "" }), name: f.name || x?.name || "", text: f.target ? String(f.target) : x?.text || "", by: f.by || x?.by }));
  // Words from Today or the chat open the form here already filled.
  useEffect(() => { if (useFill.getState().form?.kind === "goal") setEdit({ name: "", text: "" }); }, []);
  const add = async (g: Goal, sign: 1 | -1) => {
    const n = num(put?.text || "");
    if (!(n > 0)) return toast("Enter an amount.", { error: true });
    const saved = Math.max(0, Math.round(((g.saved || 0) + sign * n) * 100) / 100);
    await store(goals.map((x) => (x.id === g.id ? { ...x, saved } : x)));
    setPut(null);
    haptic.success();
    if (saved >= g.target && (g.saved || 0) < g.target) toast(`${g.name} is reached`);
  };
  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" size={44} onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>Goals</T>
        <IconButton testID="goal-add" icon="add" label="New goal" size={44} onPress={() => setEdit({ name: "", text: "" })} />
      </View>
      <ScrollView testID="goals" keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, gap: space.m, paddingBottom: insets.bottom + 40 }}>
        {edit ? (
          <Card testID="goal-form">
            {!edit.id ? <FillBox kind="goal" placeholder="50,000 for a trip by June" onFill={fill} /> : null}
            <Field testID="goal-name" label="What for" placeholder="Emergency fund" value={edit.name} onChangeText={(name) => setEdit({ ...edit, name })} maxLength={60} />
            <Field testID="goal-target" label="Amount to reach" keyboardType="decimal-pad" value={edit.text} onChangeText={(text) => setEdit({ ...edit, text })} />
            <DateField label="By (optional)" value={edit.by} onChange={(by) => setEdit({ ...edit, by: by || undefined })} />
            <T v="caption" c="label2" style={{ marginBottom: 6 }}>Kept in</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: space.l }}>
              <Chip label="I add it myself" active={!edit.page} onPress={() => setEdit({ ...edit, page: undefined })} />
              {places.map((a) => <Chip key={a.id} icon={KIND_ICON[a.kind]} label={a.name} active={edit.page === a.id} onPress={() => setEdit({ ...edit, page: a.id })} />)}
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={() => setEdit(null)} />
              <Button testID="goal-save" title="Save" style={{ flex: 1 }} onPress={save} />
            </View>
          </Card>
        ) : null}
        {goals.map((g) => {
          const s = goalState(g, bal, today());
          const full = s.left === 0;
          return (
            <Card key={g.id} testID={`goal-${g.name}`} style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <T v="headline" lines={1}>{g.name}</T>
                  <T v="footnote" c={s.late ? "orange" : "label2"} lines={2}>{full ? "Reached" : [s.late ? "The day has passed" : g.by ? `By ${dayText(g.by)}` : "", s.perMonth ? `${m(s.perMonth)} a month` : "", g.page ? `in ${accounts.find((a) => a.id === g.page)?.name || "a removed page"}` : ""].filter(Boolean).join(" · ")}</T>
                </View>
                <T v="title" num c={full ? "green" : "label"}>{Math.floor(s.share * 100)}%</T>
                <IconButton icon="more" label={`${g.name} options`} size={44} bg="transparent" onPress={() => openMenu({ title: g.name, items: [
                  { label: "Edit", icon: "edit", onPress: () => setEdit({ ...g, text: String(g.target) }) },
                  { label: "Delete", icon: "trash", danger: true, onPress: () => { void store(goals.filter((x) => x.id !== g.id)); toast("Goal deleted", { action: { label: "Undo", run: () => void store(goals) } }); } },
                ] })} />
              </View>
              <Progress value={s.share} color={full ? t.green : t.gold} label={g.name} />
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <T v="footnote" c="label2" num style={{ flex: 1 }}>{m(s.saved)} of {m(g.target)}</T>
                {!g.page ? <Button small kind="plain" testID={`goal-put-${g.name}`} title="Add money" onPress={() => setPut({ id: g.id, text: "" })} /> : null}
              </View>
              {put?.id === g.id ? (
                <View>
                  <Field testID="goal-amount" autoFocus label="Amount" keyboardType="decimal-pad" value={put.text} onChangeText={(text) => setPut({ id: g.id, text })} />
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <Button small title="Take out" kind="secondary" style={{ flex: 1 }} onPress={() => void add(g, -1)} />
                    <Button small testID="goal-put" title="Put in" style={{ flex: 1 }} onPress={() => void add(g, 1)} />
                  </View>
                </View>
              ) : null}
            </Card>
          );
        })}
        {!goals.length && !edit ? <Empty icon="medal" title="No goals yet" sub="See what to save each month." action="New goal" onAction={() => setEdit({ name: "", text: "" })} /> : null}
      </ScrollView>
    </Page>
  );
}
