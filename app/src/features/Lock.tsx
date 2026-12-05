// First run, unlock, recovery and joining from another phone.
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View, type TextInputInstance } from "react-native";
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { strength } from "../lib/crypto";
import { biometricAvailable, biometricEnabled, biometricKey } from "../lib/biometric";
import { joinVault, parseLinkCode } from "../lib/sync";
import { useVault } from "../lib/vault";
import { Icon } from "../ui/Icon";
import { Loader, Logo } from "../ui/Logo";
import { Button, Field, T, haptic } from "../ui/kit";
import { font, radius, space, useTheme } from "../ui/theme";

type Mode = "welcome" | "create" | "unlock" | "recover" | "join";

export default function Lock() {
  const status = useVault((s) => s.status);
  const [mode, setMode] = useState<Mode>("welcome");
  useEffect(() => {
    if (status === "locked") setMode("unlock");
    if (status === "new") setMode("welcome");
  }, [status]);
  if (status === "loading") return <View style={{ flex: 1, backgroundColor: "transparent" }}><Loader /></View>;
  if (status === "code") return <Shell><CodeStep onRecover={() => { useVault.getState().cancelCode(); setMode("recover"); }} /></Shell>;
  return (
    <Shell>
      {mode === "welcome" && <Welcome onCreate={() => setMode("create")} onJoin={() => setMode("join")} />}
      {mode === "create" && <Create onBack={() => setMode("welcome")} />}
      {mode === "unlock" && <Unlock onRecover={() => setMode("recover")} />}
      {mode === "recover" && <Recover onBack={() => setMode("unlock")} />}
      {mode === "join" && <Join onBack={() => setMode("welcome")} onJoined={() => useVault.getState().init()} />}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardAwareScrollView bottomOffset={150} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24, paddingHorizontal: 24 }}>
        {children}
      </KeyboardAwareScrollView>
    </View>
  );
}

let devOpened = false;

export function Mark({ size = 72 }: { size?: number }) {
  return <Logo size={size} animate />;
}

function Welcome({ onCreate, onJoin }: { onCreate: () => void; onJoin: () => void }) {
  const t = useTheme();
  const points: [Parameters<typeof Icon>[0]["name"], string, string][] = [
    ["today", "Money diary", "Speak or write your day. Kozu books it."],
    ["wallet", "Wallet", "Cards and IDs, scanned and filled for you."],
    ["lock", "Only yours", "Encrypted on this phone. No one else can read it."],
  ];
  return (
    <View style={{ flex: 1, justifyContent: "space-between" }}>
      <Animated.View entering={FadeIn.duration(400)} style={{ gap: 18 }}>
        <Mark />
        <T v="hero" style={{ marginTop: 12 }}>Kozu</T>
        <View style={{ gap: 22, marginTop: 18 }}>
          {points.map(([icon, title, sub], i) => (
            <Animated.View key={title} entering={FadeInDown.delay(120 + i * 70).duration(350)} style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
                <Icon name={icon} size={22} color={t.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <T v="headline">{title}</T>
                <T v="sub" c="label2">{sub}</T>
              </View>
            </Animated.View>
          ))}
        </View>
      </Animated.View>
      <View style={{ gap: 10, marginTop: 40 }}>
        <Button testID="setup" title="Set up Kozu" onPress={onCreate} />
        <Button testID="join" title="I use Kozu on another phone" kind="plain" onPress={onJoin} />
      </View>
    </View>
  );
}

function Progress({ p }: { p: number }) {
  const t = useTheme();
  return (
    <View style={{ height: 4, borderRadius: 2, backgroundColor: t.fill, overflow: "hidden", marginTop: 12 }}>
      <View style={{ width: `${Math.round(p * 100)}%`, height: 4, backgroundColor: t.accent }} />
    </View>
  );
}

function Create({ onBack }: { onBack: () => void }) {
  const t = useTheme();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [p, setP] = useState(0);
  const [err, setErr] = useState("");
  const s = strength(pw);
  const ok = pw.length >= 10 && pw === pw2;
  const go = async () => {
    if (!ok) return;
    setBusy(true);
    setErr("");
    try {
      await useVault.getState().createVault(pw, setP);
      haptic.success();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1 }}>
      <Back onPress={onBack} />
      <T v="largeTitle" style={{ marginTop: 16 }}>Master password</T>
      <T v="sub" c="label2" style={{ marginTop: 6, marginBottom: 24 }}>It opens your vault. Kozu cannot reset it.</T>
      <Field testID="pw" placeholder="At least 10 characters" secureTextEntry value={pw} onChangeText={setPw} autoFocus autoCapitalize="none" />
      <View style={{ flexDirection: "row", gap: 6, marginTop: -4, marginBottom: 14, paddingHorizontal: 4 }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < s ? [t.red, t.orange, t.green, t.green][s - 1] : t.fill }} />
        ))}
      </View>
      <Field testID="pw2" placeholder="Type it again" secureTextEntry value={pw2} onChangeText={setPw2} autoCapitalize="none" onSubmitEditing={go} />
      {pw2.length > 0 && pw !== pw2 ? <T v="footnote" c="red" style={{ marginLeft: 4 }}>The two don't match.</T> : null}
      {err ? <T v="footnote" c="red">{err}</T> : null}
      <View style={{ flex: 1 }} />
      {busy ? <Progress p={p} /> : null}
      <Button testID="create" title={busy ? "Locking it up…" : "Create vault"} onPress={go} disabled={!ok || busy} style={{ marginTop: 16 }} />
    </View>
  );
}

