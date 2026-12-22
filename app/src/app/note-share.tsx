// Share a note as an encrypted link: anyone with the link, or with a password (made for you, or yours), and
// optionally opened only once. The note is encrypted here; the server and the link never hold the password.
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Share, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { friendlyError } from "../lib/errors";
import { shareNoteLink } from "../lib/sync";
import { away, useVault } from "../lib/vault";
import { Toggle, Button, Card, Field, Segmented, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { Page } from "../ui/Page";
import { SheetScroll } from "../ui/SheetScroll";
import { space, useTheme } from "../ui/theme";

const TTLS: [string, string][] = [["1", "1 day"], ["7", "7 days"], ["30", "30 days"]];

export default function NoteShare() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const note = useVault((v) => v.data.note[id] as { title?: string; blocks?: any[] } | undefined);
  const [mode, setMode] = useState<"public" | "private">("public");
  const [own, setOwn] = useState(false);
  const [pw, setPw] = useState("");
  const [burn, setBurn] = useState(false);
  const [days, setDays] = useState("7");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ link: string; password?: string } | null>(null);

  const make = async () => {
    if (!note) return toast("Note not found", { error: true });
    if (mode === "private" && own && pw.length < 12) return toast("Use 12 or more characters, or let Kozu make one.", { error: true });
    setBusy(true);
    try {
      const r = await shareNoteLink({ title: note.title, blocks: note.blocks }, { mode, burn, password: mode === "private" && own ? pw : undefined, ttl: Number(days) * 24 * 3600_000 });
      setMade(r);
      setPw("");
      haptic.success();
    } catch (e) {
      toast(friendlyError(e, "Could not make the link. Try again."), { error: true });
    } finally {
      setBusy(false);
    }
  };
  const copy = async (label: string, text: string) => { await Clipboard.setStringAsync(text); haptic.tap(); toast(`${label} copied`); };

  return (
    <Page>
      <SheetScroll keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: space.xl, paddingBottom: insets.bottom + 40, gap: space.m }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <T v="title" style={{ flex: 1 }}>Share link</T>
          <Button testID="shares-open" small kind="plain" title="My links" onPress={() => router.push("/shares")} />
        </View>
        {!made ? (
          <>
            <Segmented value={mode} options={[["public", "Anyone with link"], ["private", "Password"]]} onChange={setMode} />
            <T v="footnote" c="label2">{mode === "public" ? "The key is inside the link. Send it only to the person it is for." : "The link alone does not open it. Send the password another way. Good for keys and .env files."}</T>
            <Card>
              {mode === "private" ? (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
                  <T v="body">Use my own password</T>
                  <Toggle value={own} onValueChange={setOwn} />
                </View>
              ) : null}
              {mode === "private" && own ? <Field label="Password (12+ characters)" secureTextEntry value={pw} onChangeText={setPw} autoCapitalize="none" autoCorrect={false} /> : null}
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
                <T v="body">Open once, then delete</T>
                <Toggle testID="share-burn" value={burn} onValueChange={setBurn} />
              </View>
            </Card>
            <T v="footnote" c="label2">Link works for</T>
            <Segmented value={days} options={TTLS} onChange={setDays} />
            <Button testID="share-make" title="Make link" icon="link" loading={busy} onPress={make} />
            <T v="caption" c="label3">Encrypted on this phone. Photos are left out.</T>
          </>
        ) : (
          <>
            <Card>
              <T v="footnote" c="label2">Link</T>
              <T v="callout" selectable style={{ marginTop: 4 }}>{made.link}</T>
              <View style={{ flexDirection: "row", gap: 8, marginTop: space.m }}>
                <Button title="Copy" icon="copy" small kind="secondary" style={{ flex: 1 }} onPress={() => copy("Link", made.link)} />
                <Button title="Send" icon="share" small style={{ flex: 1 }} onPress={() => away(() => Share.share({ message: made.link })).catch(() => {})} />
              </View>
            </Card>
            {made.password ? (
              <Card>
                <T v="footnote" c="label2">Password (send it another way)</T>
                <T v="title3" num selectable style={{ marginTop: 4, letterSpacing: 1 }}>{made.password}</T>
                <Button title="Copy password" icon="copy" small kind="secondary" style={{ marginTop: space.m }} onPress={() => copy("Password", made.password!)} />
              </Card>
            ) : null}
            <T v="footnote" c="label2">Kozu does not keep {made.password ? "these" : "this link"}. Copy now.{burn ? " It opens once." : ""}</T>
            <Button title="Done" kind="secondary" onPress={() => router.back()} />
          </>
        )}
      </SheetScroll>
    </Page>
  );
}
