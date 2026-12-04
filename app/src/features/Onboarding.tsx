// First open after setup: what Kozu does with data (consent), the permissions it can use (each asked with the
// phone's own dialog, all optional), and how to switch on Kozu AI. Shown once; existing vaults skip it.
import { Camera } from "expo-camera";
import { router } from "expo-router";
import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";
import { useEffect, useState } from "react";
import { Linking, Modal, ScrollView, View } from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { biometricAvailable, biometricEnabled, enableBiometric } from "../lib/biometric";
import { smsPermission } from "../lib/capture";
import { saveSettings } from "../lib/hooks";
import { notifyAllowed } from "../lib/notify";
import { away } from "../lib/vault";
import { Icon, IconName } from "../ui/Icon";
import { Button, Card, T, haptic } from "../ui/kit";
import { radius, space, useTheme } from "../ui/theme";

const REPO = "https://github.com/AbraraliS/kozu/blob/main/";

type Perm = { id: string; icon: IconName; title: string; why: string; check: () => Promise<boolean>; ask: () => Promise<boolean> };

const PERMS: Perm[] = [
  { id: "sms", icon: "sms", title: "Bank messages", why: "Reads bank and UPI SMS on this phone to suggest entries. Never uploaded.", check: () => smsPermission(false), ask: () => smsPermission(true) },
  { id: "notify", icon: "bell", title: "Reminders", why: "Card expiry, monthly payments and bills due.", check: () => notifyAllowed(false), ask: () => notifyAllowed(true) },
  { id: "camera", icon: "camera", title: "Camera", why: "Scan cards, IDs, bills and QR codes.", check: async () => (await Camera.getCameraPermissionsAsync()).granted, ask: async () => (await away(() => Camera.requestCameraPermissionsAsync())).granted },
  { id: "mic", icon: "mic", title: "Microphone", why: "Speak your day instead of typing.", check: async () => (await ExpoSpeechRecognitionModule.getPermissionsAsync()).granted, ask: async () => (await away(() => ExpoSpeechRecognitionModule.requestPermissionsAsync())).granted },
  { id: "bio", icon: "fingerprint", title: "Fingerprint unlock", why: "Open Kozu with your finger instead of the password.", check: () => biometricEnabled(), ask: async () => { if (!(await biometricAvailable())) return false; await enableBiometric(); return true; } },
];

