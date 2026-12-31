// Card bills: what is due on every credit card, the nearest first. Bills come from the bank's messages, from a
// statement PDF opened or shared here, or by hand. Tap one for its spends and to pay.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BillRow, Paise, useStatement } from "../features/bills";
import { useBills } from "../lib/billstore";
import { useSettings } from "../lib/hooks";
import { ago, mailSays, useMailBoxes, useMailOn, useWaiting, waitingName, doneWaiting } from "../lib/mailstore";
import { dayKey } from "../lib/money";
import { shortDay } from "../ui/DateField";
import { openMenu } from "../ui/menu";
import { useSharedFile } from "../lib/sharedfile";
import { Badge, Fold, Notice } from "../ui/glassy";
import { Button, Card, Row, T } from "../ui/kit";
import { Page } from "../ui/Page";
import { NavHeader } from "../ui/Screen";
import { space } from "../ui/theme";

export default function Bills() {
  const insets = useSafeAreaInsets();
  const { add } = useLocalSearchParams<{ add?: string }>();
  const list = useBills(), smsOn = !!useSettings().smsOn;
  const st = useStatement((key) => router.push({ pathname: "/bill/[key]", params: { key } }));
  // Shared from the mail app: read it as soon as the screen stands.
  const shared = useSharedFile((s) => s.uri), took = useRef("");
  useEffect(() => { if (shared && took.current !== shared) { took.current = shared; st.read(shared); } }, [shared]);
  useEffect(() => { if (add) st.type(); }, [add]);
  const mailOn = useMailOn(), boxes = useMailBoxes(), waiting = useWaiting(), bad = boxes.find((b) => b.problem && b.problem !== "offline");
  const due = list.filter((s) => s.left), paid = list.filter((s) => !s.left), total = due.reduce((n, s) => n + s.left, 0), late = due.filter((s) => s.days != null && s.days < 0).length;
  return (
    <Page>
      <ScrollView testID="bills" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40, gap: space.l }}>
        <NavHeader title="Card bills" />
        {list.length ? (
          <View style={{ paddingHorizontal: 4 }}>
            <T v="footnote" c="label2">{due.length ? "Left to pay" : "Nothing left to pay"}</T>
            <Paise testID="bills-total" p={total} v="hero" />
            <T v="footnote" c={late ? "red" : "label2"}>{late ? `${late} overdue` : due.length ? `${due.length} ${due.length === 1 ? "card" : "cards"}` : "Every bill is paid"}</T>
          </View>
        ) : null}
        {due.length ? <Card pad={false}>{due.map((s, i) => <BillRow key={s.key} s={s} last={i === due.length - 1} />)}</Card> : null}
        {!list.length ? (
          <Card style={{ gap: 8 }}>
            <T v="headline">No card bills yet</T>
            <T v="sub" c="label2">Open the PDF statement your bank mails you. Kozu reads it on this phone and shows every spend, the total and the last day to pay.</T>
          </Card>
        ) : null}
        <View style={{ gap: 10 }}>
          <Button testID="bill-open-pdf" title={st.busy ? "Reading" : "Open a statement"} icon="pdf" loading={st.busy} onPress={st.pick} />
          <Button testID="bill-type" title="Type a bill" kind="plain" small onPress={st.type} />
        </View>
        {list.some((s) => [s.bill, ...s.past].some((b) => b.lines?.length)) ? <Card pad={false}><Row testID="bills-spends" last icon="search" title="Every card spend" sub="Find any of them, across all cards" chevron onPress={() => router.push("/spends")} /></Card> : null}
        {waiting.length ? (
          <Card pad={false}>
            {waiting.slice(0, 6).map((w, i, l) => (
              <Row key={`${w.box}${w.uid}`} testID={`waiting-${i}`} last={i === l.length - 1} icon={w.why === "locked" ? "lock" : "pdf"} title={waitingName(w)} sub={`${shortDay(dayKey(new Date(w.at)))} · ${w.why === "locked" ? "needs its password" : "check the numbers"}`} onPress={() => st.mail(w)} chevron
                onLongPress={() => openMenu({ title: waitingName(w), items: [{ label: "Leave it out", icon: "close", onPress: () => { doneWaiting(w).catch(() => {}); } }] })} />
            ))}
          </Card>
        ) : null}
        {mailOn ? (
          <Card pad={false}>
            <Row testID="bills-mail" last icon="envelope" title="Bank mail" chevron onPress={() => router.push("/mail")}
              sub={!boxes.length ? "Statements from Gmail, by themselves" : bad ? mailSays(bad) : `${boxes.length === 1 ? boxes[0].email : `${boxes.length} accounts`} · ${ago(Math.min(...boxes.map((b) => b.ok || 0)))}`} right={bad ? <Badge label="Look" tone="orange" /> : undefined} />
          </Card>
        ) : null}
        {!smsOn ? <Notice testID="bills-sms" tone="blue" icon="sms" onPress={() => router.push({ pathname: "/settings", params: { section: "autofill" } })}>Turn on bank messages and new bills show up by themselves.</Notice> : null}
        {paid.length ? <Fold title="Paid" count={paid.length} open={!due.length}><Card pad={false}>{paid.map((s, i) => <BillRow key={s.key} s={s} last={i === paid.length - 1} />)}</Card></Fold> : null}
        <T v="caption" c="label3" center>Bills stay on this phone. Kozu does not keep the PDF or the mail.</T>
      </ScrollView>
      {st.sheets}
    </Page>
  );
}
