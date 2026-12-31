// Settings in two layers: the first page is a short list of groups (Security, Money, Kozu AI, Auto-fill, Sync,
// Backups & data, Look & feel, About); each opens its own page (/settings?section=...). Lock now stays on top.
import { friendlyError } from "../lib/errors";
import { setSmsAlerts, noticeAccess, noticesSupported, openNoticeAccess, payApps, setNoticeApps } from "../../modules/kosh-sms";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { away } from "../lib/vault";
import { File, Paths } from "expo-file-system";
import { router, useLocalSearchParams } from "expo-router";
import { inIndia } from "../lib/currency";
import * as Sharing from "expo-sharing";
import { useEffect, useState } from "react";
import { AppState, Linking, ScrollView, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DEFAULT_MODEL, testAi } from "../lib/ai";
import { notifyAllowed } from "../lib/notify";
import { copySecret } from "../lib/clip";
import { biometricAvailable, biometricEnabled, disableBiometric, enableBiometric, verifyUser } from "../lib/biometric";
import { checkSms, smsPermission } from "../lib/capture";
import { aiConfig, DEFAULT_LOCK_MIN, saveSettings, useAccounts, useSettings, useTxns } from "../lib/hooks";
import { browsers, DEFAULT_SERVER, disableSync, enableSync, linkCode, loginCode, removeBrowser, syncConfig, syncNow, SyncCfg, type Browser } from "../lib/sync";
import { useMailBoxes, useMailOn } from "../lib/mailstore";
import { forBackup, getStore, integrity, keyInfo, twofaKind, useVault } from "../lib/vault";
import { newTotpSecret, totp } from "../lib/crypto";
import { Barcode } from "../ui/Barcode";
import { allowScreenshots, useScreenGuard } from "../lib/screenguard";
import { topRate } from "../../modules/kosh-display";
import { Notice, Progress, RadioRows, Slider } from "../ui/glassy";
import { Toggle, Button, Card, Chip, Field, IconButton, Press, Row, Section, Segmented, T, haptic, setHapticsOn } from "../ui/kit";
import { Icon } from "../ui/Icon";
import { NavHeader } from "../ui/Screen";
import { Logo } from "../ui/Logo";
import { canPinWidget } from "../../modules/kosh-widget";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { Page } from "../ui/Page";
import { font, space, useTheme } from "../ui/theme";
import { useLook } from "../lib/appearance";
import { useUpdate } from "../lib/updateStore";
import { BEST_START, detectProvider, MODEL_TIPS, modelKind, modelLabel, modelTier, pickVision, PROVIDERS, providerOf, rankModels, TIER, type ModelTip, type ProviderId, quickModels } from "../lib/aiproviders";
import { currentVersion, installUpdate } from "../lib/installer";
import { queueStatus } from "../lib/aiqueue";
import { kickAi } from "../lib/useAutoTidy";
import { CategoriesSettings } from "../features/CategoriesSettings";
import { RulesSettings } from "../features/RulesSettings";
import { autofillOn, autofillSupported, openAutofillSettings } from "../../modules/kosh-autofill";

const COFFEE = "https://buymeacoffee.com/abraralis";
const REPO = "https://github.com/AbraraliS/kozu";
const AUTHOR = "https://github.com/AbraraliS";
const openDoc = (file: string) => Linking.openURL(file ? `${REPO}/blob/main/${file}` : REPO).catch(() => toast("Could not open the link", { error: true }));
const VERSION = currentVersion();
type Sec = "security" | "money" | "categories" | "rules" | "ai" | "autofill" | "sync" | "data" | "look" | "about" | "updates";
const TITLES: Record<Sec, string> = { security: "Security", money: "Money", categories: "Categories", rules: "Rules", ai: "Kozu AI", autofill: "Auto-fill & reminders", sync: "Sync", data: "Backups & data", look: "Look & feel", about: "About Kozu", updates: "Updates" };

export default function Settings() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { section } = useLocalSearchParams<{ section?: Sec }>();
  const sec = section && section in TITLES ? section : undefined;
  return (
    <Page>
      <KeyboardAwareScrollView bottomOffset={32} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 60 }}>
        <NavHeader title={sec ? TITLES[sec] : "Settings"} />
        <Animated.View entering={FadeIn.duration(180)}>
          {!sec ? <Home /> : sec === "security" ? <Security /> : sec === "money" ? <Money /> : sec === "categories" ? <CategoriesSettings /> : sec === "rules" ? <RulesSettings /> : sec === "ai" ? <Ai /> : sec === "autofill" ? <AutoFill /> : sec === "sync" ? <Sync /> : sec === "look" ? <Look /> : sec === "about" ? <About /> : sec === "updates" ? <Updates /> : <Data />}
        </Animated.View>
      </KeyboardAwareScrollView>
    </Page>
  );
}

const open = (section: Sec) => router.push({ pathname: "/settings", params: { section } });

function Home() {
  const t = useTheme();
  const s = useSettings();
  const [sync, setSync] = useState<SyncCfg | null>(null);
  useEffect(() => { syncConfig().then((c) => setSync(c || null)).catch(() => {}); }, []);
  const lock = s.autoLockMin ?? DEFAULT_LOCK_MIN;
  const look = useLook((x) => x.look);
  const hasUpdate = useUpdate((u) => !!u.rel);
  return (
    <>
      <View style={{ alignItems: "center", gap: 10, marginTop: space.l }}>
        <Logo size={64} animate />
        <T v="headline" style={{ marginTop: 4 }}>Kozu</T>
        <T v="caption" c="label3">Version {VERSION}</T>
      </View>

      <Section title="">
        <Card pad={false}>
          <Row tile testID="set-security" icon="shield" tint={t.green} title="Security" right={lock === 0 ? "At once" : `${lock} min`} rightColor="label3" chevron onPress={() => open("security")} />
          <Row tile testID="lock-now" icon="lock" tint="#8E8E93" title="Lock now" last onPress={() => { haptic.light(); useVault.getState().lock(); }} />
        </Card>
      </Section>

      <Section title="">
        <Card pad={false}>
          <Row tile testID="set-money" icon="wallet" tint={t.accent} title="Money" chevron onPress={() => open("money")} />
          <Row tile testID="set-ai" icon="star" tint={t.purple} title="Kozu AI" right={s.aiProvider || s.aiUrl ? providerOf(s.aiProvider || "ollama").name.replace(/ \(.*\)/, "") : "Off"} rightColor={s.aiProvider || s.aiUrl ? "green" : "label3"} chevron onPress={() => open("ai")} />
          <Row tile testID="set-autofill" icon="sms" tint={t.blue} title="Auto-fill & reminders" right={s.smsOn ? "SMS on" : undefined} rightColor="label3" chevron onPress={() => open("autofill")} />
          <Row tile testID="set-sync" icon="sync" tint={t.orange} title="Sync" right={sync?.enabled ? "On" : "Off"} rightColor={sync?.enabled ? "green" : "label3"} chevron onPress={() => open("sync")} />
          <Row tile testID="set-data" icon="download" tint="#8E8E93" title="Backups & data" last chevron onPress={() => open("data")} />
        </Card>
      </Section>

      <Section title="">
        <Card pad={false}>
          <Row tile testID="set-look" icon={t.dark ? "moon" : "sun"} tint="#5856D6" title="Look & feel" right={look === "system" ? "Automatic" : look === "dark" ? "Dark" : "Light"} rightColor="label3" chevron onPress={() => open("look")} />
          <Row tile testID="set-about" icon="info" tint={t.green} title="About Kozu" right={hasUpdate ? "Update" : undefined} rightColor="green" chevron last onPress={() => open("about")} />
        </Card>
      </Section>
      <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: space.s, minHeight: 44 }}>
        <T v="footnote" c="label3">Made by </T>
        <Press testID="made-by" accessibilityRole="link" accessibilityLabel="Made by AbrarAli S., opens GitHub" hitSlop={10}
          onPress={() => Linking.openURL(AUTHOR).catch(() => toast("Could not open the link", { error: true }))}>
          <T v="footnote" c="accent" style={{ fontFamily: font.semibold }}>AbrarAli S.</T>
        </Press>
      </View>
    </>
  );
}

