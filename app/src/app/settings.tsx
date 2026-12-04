// Settings in two layers: the first page holds what is used often (fingerprint, lock, support);
// each group opens its own page (/settings?section=...). Security, AI, auto-fill, sync, data.
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { away } from "../lib/vault";
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import { router, useLocalSearchParams } from "expo-router";
import * as Sharing from "expo-sharing";
import { useEffect, useState } from "react";
import { Linking, ScrollView, Switch, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DEFAULT_MODEL, testAi } from "../lib/ai";
import { notifyAllowed } from "../lib/notify";
import { biometricAvailable, biometricEnabled, disableBiometric, enableBiometric } from "../lib/biometric";
import { checkSms, smsPermission } from "../lib/capture";
import { aiConfig, saveSettings, useAccounts, useSettings, useTxns } from "../lib/hooks";
import { DEFAULT_SERVER, disableSync, enableSync, linkCode, syncConfig, syncNow, SyncCfg } from "../lib/sync";
import { getStore, integrity, keyInfo, useVault } from "../lib/vault";
import { toCsv } from "../lib/money";
import { Button, Card, Chip, Field, IconButton, Press, Row, Section, Segmented, T, haptic, setHapticsOn } from "../ui/kit";
import { Icon } from "../ui/Icon";
import { NavHeader } from "../ui/Screen";
import { Logo } from "../ui/Logo";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";
import { useLook } from "../lib/appearance";
import { useUpdate } from "../lib/updateStore";
import { PROVIDERS, providerOf, type ProviderId } from "../lib/aiproviders";
import { installUpdate } from "../lib/installer";

const COFFEE = "https://buymeacoffee.com/abraralis";
const REPO = "https://github.com/AbraraliS/kozu";
const openDoc = (file: string) => Linking.openURL(file ? `${REPO}/blob/main/${file}` : REPO).catch(() => toast("Could not open the link", { error: true }));
const VERSION = "1.12.0";
type Sec = "security" | "ai" | "autofill" | "sync" | "data" | "updates";
const TITLES: Record<Sec, string> = { security: "Security", ai: "Kozu AI", autofill: "Auto-fill & reminders", sync: "Sync", data: "Your data", updates: "Updates" };

export default function Settings() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { section } = useLocalSearchParams<{ section?: Sec }>();
  const sec = section && section in TITLES ? section : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardAwareScrollView bottomOffset={32} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 60 }}>
        <NavHeader title={sec ? TITLES[sec] : "Settings"} />
        <Animated.View entering={FadeIn.duration(180)}>
          {!sec ? <Home /> : sec === "security" ? <Security /> : sec === "ai" ? <Ai /> : sec === "autofill" ? <AutoFill /> : sec === "sync" ? <Sync /> : sec === "updates" ? <Updates /> : <Data />}
        </Animated.View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const open = (section: Sec) => router.push({ pathname: "/settings", params: { section } });

