// The Kozu window Android opens over another app (KozuFillActivity): unlock, then fill a saved login,
// use a strong new password on a sign-up page, or save the login that was just typed in.
// It is its own root (not expo-router), so it sets up the vault the same way the app's root layout does.
import "../../lib/polyfills";
import "../../lib/native";
import { useEffect, useMemo, useState } from "react";
import { FlatList, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { closeFill, fillRequest, fillWith, type FillRequest } from "../../../modules/kosh-autofill";
import { fillable, hostOf, nameFor, rankLogins, safeAsk, withApp, type Login } from "../../lib/autofill";
import { withHistory } from "../../lib/bin";
import { typeOf } from "../../lib/cards";
import { makePassword } from "../../lib/crypto";
import { sqliteStore } from "../../lib/db";
import { setStore, useVault } from "../../lib/vault";
import { loadLook } from "../../lib/appearance";
import { Icon } from "../../ui/Icon";
import { Button, Field, IconButton, Press, T, haptic } from "../../ui/kit";
import { ToastHost, toast } from "../../ui/toast";
import { radius, space, useTheme } from "../../ui/theme";
import Lock from "../Lock";
import { markVerified, verifyUser } from "../../lib/biometric";

loadLook();
setStore(sqliteStore);

export default function FillRoot() {
  const t = useTheme();
  const status = useVault((s) => s.status);
  useEffect(() => { if (useVault.getState().status === "loading") useVault.getState().init(); }, []);
  // Unlocking in this window was the check already: no second prompt right after it.
  const [was] = useState(() => useVault.getState().status);
  useEffect(() => { if (status === "open" && was !== "open") markVerified(); }, [status]);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.bg }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          {status === "open" ? <Picker /> : status === "new" ? <NoVault /> : <Lock />}
          <ToastHost />
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function NoVault() {
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: space.xl, gap: space.l }}>
      <T v="title3" center>Set up Kozu first</T>
      <T v="callout" c="label2" center>Open Kozu, make your vault and add passwords. Then Kozu can fill them here.</T>
      <Button title="Close" kind="secondary" onPress={closeFill} />
    </View>
  );
}

/** When the vault locks at once on leaving Kozu, it locks again after filling too. */
const done = () => {
  const s = Object.values(useVault.getState().data.settings)[0] as any;
  if ((s?.autoLockMin ?? 5) === 0) setTimeout(() => useVault.getState().lock(), 300);
};

function Picker() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [req] = useState<FillRequest>(() => fillRequest() || { mode: "fill" });
  const ask = safeAsk({ pkg: req.pkg, domain: req.domain });
  const where = nameFor(ask) || hostOf(ask.domain) || req.pkg || "this app";
  const cardMap = useVault((s) => s.data.card);
  const logins = useMemo(() => (Object.values(cardMap) as any[]).filter(fillable) as Login[], [cardMap]);
  const [q, setQ] = useState("");
  const ranked = useMemo(() => rankLogins(logins, ask), [logins]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return ranked.sure.length ? ranked.sure : ranked.maybe.length ? ranked.maybe : ranked.rest;
    return [...ranked.fit, ...ranked.rest].filter((l) => `${l.site || ""} ${l.bank || ""} ${l.title || ""} ${l.username || ""} ${l.url || ""}`.toLowerCase().includes(s));
  }, [q, ranked]);
  const [strong] = useState(() => makePassword(18));
  // A login that was not filled here before and whose site is not this one: shown, but filled only after a check.
  const [check, setCheck] = useState<Login | null>(null);
  const sureIds = useMemo(() => new Set(ranked.sure.map((l) => l.id)), [ranked]);

  if (req.mode === "save") return <SaveLogin req={req} where={where} logins={logins} />;

  const pick = async (l: Login, checked = false) => {
    if (!checked && !sureIds.has(l.id)) { haptic.medium(); setCheck(l); return; }
    // Kozu was already open: a password leaves for another app only after fingerprint, face or PIN.
    if (!(await verifyUser("Fill your password"))) return;
    haptic.tap();
    const rec = useVault.getState().data.card[l.id];
    if (rec) await useVault.getState().put("card", { ...rec, apps: withApp(l.apps, ask), usedAt: Date.now() } as any);
    fillWith(l.username || "", l.password || "");
    done();
  };
  const useStrong = async () => {
    // Saved before filling, so the new password is never lost even if the sign-up fails half way.
    await useVault.getState().put("card", { cardType: "login", site: nameFor(ask) || where, url: ask.domain ? `https://${hostOf(ask.domain)}` : undefined, password: strong, apps: withApp(undefined, ask), note: "Made by Kozu on sign up", usedAt: Date.now() } as any);
    haptic.success();
    fillWith("", strong);
    done();
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top + 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: space.l, paddingBottom: 8 }}>
        <View style={{ flex: 1 }}>
          <T v="caption" c="label2">Fill with Kozu</T>
          <T v="title3" lines={1}>{where}</T>
        </View>
        <IconButton testID="fill-close" icon="close" label="Close" onPress={closeFill} />
      </View>
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        {req.newPassword ? (
          <View style={{ padding: space.m, borderRadius: radius.l, backgroundColor: t.surface, gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name="shield" size={18} color={t.green} />
              <T v="headline">Strong password</T>
            </View>
            <T v="callout" selectable style={{ fontFamily: "monospace", letterSpacing: 0.5 }}>{strong}</T>
            <Button testID="fill-strong" title="Use and save it" onPress={useStrong} />
          </View>
        ) : null}
        <Field testID="fill-search" placeholder="Search your passwords" value={q} onChangeText={setQ} autoCorrect={false} autoCapitalize="none" />
        {!q && ranked.sure.length ? <T v="label" c="label2" style={{ marginLeft: 4 }}>For {where}</T> : null}
        {!q && !ranked.sure.length && ranked.maybe.length ? <T v="footnote" c="label2" style={{ marginLeft: 4 }}>These only have a similar name. Fill one only if this is the real app.</T> : null}
        {!q && !ranked.fit.length && logins.length ? <T v="footnote" c="label3" style={{ marginLeft: 4 }}>No saved login for {where} yet. Pick one, and Kozu will remember it here.</T> : null}
        {check ? (
          <View testID="fill-check" style={{ padding: space.m, borderRadius: radius.l, backgroundColor: t.surface, gap: 10, borderWidth: 1.5, borderColor: t.orange }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name="shield" size={18} color={t.orange} />
              <T v="headline" style={{ flex: 1 }}>Is this the real app?</T>
            </View>
            <T v="callout" c="label2">Kozu has not filled {check.site || check.bank || check.title || "this login"} here before. Fake apps copy bank names. Only fill if you opened {where} yourself.</T>
            <T v="footnote" c="label3" selectable>{ask.domain ? hostOf(ask.domain) : req.pkg}</T>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={() => setCheck(null)} />
              <Button testID="fill-check-go" title="Fill" style={{ flex: 1 }} onPress={() => pick(check, true)} />
            </View>
          </View>
        ) : null}
      </View>
      <FlatList
        data={list}
        keyExtractor={(l) => l.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 40 }}
        ListEmptyComponent={<T v="callout" c="label3" center style={{ marginTop: 32 }}>{logins.length ? "Nothing found" : "No passwords in Kozu yet"}</T>}
        renderItem={({ item: l, index }) => (
          <Press testID={`fill-${index}`} onPress={() => pick(l)} scaleTo={0.98}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, marginBottom: 8, borderRadius: radius.l, backgroundColor: t.surface }}>
            <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
              <T v="headline" c="accent">{(l.site || l.bank || l.title || "?").charAt(0).toUpperCase()}</T>
            </View>
            <View style={{ flex: 1 }}>
              <T v="callout" lines={1}>{l.site || l.bank || l.title || typeOf(l.cardType).label}</T>
              <T v="footnote" c="label2" lines={1}>{l.username || "No username"}</T>
            </View>
            <Icon name="right" size={16} color={t.label3} />
          </Press>
        )}
      />
    </View>
  );
}