/** Money: currency, your categories and the monthly budget. */
function Money() {
  const t = useTheme();
  const s = useSettings();
  const own = (s.categories || []).length;
  return (
    <>
      <Section title="">
        <Card pad={false}>
          <Row tile testID="set-currency" icon="cash" tint={t.green} title="Currency" right={s.currency || "INR"} rightColor="label3" chevron onPress={() => router.push("/currency" as any)} />
          <Row tile testID="set-categories" icon="tag" tint={t.orange} title="Categories" right={own ? `${own} yours` : undefined} rightColor="label3" chevron onPress={() => open("categories")} />
          <Row tile testID="set-rules" icon="filter" tint={t.purple} title="Rules" right={(s.rules || []).length ? String((s.rules || []).length) : undefined} rightColor="label3" chevron last onPress={() => open("rules")} />
        </Card>
      </Section>
      <Section title="Budget">
        <Card pad={false}>
          <Row tile icon="repeat" tint={t.green} title="Carry unspent to next month" last right={
            <Toggle testID="rollover-switch" label="Carry unspent to next month" value={!!s.budgetRollover}
              onValueChange={(on) => { saveSettings({ budgetRollover: on }).catch(() => toast("Could not save. Try again.", { error: true })); }} />} />
        </Card>
      </Section>
    </>
  );
}

/** Look & feel: light or dark, and vibration. */
function Look() {
  const t = useTheme();
  const s = useSettings();
  const look = useLook((x) => x.look);
  const setLook = useLook((x) => x.set);
  const glass = useLook((x) => x.glass);
  const [canPin] = useState(canPinWidget);
  const setGlass = useLook((x) => x.setGlass);
  const backdrop = useLook((x) => x.backdrop);
  const setBackdrop = useLook((x) => x.setBackdrop);
  const smooth = useLook((x) => x.smooth);
  const setSmooth = useLook((x) => x.setSmooth);
  const [top] = useState(topRate);
  return (
    <>
      <Section title="Appearance">
        <Segmented value={look} options={[["system", "Automatic"], ["light", "Light"], ["dark", "Dark"]]} onChange={(v) => { haptic.tap(); setLook(v); }} />
        <View style={{ height: space.m }} />
        <Segmented value={glass ? "glass" : "classic"} options={[["glass", "Glass"], ["classic", "Classic"]]} onChange={(v) => {
          setGlass(v === "glass");
          saveSettings({ glass: v === "glass" ? "auto" : "off" }).catch(() => { setGlass(glass); toast("Could not save. Try again.", { error: true }); });
        }} />
        {glass ? (
          <>
            <View style={{ height: space.m }} />
            <Segmented value={backdrop} options={[["water", "Lines"], ["waves", "Waves"], ["plain", "Plain"]]} onChange={(v) => { haptic.tap(); setBackdrop(v); }} />
          </>
        ) : null}
      </Section>
      <Section title="">
        <Card pad={false}>
          <Row tile testID="set-smooth" icon="wave" tint={t.accent} title="Smooth motion" sub={smooth ? `Up to ${top} Hz` : "60 Hz, saves battery"} right={
            <Toggle testID="smooth-switch" value={smooth} onValueChange={(v) => { haptic.tap(); setSmooth(v); }} />} />
          <Row tile testID="set-haptics" icon="bolt" tint={t.orange} title="Vibration" last={!canPin} right={
            <Toggle testID="haptics-switch" value={s.haptics !== false} onValueChange={(v) => { setHapticsOn(v); saveSettings({ haptics: v }); if (v) haptic.light(); }} />} />
          {canPin ? <Row tile testID="set-widget" icon="add" tint={t.green} title="Home-screen widgets" chevron last onPress={() => router.push("/widgets")} /> : null}
        </Card>
      </Section>
    </>
  );
}

/** About: version and updates, the documents, the source and the coffee link. */
function About() {
  const t = useTheme();
  const hasUpdate = useUpdate((u) => !!u.rel);
  return (
    <Section title="">
      <Card pad={false}>
        <Row tile testID="set-updates" icon="download" tint={t.green} title="Updates" right={hasUpdate ? "New" : `v${VERSION}`} rightColor={hasUpdate ? "green" : "label3"} chevron onPress={() => open("updates")} />
        <Row tile testID="set-privacy" icon="shield" tint={t.green} title="Privacy" chevron onPress={() => openDoc("PRIVACY.md")} />
        <Row tile testID="set-terms" icon="info" tint="#8E8E93" title="Terms" chevron onPress={() => openDoc("TERMS.md")} />
        <Row tile testID="set-source" icon="globe" tint="#121116" title="Source code" sub="Open source, AGPL-3.0" chevron onPress={() => openDoc("")} />
        <Row tile testID="coffee" icon="heart" tint={t.orange} title="Buy me a coffee" chevron last
          onPress={() => Linking.openURL(COFFEE).catch(() => toast("Could not open the link", { error: true }))} />
      </Card>
    </Section>
  );
}