function Home() {
  const t = useTheme();
  const s = useSettings();
  const [bio, setBio] = useState<{ can: boolean; on: boolean }>({ can: false, on: false });
  const [sync, setSync] = useState<SyncCfg | null>(null);
  const refresh = async () => {
    setBio({ can: await biometricAvailable(), on: await biometricEnabled() });
    setSync((await syncConfig()) || null);
  };
  useEffect(() => { refresh(); }, []);
  const binCount = useVault((v) => Object.keys(v.data.bin).length);
  const lock = s.autoLockMin ?? 0;
  const look = useLook((x) => x.look);
  const setLook = useLook((x) => x.set);
  const hasUpdate = useUpdate((u) => !!u.rel);
  return (
    <>
      <View style={{ alignItems: "center", gap: 10, marginTop: space.l }}>
        <Logo size={64} animate />
        <T v="headline" style={{ marginTop: 4 }}>Kozu</T>
        <T v="caption" c="label3">Version {VERSION}</T>
      </View>

      <Section title="Privacy & security">
        <Card pad={false}>
          {bio.can ? (
            <Row tile icon="fingerprint" tint={t.accent} title="Fingerprint unlock" right={
              <Switch testID="bio-switch" value={bio.on} onValueChange={async (v) => {
                try { v ? await enableBiometric() : await disableBiometric(); haptic.light(); } catch (e: any) { toast(e.message, { error: true }); }
                refresh();
              }} />} />
          ) : null}
          <Row tile testID="set-security" icon="shield" tint={t.green} title="Lock & password" right={lock === 0 ? "At once" : `${lock} min`} rightColor="label3" chevron onPress={() => open("security")} />
          <Row tile testID="set-passwords" icon="lock" tint="#3E6AE1" title="Passwords" chevron onPress={() => router.push("/passwords")} />
          <Row tile testID="lock-now" icon="lock" tint="#8E8E93" title="Lock now" last onPress={() => { haptic.light(); useVault.getState().lock(); }} />
        </Card>
      </Section>

      <Section title="Kozu AI & automation">
        <Card pad={false}>
          <Row tile testID="set-ai" icon="star" tint={t.purple} title="Kozu AI" right={s.aiProvider || s.aiUrl ? providerOf(s.aiProvider || "ollama").name.replace(/ \(.*\)/, "") : "Off"} rightColor={s.aiProvider || s.aiUrl ? "green" : "label3"} chevron onPress={() => open("ai")} />
          <Row tile testID="set-autofill" icon="sms" tint={t.blue} title="Auto-fill & reminders" right={s.smsOn ? "SMS on" : undefined} rightColor="label3" chevron last onPress={() => open("autofill")} />
        </Card>
      </Section>

      <Section title="General">
        <Card pad={false}>
          <Row tile icon={t.dark ? "moon" : "sun"} tint="#5856D6" title="Appearance" />
          <View style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
            <Segmented value={look} options={[["system", "Automatic"], ["light", "Light"], ["dark", "Dark"]]} onChange={(v) => { haptic.tap(); setLook(v); }} />
          </View>
          <Row tile testID="set-haptics" icon="bolt" tint={t.orange} title="Vibration" sub="On taps and results" last right={
            <Switch testID="haptics-switch" value={s.haptics !== false} onValueChange={(v) => { setHapticsOn(v); saveSettings({ haptics: v }); if (v) haptic.light(); }} />} />
        </Card>
      </Section>

      <Section title="Your data">
        <Card pad={false}>
          <Row tile testID="set-sync" icon="sync" tint={t.orange} title="Sync" right={sync?.enabled ? "On" : "Off"} rightColor={sync?.enabled ? "green" : "label3"} chevron onPress={() => open("sync")} />
          <Row tile testID="set-data" icon="download" tint="#8E8E93" title="Backup, export & erase" chevron onPress={() => open("data")} />
          <Row tile testID="set-bin" icon="trash" tint="#8E8E93" title="Recycle bin" right={binCount ? String(binCount) : undefined} rightColor="label3" chevron last onPress={() => router.push("/bin")} />
        </Card>
      </Section>

      <Section title="About">
        <Card pad={false}>
          <Row tile testID="set-updates" icon="download" tint={t.green} title="Updates" right={hasUpdate ? "New" : `v${VERSION}`} rightColor={hasUpdate ? "green" : "label3"} chevron onPress={() => open("updates")} />
          <Row tile testID="set-privacy" icon="shield" tint={t.green} title="Privacy" chevron onPress={() => openDoc("PRIVACY.md")} />
          <Row tile testID="set-terms" icon="info" tint="#8E8E93" title="Terms" chevron onPress={() => openDoc("TERMS.md")} />
          <Row tile testID="set-source" icon="globe" tint="#121116" title="Source code" sub="Open source, Apache-2.0" chevron onPress={() => openDoc("")} />
          <Row tile testID="coffee" icon="heart" tint={t.orange} title="Buy me a coffee" sub="Kozu is free. A coffee helps." chevron last
            onPress={() => Linking.openURL(COFFEE).catch(() => toast("Could not open the link", { error: true }))} />
        </Card>
      </Section>
      <T v="footnote" c="label3" style={{ textAlign: "center", marginTop: space.s }}>Kozu {VERSION} · provided as is, without warranty</T>
    </>
  );
}