function SaveLogin({ req, where, logins }: { req: FillRequest; where: string; logins: Login[] }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const ask = safeAsk({ pkg: req.pkg, domain: req.domain });
  // The same site and username already saved: this is a password change, not a new login. Only a sure match:
  // a look-alike app must never overwrite a real login's password.
  const same = rankLogins(logins, ask).sure.find((l) => (l.username || "").toLowerCase() === (req.username || "").toLowerCase());
  const [site, setSite] = useState(same?.site || same?.bank || nameFor(ask) || where);
  const [user, setUser] = useState(req.username || "");
  const [show, setShow] = useState(false);
  const unchanged = same && same.password === req.password;
  const save = async () => {
    const v = useVault.getState();
    if (same) {
      const old = v.data.card[same.id] as any;
      await v.put("card", withHistory(old, { ...old, username: user, password: req.password, apps: withApp(old.apps, ask), usedAt: Date.now() }, typeOf(old.cardType).fields) as any);
    } else {
      await v.put("card", { cardType: "login", site: site.trim() || where, username: user, password: req.password, url: ask.domain ? `https://${hostOf(ask.domain)}` : undefined, apps: withApp(undefined, ask), usedAt: Date.now() } as any);
    }
    haptic.success();
    toast(same ? "Password updated" : "Saved to Kozu");
    setTimeout(closeFill, 500);
    done();
  };
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, padding: space.l, paddingTop: insets.top + space.l, gap: space.m }}>
      <T v="caption" c="label2">{same ? "Update in Kozu" : "Save to Kozu"}</T>
      <T v="title3">{unchanged ? "Already saved" : same ? `New password for ${same.site || same.bank}?` : `Save this login?`}</T>
      {!same ? <Field testID="save-site" label="Name" value={site} onChangeText={setSite} /> : null}
      <Field testID="save-user" label="Username or email" value={user} onChangeText={setUser} autoCapitalize="none" autoCorrect={false} />
      <Press onPress={() => setShow(!show)} style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: radius.m, backgroundColor: t.fill }}>
        <T v="callout" style={{ flex: 1 }} selectable={show}>{show ? req.password : "•".repeat(Math.min(16, (req.password || "").length))}</T>
        <Icon name={show ? "eyeOff" : "eye"} size={18} color={t.label2} />
      </Press>
      <View style={{ flexDirection: "row", gap: 10, marginTop: space.s }}>
        <Button title="Not now" kind="secondary" style={{ flex: 1 }} onPress={closeFill} />
        {!unchanged ? <Button testID="save-go" title={same ? "Update" : "Save"} style={{ flex: 1 }} onPress={save} /> : null}
      </View>
    </View>
  );
}