function Security() {
  const t = useTheme();
  const s = useSettings();
  const [pw, setPw] = useState<{ open: boolean; old: string; new: string; busy: boolean }>({ open: false, old: "", new: "", busy: false });
  const [otpKind, setOtpKind] = useState<"off" | "app" | "own">("off");
  const otpOn = otpKind === "app"; // Kozu's own codes are not asked for on this phone
  const [otp, setOtp] = useState("");
  useEffect(() => { twofaKind().then(setOtpKind); }, []);
  const [bio, setBio] = useState<{ can: boolean; on: boolean }>({ can: false, on: false });
  const refreshBio = async () => setBio({ can: await biometricAvailable(), on: await biometricEnabled() });
  useEffect(() => { refreshBio(); }, []);
  const shots = useScreenGuard((x) => x.allowed);
  const lockMins: [number, string][] = [[0, "At once"], [1, "1 min"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"], [60, "1 hour"]];
  const lockAt = Math.max(0, lockMins.findIndex(([m]) => m === (s.autoLockMin ?? DEFAULT_LOCK_MIN)));
  const [lockShown, setLockShown] = useState(lockAt);
  useEffect(() => setLockShown(lockAt), [lockAt]);
  // How long one fingerprint / PIN check covers opening passwords and cards (0 = 30 seconds, the old default).
  const askMins: [number, string][] = [[0, "Every time"], [5, "5 min"], [15, "15 min"], [60, "1 hour"]];
  return (
    <>
      {bio.can ? (
        <Section title="">
          <Card pad={false}>
            <Row tile icon="fingerprint" tint={t.accent} title="Fingerprint unlock" last right={
              <Toggle testID="bio-switch" value={bio.on} onValueChange={async (v) => {
                try { v ? await enableBiometric() : await disableBiometric(); haptic.light(); } catch (e: any) { toast(friendlyError(e, "Fingerprint did not change. Try again."), { error: true }); }
                refreshBio();
              }} />} />
          </Card>
        </Section>
      ) : null}
      <Section title="">
        <Card pad={false}>
          <Row tile icon="shield" tint={t.green} title="Block screenshots" last right={
            <Toggle testID="shots-switch" label="Block screenshots" value={!shots} onValueChange={async (block) => {
              if (!block && !(await verifyUser("Allow screenshots"))) return;
              try { await allowScreenshots(!block); haptic.light(); } catch (e) { toast(friendlyError(e), { error: true }); }
            }} />} />
        </Card>
        <T v="footnote" c="label3" style={{ marginTop: 6, marginHorizontal: 4 }}>{shots ? "Screenshots and screen sharing can see Kozu now." : "Also blocks screen recording. This phone only."}</T>
      </Section>
      <Section title="">
        <Card style={{ paddingBottom: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <T v="callout" style={{ flex: 1 }}>Lock after</T>
            <T v="callout" c="label2">{lockMins[lockShown][1]}</T>
          </View>
          <Slider testID="lock-after" label="Lock after" value={lockAt} steps={lockMins.length - 1} say={(n) => lockMins[n][1]} onSlide={setLockShown} onChange={(n) => { saveSettings({ autoLockMin: lockMins[n][0] }); }} />
        </Card>
      </Section>
      <Section title="Ask again for passwords after">
        <Card pad={false}><RadioRows testID="ask" options={askMins} value={s.verifyGraceMin ?? 0} onChange={(m) => { saveSettings({ verifyGraceMin: m }); }} /></Card>
        <T v="footnote" c="label3" style={{ marginTop: 6, marginHorizontal: 4 }}>Locking Kozu always asks again.</T>
      </Section>
      <Section title="Password">
        <Card pad={false}>
          <Row tile testID="set-passwords" icon="lock" tint="#3E6AE1" title="Passwords" chevron onPress={() => router.push("/passwords")} />
          <Row icon="edit" tint={t.label2} title="Change password" chevron last={!pw.open} onPress={() => setPw((p) => ({ ...p, open: !p.open }))} />
          {pw.open ? (
            <View style={{ padding: space.l, paddingTop: 0 }}>
              <Field label="Current password" secureTextEntry value={pw.old} onChangeText={(v) => setPw((p) => ({ ...p, old: v }))} />
              <Field label="New password" secureTextEntry value={pw.new} onChangeText={(v) => setPw((p) => ({ ...p, new: v }))} />
              {otpOn ? <Field testID="pw-otp" label="Authenticator code" placeholder="000000" keyboardType="number-pad" maxLength={6} value={otp} onChangeText={(v) => setOtp(v.replace(/\D/g, ""))} /> : null}
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Button title="Change password" small loading={pw.busy} disabled={pw.new.length < 8} onPress={async () => {
                  setPw((p) => ({ ...p, busy: true }));
                  try {
                    await useVault.getState().changePassword(pw.old, pw.new, otp);
                    toast("Password changed");
                    setPw({ open: false, old: "", new: "", busy: false });
                    setOtp("");
                  } catch (e: any) { toast(e?.code === "bad_code" ? e.message : "Current password is wrong", { error: true }); setPw((p) => ({ ...p, busy: false })); }
                }} />
                <Button title="New recovery code" kind="secondary" small disabled={!pw.old} onPress={async () => {
                  try { await useVault.getState().newRecoveryKey(pw.old, otp); setPw({ open: false, old: "", new: "", busy: false }); setOtp(""); }
                  catch (e: any) { toast(e?.code === "bad_code" ? e.message : "Password is wrong", { error: true }); }
                }} />
              </View>
              <T v="footnote" c="label3" style={{ marginTop: 8 }}>A new recovery code needs the current password{otpOn ? " and the authenticator code" : ""}. The old code stops working and cannot be shown again.</T>
            </View>
          ) : null}
        </Card>
      </Section>
      <TwoStep kind={otpKind} onChange={setOtpKind} />
    </>
  );
}

/** Two-step login: a 6-digit code besides the password for a new phone or browser. Kozu can show the codes itself
 *  (nothing else to install), or any authenticator app can. With an app, Kozu also asks on this phone for a password
 *  change, a new recovery key, turning it off and a password unlock every 14 days. The recovery key resets it. */
function TwoStep({ kind, onChange }: { kind: "off" | "app" | "own"; onChange: (v: "off" | "app" | "own") => void }) {
  const t = useTheme();
  const on = kind !== "off";
  const [secret, setSecret] = useState<string | null>(null);
  const [off, setOff] = useState(false);
  const [pick, setPick] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const uri = secret ? `otpauth://totp/Kozu?secret=${secret}&issuer=Kozu` : "";
  const done = () => { setSecret(null); setOff(false); setPick(false); setCode(""); setBusy(false); };
  const run = async (work: () => Promise<void>, said: string, next: "off" | "app" | "own") => {
    setBusy(true);
    try { await work(); haptic.success(); toast(said); onChange(next); done(); }
    catch (e: any) { haptic.error(); toast(friendlyError(e), { error: true }); setBusy(false); }
  };
  const turnOn = () => run(() => useVault.getState().enable2fa(secret!, code), "Two-step login is on", "app");
  const useOwn = () => { const s = newTotpSecret(); return run(() => useVault.getState().enable2fa(s, totp(s).code, true), "Two-step login is on. Kozu shows the codes.", "own"); };
  const turnOff = () => run(() => useVault.getState().disable2fa(code), "Two-step login is off", "off");
  const press = async () => {
    haptic.tap();
    if (secret || pick || off) return done();
    if (!(await verifyUser(on ? "Turn off two-step login" : "Set up two-step login"))) return;
    if (on) setOff(true); else setPick(true);
  };
  return (
    <Section title="Two-step login">
      <Card pad={false}>
        <Row testID="twofa" icon="shield" tint={on ? t.green : t.label2} title="Code for new phones and browsers" sub={kind === "own" ? "On · Kozu shows the codes" : on ? "On · authenticator app" : "Off"} chevron last={!secret && !off && !pick} onPress={press} />
        {pick && !secret ? (
          <View style={{ padding: space.l, paddingTop: 0, gap: space.s }}>
            <Button testID="twofa-own" title="Let Kozu show the codes" icon="lock" loading={busy} onPress={useOwn} />
            <Button testID="twofa-app" title="Use an authenticator app" kind="secondary" onPress={() => setSecret(newTotpSecret())} />
          </View>
        ) : null}
        {secret ? (
          <View style={{ padding: space.l, paddingTop: 0, gap: space.m }}>
            <T v="footnote" c="label2">Scan this in your authenticator app, or tap Open. Then enter its 6-digit code.</T>
            <View style={{ alignSelf: "center", padding: 10, borderRadius: 16, backgroundColor: "#fff" }}><Barcode value={uri} format="qr" width={190} /></View>
            <T v="callout" selectable center style={{ fontFamily: "monospace", letterSpacing: 1 }}>{secret.match(/.{1,4}/g)!.join(" ")}</T>
            <Button title="Open authenticator app" icon="share" kind="secondary" small onPress={() => away(() => Linking.openURL(uri)).catch(() => toast("No authenticator app found. Scan or type the key.", { error: true }))} />
            <Field testID="twofa-code" label="Code from the app" placeholder="000000" keyboardType="number-pad" maxLength={6} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ""))} />
            <Button testID="twofa-on" title="Turn on" loading={busy} disabled={code.length < 6} onPress={turnOn} />
          </View>
        ) : null}
        {off ? (
          <View style={{ padding: space.l, paddingTop: 0, gap: space.m }}>
            {kind === "own" ? null : <Field testID="twofa-off-code" label="Code from the app" placeholder="000000" keyboardType="number-pad" maxLength={6} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ""))} />}
            <Button testID="twofa-off" title="Turn off" kind="secondary" loading={busy} disabled={kind === "app" && code.length < 6} onPress={turnOff} />
          </View>
        ) : null}
      </Card>
      <T v="footnote" c="label3" style={{ marginTop: 8, marginHorizontal: 4 }}>
        {kind === "own" ? "New phone or browser? Read the code in Sync › Login code. Your recovery key turns this off."
          : "A stolen password alone cannot open your vault. Your recovery key turns this off."}
      </T>
    </Section>
  );
}