function Security() {
  const t = useTheme();
  const s = useSettings();
  const [pw, setPw] = useState<{ open: boolean; old: string; new: string; busy: boolean }>({ open: false, old: "", new: "", busy: false });
  const lockMins: [number, string][] = [[0, "At once"], [1, "1 min"], [5, "5 min"], [15, "15 min"]];
  return (
    <>
      <Section title="Lock after">
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          {lockMins.map(([m, l]) => <Chip key={m} label={l} active={(s.autoLockMin ?? 0) === m} onPress={() => { haptic.tap(); saveSettings({ autoLockMin: m }); }} />)}
        </View>
      </Section>
      <Section title="Password">
        <Card pad={false}>
          <Row icon="edit" tint={t.label2} title="Change password" chevron last={!pw.open} onPress={() => setPw((p) => ({ ...p, open: !p.open }))} />
          {pw.open ? (
            <View style={{ padding: space.l, paddingTop: 0 }}>
              <Field label="Current password" secureTextEntry value={pw.old} onChangeText={(v) => setPw((p) => ({ ...p, old: v }))} />
              <Field label="New password" secureTextEntry value={pw.new} onChangeText={(v) => setPw((p) => ({ ...p, new: v }))} />
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Button title="Change password" small loading={pw.busy} disabled={pw.new.length < 8} onPress={async () => {
                  setPw((p) => ({ ...p, busy: true }));
                  try {
                    await useVault.getState().changePassword(pw.old, pw.new);
                    toast("Password changed");
                    setPw({ open: false, old: "", new: "", busy: false });
                  } catch { toast("Current password is wrong", { error: true }); setPw((p) => ({ ...p, busy: false })); }
                }} />
                <Button title="New recovery code" kind="secondary" small disabled={!pw.old} onPress={async () => {
                  try { await useVault.getState().newRecoveryKey(pw.old); setPw({ open: false, old: "", new: "", busy: false }); }
                  catch { toast("Password is wrong", { error: true }); }
                }} />
              </View>
              <T v="footnote" c="label3" style={{ marginTop: 8 }}>A new recovery code needs only the current password. The old code stops working.</T>
            </View>
          ) : null}
        </Card>
      </Section>
    </>
  );
}

