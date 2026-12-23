// Shown once after creating the vault (or a new recovery key): the only way back in without the password.
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { biometricAvailable, enableBiometric } from "../lib/biometric";
import { clearClipboardLater } from "../lib/clip";
import { useVault } from "../lib/vault";
import { Icon } from "../ui/Icon";
import { CheckMark } from "../ui/glassy";
import { Button, Card, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { Page } from "../ui/Page";
import { radius, useTheme } from "../ui/theme";

export default function RecoverySheet({ code }: { code: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [saved, setSaved] = useState(false);
  const done = async () => {
    useVault.getState().clearRecovery();
    if (await biometricAvailable()) {
      try {
        await enableBiometric();
        toast("Fingerprint unlock is on");
      } catch {}
    }
  };
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" visible onRequestClose={() => {}}>
      <Page>
      <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ padding: 24, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, flexGrow: 1 }}>
        <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
          <Icon name="lock" size={28} color={t.accent} />
        </View>
        <T v="largeTitle" style={{ marginTop: 18 }}>Save your recovery key</T>
        <T v="sub" c="label2" style={{ marginTop: 6 }}>The only way in if you forget your password. Keep it safe, not on this phone.</T>
        <Card style={{ marginTop: 24, paddingVertical: 22 }}>
          <T testID="recovery-code" selectable center style={{ fontFamily: "monospace", fontSize: 19, lineHeight: 30, letterSpacing: 1 }}>
            {code.split("-").reduce((a, g, i) => a + g + (i % 2 ? "\n" : "  "), "").trim()}
          </T>
        </Card>
        <Button title="Copy" kind="secondary" icon="copy" small style={{ alignSelf: "center", marginTop: 14 }}
          onPress={async () => { await Clipboard.setStringAsync(code, { android: { isSensitive: true } }); clearClipboardLater(code, 120_000); toast("Copied. Paste it somewhere safe. Clears in 2 min."); }} />
        <View style={{ flex: 1, minHeight: 32 }} />
        <Pressable testID="saved-check" accessibilityRole="checkbox" accessibilityState={{ checked: saved }} onPress={() => { haptic.tap(); setSaved(!saved); }} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 }}>
          <CheckMark on={saved} size={26} />
          <T v="callout">I have saved it somewhere safe</T>
        </Pressable>
        <Button testID="recovery-done" title="Done" disabled={!saved} onPress={done} />
      </ScrollView>
      </Page>
    </Modal>
  );
}