const KIND_ICON = { fast: "bolt", smart: "ask", photos: "photo" } as const;
const KIND_WORD = { fast: "Fast", smart: "Smart", photos: "Reads photos" } as const;

/** A small Free / Paid / Private label. */
/** Background Kozu AI work: how many entries wait, the next try, the last problem, and Try now. */
function QueueRow() {
  const t = useTheme();
  const s = useSettings();
  const q = queueStatus(s.aiQueue);
  const mins = q.next ? Math.max(0, Math.round((q.next - Date.now()) / 60_000)) : 0;
  const line = q.waiting
    ? `${q.waiting} ${q.waiting === 1 ? "entry waits" : "entries wait"}${mins ? ` · next try in ${mins} min` : " · trying soon"}`
    : q.last?.ok ? `All sorted${q.last.done ? ` · ${q.last.done} last time` : ""}` : "Nothing waiting";
  return (
    <View style={{ marginTop: space.s, marginHorizontal: 4, gap: 6 }}>
      <T v="footnote" c="label2">{line}</T>
      {q.error ? <Notice>{q.error}</Notice> : null}
      {q.waiting ? <Button testID="ai-try-now" title="Try now" icon="sync" kind="secondary" small style={{ alignSelf: "flex-start" }} onPress={() => { haptic.tap(); kickAi().catch(() => {}); }} /> : null}
    </View>
  );
}

function TierBadge({ tier, best }: { tier: "free" | "paid" | "own"; best?: boolean }) {
  const t = useTheme();
  const look = best ? { bg: t.accentSoft, fg: t.accent, word: "Best start" }
    : tier === "free" ? { bg: t.dark ? "rgba(48,209,88,0.18)" : "rgba(52,199,89,0.14)", fg: t.green, word: "Free" }
    : tier === "own" ? { bg: t.fill, fg: t.label2, word: "Private" }
    : { bg: t.dark ? "rgba(255,159,10,0.18)" : "rgba(255,149,0,0.14)", fg: t.orange, word: "Paid" };
  return (
    <View style={{ paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: look.bg, alignItems: "center", justifyContent: "center" }}>
      <T v="caption" style={{ color: look.fg, fontFamily: font.semibold }}>{look.word}</T>
    </View>
  );
}