function Ai() {
  const t = useTheme();
  const s = useSettings();
  const [prov, setProv] = useState<ProviderId>(s.aiProvider || (s.aiUrl ? "ollama" : "groq"));
  const P = providerOf(prov);
  const keys = s.aiKeys || {};
  const [ai, setAi] = useState({
    url: s.aiUrl || "",
    token: (s.aiProvider === prov ? s.aiToken : keys[prov]) || "",
    model: (s.aiProvider === prov ? s.aiModel : "") || P.models[0] || "",
    vision: (s.aiProvider === prov ? s.aiVisionModel : "") || P.vision || "",
  });
  const [models, setModels] = useState<string[]>([]);
  const [state, setState] = useState(aiConfig(s) ? "Connected" : "");
  const pick = (id: ProviderId) => {
    const N = providerOf(id);
    haptic.tap();
    setProv(id);
    setModels([]);
    setState("");
    setAi({ url: id === "ollama" || id === "custom" ? s.aiUrl || "" : "", token: (s.aiProvider === id ? s.aiToken : keys[id]) || "", model: (s.aiProvider === id ? s.aiModel : "") || N.models[0] || "", vision: (s.aiProvider === id ? s.aiVisionModel : "") || N.vision || "" });
  };
  const needsUrl = prov === "ollama" || prov === "custom";
  const list = Array.from(new Set([...P.models, ...models])).slice(0, 40);
  const save = async () => {
    const cfg = { provider: prov, url: needsUrl ? ai.url : "", token: ai.token, model: ai.model, visionModel: ai.vision || undefined };
    saveSettings({ aiProvider: prov, aiUrl: cfg.url, aiToken: ai.token, aiModel: ai.model, aiVisionModel: ai.vision, aiKeys: { ...keys, [prov]: ai.token }, aiModels: { ...(s.aiModels || {}), [prov]: ai.model }, aiUrls: needsUrl ? { ...(s.aiUrls || {}), [prov]: ai.url } : s.aiUrls });
    if (needsUrl ? !ai.url : !ai.token) return setState("Add the " + (needsUrl ? "address" : "key") + " first");
    setState("Testing…");
    try {
      const r = await testAi(cfg);
      setModels(r.models);
      setState(r.hasModel ? "Connected" : `Connected. "${ai.model}" is not in its list: pick one below.`);
      haptic.success();
    } catch (e: any) { setState(e.message); }
  };
  return (
    <>
      <Section title="Provider">
        <Card pad={false}>
          {PROVIDERS.map((x, i) => (
            <Row key={x.id} testID={`ai-p-${x.id}`} title={x.name} sub={x.note} last={i === PROVIDERS.length - 1}
              right={prov === x.id ? <Icon name="check" size={20} color={t.accent} /> : undefined} onPress={() => pick(x.id)} />
          ))}
        </Card>
      </Section>
      <Section title={P.name}>
        <Card>
          {needsUrl ? <Field label="Server address" placeholder={prov === "ollama" ? "https://ai.example.com" : "https://host/v1"} autoCapitalize="none" keyboardType="url" value={ai.url} onChangeText={(v) => setAi((a) => ({ ...a, url: v.trim() }))} /> : null}
          <Field testID="ai-key" label={prov === "ollama" ? "Token" : "API key"} placeholder={P.keyHint} secureTextEntry autoCapitalize="none" value={ai.token} onChangeText={(v) => setAi((a) => ({ ...a, token: v.trim() }))} />
          {P.keyUrl ? <Press onPress={() => Linking.openURL(P.keyUrl!)}><T v="footnote" c="accent" style={{ marginBottom: space.m }}>Get a key</T></Press> : null}
          <Field label="Model" autoCapitalize="none" value={ai.model} onChangeText={(v) => setAi((a) => ({ ...a, model: v.trim() }))} />
          {list.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.m }} contentContainerStyle={{ gap: 6 }}>
              {list.map((m) => <Chip key={m} label={m.length > 28 ? m.slice(0, 27) + "…" : m} active={ai.model === m} onPress={() => setAi((a) => ({ ...a, model: m }))} />)}
            </ScrollView>
          ) : null}
          <Field label="Model for photos" placeholder="Same as above" autoCapitalize="none" value={ai.vision} onChangeText={(v) => setAi((a) => ({ ...a, vision: v.trim() }))} />
          <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
            <Button testID="ai-save" title="Save and test" small onPress={save} />
            <T v="footnote" c={state === "Connected" ? "green" : "label2"} style={{ flex: 1 }} lines={3}>{state}</T>
          </View>
        </Card>
        <T v="footnote" c="label3" style={{ marginTop: space.s, marginHorizontal: 4 }}>
          {prov === "ollama" ? "Stays on your own server." : `What you send to Kozu AI goes to ${P.name}. Passwords, card and ID numbers never do.`} Keys are kept encrypted in Kozu.
        </T>
      </Section>
      <Section title="">
        <Card pad={false}>
          <Row icon="bolt" tint={t.purple} title="Tidy by itself" sub="Sorts uncategorised entries while Kozu is open" right={<Switch testID="ai-auto" value={!!s.aiAuto} onValueChange={(v) => { saveSettings({ aiAuto: v }); }} />} />
          <Row icon="star" tint={t.orange} title="Think longer" sub="Better answers in Ask, a little slower" last right={<Switch value={!!s.aiThink} onValueChange={(v) => { saveSettings({ aiThink: v }); }} />} />
        </Card>
      </Section>
    </>
  );
}

