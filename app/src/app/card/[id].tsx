// One wallet item: the card, quick actions (show code, copy number, photos), every field with copy
// and reveal, expiry, edit and delete. Opening it moves it to the front of the stack.
import { PhotoViewer } from "../../ui/PhotoViewer";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Linking, Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { expiries, fmtDate, groupCard, isSecretType, typeOf, type Extra } from "../../lib/cards";
import { dueWords, keyOfCard } from "../../lib/bills";
import { useBills } from "../../lib/billstore";
import { inIndia } from "../../lib/currency";
import { dueTone, Paise } from "../../features/bills";
import { linesOf } from "../../lib/cardspends";
import { shortDay } from "../../ui/DateField";
import { totp } from "../../lib/crypto";
import { groupKey, groupOf, type PwOld } from "../../lib/bin";
import type { Card } from "../../lib/hooks";
import { loadPhoto, useVault, deletePhoto } from "../../lib/vault";
import { catIcon, Icon } from "../../ui/Icon";
import { Barcode, isSquare } from "../../ui/Barcode";
import { Avatar, Badge, Notice, Progress } from "../../ui/glassy";
import { Amount, Button, Card as Box, IconButton, Press, Row, T, haptic } from "../../ui/kit";
import { toast } from "../../ui/toast";
import { useBalances, useSettings } from "../../lib/hooks";
import { copySecret } from "../../lib/clip";
import { verifyUser } from "../../lib/biometric";
import { Page } from "../../ui/Page";
import { radius, space, useTheme } from "../../ui/theme";
import { FlipCard, WalletCard } from "../../ui/WalletCard";

const copy = copySecret;
const SETTLE = 450; // ms: a little longer than the page takes to slide in