export default function Onboarding() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [on, setOn] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (step !== 1) return;
    (async () => {
      const r: Record<string, boolean> = {};
      for (const p of PERMS) r[p.id] = await p.check().catch(() => false);
      setOn(r);
    })();
  }, [step]);
  const finish = (ai: boolean) => {
    haptic.success();
    saveSettings({ onboarded: true, smsOn: on.sms || undefined });
    if (ai) setTimeout(() => router.push({ pathname: "/settings", params: { section: "ai" } }), 300);
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => { if (step > 0) setStep(step - 1); }} statusBarTranslucent>
      <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: insets.top + 28, paddingBottom: insets.bottom + 24 }}>
        <View style={{ flexDirection: "row", gap: 6, marginBottom: 28 }}>
          {[0, 1, 2].map((i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? t.accent : t.fill }} />)}
        </View>

        {step === 0 ? (
          <Animated.View key="s0" entering={FadeIn.duration(220)} style={{ flex: 1 }}>
            <T v="largeTitle">Your data stays yours</T>
            <View style={{ gap: 16, marginTop: 22, flex: 1 }}>
              {([
                ["lock", "Encrypted on this phone", "Everything is locked with your password before it is saved."],
                ["sync", "Sync is optional", "If you turn it on, only encrypted data leaves the phone."],
                ["ask", "Kozu AI is your choice", "Off until you pick one. Card numbers, IDs and passwords are never sent."],
                ["shield", "No ads, no tracking", "No accounts and no analytics. Open source."],
              ] as [IconName, string, string][]).map(([icon, title, sub], i) => (
                <Animated.View key={title} entering={FadeInDown.delay(60 + i * 50).duration(260)} style={{ flexDirection: "row", gap: 14 }}>
                  <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}><Icon name={icon} size={20} color={t.accent} /></View>
                  <View style={{ flex: 1 }}><T v="headline">{title}</T><T v="sub" c="label2">{sub}</T></View>
                </Animated.View>
              ))}
            </View>
            <T v="footnote" c="label2" style={{ marginTop: 20 }}>
              By continuing you agree to the <T v="footnote" c="accent" onPress={() => Linking.openURL(REPO + "TERMS.md")}>Terms</T> and have read the <T v="footnote" c="accent" onPress={() => Linking.openURL(REPO + "PRIVACY.md")}>Privacy policy</T>. Kozu comes as is, with no warranty.
            </T>
            <Button testID="onboard-agree" title="Agree and continue" style={{ marginTop: 16 }} onPress={() => { haptic.tap(); setStep(1); }} />
          </Animated.View>
        ) : step === 1 ? (
          <Animated.View key="s1" entering={FadeIn.duration(220)} style={{ flex: 1 }}>
            <T v="largeTitle">Allow what you want</T>
            <T v="sub" c="label2" style={{ marginTop: 6 }}>All optional. You can change these later in Settings.</T>
            <Card style={{ marginTop: 22, gap: 4, paddingVertical: 6 }}>
              {PERMS.map((p, i) => (
                <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: i ? 0.5 : 0, borderColor: t.sep }}>
                  <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: t.fill, alignItems: "center", justifyContent: "center" }}><Icon name={p.icon} size={19} color={t.label} /></View>
                  <View style={{ flex: 1 }}><T v="headline">{p.title}</T><T v="footnote" c="label2">{p.why}</T></View>
                  {on[p.id] ? (
                    <Icon name="checkCircle" size={26} color={t.green} />
                  ) : (
                    <Button testID={`allow-${p.id}`} title="Allow" small kind="secondary" onPress={async () => {
                      const ok = await p.ask().catch(() => false);
                      if (ok) haptic.success();
                      setOn((m) => ({ ...m, [p.id]: ok }));
                    }} />
                  )}
                </View>
              ))}
            </Card>
            <View style={{ flex: 1 }} />
            <Button testID="onboard-next" title="Continue" style={{ marginTop: 24 }} onPress={() => { haptic.tap(); setStep(2); }} />
          </Animated.View>
        ) : (
          <Animated.View key="s2" entering={FadeIn.duration(220)} style={{ flex: 1 }}>
            <T v="largeTitle">Kozu AI</T>
            <T v="sub" c="label2" style={{ marginTop: 6 }}>Reads long stories, bills and photos, tidies entries and answers questions about your money.</T>
            <View style={{ gap: 12, marginTop: 22 }}>
              {([
                ["bolt", "Fastest", "A free Groq or Gemini key: answers in seconds."],
                ["lock", "Most private", "Your own server (Ollama). Slower on a small server."],
                ["shield", "Masked for cloud", "Phone, email, UPI, PAN, Aadhaar, card and account numbers are hidden on the phone first."],
              ] as [IconName, string, string][]).map(([icon, title, sub]) => (
                <View key={title} style={{ flexDirection: "row", gap: 14, padding: 14, borderRadius: radius.m, backgroundColor: t.surface }}>
                  <Icon name={icon} size={20} color={t.accent} />
                  <View style={{ flex: 1 }}><T v="headline">{title}</T><T v="footnote" c="label2">{sub}</T></View>
                </View>
              ))}
            </View>
            <T v="footnote" c="label2" style={{ marginTop: space.m }}>Without AI, Kozu still reads your words on the phone, instantly.</T>
            <View style={{ flex: 1 }} />
            <Button testID="onboard-ai" title="Set up Kozu AI" style={{ marginTop: 24 }} onPress={() => finish(true)} />
            <Button testID="onboard-done" title="Later" kind="plain" style={{ marginTop: 6 }} onPress={() => finish(false)} />
          </Animated.View>
        )}
      </ScrollView>
    </Modal>
  );
}
