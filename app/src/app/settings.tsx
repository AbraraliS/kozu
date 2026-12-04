// Settings: security, AI server, auto-fill, sync, backup.
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import { router } from "expo-router";
import * as Sharing from "expo-sharing";
import { useEffect, useState } from "react";
import { ScrollView, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DEFAULT_MODEL, testAi } from "../lib/ai";
import { notifyAllowed } from "../lib/notify";
import { biometricAvailable, biometricEnabled, disableBiometric, enableBiometric } from "../lib/biometric";
import { checkSms, smsPermission } from "../lib/capture";
import { saveSettings, useAccounts, useSettings, useTxns } from "../lib/hooks";
import { DEFAULT_SERVER, disableSync, enableSync, linkCode, syncConfig, syncNow, SyncCfg } from "../lib/sync";
import { getStore, integrity, keyInfo, useVault } from "../lib/vault";
import { toCsv } from "../lib/money";
import { Button, Card, Chip, Field, IconButton, Row, Section, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

export default function Settings() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const s = useSettings();
  const accounts = useAccounts();
  const txns = useTxns();
  const [bio, setBio] = useState<{ can: boolean; on: boolean }>({ can: false, on: false });
  const [sync, setSync] = useState<SyncCfg | null>(null);
  const [ai, setAi] = useState({ url: s.aiUrl || "", token: s.aiToken || "", model: s.aiModel || DEFAULT_MODEL });
  const [aiState, setAiState] = useState<string>("");
  const [pw, setPw] = useState<{ open: boolean; old: string; new: string; busy: boolean }>({ open: false, old: "", new: "", busy: false });
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [invite, setInvite] = useState("");

  const refresh = async () => {
    setBio({ can: await biometricAvailable(), on: await biometricEnabled() });
    setSync((await syncConfig()) || null);
  };
  useEffect(() => { refresh(); }, []);

  const lockMins: [number, string][] = [[0, "At once"], [1, "1 min"], [5, "5 min"], [15, "15 min"]];

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 60 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <IconButton icon="back" label="Back" onPress={() => router.back()} />
          <T v="title" style={{ flex: 1 }}>Settings</T>
        </View>

        <Section title="Security">
          <Card pad={false}>
            {bio.can ? (
              <Row icon="fingerprint" tint={t.accent} title="Unlock with fingerprint" right={
                <Switch testID="bio-switch" value={bio.on} onValueChange={async (v) => {
                  try { v ? await enableBiometric() : await disableBiometric(); haptic.light(); } catch (e: any) { toast(e.message, { error: true }); }
                  refresh();
                }} />} />
            ) : null}
            <Row icon="lock" tint={t.blue} title="Lock after" right={
              <View style={{ flexDirection: "row", gap: 4 }}>
                {lockMins.map(([m, l]) => <Chip key={m} label={l} active={(s.autoLockMin ?? 1) === m} onPress={() => saveSettings({ autoLockMin: m })} />)}
              </View>} />
            <Row icon="lock" tint={t.label2} title="Lock now" chevron onPress={() => useVault.getState().lock()} />
            <Row icon="edit" tint={t.label2} title="Change password" chevron onPress={() => setPw((p) => ({ ...p, open: !p.open }))} />
            {pw.open ? (
              <View style={{ padding: space.l, paddingTop: 0 }}>
                <Field label="Current password" secureTextEntry value={pw.old} onChangeText={(v) => setPw((p) => ({ ...p, old: v }))} />
                <Field label="New password" secureTextEntry value={pw.new} onChangeText={(v) => setPw((p) => ({ ...p, new: v }))} />
                <Button title="Change password" small loading={pw.busy} disabled={pw.new.length < 8} onPress={async () => {
                  setPw((p) => ({ ...p, busy: true }));
                  try {
                    await useVault.getState().changePassword(pw.old, pw.new);
                    toast("Password changed");
                    setPw({ open: false, old: "", new: "", busy: false });
                  } catch { toast("Current password is wrong", { error: true }); setPw((p) => ({ ...p, busy: false })); }
                }} />
              </View>
            ) : null}
            <Row icon="shield" tint={t.green} title="New recovery code" sub="The old code stops working" chevron last onPress={() => setPw((p) => ({ ...p, open: true }))} />
          </Card>
          <T v="footnote" c="label3" style={{ marginTop: 8, marginHorizontal: 4 }}>A new recovery code needs your password: open "Change password", type it, then use the button below.</T>
          {pw.open && pw.old ? (
            <Button title="Make a new recovery code" kind="secondary" small style={{ alignSelf: "flex-start", marginTop: 8 }} onPress={async () => {
              try { await useVault.getState().newRecoveryKey(pw.old); setPw({ open: false, old: "", new: "", busy: false }); }
              catch { toast("Password is wrong", { error: true }); }
            }} />
          ) : null}
        </Section>

        <Section title="Your AI">
          <Card>
            <T v="sub" c="label2">Kosh reads most things on the phone. For messy text, photos and questions it uses your own AI server. Nothing goes to a paid service.</T>
            <Field label="Server address" placeholder="https://ai.example.com" autoCapitalize="none" keyboardType="url" value={ai.url} onChangeText={(v) => setAi((a) => ({ ...a, url: v.trim() }))} />
            <Field label="Token" secureTextEntry autoCapitalize="none" value={ai.token} onChangeText={(v) => setAi((a) => ({ ...a, token: v.trim() }))} />
            <Field label="Model" autoCapitalize="none" value={ai.model} onChangeText={(v) => setAi((a) => ({ ...a, model: v.trim() }))} />
            <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
              <Button testID="ai-save" title="Save and test" small onPress={async () => {
                saveSettings({ aiUrl: ai.url, aiToken: ai.token, aiModel: ai.model });
                if (!ai.url) return setAiState("Off");
                setAiState("Testing…");
                try { await testAi(ai); setAiState("Connected"); haptic.success(); } catch (e: any) { setAiState(e.message); }
              }} />
              <T v="footnote" c={aiState === "Connected" ? "green" : "label2"} style={{ flex: 1 }} lines={2}>{aiState}</T>
            </View>
          </Card>
        </Section>

        <Section title="Auto-fill">
          <Card pad={false}>
            <Row icon="sms" tint={t.green} title="Read bank and UPI messages" sub="On the phone only. OTPs are ignored." right={
              <Switch testID="sms-switch" value={!!s.smsOn} onValueChange={async (v) => {
                if (v && !(await smsPermission())) return toast("SMS permission is off for Kosh.", { error: true });
                saveSettings({ smsOn: v, smsSince: s.smsSince || Date.now() - 3 * 86400_000 });
                if (v) setTimeout(() => checkSms({ ...s, smsOn: true }, accounts, txns).then((n) => n && toast(`${n} found in messages`)), 100);
              }} />} />
            <Row icon="mic" tint={t.purple} title="Voice language" last right={
              <View style={{ flexDirection: "row", gap: 4 }}>
                {([["en-IN", "EN"], ["hi-IN", "हि"], ["gu-IN", "ગુ"]] as const).map(([c, l]) => <Chip key={c} label={l} active={(s.voiceLang || "en-IN") === c} onPress={() => saveSettings({ voiceLang: c })} />)}
              </View>} />
          </Card>
        </Section>

        <Section title="Reminders">
          <Card pad={false}>
            <Row icon="bell" tint={t.orange} title="Close the book each night" right={
              <Switch testID="close-switch" value={s.remindClose !== false} onValueChange={async (v) => {
                if (v && !(await notifyAllowed(true))) return toast("Notifications are off for Kosh.", { error: true });
                saveSettings({ remindClose: v });
              }} />} />
            {s.remindClose !== false ? (
              <Row icon="clock" tint={t.label2} title="At" right={
                <View style={{ flexDirection: "row", gap: 4 }}>
                  {["20:00", "21:00", "22:00", "23:00"].map((h) => <Chip key={h} label={String(Number(h.slice(0, 2)) - 12) + " pm"} active={(s.closeAt || "21:00") === h} onPress={() => saveSettings({ closeAt: h })} />)}
                </View>} />
            ) : null}
            <Row icon="calendar" tint={t.red} title="Cards and IDs about to expire" sub="30 and 7 days before" last right={
              <Switch value={s.remindExpiry !== false} onValueChange={async (v) => {
                if (v && !(await notifyAllowed(true))) return toast("Notifications are off for Kosh.", { error: true });
                saveSettings({ remindExpiry: v });
              }} />} />
          </Card>
          <Field label="Your name (signs reminders you send)" value={s.name || ""} onChangeText={(v) => saveSettings({ name: v })} style={{ marginTop: space.m }} />
        </Section>

        <Section title="Sync between phones">
          <Card>
            {sync?.enabled ? (
              <>
                <T v="sub">On · {sync.url.replace(/^https?:\/\//, "")}</T>
                <T v="footnote" c={sync.error ? "red" : "label2"} style={{ marginTop: 4 }}>{sync.error ? sync.error : sync.lastSync ? `Last synced ${new Date(sync.lastSync).toLocaleString("en-IN")}` : "Not synced yet"}</T>
                <View style={{ flexDirection: "row", gap: 8, marginTop: space.m, flexWrap: "wrap" }}>
                  <Button title="Sync now" icon="sync" small onPress={async () => { try { await syncNow(); toast("Synced"); } catch (e: any) { toast(e.message, { error: true }); } refresh(); }} />
                  <Button title="Copy link code" icon="copy" kind="secondary" small onPress={async () => { const c = await linkCode(); if (c) { await Clipboard.setStringAsync(c); toast("Link code copied. Paste it on the other phone."); } }} />
                  <Button title="Turn off" kind="secondary" small onPress={async () => { await disableSync(); refresh(); }} />
                </View>
              </>
            ) : (
              <>
                <T v="sub" c="label2">Only locked (encrypted) data goes to the server. It can't read anything.</T>
                <Field label="Server" autoCapitalize="none" value={server} onChangeText={setServer} />
                <Field label="Invite code (if the server asks)" autoCapitalize="none" value={invite} onChangeText={setInvite} />
                <Button testID="sync-on" title="Turn on sync" icon="cloud" small style={{ alignSelf: "flex-start" }} onPress={async () => {
                  try { await enableSync(server.trim(), invite.trim()); toast("Sync is on"); } catch (e: any) { toast(e.message, { error: true }); }
                  refresh();
                }} />
              </>
            )}
          </Card>
        </Section>

        <Section title="Your data">
          <Card pad={false}>
            <Row icon="download" tint={t.blue} title="Encrypted backup" sub="Needs your password to open" chevron onPress={async () => {
              const rows = await getStore().all();
              const f = new File(Paths.cache, `kosh-backup-${new Date().toISOString().slice(0, 10)}.kosh`);
              f.write(JSON.stringify({ format: "kosh-backup-1", keyinfo: await keyInfo(), rows }));
              await Sharing.shareAsync(f.uri, { mimeType: "application/json", dialogTitle: "Save backup" });
            }} />
            <Row icon="share" tint={t.orange} title="Export entries (CSV)" sub="Readable by anyone who gets the file" chevron onPress={async () => {
              const f = new File(Paths.cache, `kosh-entries.csv`);
              f.write(toCsv(accounts, txns));
              await Sharing.shareAsync(f.uri, { mimeType: "text/csv" });
            }} />
            <Row icon="checkCircle" tint={t.green} title="Check data" chevron last onPress={async () => {
              const r = await integrity();
              toast(r.bad ? `${r.bad} of ${r.total} records can't be opened` : `All ${r.total} records are fine`, { error: !!r.bad });
            }} />
          </Card>
        </Section>

        <T v="footnote" c="label3" center style={{ marginTop: space.xxl }}>Kosh · your money, cards and notes, locked on your phone</T>
      </ScrollView>
    </View>
  );
}