export default function CardDetail() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useVault((s) => s.data.card[id] as Card | undefined);
  const cardMap = useVault((s) => s.data.card);
  // Same group (chosen, or the same bank or site): a card and its logins link to each other.
  const related = useMemo(() => {
    if (!c) return [];
    const key = groupOf(c) || groupKey(c as any);
    if (!key || key === "other") return [];
    return (Object.values(cardMap) as Card[]).filter((x) => x.id !== c.id && (groupOf(x) || groupKey(x as any)) === key).slice(0, 8);
  }, [c, cardMap]);
  const rules = useSettings().rules;
  const { accounts, bal } = useBalances();
  const [reveal, setReveal] = useState(false);
  const [back, setBack] = useState(false);
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [photos, setPhotos] = useState<string[]>([]);
  const [big, setBig] = useState<"code" | string | null>(null);
  const [del, setDel] = useState(false);

  // Work that would hold up the opening waits until the page stands: noting that the card was used (it moves to the
  // front of the stack) and unlocking its photos. One note per visit, on the card as it is by then.
  useEffect(() => {
    const timer = setTimeout(() => {
      const v = useVault.getState(), now = v.status === "open" ? v.data.card[id] : undefined;
      if (now) v.put("card", { ...now, usedAt: Date.now() } as any).catch(() => {});
    }, SETTLE);
    return () => clearTimeout(timer);
  }, [id]);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      const list = ((await Promise.all((c?.photos || []).map(loadPhoto)).catch(() => [])) as string[]).filter(Boolean);
      if (live) setPhotos(list);
    }, SETTLE);
    return () => { live = false; clearTimeout(timer); };
  }, [c?.photos?.join()]);
  const bill = useBills().find((x) => c && x.key === keyOfCard(c));
  const page = c?.accountId ? accounts.find((x) => x.id === c.accountId) : undefined;
  const last3 = useMemo(() => (bill ? linesOf(bill.bill, rules).filter((l) => !l.pay && l.cat !== "Fees & tax").slice(-3).reverse() : []), [bill?.bill, rules]);
  if (!c) return null;
  const used = page?.kind === "card" ? Math.max(0, -(bal[page.id] || 0)) : 0, limit = page?.kind === "card" ? Number(String(c.limit || "").replace(/[^\d.]/g, "")) || 0 : 0;
  const ty = typeOf(c.cardType);
  const secret = isSecretType(c.cardType);
  const exp = expiries(c);
  const filled = ty.fields.filter((f) => c[f.key]);

  return (
    <Page>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: space.l }}>
          <IconButton icon="back" label="Back" onPress={() => router.back()} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            {!secret ? <IconButton testID="reveal" icon={reveal ? "eyeOff" : "eye"} label={reveal ? "Hide number" : "Show number"} onPress={async () => { haptic.tap(); if (reveal || (await verifyUser("Show the number"))) setReveal(!reveal); }} /> : null}
            <IconButton testID="card-edit" icon="edit" label="Edit" onPress={async () => { if (await verifyUser("Edit " + (secret ? "this login" : "this card"))) router.push({ pathname: "/card-edit", params: { id: c.id } }); }} />
          </View>
        </View>
        {c.owner ? <T testID="card-owner" v="footnote" c="label2" center style={{ marginBottom: 8 }}>{String(c.owner)}'s</T> : null}
        {secret ? (
          // A password is not a card: its name, the account, and the two things you need, copy username and password.
          <View testID="login-head" style={{ alignItems: "center", gap: 6, paddingVertical: space.m }}>
            <Avatar square name={String(c.site || c.bank || c.title || "?")} size={72} />
            <T v="title3" center>{c.site || c.bank || c.title || ty.label}</T>
            {c.username || c.keyId ? <T v="callout" c="label2" center selectable>{c.username || c.keyId}</T> : null}
          </View>
        ) : (
          <Pressable onPress={async () => { if (reveal || (await verifyUser("Show the number"))) setReveal(!reveal); }}>
            {c.cardType === "payment"
              ? <FlipCard testID="card-face" c={c} width={width - space.l * 2} reveal={reveal} back={back} onBack={setBack} />
              : <WalletCard testID="card-face" c={c} width={width - space.l * 2} reveal={reveal} />}
          </Pressable>
        )}

        <View style={{ flexDirection: "row", gap: 10, marginTop: space.l }}>
          {secret && c.username ? <Action testID="copy-user" icon="person" label="Copy username" onPress={() => copy("Username", String(c.username), false)} /> : null}
          {secret && (c.password || c.secretKey || c.phrase) ? <Action testID="copy-pass" icon="copy" label={c.password ? "Copy password" : "Copy secret"} onPress={() => copy(c.password ? "Password" : "Secret", String(c.password || c.secretKey || c.phrase))} /> : null}
          {secret && c.url ? <Action icon="globe" label="Open site" onPress={() => Linking.openURL(/^https?:/i.test(String(c.url)) ? String(c.url) : `https://${c.url}`).catch(() => toast("Could not open the site", { error: true }))} /> : null}
          {c.barcode ? <Action icon="qr" label="Show code" onPress={() => setBig("code")} /> : null}
          {c.number ? <Action testID="copy-number" icon="copy" label="Copy number" onPress={() => copy(ty.fields.find((f) => f.key === "number")?.label || "Number", String(c.number).replace(/\s/g, ""))} /> : null}
          {c.cardType === "payment" ? <Action testID="card-flip" icon="repeat" label={back ? "Front" : "Turn over"} onPress={() => { haptic.light(); setBack(!back); }} /> : null}
          {photos.length ? <Action icon="photo" label="Photos" onPress={() => setBig(photos[0])} /> : null}
        </View>

        {inIndia() && c.cardType === "payment" && keyOfCard(c) ? (
          <Box pad={false} testID="card-bill" style={{ marginTop: space.l }}>
            <Press accessibilityRole="button" scaleTo={0.99} onPress={() => router.push(bill ? { pathname: "/bill/[key]", params: { key: bill.key } } : "/bills")}
              style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.l, paddingTop: 14, paddingBottom: bill ? 10 : 14 }}>
              <View style={{ flex: 1 }}>
                <T v="caption" c="label2">{!bill ? "Bill" : bill.left ? "Left to pay" : "Last bill"}</T>
                {bill ? <Paise p={bill.left || bill.bill.total} v="title" /> : <T v="callout">Add its first bill</T>}
              </View>
              {bill ? <Badge label={dueWords(bill)} tone={dueTone(bill)} /> : null}
              <Icon name="right" size={16} color={t.label3} />
            </Press>
            {bill?.left && !bill.open ? <Button testID="card-pay" title="Pay" icon="upi" small style={{ marginHorizontal: space.l, marginBottom: last3.length ? 6 : 14 }} onPress={() => router.push({ pathname: "/bill/[key]", params: { key: bill.key, pay: "1" } })} /> : null}
            {last3.map((l, i) => (
              <Row key={l.id} last={i === last3.length - 1} icon={l.a < 0 ? "refund" : catIcon("expense", l.cat)} tint={l.a < 0 ? t.green : t.accent} title={l.name} sub={shortDay(l.day)} right={<Paise p={Math.abs(l.a)} sign={l.a < 0} c={l.a < 0 ? "green" : "label"} />} onPress={() => router.push({ pathname: "/bill/[key]", params: { key: bill!.key } })} />
            ))}
          </Box>
        ) : null}

        {page ? (
          <Press testID="card-page" onPress={() => router.push({ pathname: "/page/[id]", params: { id: page.id } })}
            style={{ gap: 10, marginTop: space.l, padding: 14, paddingHorizontal: space.l, borderRadius: radius.l, backgroundColor: t.surface }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <T v="caption" c="label2">{page.kind === "card" ? "Used so far" : "Balance in Kozu"}</T>
                <Amount currency={page.currency} value={page.kind === "card" ? used : bal[page.id] || 0} v="headline" />
              </View>
              {limit ? <T v="footnote" c={used > limit * 0.8 ? "orange" : "label2"}>{Math.round((used / limit) * 100)}% of the limit</T> : null}
              <Icon name="right" size={16} color={t.label3} />
            </View>
            {limit ? <Progress value={used / limit} color={used > limit * 0.8 ? t.orange : undefined} height={6} label={`${Math.round((used / limit) * 100)}% of the credit limit used`} /> : null}
          </Press>
        ) : null}

        {exp.length ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: space.l, padding: 14, borderRadius: radius.l, backgroundColor: exp[0].days <= 30 ? t.orange + "22" : t.surface }}>
            <Icon name="calendar" size={20} color={exp[0].days <= 30 ? t.orange : t.label2} />
            <T v="callout" style={{ flex: 1 }}>{exp[0].label} {fmtDate(String(exp[0].value).length > 5 ? exp[0].value : "") || exp[0].value}</T>
            <T v="label" c={exp[0].days <= 30 ? "orange" : "label2"}>{exp[0].days < 0 ? "Expired" : `${exp[0].days} days`}</T>
          </View>
        ) : null}

        <Box pad={false} style={{ marginTop: space.l }}>
          {filled.map((f, i) => {
            const v = String(c[f.key]);
            // The number under a masked card stays masked too, with its last 4 digits to tell cards apart.
            const masked = !!f.mask && !secret && !reveal && !shown[f.key] && v.replace(/\D/g, "").length > 4;
            const hidden = (f.secret && !shown[f.key]) || masked;
            return (
              <View key={f.key} style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.l, paddingRight: 8, minHeight: 64, borderBottomWidth: i === filled.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
                <View style={{ flex: 1, paddingVertical: 10 }}>
                  <T v="caption" c="label2">{f.label}</T>
                  <T v="callout" selectable={!hidden} style={{ marginTop: 2 }}>{masked ? `•••• ${v.replace(/\D/g, "").slice(-4)}` : hidden ? "••••••" : f.date ? fmtDate(v) : f.mask && c.cardType === "payment" ? groupCard(v) : v}</T>
                </View>
                {f.secret || (f.mask && !secret && !reveal) ? <IconButton icon={hidden ? "eye" : "eyeOff"} label={`${hidden ? "Show" : "Hide"} ${f.label}`} bg="transparent" tint={t.label2} onPress={async () => { if (shown[f.key] || (await verifyUser(`Show ${f.label.toLowerCase()}`))) setShown((s) => ({ ...s, [f.key]: !s[f.key] })); }} /> : null}
                <IconButton icon="copy" label={`Copy ${f.label}`} bg="transparent" tint={t.label2} onPress={() => copy(f.label, v.replace(f.mask ? /\s/g : /^$/, ""), !!(f.secret || f.mask))} />
              </View>
            );
          })}
        </Box>
        {c.totp ? <TwoFactor secret={String(c.totp)} /> : null}
        {related.length ? (
          <View testID="related" style={{ marginTop: space.l }}>
            <T v="headline" style={{ marginLeft: 4, marginBottom: 6 }}>Same group</T>
            <Box pad={false}>
              {related.map((x, i) => (
                <Press key={x.id} onPress={() => router.push({ pathname: "/card/[id]", params: { id: x.id } })} scaleTo={0.99}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.l, minHeight: 56, borderBottomWidth: i === related.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
                  <Icon name={isSecretType(x.cardType) ? "lock" : "card"} size={18} color={t.accent} />
                  <View style={{ flex: 1 }}>
                    <T v="callout" lines={1}>{x.site || x.bank || x.title || x.store || typeOf(x.cardType).label}</T>
                    <T v="footnote" c="label2" lines={1}>{typeOf(x.cardType).label}{x.username ? ` · ${x.username}` : ""}</T>
                  </View>
                  <Icon name="right" size={16} color={t.label3} />
                </Press>
              ))}
            </Box>
          </View>
        ) : null}
        {((c as any).history as PwOld[] | undefined)?.length ? (
          <View style={{ marginTop: space.l }}>
            <T v="headline" style={{ marginLeft: 4, marginBottom: 6 }}>Password history</T>
            <Box pad={false}>
              {((c as any).history as PwOld[]).map((h, i, all) => {
                const k = `h${i}`;
                const hidden = !shown[k];
                return (
                  <View key={k} style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.l, paddingRight: 8, minHeight: 60, borderBottomWidth: i === all.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
                    <View style={{ flex: 1, paddingVertical: 8 }}>
                      <T v="caption" c="label2">{h.label} · until {new Date(h.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</T>
                      <T v="callout" selectable={!hidden} style={{ marginTop: 2 }}>{hidden ? "••••••" : h.value}</T>
                    </View>
                    <IconButton icon={hidden ? "eye" : "eyeOff"} label={`${hidden ? "Show" : "Hide"} old ${h.label}`} bg="transparent" tint={t.label2} onPress={async () => { if (shown[k] || (await verifyUser(`Show old ${h.label.toLowerCase()}`))) setShown((s) => ({ ...s, [k]: !s[k] })); }} />
                    <IconButton icon="copy" label={`Copy old ${h.label}`} bg="transparent" tint={t.label2} onPress={() => copy(`old ${h.label}`, h.value)} />
                  </View>
                );
              })}
            </Box>
          </View>
        ) : null}
        {((c as any).extra as Extra[] | undefined)?.filter((x) => x.value).length ? (
          <Box pad={false} style={{ marginTop: space.m }}>
            {((c as any).extra as Extra[]).filter((x) => x.value).map((x, i, all) => {
              const k = `x${i}`;
              const hidden = x.secret && !shown[k];
              return (
                <View key={k} style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.l, paddingRight: 8, minHeight: 64, borderBottomWidth: i === all.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
                  <View style={{ flex: 1, paddingVertical: 10 }}>
                    <T v="caption" c="label2">{x.label}</T>
                    <T v="callout" selectable={!hidden} style={{ marginTop: 2 }}>{hidden ? "••••••" : x.value}</T>
                  </View>
                  {x.secret ? <IconButton icon={hidden ? "eye" : "eyeOff"} label={`${hidden ? "Show" : "Hide"} ${x.label}`} bg="transparent" tint={t.label2} onPress={() => setShown((s) => ({ ...s, [k]: !s[k] }))} /> : null}
                  <IconButton icon="copy" label={`Copy ${x.label}`} bg="transparent" tint={t.label2} onPress={() => copy(x.label, x.value)} />
                </View>
              );
            })}
          </Box>
        ) : null}
        {c.note ? <Box style={{ marginTop: space.m }}><T v="caption" c="label2">Note</T><T v="callout" style={{ marginTop: 4 }}>{c.note}</T></Box> : null}

        {photos.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.l }} contentContainerStyle={{ gap: 10 }}>
            {photos.map((p) => (
              <Pressable key={p} onPress={() => setBig(p)}>
                <Image source={{ uri: p }} style={{ width: 150, height: 95, borderRadius: radius.m }} contentFit="cover" />
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        <Button testID="card-delete" title={del ? "Tap again to delete" : "Remove from wallet"} kind="danger" icon="trash" small style={{ alignSelf: "center", marginTop: space.xxl }}
          onPress={async () => {
            if (!del) return setDel(true);
            await useVault.getState().remove("card", c.id); // photos stay until the bin is emptied
            toast("Moved to Recycle bin", { action: { label: "Undo", run: () => useVault.getState().put("card", c as any) } });
            router.back();
          }} />
      </ScrollView>

      <Modal visible={big === "code"} transparent animationType="fade" onRequestClose={() => setBig(null)} statusBarTranslucent>
        <Pressable onPress={() => setBig(null)} style={{ flex: 1, backgroundColor: big === "code" ? "#fff" : "rgba(0,0,0,0.94)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          {big === "code" && c.barcode ? (
            <>
              <Barcode value={c.barcode.value} format={c.barcode.format} width={isSquare(c.barcode.format) ? Math.min(width - 64, 320) : width - 48} />
              <T v="headline" style={{ color: "#000", marginTop: 24 }}>{c.bank || c.store || c.org || c.title || ty.label}</T>
              <T v="sub" style={{ color: "#555", marginTop: 4 }}>Tap anywhere to close</T>
            </>
          ) : null}
        </Pressable>
      </Modal>
      {big && big !== "code" ? <PhotoViewer photos={photos} start={Math.max(0, photos.indexOf(big))} title={c.bank || c.store || c.org || c.title || ty.label} onClose={() => setBig(null)} /> : null}
    </Page>
  );
}

function Action({ icon, label, onPress, testID }: { icon: any; label: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={onPress} style={{ flex: 1, height: 72, borderRadius: radius.l, backgroundColor: t.surface, alignItems: "center", justifyContent: "center", gap: 6 }}>
      <Icon name={icon} size={22} color={t.accent} />
      <T v="caption">{label}</T>
    </Press>
  );
}

/** The current authenticator code, refreshed every second, tap to copy. */
function TwoFactor({ secret }: { secret: string }) {
  const t = useTheme();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  let r: { code: string; left: number } | null = null;
  try { r = totp(secret, now); } catch { r = null; }
  if (!r) return <Notice style={{ marginTop: space.m }}>The 2FA key is not valid. Edit it to fix.</Notice>;
  return (
    <Press testID="totp" onPress={() => copySecret("2FA code", r!.code)} scaleTo={0.98}
      style={{ marginTop: space.m, flexDirection: "row", alignItems: "center", gap: 12, padding: space.l, borderRadius: radius.l, backgroundColor: t.surface }}>
      <Icon name="shield" size={22} color={t.green} weight="duotone" />
      <View style={{ flex: 1 }}>
        <T v="caption" c="label2">2FA code · tap to copy</T>
        <T style={{ fontSize: 28, letterSpacing: 4, color: t.label, fontVariant: ["tabular-nums"] }}>{r.code.slice(0, 3)} {r.code.slice(3)}</T>
      </View>
      <T v="headline" c={r.left <= 5 ? "red" : "label2"}>{r.left}s</T>
    </Press>
  );
}