function Ai() {
  const t = useTheme();
  const s = useSettings();
  const [prov, setProv] = useState<ProviderId>(s.aiProvider || (s.aiUrl ? "ollama" : BEST_START));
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
  const [busy, setBusy] = useState(false);
  const needsUrl = prov === "ollama" || prov === "custom";
  // Before the key is checked: the suggestions. After: the provider's own live list, best first, so a model it
  // has retired never shows. The top few get a row; the rest are chips.
  const live = models.length ? rankModels(prov, models) : [];
  const tips: ModelTip[] = live.length
    ? live.slice(0, 4).map((id) => MODEL_TIPS[prov]?.find((m) => m.id === id) || { id, label: modelLabel(prov, id), kind: modelKind(prov, id), tier: modelTier(prov, id), note: id })
    : MODEL_TIPS[prov] || [];
  const more = live.slice(4, 44).sort((a, b) => Number(modelTier(prov, b) === "free") - Number(modelTier(prov, a) === "free"));

  const fieldsFor = (id: ProviderId, token?: string) => {
    const N = providerOf(id);
    return {
      url: id === "ollama" || id === "custom" ? (s.aiUrls || {})[id] || (s.aiProvider === id ? s.aiUrl : "") || "" : "",
      token: token ?? ((s.aiProvider === id ? s.aiToken : keys[id]) || ""),
      model: (s.aiModels || {})[id] || (s.aiProvider === id ? s.aiModel : "") || N.models[0] || "",
      vision: (s.aiProvider === id ? s.aiVisionModel : "") || N.vision || "",
    };
  };
  const pick = (id: ProviderId) => {
    haptic.tap();
    setProv(id);
    setModels([]);
    setState("");
    setAi(fieldsFor(id));
  };

  const test = async (id: ProviderId, f: typeof ai) => {
    const url = id === "ollama" || id === "custom" ? f.url : "";
    const cfg = { provider: id, url, token: f.token, model: f.model, visionModel: f.vision || undefined };
    saveSettings({ aiProvider: id, aiUrl: url, aiToken: f.token, aiModel: f.model, aiVisionModel: f.vision, aiKeys: { ...keys, [id]: f.token }, aiModels: { ...(s.aiModels || {}), [id]: f.model }, aiUrls: url ? { ...(s.aiUrls || {}), [id]: url } : s.aiUrls });
    if (url === "" && (id === "ollama" || id === "custom")) return setState("Add the server address first");
    if (id !== "ollama" && id !== "custom" && !f.token) return setState("Paste the key first");
    setBusy(true);
    setState("Checking the key…");
    try {
      const r = await testAi(cfg);
      setModels(r.models);
      if (r.models.length) saveSettings({ aiLive: { ...(s.aiLive || {}), [id]: r.models } });
      const ranked = rankModels(id, r.models);
      // The saved model is gone (or none yet): use the best one the provider has now.
      if (ranked.length && (!f.model || !r.models.includes(f.model))) {
        const model = ranked[0];
        const vision = f.vision && r.models.includes(f.vision) ? f.vision : pickVision(id, r.models);
        setAi({ ...f, model, vision });
        saveSettings({ aiModel: model, aiVisionModel: vision, aiModels: { ...(s.aiModels || {}), [id]: model } });
        setState(`Connected · ${modelLabel(id, model)}`);
      } else setState("Connected");
      haptic.success();
    } catch (e: any) {
      setState(e.message);
    } finally {
      setBusy(false);
    }
  };

  // Paste a key: Kozu knows the provider from its first letters, switches to it and checks the key at once.
  const onKey = (v: string) => {
    const key = v.trim();
    const found = detectProvider(key);
    if (found && found !== prov && !needsUrl) {
      const f = fieldsFor(found, key);
      setProv(found);
      setModels([]);
      setAi(f);
      toast(`${providerOf(found).name.replace(/ \(.*\)/, "")} key`);
      if (key.length >= 30) test(found, f);
      return;
    }
    const f = { ...ai, token: key };
    setAi(f);
    if (found && key.length >= 30 && key !== ai.token && v.length - ai.token.length > 10) test(prov, f); // pasted, not typed
  };

  const choose = (m: string) => {
    haptic.tap();
    const f = { ...ai, model: m, vision: modelKind(prov, m) === "photos" ? m : ai.vision };
    setAi(f);
    // Always remembered for this provider. It becomes the one in use when this provider is (or can be) connected:
    // before, a tap only counted after "Connected" showed, so picking a model often seemed to do nothing.
    const ready = needsUrl ? !!f.url : !!f.token;
    if (s.aiProvider === prov || ready) {
      const url = needsUrl ? f.url : "";
      saveSettings({ aiProvider: prov, aiUrl: url, aiToken: f.token, aiModel: m, aiVisionModel: f.vision, aiKeys: { ...keys, [prov]: f.token }, aiModels: { ...(s.aiModels || {}), [prov]: m }, aiUrls: url ? { ...(s.aiUrls || {}), [prov]: url } : s.aiUrls });
      setState(`Connected · ${modelLabel(prov, m)}`);
    } else {
      saveSettings({ aiModels: { ...(s.aiModels || {}), [prov]: m } });
      setState(needsUrl ? "Add the server address first" : "Paste the key first");
    }
  };

  // Up to four: the fast ones first. A provider with one model has nothing to choose.
  const ids4fast = quickModels(prov, undefined, (s.aiLive || {})[prov], 8).sort((a, b) => Number(modelKind(prov, b) === "fast") - Number(modelKind(prov, a) === "fast")).slice(0, 4);
  const groups: [string, ProviderId[]][] = [
    ["Free to start", PROVIDERS.filter((x) => TIER[x.id] === "free").map((x) => x.id)],
    ["Paid", PROVIDERS.filter((x) => TIER[x.id] === "paid").map((x) => x.id)],
    ["Your own", PROVIDERS.filter((x) => TIER[x.id] === "own").map((x) => x.id)],
  ];
  const ok = state.startsWith("Connected");

  return (
    <>
      <Section title="Connect">
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: space.m }}>
            <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
              <Icon name={needsUrl ? "laptop" : "ask"} size={20} color={t.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="headline" lines={1}>{P.name}</T>
              <T v="caption" c="label3" lines={2}>{P.note}</T>
            </View>
            <TierBadge tier={TIER[prov]} best={prov === BEST_START} />
          </View>
          {needsUrl ? <Field label="Server address" placeholder={prov === "ollama" ? "https://ai.example.com" : "https://host/v1"} autoCapitalize="none" keyboardType="url" value={ai.url} onChangeText={(v) => setAi((a) => ({ ...a, url: v.trim() }))} /> : null}
          <Field testID="ai-key" label={prov === "ollama" ? "Token" : "API key"} placeholder={needsUrl ? P.keyHint : "Paste a key: Groq, Gemini, OpenAI, Claude…"} secureTextEntry autoCapitalize="none" autoCorrect={false} value={ai.token} onChangeText={onKey} />
          {P.keyUrl ? (
            <Press onPress={() => Linking.openURL(P.keyUrl!).catch(() => toast("Could not open the link", { error: true }))} style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: space.m, minHeight: 32 }}>
              <Icon name="out" size={16} color={t.accent} />
              <T v="footnote" c="accent">{TIER[prov] === "free" ? `Get a free ${P.name.replace(/ \(.*\)/, "")} key` : `Get a ${P.name.replace(/ \(.*\)/, "")} key`}</T>
            </Press>
          ) : null}
          <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
            <Button testID="ai-save" title={ok ? "Check again" : "Save and check"} small loading={busy} onPress={() => test(prov, ai)} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
              {ok ? <Icon name="checkCircle" size={18} color={t.green} /> : null}
              <T v="footnote" c={ok ? "green" : "label2"} style={{ flex: 1 }} lines={3}>{state}</T>
            </View>
          </View>
        </Card>
        <T v="footnote" c="label3" style={{ marginTop: space.s, marginHorizontal: 4 }}>
          {needsUrl ? "Stays on your own server." : `What you ask Kozu AI goes to ${P.name}, with numbers masked. Passwords, card and ID numbers never do.`} Keys are kept encrypted in Kozu.
        </T>
      </Section>

      <Section title="Model">
        <Card pad={false}>
          {tips.map((m, i) => (
            <Row key={m.id} testID={`ai-m-${m.id}`} icon={KIND_ICON[m.kind]} tint={m.kind === "fast" ? t.orange : m.kind === "photos" ? t.blue : t.purple}
              title={m.label} sub={`${KIND_WORD[m.kind]} · ${m.note}`} last={i === tips.length - 1 && !more.length}
              right={<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><TierBadge tier={m.tier} />{ai.model === m.id ? <Icon name="check" size={20} color={t.accent} /> : <View style={{ width: 20 }} />}</View>}
              onPress={() => choose(m.id)} />
          ))}
          {more.length ? (
            <View style={{ padding: space.m, gap: 8 }}>
              <T v="footnote" c="label2">More from {P.name.replace(/ \(.*\)/, "")}</T>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {more.map((m) => {
                  const short = m.length > 30 ? m.slice(0, 29) + "…" : m;
                  return <Chip key={m} label={modelTier(prov, m) === "free" && prov === "openrouter" ? `${short} · free` : short} active={ai.model === m} onPress={() => choose(m)} />;
                })}
              </ScrollView>
            </View>
          ) : null}
          {!tips.length && !more.length ? <View style={{ padding: space.m }}><T v="footnote" c="label3">Check the connection to see this server's models.</T></View> : null}
        </Card>
        <View style={{ marginTop: space.m }}>
          <Card>
            <Field label="Model name" placeholder="Any model this provider has" autoCapitalize="none" autoCorrect={false} value={ai.model} onChangeText={(v) => setAi((a) => ({ ...a, model: v.trim() }))} />
            <Field label="Model for photos" placeholder="Same as above" autoCapitalize="none" autoCorrect={false} value={ai.vision} onChangeText={(v) => setAi((a) => ({ ...a, vision: v.trim() }))} />
          </Card>
        </View>
      </Section>

      {ids4fast.length > 1 ? (
        <Section title="Quick jobs">
          <Card>
            <T v="footnote" c="label2" style={{ marginBottom: 8 }}>For small jobs. Pick a fast one.</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Chip testID="ai-fast-same" label="Same model" active={!(s.aiFast || {})[prov]} onPress={() => { haptic.tap(); saveSettings({ aiFast: { ...(s.aiFast || {}), [prov]: "" } }); }} />
              {ids4fast.map((m) => <Chip key={m} testID={`ai-fast-${m}`} label={modelLabel(prov, m)} active={(s.aiFast || {})[prov] === m} onPress={() => { haptic.tap(); saveSettings({ aiFast: { ...(s.aiFast || {}), [prov]: m } }); }} />)}
            </View>
          </Card>
        </Section>
      ) : null}

      {groups.map(([title, ids]) => (
        <Section key={title} title={title}>
          <Card pad={false}>
            {ids.map((id, i) => {
              const x = providerOf(id);
              const saved = !!keys[id] || !!(s.aiUrls || {})[id];
              return (
                <Row key={id} testID={`ai-p-${id}`} icon={TIER[id] === "own" ? "laptop" : "globe"} tint={TIER[id] === "free" ? t.green : TIER[id] === "paid" ? t.orange : t.label2}
                  title={x.name} sub={saved ? `Key saved · ${x.note}` : x.note} last={i === ids.length - 1}
                  right={<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{id === BEST_START ? <TierBadge tier="free" best /> : null}{prov === id ? <Icon name="check" size={20} color={t.accent} /> : <View style={{ width: 20 }} />}</View>}
                  onPress={() => pick(id)} />
              );
            })}
          </Card>
        </Section>
      ))}

      <Section title="">
        <Card pad={false}>
          <Row icon="bolt" tint={t.purple} title="Tidy by itself" sub="While Kozu is open" right={<Toggle testID="ai-auto" value={!!s.aiAuto} onValueChange={(v) => { saveSettings({ aiAuto: v }); }} />} />
          <Row icon="star" tint={t.orange} title="Think longer" sub="Better answers, a little slower" last right={<Toggle value={!!s.aiThink} onValueChange={(v) => { saveSettings({ aiThink: v }); }} />} />
        </Card>
        {s.aiAuto ? <QueueRow /> : null}
      </Section>
      {s.aiMemory?.length ? (
        <Section title="Kozu AI remembers">
          <Card pad={false}>
            {s.aiMemory.map((x, i) => (
              <Row key={x} title={<T v="callout">{x}</T>} last={i === s.aiMemory!.length - 1}
                right={<IconButton icon="close" label={`Forget: ${x}`} size={44} bg="transparent" onPress={() => { const before = s.aiMemory; saveSettings({ aiMemory: before!.filter((y) => y !== x) }); toast("Forgotten", { action: { label: "Undo", run: () => void saveSettings({ aiMemory: before }) } }); }} />} />
            ))}
          </Card>
        </Section>
      ) : null}
    </>
  );
}