function Shake({ n, children }: { n: number; children: React.ReactNode }) {
  const x = useSharedValue(0);
  useEffect(() => {
    if (n) x.set(withSequence(withTiming(-10, { duration: 50 }), withTiming(10, { duration: 50 }), withTiming(-6, { duration: 50 }), withTiming(0, { duration: 50 })));
  }, [n]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return <Animated.View style={a}>{children}</Animated.View>;
}

function Unlock({ onRecover }: { onRecover: () => void }) {
  const t = useTheme();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [p, setP] = useState(0);
  const [bad, setBad] = useState(0);
  const [wait, setWait] = useState("");
  const [bio, setBio] = useState(false);
  const input = useRef<TextInputInstance>(null);
  const tryBio = async () => {
    const key = await biometricKey();
    if (!key) return input.current?.focus();
    try {
      await useVault.getState().unlockKey(key);
      haptic.success();
    } catch {
      input.current?.focus();
    }
  };
  useEffect(() => {
    // Debug builds only: EXPO_PUBLIC_DEV_PASSWORD (given to Metro) opens the vault by itself, so the
    // emulator can be screenshotted and tested without typing. Release bundles drop this branch.
    const dev = __DEV__ ? process.env.EXPO_PUBLIC_DEV_PASSWORD : undefined;
    // Once per app start: after "Lock now" it stays locked, so the lock screen itself can be tested.
    if (dev && !devOpened) { devOpened = true; useVault.getState().unlockPassword(dev).catch(() => {}); return; }
    (async () => {
      const on = (await biometricEnabled()) && (await biometricAvailable());
      setBio(on);
      if (on) tryBio();
    })();
  }, []);
  const go = async () => {
    if (!pw) return;
    setBusy(true);
    try {
      await useVault.getState().unlockPassword(pw, setP);
      haptic.success();
    } catch (e: any) {
      haptic.error();
      setWait(e?.code === "wait" ? e.message : "");
      setBad((b) => b + 1);
      setBusy(false);
      setP(0);
    }
  };
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <View style={{ flex: 1, minHeight: 160, justifyContent: "center" }}>
        {busy ? <Logo size={88} loading /> : <Mark size={88} />}
      </View>
      <View style={{ alignSelf: "stretch" }}>
        <Shake n={bad}>
          <Field testID="unlock-pw" ref={input} placeholder="Master password" secureTextEntry value={pw} onChangeText={setPw} onSubmitEditing={go} autoCapitalize="none" returnKeyType="go" />
        </Shake>
        {bad ? <T testID="wrong" v="footnote" c="red" style={{ marginLeft: 4, marginTop: -4 }}>{wait || "Wrong password. Try again."}</T> : null}
        <Button testID="unlock" title={busy ? "Opening…" : "Unlock"} onPress={go} disabled={!pw || busy} style={{ marginTop: 14 }} />
        {bio ? <Button title="Use fingerprint" kind="secondary" icon="fingerprint" onPress={tryBio} style={{ marginTop: 10 }} /> : null}
        <Button title="Forgot password?" kind="plain" onPress={onRecover} style={{ marginTop: 6 }} />
      </View>
    </View>
  );
}

