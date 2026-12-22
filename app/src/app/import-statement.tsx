// Match a bank statement (a CSV file, or photos of the pages): pick the account, pick the file, Kozu maps the columns, leaves out what is already
// in the book (e.g. from bank SMS), shows what only one side has and whether the balances agree, guesses categories and rules, then hands the rest to the review screen. Nothing
// is saved here. Pure parts in lib/actual.ts (tested).
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chat, extractJson } from "../lib/ai";
import { reconcile, guessCsvMap, parseCsv, statementRows, type StatementRow } from "../lib/actual";
import { pickImages, readLines, scanDocuments } from "../lib/capture";
import { STATEMENT_SYSTEM, aiRows, readStatement, statementText } from "../lib/statement";
import { useDraft } from "../lib/draft";
import { friendlyError } from "../lib/errors";
import { aiConfig, useAccounts, useSettings, useTxns } from "../lib/hooks";
import { isParty, type Account } from "../lib/money";
import { parseClause, type Proposal } from "../lib/parse";
import { applyRulesAll } from "../lib/rules";
import { away } from "../lib/vault";
import { formatMoney } from "../lib/currency";
import { dayText } from "../lib/khata";
import { Button, Card, Chip, IconButton, Press, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { Page } from "../ui/Page";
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
  const [res, setRes] = useState<(ReturnType<typeof reconcile> & { total: number; skipped: number }) | null>(null);

  const ai = aiConfig(settings);
  const [lines, setLines] = useState<string[] | null>(null); // the last photographed pages, while some rows are unread

  const page = accounts.find((a) => a.id === acct);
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
      setRes({ ...reconcile(rows, txns as any, acct, Number(page?.opening) || 0), total: rows.length, skipped });
      haptic.success();
    } catch (e: any) {
      toast(friendlyError(e, "Could not read the file"), { error: true });
    } finally {
      setBusy(false);
      try { file.delete(); } catch {}
    }
  };

  const show = (rows: StatementRow[], skipped: number) => setRes({ ...reconcile(rows, txns as any, acct!, Number(page?.opening) || 0), total: rows.length, skipped });
  /** Paper pages or pictures of them, read on the phone. */
  const photos = async (camera: boolean) => {
    if (!acct || busy) return;
    const uris = await (camera ? scanDocuments(10) : pickImages(10)).catch(() => [] as string[]);
    if (!uris.length) return;
    setBusy(true);
    setRes(null);
    setLines(null);
    try {
      const all = (await Promise.all(uris.map(readLines))).flat();
      const { rows, dated, unsure } = readStatement(all);
      if (!dated) return toast("No statement lines found. Try a sharper photo.", { error: true });
      if (unsure) setLines(all);
      if (rows.length) show(rows, unsure);
      haptic.success();
    } catch (e: any) {
      toast(friendlyError(e, "Could not read the pages"), { error: true });
    } finally { setBusy(false); }
  };
  const askAi = async () => {
    if (!ai || !lines || busy) return;
    setBusy(true);
    try {
      const rows = aiRows(extractJson(await chat(ai, [{ role: "system", content: STATEMENT_SYSTEM }, { role: "user", content: statementText(lines) }], { json: true, maxTokens: 8000 })), lines);
      if (!rows.length) return toast("The AI could not read it either.", { error: true });
      show(rows, 0);
      setLines(null);
      haptic.success();
    } catch (e: any) {
      toast(friendlyError(e, "AI did not answer"), { error: true });
    } finally { setBusy(false); }
  };

  const review = () => {
    if (!res || !acct) return;
    const proposals: Proposal[] = res.missing.map((x) => {
      const guess = parseClause(`${x.note} ${x.amount}`, accounts);
      return {
        kind: x.kind, amount: x.amount, date: x.date, note: x.note, text: x.note, confidence: "low",
        ...(x.kind === "expense" ? { from: acct } : { to: acct }),
        category: guess?.kind === x.kind ? guess.category : undefined,
      } as Proposal;
    });
    useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, refining: false, proposals: applyRulesAll(settings.rules, proposals, { accounts }), words: [], text: "", source: "import", photo: undefined, pendingIds: [] });
    router.replace("/review");
  };
  const m = (n: number) => formatMoney(n, page?.currency);

  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>Match a statement</T>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: space.l, gap: space.l, paddingBottom: insets.bottom + 40 }}>
        <Card style={{ gap: space.m }}>
          <T v="caption" c="label2">Statement of</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {places.map((a) => <Chip key={a.id} testID={`imp-acct-${a.name}`} label={a.name} active={acct === a.id} onPress={() => { setAcct(a.id); setRes(null); setLines(null); }} />)}
          </View>
          {!places.length ? <T v="footnote" c="label2">Add a bank page first.</T> : null}
          <Button testID="imp-pick" title={busy ? "Reading…" : "Choose CSV file"} icon="download" disabled={!acct || busy} onPress={pick} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button testID="imp-scan" kind="secondary" small style={{ flex: 1 }} title="Scan pages" icon="scan" disabled={!acct || busy} onPress={() => photos(true)} />
            <Button testID="imp-photos" kind="secondary" small style={{ flex: 1 }} title="Photos" icon="photo" disabled={!acct || busy} onPress={() => photos(false)} />
          </View>
          {lines && ai ? (
            <View style={{ gap: 6 }}>
              <Button testID="imp-ai" kind="secondary" small title="Read it with Kozu AI" disabled={busy} onPress={askAi} />
              <T v="caption" c="label2">Sends the lines as text, with account and phone numbers masked. The photo stays here.</T>
            </View>
          ) : null}
        </Card>
        {res ? (
          <Card testID="reconcile" style={{ gap: space.m }}>
            <View style={{ flexDirection: "row" }}>
              {([["Match", res.matched, "green"], ["Only in bank", res.missing.length, "label"], ["Only in Kozu", res.extra.length, "label"]] as const).map(([l, n, c]) => (
                <View key={l} style={{ flex: 1 }}><T v="caption" c="label2">{l}</T><T v="title" num c={c}>{n}</T></View>
              ))}
            </View>
            {res.diff != null ? <T testID="reconcile-diff" v="callout" c={res.diff ? "orange" : "green"}>{res.diff ? `The bank says ${m(res.bank!)}, Kozu ${m(res.mine)}: ${m(Math.abs(res.diff))} apart on ${dayText(res.to)}.` : `Balances agree on ${dayText(res.to)}.`}</T> : null}
            {res.skipped ? <T v="footnote" c="label2">{res.skipped} lines were not clear and were left out.</T> : null}
            {res.missing.length ? <Button testID="reconcile-add" title={`Check ${res.missing.length} from the bank`} icon="add" onPress={review} /> : null}
            {res.extra.length ? (
              <View>
                <T v="caption" c="label2">Only in Kozu</T>
                {res.extra.slice(0, 30).map((x) => (
                  <Press key={x.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/entry", params: { id: x.id } })} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, borderBottomWidth: 0.5, borderColor: t.sep }}>
                    <View style={{ flex: 1 }}><T v="callout" lines={1}>{x.note || x.category || "Entry"}</T><T v="caption" c="label2">{dayText(x.date)}</T></View>
                    <T v="callout" num>{m(x.amount)}</T>
                  </Press>
                ))}
              </View>
            ) : null}
          </Card>
        ) : null}
        <T v="footnote" c="label3" style={{ marginHorizontal: 4 }}>Entries already in Kozu are left out. You check everything before it is saved. Delete the CSV afterwards: it is not encrypted.</T>
      </ScrollView>
    </Page>
  );
}
