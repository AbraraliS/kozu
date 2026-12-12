// Import a bank statement (CSV): pick the account, pick the file, Kozu maps the columns, leaves out what is already
// in the book (e.g. from bank SMS), guesses categories and rules, then hands the rest to the review screen. Nothing
// is saved here. Pure parts in lib/actual.ts (tested).
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { duplicateLines, guessCsvMap, parseCsv, statementRows } from "../lib/actual";
import { useDraft } from "../lib/draft";
import { friendlyError } from "../lib/errors";
import { useAccounts, useSettings, useTxns } from "../lib/hooks";
import { isParty, type Account } from "../lib/money";
import { parseClause, type Proposal } from "../lib/parse";
import { applyRulesAll } from "../lib/rules";
import { away } from "../lib/vault";
import { Button, Card, Chip, IconButton, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

export default function ImportStatement() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const accounts = useAccounts() as Account[];
  const txns = useTxns();
  const settings = useSettings();
  const places = useMemo(() => accounts.filter((a) => !a.archived && !isParty(a) && (a.kind === "bank" || a.kind === "card" || a.kind === "wallet" || a.kind === "cash")), [accounts]);
  const [acct, setAcct] = useState<string | undefined>(places.find((a) => a.kind === "bank")?.id || places[0]?.id);
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    if (!acct || busy) return;
    const r = await away(() => DocumentPicker.getDocumentAsync({ type: ["text/csv", "text/comma-separated-values", "text/plain", "application/octet-stream"], copyToCacheDirectory: true }));
    if (r.canceled || !r.assets?.[0]) return;
    const file = new File(r.assets[0].uri);
    setBusy(true);
    try {
      const all = parseCsv(await file.text());
      // Bank exports often start with a few lines about the account: the header is the first row that maps.
      const at = all.findIndex((row, i) => i < 30 && guessCsvMap(row));
      const map = at >= 0 ? guessCsvMap(all[at], all.slice(at + 1, at + 20)) : null;
      if (!map) return toast("Could not find date and amount columns in that file.", { error: true });
      const { rows, skipped } = statementRows(all.slice(at + 1), map);
      if (!rows.length) return toast("No entries found in that file.", { error: true });
      const dup = duplicateLines(rows, txns as any, acct);
      const fresh = rows.filter((x) => !dup.has(x.line));
      if (!fresh.length) return toast(`All ${rows.length} entries are already in Kozu.`);
      const proposals: Proposal[] = fresh.map((x) => {
        const guess = parseClause(`${x.note} ${x.amount}`, accounts);
        return {
          kind: x.kind, amount: x.amount, date: x.date, note: x.note, text: x.note, confidence: "low",
          ...(x.kind === "expense" ? { from: acct } : { to: acct }),
          category: guess?.kind === x.kind ? guess.category : undefined,
        } as Proposal;
      });
      useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, refining: false, proposals: applyRulesAll(settings.rules, proposals, { accounts }), words: [], text: "", source: "import", photo: undefined, pendingIds: [] });
      haptic.success();
      toast(`${fresh.length} to check${dup.size ? `, ${dup.size} already in Kozu` : ""}${skipped ? `, ${skipped} lines skipped` : ""}`);
      router.replace("/review");
    } catch (e: any) {
      toast(friendlyError(e, "Could not read the file"), { error: true });
    } finally {
      setBusy(false);
      try { file.delete(); } catch {}
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>Import statement</T>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: space.l, gap: space.l, paddingBottom: insets.bottom + 40 }}>
        <Card style={{ gap: space.m }}>
          <T v="caption" c="label2">Statement of</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {places.map((a) => <Chip key={a.id} testID={`imp-acct-${a.name}`} label={a.name} active={acct === a.id} onPress={() => setAcct(a.id)} />)}
          </View>
          {!places.length ? <T v="footnote" c="label2">Add a bank page first.</T> : null}
          <Button testID="imp-pick" title={busy ? "Reading…" : "Choose CSV file"} icon="download" disabled={!acct || busy} onPress={pick} />
        </Card>
        <T v="footnote" c="label3" style={{ marginHorizontal: 4 }}>Entries already in Kozu are left out. You check everything before it is saved. Delete the CSV afterwards: it is not encrypted.</T>
      </ScrollView>
    </View>
  );
}