function Recover({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      await useVault.getState().unlockRecovery(code, pw);
      haptic.success();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1 }}>
      <Back onPress={onBack} />
      <T v="largeTitle" style={{ marginTop: 16 }}>Recovery key</T>
      <T v="sub" c="label2" style={{ marginTop: 6, marginBottom: 24 }}>The 40 letters and numbers you saved. Then choose a new password. You get a new recovery key after.</T>
      <Field placeholder="XXXXX-XXXXX-…" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} multiline style={{ fontFamily: "monospace", minHeight: 80 }} />
      <Field placeholder="New master password" secureTextEntry value={pw} onChangeText={setPw} autoCapitalize="none" />
      {err ? <T v="footnote" c="red">{err}</T> : null}
      <View style={{ flex: 1 }} />
      <Button title={busy ? "Opening…" : "Open vault"} onPress={go} disabled={code.length < 40 || pw.length < 10 || busy} />
    </View>
  );
}

/** Two-step login: after the right password, the authenticator code (every 14 days on this phone). */
function CodeStep({ onRecover }: { onRecover: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (c = code) => {
    setBusy(true);
    setErr("");
    try {
      await useVault.getState().unlockCode(c);
      haptic.success();
    } catch (e: any) {
      haptic.error();
      setErr(e.message);
      setCode("");
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1 }}>
      <Back onPress={() => useVault.getState().cancelCode()} />
      <T v="largeTitle" style={{ marginTop: 16 }}>Authenticator code</T>
      <T v="sub" c="label2" style={{ marginTop: 6, marginBottom: 24 }}>Two-step login is on. Enter the 6-digit code your authenticator app shows for Kozu.</T>
      <Field testID="otp-code" placeholder="000000" keyboardType="number-pad" maxLength={6} big autoFocus value={code}
        onChangeText={(v) => { const d = v.replace(/\D/g, "").slice(0, 6); setCode(d); if (d.length === 6 && !busy) go(d); }} />
      {err ? <T v="footnote" c="red">{err}</T> : null}
      <T v="footnote" c="accent" onPress={onRecover} style={{ marginTop: 12 }}>Lost your authenticator? Use the recovery key</T>
      <View style={{ flex: 1 }} />
      <Button testID="otp-go" title={busy ? "Checking…" : "Open vault"} onPress={() => go()} disabled={code.length < 6 || busy} />
    </View>
  );
}

function Join({ onBack, onJoined }: { onBack: () => void; onJoined: () => void }) {
  const [code, setCode] = useState("");
  const [otp, setOtp] = useState("");
  const [needOtp, setNeedOtp] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    const link = parseLinkCode(code);
    if (!link) return setErr("That is not a Kozu link code. Find it in Settings › Sync on your other phone.");
    setBusy(true);
    try {
      await joinVault(link.url, link.vaultId, link.join, needOtp ? otp : undefined);
      onJoined();
    } catch (e: any) {
      if (e?.code === "need_code") setNeedOtp(true);
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1 }}>
      <Back onPress={onBack} />
      <T v="largeTitle" style={{ marginTop: 16 }}>Link this phone</T>
      <T v="sub" c="label2" style={{ marginTop: 6, marginBottom: 24 }}>On your other phone: Settings › Sync › Link a phone. Paste the code here, then unlock with your password.</T>
      <Field placeholder="kosh:https://…" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} multiline />
      {needOtp ? <Field testID="join-otp" label="Authenticator code" placeholder="000000" keyboardType="number-pad" maxLength={6} value={otp} onChangeText={(v) => setOtp(v.replace(/\D/g, ""))} /> : null}
      {err ? <T v="footnote" c="red">{err}</T> : null}
      <View style={{ flex: 1 }} />
      <Button title={busy ? "Linking…" : "Link"} onPress={go} disabled={!code || busy || (needOtp && otp.length < 6)} />
    </View>
  );
}

function Back({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <Button title="Back" kind="plain" icon="back" small onPress={onPress} style={{ alignSelf: "flex-start", marginLeft: -12, paddingHorizontal: 12 }} />
  );
}