function AutoFill() {
  const t = useTheme();
  const s = useSettings();
  const accounts = useAccounts();
  const txns = useTxns();
  const mailOn = useMailOn(), boxes = useMailBoxes();
  const reminderSwitch = (key: "remindClose" | "remindExpiry" | "diaryRemind" | "remindBills") => async (v: boolean) => {
    if (v && !(await notifyAllowed(true))) return toast("Notifications are off for Kozu.", { error: true });
    saveSettings({ [key]: v });
  };
  return (
    <>
      <Section title="Auto-fill">
        <Card pad={false}>
          {autofillSupported() ? (
            <Row testID="set-pw-autofill" icon="lock" tint={t.blue} title="Fill passwords in apps" sub={autofillOn() ? "Kozu fills and saves logins" : "Takes the place of Google's autofill"}
              right={autofillOn() ? "On" : "Turn on"} rightColor={autofillOn() ? "label3" : "accent"} chevron
              onPress={() => { haptic.tap(); away(async () => openAutofillSettings()); }} />
          ) : null}
          <Row icon="sms" tint={t.green} title={(s.currency || "INR") === "INR" ? "Bank and UPI messages" : "Indian bank SMS"} sub="On this phone only. OTPs ignored." right={
            <Toggle testID="sms-switch" value={!!s.smsOn} onValueChange={async (v) => {
              if (v && !(await smsPermission())) return toast("SMS permission is off for Kozu.", { error: true });
              saveSettings({ smsOn: v, smsSince: s.smsSince || Date.now() - 3 * 86400_000 });
              if (!v && s.smsAlerts) { saveSettings({ smsAlerts: false }); setSmsAlerts(false); }
              if (v) setTimeout(() => checkSms({ ...s, smsOn: true }, accounts, txns).then((n) => n && toast(`${n} found in messages`)), 100);
            }} />} />
          {mailOn ? <Row testID="set-mail" icon="envelope" tint={t.blue} title="Bank mail" sub="Card bills from your Gmail, read on this phone" right={boxes.length ? String(boxes.length) : "Off"} rightColor="label3" chevron onPress={() => router.push("/mail")} /> : null}
          {s.smsOn ? (
            <Row icon="bell" tint={t.orange} title="Alert me for new ones" sub="Amount only, hidden on the lock screen" right={
              <Toggle testID="sms-alert-switch" value={!!s.smsAlerts} onValueChange={async (v) => {
                if (v && !(await notifyAllowed(true))) return toast("Notifications are off for Kozu.", { error: true });
                saveSettings({ smsAlerts: v });
                setSmsAlerts(v);
              }} />} />
          ) : null}
          <Row icon="mic" tint={t.purple} title="Voice language" last right={
            <View style={{ flexDirection: "row", gap: 4 }}>
              {([["en-IN", "EN"], ["hi-IN", "हि"], ["gu-IN", "ગુ"]] as const).map(([c, l]) => <Chip key={c} label={l} active={(s.voiceLang || "en-IN") === c} onPress={() => saveSettings({ voiceLang: c })} />)}
            </View>} />
        </Card>
      </Section>
      <PayApps />
      <Section title="Reminders">
        <Card pad={false}>
          <Row icon="bell" tint={t.orange} title="Close the book each night" right={<Toggle testID="close-switch" value={s.remindClose !== false} onValueChange={reminderSwitch("remindClose")} />} />
          {s.remindClose !== false ? (
            <Row icon="clock" tint={t.label2} title="At" right={
              <View style={{ flexDirection: "row", gap: 4 }}>
                {["20:00", "21:00", "22:00", "23:00"].map((h) => <Chip key={h} label={String(Number(h.slice(0, 2)) - 12) + " pm"} active={(s.closeAt || "21:00") === h} onPress={() => saveSettings({ closeAt: h })} />)}
              </View>} />
          ) : null}
          <Row icon="diary" tint={t.accent} title="Diary in the evening" sub="A nudge to write" right={<Toggle testID="diary-remind" value={!!s.diaryRemind} onValueChange={reminderSwitch("diaryRemind")} />} />
          {s.diaryRemind ? (
            <Row icon="clock" tint={t.label2} title="At" right={
              <View style={{ flexDirection: "row", gap: 4 }}>
                {["20:30", "21:30", "22:30"].map((h) => <Chip key={h} label={`${Number(h.slice(0, 2)) - 12}:${h.slice(3)} pm`} active={(s.diaryAt || "21:30") === h} onPress={() => saveSettings({ diaryAt: h })} />)}
              </View>} />
          ) : null}
          {inIndia() ? <Row icon="receipt" tint={t.accent} title="Card bills" sub="3 days before, 1 day before and on the day" right={<Toggle testID="bills-remind" value={s.remindBills !== false} onValueChange={reminderSwitch("remindBills")} />} /> : null}
          <Row icon="calendar" tint={t.red} title="Cards and IDs expiring" sub="30 and 7 days before" last right={<Toggle value={s.remindExpiry !== false} onValueChange={reminderSwitch("remindExpiry")} />} />
        </Card>
        <Field label="Your name (on reminders you send)" value={s.name || ""} onChangeText={(v) => saveSettings({ name: v })} style={{ marginTop: space.m }} />
      </Section>
    </>
  );
}

