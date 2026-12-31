// Bank mail: the Gmail accounts Kozu may look in for card bills. Nothing is connected until one is added here, and each
// can be taken out again. Kozu can only look: it asks Gmail for card mails of four banks and opens nothing else.
import { useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { verifyUser } from "../lib/biometric";
import { friendlyError } from "../lib/errors";
import { useSettings } from "../lib/hooks";
import { appPassword } from "../lib/mail";
import { addBox, ago, checkMail, mailSays, removeBox, setSpends, useMailBoxes, type Found, type MailBox } from "../lib/mailstore";
import { Notice, Avatar } from "../ui/glassy";
import { Button, Card, Field, IconButton, Row, Section, T, Toggle, haptic } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { Overlay } from "../ui/Overlay";
import { Page } from "../ui/Page";
import { NavHeader } from "../ui/Screen";
import { toast } from "../ui/toast";
import { space } from "../ui/theme";

const PASSWORDS = "https://myaccount.google.com/apppasswords";
const site = (url: string) => Linking.openURL(url).catch(() => toast("Could not open the browser", { error: true }));
const say = (e: unknown) => toast(friendlyError(e, "Could not read your mail."), { error: true });
const news = (f: Found) => { const l = [f.bills && `${f.bills} ${f.bills === 1 ? "bill" : "bills"}`, f.paid && `${f.paid} ${f.paid === 1 ? "payment" : "payments"}`, f.spends && `${f.spends} to check in the inbox`].filter(Boolean); return l.length ? `Found ${l.join(", ")}` : "Nothing new"; };

export default function MailPage() {
  const insets = useSafeAreaInsets(), boxes = useMailBoxes();
  const [adding, setAdding] = useState<{ email?: string } | null>(null), [busy, setBusy] = useState(false);
  const check = async (how: Parameters<typeof checkMail>[0] = {}) => {
    if (busy) return;
    setBusy(true);
    try { toast(news(await checkMail(how))); } catch (e) { say(e); } finally { setBusy(false); }
  };
  const add = async (email?: string) => { if (await verifyUser("Connect a mail account")) setAdding({ email }); };
  const menu = (b: MailBox) => openMenu({ title: b.email, items: [
    { label: "Read the last 12 months", icon: "history", onPress: () => check({ older: true, only: b.id }) },
    { label: "Change the app password", icon: "lock", onPress: () => add(b.email) },
    { label: "Remove from Kozu", icon: "trash", danger: true, onPress: async () => {
      try { await removeBox(b.id); toast("Removed. Delete its app password at Google too.", { action: { label: "Open Google", run: () => { site(PASSWORDS); } } }); } catch (e) { say(e); }
    } },
  ] });
  return (
    <Page>
      <ScrollView testID="mail" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40, gap: space.l }}>
        <NavHeader title="Bank mail" />
        {boxes.length ? (
          <>
            <Card pad={false}>
              {boxes.map((b, i) => (
                <Row key={b.id} testID={`box-${i}`} last={i === boxes.length - 1} lead={<Avatar name={b.email} size={38} />} title={b.email} sub={mailSays(b) || `Checked ${ago(b.ok || 0)}`} onPress={b.problem === "password" ? () => add(b.email) : undefined}
                  right={<IconButton testID={`box-menu-${i}`} icon="more" label={`More for ${b.email}`} bg="transparent" onPress={() => menu(b)} />} />
              ))}
            </Card>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button testID="mail-check" title={busy ? "Reading" : "Check now"} icon="refund" loading={busy} style={{ flex: 1 }} onPress={() => check()} />
              <Button testID="mail-add" title="Add account" icon="add" kind="secondary" style={{ flex: 1 }} onPress={() => add()} />
            </View>
            <Card pad={false}>
              {boxes.map((b, i) => (
                <Row key={b.id} last={i === boxes.length - 1} title="Suggest spends too" sub={boxes.length > 1 ? b.email : "For banks that mail you but send no SMS"} right={<Toggle testID={`box-spends-${i}`} label="Suggest spends too" value={!!b.spends} onValueChange={(v) => { haptic.tap(); setSpends(b.id, v).catch(say); }} />} />
              ))}
            </Card>
          </>
        ) : (
          <Card style={{ gap: space.m }}>
            <T v="headline">Bills straight from your mail</T>
            <T v="sub" c="label2">Kozu looks in your Gmail for card statements and payments from HDFC, ICICI, Axis and IDFC FIRST. You can add more than one account.</T>
            <Button testID="mail-add" title="Connect Gmail" icon="envelope" onPress={() => add()} />
          </Card>
        )}
        <Section title="What Kozu does" style={{ marginTop: 0 }}>
          <Card pad={false}>
            <Row icon="eye" title="Only looks" sub="It has no way to send, move or delete mail" />
            <Row icon="shield" title="Trusts signed mail only" sub="Gmail must confirm the bank sent it" />
            <Row icon="lock" title="Stays on this phone" sub="No sync, no backup, no AI. Mails are not kept" last />
          </Card>
        </Section>
        <Notice testID="mail-know" tone="orange">An app password opens the whole mailbox to whoever has it. Kozu locks it like your card numbers. Safest: a second Gmail that gets only your bank mail.</Notice>
      </ScrollView>
      {adding ? <AddBox email={adding.email} onClose={() => setAdding(null)} onDone={(b) => { setAdding(null); check({ only: b.id }); }} /> : null}
    </Page>
  );
}

function AddBox({ email: first, onClose, onDone }: { email?: string; onClose: () => void; onDone: (b: MailBox) => void }) {
  const smsOn = !!useSettings().smsOn;
  const [email, setEmail] = useState(first || ""), [pass, setPass] = useState(""), [bad, setBad] = useState(""), [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return;
    const p = appPassword(pass);
    if (!p) return setBad("An app password is 16 letters. Never type your normal Google password here.");
    setBusy(true); setBad("");
    try { const b = await addBox(email, p, !smsOn); haptic.success(); onDone(b); } catch (e) { setBad(friendlyError(e, "Could not connect.")); haptic.error(); } finally { setBusy(false); }
  };
  return (
    <Overlay top onClose={onClose} testID="mail-sheet">
      <T v="headline">{first ? "New app password" : "Connect Gmail"}</T>
      <View style={{ gap: 6 }}>
        <T v="footnote" c="label2">1. Open Google's app passwords page. It needs 2-Step Verification.</T>
        <T v="footnote" c="label2">2. Name it Kozu and tap Create.</T>
        <T v="footnote" c="label2">3. Copy the 16 letters and paste them here.</T>
      </View>
      <Button testID="mail-google" title="Open Google" icon="globe" kind="secondary" small onPress={() => site(PASSWORDS)} />
      <View>
        <Field testID="mail-email" label="Gmail address" value={email} onChangeText={(v) => { setEmail(v); setBad(""); }} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={!first} />
        <Field testID="mail-pass" label="App password" value={pass} onChangeText={(v) => { setPass(v); setBad(""); }} secureTextEntry autoCapitalize="none" autoCorrect={false} onSubmitEditing={go} />
        {bad ? <T v="footnote" c="red" style={{ marginTop: -4 }}>{bad}</T> : null}
      </View>
      <Button testID="mail-go" title="Connect" onPress={go} loading={busy} disabled={!email.trim() || !pass} />
    </Overlay>
  );
}