function AutoFill() {
  const t = useTheme();
  const s = useSettings();
  const accounts = useAccounts();
  const txns = useTxns();
  const reminderSwitch = (key: "remindClose" | "remindExpiry") => async (v: boolean) => {
    if (v && !(await notifyAllowed(true))) return toast("Notifications are off for Kozu.", { error: true });
    saveSettings({ [key]: v });
  };
  return (
    <>
      <Section title="Auto-fill">
        <Card pad={false}>
          <Row icon="sms" tint={t.green} title="Bank and UPI messages" sub="On the phone only. OTPs ignored." right={
            <Switch testID="sms-switch" value={!!s.smsOn} onValueChange={async (v) => {
              if (v && !(await smsPermission())) return toast("SMS permission is off for Kozu.", { error: true });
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
          <Row icon="bell" tint={t.orange} title="Close the book each night" right={<Switch testID="close-switch" value={s.remindClose !== false} onValueChange={reminderSwitch("remindClose")} />} />
          {s.remindClose !== false ? (
            <Row icon="clock" tint={t.label2} title="At" right={
              <View style={{ flexDirection: "row", gap: 4 }}>
                {["20:00", "21:00", "22:00", "23:00"].map((h) => <Chip key={h} label={String(Number(h.slice(0, 2)) - 12) + " pm"} active={(s.closeAt || "21:00") === h} onPress={() => saveSettings({ closeAt: h })} />)}
              </View>} />
          ) : null}
          <Row icon="calendar" tint={t.red} title="Cards and IDs expiring" sub="30 and 7 days before" last right={<Switch value={s.remindExpiry !== false} onValueChange={reminderSwitch("remindExpiry")} />} />
        </Card>
        <Field label="Your name (on reminders you send)" value={s.name || ""} onChangeText={(v) => saveSettings({ name: v })} style={{ marginTop: space.m }} />
      </Section>
    </>
  );
}

function Sync() {
  const [sync, setSync] = useState<SyncCfg | null>(null);
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [invite, setInvite] = useState("");
  const refresh = async () => setSync((await syncConfig()) || null);
  useEffect(() => { refresh(); }, []);
  return (
    <Section title="">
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
            <T v="sub" c="label2" style={{ marginBottom: space.m }}>Only encrypted data leaves the phone. The server can't read it.</T>
            <Field label="Server" autoCapitalize="none" value={server} onChangeText={setServer} />
            <Field label="Invite code (if asked)" autoCapitalize="none" value={invite} onChangeText={setInvite} />
            <Button testID="sync-on" title="Turn on sync" icon="cloud" small style={{ alignSelf: "flex-start" }} onPress={async () => {
              try { await enableSync(server.trim(), invite.trim()); toast("Sync is on"); } catch (e: any) { toast(e.message, { error: true }); }
              refresh();
            }} />
          </>
        )}
      </Card>
    </Section>
  );
}

function Data() {
  const t = useTheme();
  const accounts = useAccounts();
  const txns = useTxns();
  return (
    <Section title="">
      <Card pad={false}>
        <Row icon="download" tint={t.blue} title="Encrypted backup" sub="Opens only with your password" chevron onPress={async () => {
          const rows = await getStore().all();
          const f = new File(Paths.cache, `kosh-backup-${new Date().toISOString().slice(0, 10)}.kosh`);
          f.write(JSON.stringify({ format: "kosh-backup-1", keyinfo: await keyInfo(), rows }));
          await away(() => Sharing.shareAsync(f.uri, { mimeType: "application/json", dialogTitle: "Save backup" }));
        }} />
        <Row icon="share" tint={t.orange} title="Export entries (CSV)" sub="Not encrypted" chevron onPress={async () => {
          const f = new File(Paths.cache, `kosh-entries.csv`);
          f.write(toCsv(accounts, txns));
          await away(() => Sharing.shareAsync(f.uri, { mimeType: "text/csv" }));
        }} />
        <Row icon="checkCircle" tint={t.green} title="Check data" chevron last onPress={async () => {
          const r = await integrity();
          toast(r.bad ? `${r.bad} of ${r.total} records can't be opened` : `All ${r.total} records are fine`, { error: !!r.bad });
        }} />
      </Card>
      <Erase />
    </Section>
  );
}

/** Erase everything on this phone. The owner types ERASE to confirm; the server copy (if sync is on) stays. */
function Erase() {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = word.trim().toUpperCase() === "ERASE";
  return (
    <View style={{ marginTop: space.xxl }}>
      <Card>
        <T v="headline" c="red">Erase everything</T>
        <T v="footnote" c="label2" style={{ marginTop: 4 }}>Deletes all entries, pages, wallet items, passwords, notes and photos from this phone, and the keys that open them. It cannot be undone. Make a backup first.</T>
        {open ? (
          <View style={{ marginTop: space.m, gap: space.s }}>
            <Field testID="erase-word" label="Type ERASE to confirm" value={word} onChangeText={setWord} autoCapitalize="characters" autoCorrect={false} autoFocus />
            <Button testID="erase-go" title="Erase this phone" kind="danger" icon="trash" disabled={!ok} loading={busy} onPress={async () => {
              setBusy(true);
              await disableBiometric().catch(() => {});
              await disableSync().catch(() => {});
              await useVault.getState().eraseEverything();
              haptic.success();
              router.dismissAll();
            }} />
            <Button title="Cancel" kind="secondary" onPress={() => { setOpen(false); setWord(""); }} />
          </View>
        ) : (
          <Button testID="erase-open" title="Erase everything" kind="danger" small icon="trash" style={{ alignSelf: "flex-start", marginTop: space.m }} onPress={() => setOpen(true)} />
        )}
      </Card>
    </View>
  );
}

/** Updates: check the feeds, download the new signed APK and open Android's installer. */
function Updates() {
  const t = useTheme();
  const { rel, checking, checkedAt, check } = useUpdate();
  const [p, setP] = useState<number | null>(null);
  useEffect(() => { check(); }, []);
  const mb = (n?: number) => (n ? `${(n / 1048576).toFixed(1)} MB` : "");
  return (
    <Section title="">
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Logo size={52} loading={checking || p !== null} />
          <View style={{ flex: 1 }}>
            <T v="headline">{rel ? `Kozu ${rel.version} is ready` : checking ? "Checking..." : "Kozu is up to date"}</T>
            <T v="footnote" c="label2">{rel ? `You have ${VERSION}${rel.size ? ` · ${mb(rel.size)}` : ""}` : `Version ${VERSION}${checkedAt ? ` · checked ${new Date(checkedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : ""}`}</T>
          </View>
        </View>
        {rel?.notes ? <T v="footnote" c="label2" style={{ marginTop: space.m }}>{rel.notes.slice(0, 600)}</T> : null}
        {p !== null ? (
          <View style={{ marginTop: space.m, height: 6, borderRadius: 3, backgroundColor: t.fill, overflow: "hidden" }}>
            <View style={{ width: `${Math.round(p * 100)}%`, height: 6, backgroundColor: t.accent }} />
          </View>
        ) : null}
        <View style={{ marginTop: space.m }}>
          {rel ? (
            <Button testID="update-install" title={p !== null ? `Downloading ${Math.round(p * 100)}%` : "Update now"} icon="download" disabled={p !== null} onPress={async () => {
              setP(0);
              try { await installUpdate(rel, setP); } catch (e: any) { toast(e?.message || "Update failed", { error: true }); } finally { setP(null); }
            }} />
          ) : (
            <Button testID="update-check" title="Check now" kind="secondary" icon="sync" loading={checking} onPress={() => check(true)} />
          )}
        </View>
      </Card>
      <T v="footnote" c="label3" style={{ marginTop: space.m, marginHorizontal: 4 }}>Updates are signed with the same key as this app; Android refuses anything else. The first time, Android asks you to allow installs from Kozu.</T>
    </Section>
  );
}