/** Payment app notifications: pick the apps, then Android's own permission. */
function PayApps() {
  const t = useTheme();
  const s = useSettings();
  const [apps, setApps] = useState<{ id: string; name: string }[]>([]);
  const [ok, setOk] = useState(noticeAccess());
  const picked = s.noticeApps || [];
  useEffect(() => {
    payApps().then(setApps).catch(() => {});
    // Back from Android's settings: show whether it was allowed.
    const sub = AppState.addEventListener("change", (x) => { if (x === "active") setOk(noticeAccess()); });
    return () => sub.remove();
  }, []);
  if (!noticesSupported() || !apps.length) return null;
  const allow = () => away(async () => { if (!openNoticeAccess()) toast("Open Android Settings › Notification access and allow Kozu.", { error: true }); });
  const flip = async (id: string, on: boolean) => {
    const next = on ? [...picked, id] : picked.filter((x) => x !== id);
    try { await setNoticeApps(next); await saveSettings({ noticeApps: next }); } catch (e) { return toast(friendlyError(e), { error: true }); }
    if (on && !noticeAccess()) allow();
  };
  return (
    <Section title="Payment apps">
      <Card pad={false}>
        {apps.map((a, i) => <Row key={a.id} testID={`pay-${a.id}`} icon="wallet" tint={t.blue} title={a.name} last={i === apps.length - 1 && !(picked.length && !ok)} right={<Toggle value={picked.includes(a.id)} onValueChange={(v) => void flip(a.id, v)} />} />)}
        {picked.length && !ok ? <Row testID="pay-allow" icon="bell" tint={t.orange} title="Allow notification access" chevron last onPress={allow} /> : null}
      </Card>
      <T v="footnote" c="label3" style={{ marginTop: 8, marginHorizontal: 4 }}>
        Kozu reads payments from these apps' notifications, on this phone only. Codes and offers are dropped.{picked.length && !ok ? " Switch greyed out? Open App info › ⋮ › Allow restricted settings, then try again." : ""}
      </T>
      {picked.length && !ok ? <Button small kind="plain" title="App info" style={{ alignSelf: "flex-start" }} onPress={() => away(() => Linking.openSettings()).catch(() => {})} /> : null}
    </Section>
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
              <Button title="Sync now" icon="sync" small onPress={async () => { try { await syncNow(); toast("Synced"); } catch (e: any) { toast(friendlyError(e), { error: true }); } refresh(); }} />
              <Button title="Copy link code" icon="copy" kind="secondary" small onPress={async () => { try { const c = await linkCode(); if (c) await copySecret("Link code", c); } catch (e) { toast(friendlyError(e, "Could not make a link code. Try again."), { error: true }); } }} />
              <Button title="Turn off" kind="secondary" small onPress={async () => { try { await disableSync(); toast("Sync is off"); } catch (e) { toast(friendlyError(e, "Could not turn sync off. Try again."), { error: true }); } refresh(); }} />
            </View>
            <WebAccess url={sync.url} />
          </>
        ) : (
          <>
            <T v="sub" c="label2" style={{ marginBottom: space.m }}>Only encrypted data leaves the phone. The server can't read it.</T>
            <Field label="Server" autoCapitalize="none" value={server} onChangeText={setServer} />
            <Field label="Invite code (if asked)" autoCapitalize="none" value={invite} onChangeText={setInvite} />
            <Button testID="sync-on" title="Turn on sync" icon="cloud" small style={{ alignSelf: "flex-start" }} onPress={async () => {
              try { await enableSync(server.trim(), invite.trim()); toast("Sync is on"); } catch (e: any) { toast(friendlyError(e), { error: true }); }
              refresh();
            }} />
          </>
        )}
      </Card>
    </Section>
  );
}

/** Kozu on the web (your server's own web app): link a browser by scanning its code, the login code for two-step
 *  login (no authenticator app needed), and the browsers that stay signed in, each removable. */
function WebAccess({ url }: { url: string }) {
  const t = useTheme();
  const [code, setCode] = useState<{ code: string; left: number } | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [list, setList] = useState<Browser[] | null>(null);
  const load = () => browsers().then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!showCode) return;
    const tick = () => loginCode().then(setCode).catch(() => setCode(null));
    tick();
    const h = setInterval(tick, 1000);
    const off = setTimeout(() => setShowCode(false), 60_000); // hide again after a minute
    return () => { clearInterval(h); clearTimeout(off); };
  }, [showCode]);
  return (
    <View style={{ marginTop: space.l, gap: space.s }}>
      <T v="footnote" c="label2">Kozu on the web: {url.replace(/^https?:\/\//, "")}</T>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Button testID="link-browser" title="Link a browser" icon="qr" small onPress={() => router.push({ pathname: "/qr", params: { mode: "pair" } })} />
        <Button testID="login-code" title={showCode ? "Hide code" : "Login code"} icon="lock" kind="secondary" small onPress={async () => {
          if (showCode) return setShowCode(false);
          if (!(await loginCode())) return toast("Two-step login is off, so no code is needed.");
          if (await verifyUser("Show the login code")) setShowCode(true);
        }} />
      </View>
      <Row testID="shared-links" icon="link" tint={t.accent} title="Shared links" chevron last onPress={() => router.push("/shares")} />
      {showCode && code ? (
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
          <T v="title" num style={{ letterSpacing: 4 }}>{code.code.slice(0, 3)} {code.code.slice(3)}</T>
          <T v="caption" c="label3">{code.left}s</T>
        </View>
      ) : null}
      {list?.length ? (
        <View style={{ marginTop: 4 }}>
          <T v="caption" c="label2" style={{ marginBottom: 4 }}>Signed-in browsers</T>
          {list.map((b) => (
            <View key={b.id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8, borderTopWidth: 0.5, borderColor: t.sep }}>
              <View style={{ flex: 1 }}>
                <T v="callout">{b.label}</T>
                <T v="caption" c="label3">Last used {new Date(b.lastSeen).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</T>
              </View>
              <Button title="Remove" kind="secondary" small onPress={async () => {
                try { await removeBrowser(b.id); toast("Browser signed out"); load(); } catch (e) { toast(friendlyError(e), { error: true }); }
              }} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Data() {
  const binCount = useVault((v) => Object.keys(v.data.bin).length);
  const t = useTheme();
  return (
    <Section title="">
      <Card pad={false}>
          <Row tile testID="set-bin" icon="trash" tint="#8E8E93" title="Recycle bin" right={binCount ? String(binCount) : undefined} rightColor="label3" chevron onPress={() => router.push("/bin")} />
        <Row testID="set-import-statement" icon="download" tint={t.green} title="Match a bank statement" sub="CSV: find what is missing" chevron onPress={() => router.push("/import-statement")} />
        <Row icon="download" tint={t.blue} title="Encrypted backup" sub="Opens only with your password" chevron onPress={async () => {
          // Only ciphertext and the password-wrapped key go in; there is no plain export of anything.
          if (!(await verifyUser("Make a backup"))) return;
          let f: File | undefined;
          try {
            const rows = forBackup(await getStore().all());
            f = new File(Paths.cache, `kosh-backup-${new Date().toISOString().slice(0, 10)}.kosh`);
            f.write(JSON.stringify({ format: "kosh-backup-1", keyinfo: await keyInfo(), rows }));
            await away(() => Sharing.shareAsync(f!.uri, { mimeType: "application/octet-stream", dialogTitle: "Save backup" }));
          } catch (e) {
            toast(friendlyError(e, "Could not make the backup. Try again."), { error: true });
          } finally { const g = f; if (g) setTimeout(() => { try { g.delete(); } catch {} }, 60_000); }
        }} />
        <Row icon="checkCircle" tint={t.green} title="Check data" chevron last onPress={async () => {
          const r = await integrity().catch(() => null);
          if (!r) return toast("Could not check the data. Try again.", { error: true });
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
        <T v="footnote" c="label2" style={{ marginTop: 4 }}>Deletes everything in Kozu from this phone, and its keys. It cannot be undone. Make a backup first.</T>
        {open ? (
          <View style={{ marginTop: space.m, gap: space.s }}>
            <Field testID="erase-word" label="Type ERASE to confirm" value={word} onChangeText={setWord} autoCapitalize="characters" autoCorrect={false} autoFocus />
            <Button testID="erase-go" title="Erase this phone" kind="danger" icon="trash" disabled={!ok} loading={busy} onPress={async () => {
              setBusy(true);
              await disableBiometric().catch(() => {});
              await disableSync().catch(() => {});
              try { await useVault.getState().eraseEverything(); }
              catch (e) { setBusy(false); return toast(friendlyError(e, "Could not erase. Try again."), { error: true }); }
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
          <Progress value={p} label="Download" style={{ marginTop: space.m }} />
        ) : null}
        <View style={{ marginTop: space.m }}>
          {rel ? (
            <Button testID="update-install" title={p !== null ? `Downloading ${Math.round(p * 100)}%` : "Update now"} icon="download" disabled={p !== null} onPress={async () => {
              setP(0);
              try { await installUpdate(rel, setP); } catch (e: any) { toast(friendlyError(e, "Update failed"), { error: true }); } finally { setP(null); }
            }} />
          ) : (
            <Button testID="update-check" title="Check now" kind="secondary" icon="sync" loading={checking} onPress={() => check(true)} />
          )}
        </View>
      </Card>
      <T v="footnote" c="label3" style={{ marginTop: space.m, marginHorizontal: 4 }}>Android asks once to allow installs from Kozu.</T>
    </Section>
  );
}
