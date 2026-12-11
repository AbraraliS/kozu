// Passwords: every login, PIN and secret in the wallet, searchable, grouped by bank or site, with a checkup
// (weak, reused, old), import from Google Password Manager / Chrome / Bitwarden and export. All on this phone,
// inside the encrypted vault; sync sends only ciphertext.
import { away } from "../lib/vault";
import { friendlyError } from "../lib/errors";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { router } from "expo-router";
import * as Sharing from "expo-sharing";
import { useEffect, useMemo, useState } from "react";
import { AppState, FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { verifyUser } from "../lib/biometric";
import { clearClipboardLater } from "../lib/clip";
import { checkup, groupLabel, groupOf, loginsFromCsv, sameLogin, searchLogins } from "../lib/bin";
import { isSecretType, typeOf } from "../lib/cards";
import { autofillOn, autofillSupported, openAutofillSettings } from "../../modules/kosh-autofill";
import { saveSettings, useCards, useSettings, type Card } from "../lib/hooks";
import { useVault } from "../lib/vault";
import { CARD_ICON, Icon } from "../ui/Icon";
import { Button, Card as Box, Chip, Empty, Field, IconButton, Press, Segmented, T, haptic } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { radius, space, useTheme } from "../ui/theme";
import { Fab } from "../ui/Screen";

type Item = Card & Record<string, any>;
const titleOf = (c: Item) => c.site || c.bank || c.title || c.service || c.store || c.insurer || typeOf(c.cardType).label;
/** Login secrets (not ID numbers that are only hidden on screen, like an RC's chassis number or a CVV). */
const CRED = ["password", "txnPassword", "loginPin", "tpin", "profilePassword", "security", "secretKey", "phrase", "passphrase", "totp", "pin"];
/** Items that hold a login secret: one of those fields filled, or a secret detail added under More details. */
const hasSecret = (c: Item) => CRED.some((k) => c[k]) || (c.extra || []).some((x: any) => x.secret && x.value);

export default function Passwords() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const cards = useCards() as Item[];
  const [q, setQ] = useState("");
  const [view, setView] = useState<"all" | "groups">("all");
  const [only, setOnly] = useState<"" | "weak" | "reused" | "old">("");
  const [making, setMaking] = useState(false);

  // Passwords live here, not in the Wallet: logins, net banking, secret keys and recovery phrases.
  const secrets = useMemo(() => cards.filter((c) => isSecretType(c.cardType)), [cards]);
  const settings = useSettings();
  const [fillOn, setFillOn] = useState(autofillOn());
  useEffect(() => { const s = AppState.addEventListener("change", (x) => { if (x === "active") setFillOn(autofillOn()); }); return () => s.remove(); }, []);
  const health = useMemo(() => checkup(secrets.map((c) => ({ id: c.id, password: c.password, updatedAt: c.updatedAt }))), [secrets]);
  const flagged = useMemo(() => {
    if (only === "weak") return new Set(health.weak);
    if (only === "reused") return new Set(health.reused.flat());
    if (only === "old") return new Set(health.old);
    return null;
  }, [only, health]);

  const list = useMemo(() => {
    // Groups bring a bank's card and its logins together; the plain list is credentials only.
    const base = view === "groups" ? cards : secrets;
    const hits = searchLogins(base.map((c) => ({ ...c, site: titleOf(c), note: `${c.note || ""} ${c.group || ""} ${typeOf(c.cardType).label}` })), q) as Item[];
    return flagged ? hits.filter((c) => flagged.has(c.id)) : hits;
  }, [cards, secrets, q, view, flagged]);

  const sections = useMemo(() => {
    if (view !== "groups") return null;
    const m = new Map<string, Item[]>();
    for (const c of list) m.set(groupOf(c), [...(m.get(groupOf(c)) || []), c]);
    // Groups the owner made first; everything not in a group at the end.
    return [...m.entries()].map(([k, items]) => ({ k, label: groupLabel(k, cards), items })).sort((a, b) => (!a.k ? 1 : !b.k ? -1 : a.label.localeCompare(b.label)));
  }, [list, view, cards]);

  const copyPw = async (c: Item) => {
    const v = c.password || c.loginPin || c.pin || c.secretKey || "";
    if (!v) return router.push({ pathname: "/card/[id]", params: { id: c.id } });
    if (!(await verifyUser("Copy password"))) return;
    await Clipboard.setStringAsync(v, { android: { isSensitive: true } });
    haptic.light();
    toast("Password copied. Clears from Kozu in 45 s");
    clearClipboardLater(v);
    useVault.getState().put("card", { ...c, usedAt: Date.now() });
  };

  const doImport = async () => {
    const r = await away(() => DocumentPicker.getDocumentAsync({ type: ["text/csv", "text/comma-separated-values", "text/plain", "application/octet-stream"], copyToCacheDirectory: true }));
    if (r.canceled || !r.assets?.[0]) return;
    const file = new File(r.assets[0].uri);
    try {
      const found = loginsFromCsv(await file.text());
      if (!found.length) return toast("No passwords found in that file. Export as CSV from Google Password Manager or Bitwarden.", { error: true });
      const fresh = found.filter((x) => !cards.some((c) => sameLogin(c as any, x)));
      if (fresh.length) await useVault.getState().putMany("card", fresh as any);
      haptic.success();
      toast(`Imported ${fresh.length}${found.length - fresh.length ? `, ${found.length - fresh.length} already saved` : ""}. Now delete the CSV file: it is not encrypted.`);
    } catch (e: any) {
      toast(friendlyError(e, "Could not read the file"), { error: true });
    } finally {
      try { file.delete(); } catch {}
    }
  };

  const more = () =>
    openMenu({
      title: "Passwords",
      items: [
        { label: "Import from Google, Chrome or Bitwarden", icon: "download", testID: "pw-import", onPress: doImport },
        { label: "Recycle bin", icon: "trash", onPress: () => router.push("/bin") },
      ],
    });

  const issues = health.weak.length + health.reused.length + health.old.length;
  const Row = ({ c, last }: { c: Item; last: boolean }) => (
    <Press testID={`pw-${c.id}`} onPress={() => router.push({ pathname: "/card/[id]", params: { id: c.id } })} scaleTo={0.99}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: space.l, paddingRight: 6, minHeight: 64, borderBottomWidth: last ? 0 : 0.5, borderColor: t.sep }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <T v="headline" style={{ color: t.accent }}>{String(titleOf(c)).slice(0, 1).toUpperCase() || "•"}</T>
      </View>
      <View style={{ flex: 1, paddingVertical: 10 }}>
        <T v="body" lines={1}>{titleOf(c)}</T>
        <T v="footnote" c="label2" lines={1}>{c.username || c.holder || typeOf(c.cardType).label}{c.totp ? " · 2FA" : ""}</T>
      </View>
      {hasSecret(c) ? <IconButton icon="copy" label={`Copy password for ${titleOf(c)}`} bg="transparent" tint={t.label2} onPress={() => copyPw(c)} /> : <Icon name={CARD_ICON[c.cardType] || "folder"} size={18} color={t.label3} />}
    </Press>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>Passwords</T>
        <IconButton testID="pw-more" icon="more" label="Import, export, recycle bin" onPress={more} />
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={sections ? [] : list}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: insets.bottom + 120, width: "100%", maxWidth: 760, alignSelf: "center" }}
        ListHeaderComponent={
          <View style={{ gap: space.m, marginBottom: space.m }}>
            {autofillSupported() && !fillOn && !settings.autofillCardHidden ? (
              <View style={{ padding: 14, borderRadius: radius.l, backgroundColor: t.accentSoft, gap: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                  <Icon name="lock" size={22} color={t.accent} />
                  <View style={{ flex: 1 }}>
                    <T v="headline">Fill passwords in apps</T>
                    <T v="footnote" c="label2">Make Kozu your autofill, in place of Google. It fills and saves logins.</T>
                  </View>
                </View>
                <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
                  <Button testID="autofill-skip" title="Not now" small kind="plain" onPress={() => {
                    haptic.tap();
                    saveSettings({ autofillCardHidden: true });
                    toast("Turn it on any time in Settings › Auto-fill");
                  }} />
                  <Button testID="autofill-on" title="Turn on" small onPress={() => { haptic.tap(); away(async () => openAutofillSettings()); }} />
                </View>
              </View>
            ) : null}
            <Field testID="pw-search" placeholder="Search site, username, group" value={q} onChangeText={setQ} autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />
            {secrets.length ? (
              <Box>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: issues ? t.orange + "22" : t.green + "22", alignItems: "center", justifyContent: "center" }}>
                    <Icon name="shield" size={22} color={issues ? t.orange : t.green} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <T v="headline">{issues ? "Checkup" : "All good"}</T>
                    <T v="footnote" c="label2">{secrets.length} saved · stored only on this phone, encrypted</T>
                  </View>
                </View>
                {issues ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                    {health.weak.length ? <Chip testID="chk-weak" label={`${health.weak.length} weak`} active={only === "weak"} onPress={() => setOnly(only === "weak" ? "" : "weak")} /> : null}
                    {health.reused.length ? <Chip testID="chk-reused" label={`${health.reused.flat().length} reused`} active={only === "reused"} onPress={() => setOnly(only === "reused" ? "" : "reused")} /> : null}
                    {health.old.length ? <Chip testID="chk-old" label={`${health.old.length} over a year old`} active={only === "old"} onPress={() => setOnly(only === "old" ? "" : "old")} /> : null}
                  </View>
                ) : null}
              </Box>
            ) : null}
            <Segmented value={view} onChange={(v) => setView(v as any)} options={[["all", "Passwords"], ["groups", "Groups"]]} />
            {view === "groups" ? (
              making ? <NewGroup items={cards} onDone={() => setMaking(false)} /> : (
                <Press testID="group-make" onPress={() => setMaking(true)} style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 48, paddingHorizontal: 14, borderRadius: radius.l, borderWidth: 1, borderStyle: "dashed", borderColor: t.sep }}>
                  <Icon name="add" size={20} color={t.accent} />
                  <T v="body" c="accent">New group</T>
                </Press>
              )
            ) : null}
            {sections ? sections.map((s) => (
              <View key={s.k} style={{ marginTop: space.s }}>
                <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginHorizontal: 4, marginBottom: 6 }}>
                  <T v="headline">{s.label}</T>
                  <T v="footnote" c="label3">{s.items.length}</T>
                </View>
                <Box pad={false}>{s.items.map((c, i) => <Row key={c.id} c={c} last={i === s.items.length - 1} />)}</Box>
              </View>
            )) : null}
            {!sections && list.length ? <View style={{ height: 0 }} /> : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <View style={{ backgroundColor: t.surface, borderTopLeftRadius: index === 0 ? radius.l : 0, borderTopRightRadius: index === 0 ? radius.l : 0, borderBottomLeftRadius: index === list.length - 1 ? radius.l : 0, borderBottomRightRadius: index === list.length - 1 ? radius.l : 0, overflow: "hidden" }}>
            <Row c={item} last={index === list.length - 1} />
          </View>
        )}
        ListEmptyComponent={!sections ? (
          <Box>
            <Empty icon="lock" title={q || only ? "Nothing matches" : "Your passwords, on your phone"} sub={q || only ? undefined : "Save logins, PINs and keys, or bring them from Google Password Manager or Bitwarden."}
              action={q || only ? undefined : "Import passwords"} onAction={doImport} />
          </Box>
        ) : undefined}
      />
      {/* Add sits under the thumb; hold it for the other kinds (net banking, secret key, recovery phrase). */}
      <Fab testID="pw-add" label="Add password" onPress={() => router.push({ pathname: "/card-edit", params: { type: "login" } })}
        onLongPress={() => openMenu({ title: "Add", items: [
          { label: "Password", icon: "lock", onPress: () => router.push({ pathname: "/card-edit", params: { type: "login" } }) },
          { label: "Net banking", icon: "bank", onPress: () => router.push({ pathname: "/card-edit", params: { type: "netbank" } }) },
          { label: "Secret key", icon: "lock", onPress: () => router.push({ pathname: "/card-edit", params: { type: "apikey" } }) },
          { label: "Recovery phrase", icon: "shield", onPress: () => router.push({ pathname: "/card-edit", params: { type: "seed" } }) },
          { label: "Import passwords", icon: "download", onPress: doImport },
        ] })} />
    </View>
  );
}

/** Make a group by hand: a name, then tick the items that belong in it. */
function NewGroup({ items, onDone }: { items: Item[]; onDone: () => void }) {
  const t = useTheme();
  const [name, setName] = useState("");
  const [pick, setPick] = useState<Set<string>>(new Set());
  const save = async () => {
    const g = name.trim();
    if (!g || !pick.size) return;
    await useVault.getState().putMany("card", items.filter((c) => pick.has(c.id)).map((c) => ({ ...c, group: g })) as any);
    haptic.success();
    toast(`${g}: ${pick.size} item${pick.size === 1 ? "" : "s"}`);
    onDone();
  };
  return (
    <Box>
      <Field testID="group-new-name" label="Group name" placeholder="SBI, Office, Family..." value={name} onChangeText={setName} autoFocus />
      <T v="footnote" c="label2" style={{ marginTop: 4, marginBottom: 6 }}>Tick what goes in it</T>
      {items.map((c) => {
        const on = pick.has(c.id);
        return (
          <Press key={c.id} onPress={() => setPick((x) => { const n = new Set(x); on ? n.delete(c.id) : n.add(c.id); return n; })}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 }}>
            <Icon name={on ? "checkCircle" : "circle"} size={22} color={on ? t.accent : t.label3} />
            <View style={{ flex: 1 }}>
              <T v="body" lines={1}>{titleOf(c)}</T>
              <T v="caption" c="label3" lines={1}>{typeOf(c.cardType).label}{c.group ? ` · in ${c.group}` : ""}</T>
            </View>
          </Press>
        );
      })}
      <View style={{ flexDirection: "row", gap: 10, marginTop: space.m }}>
        <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={onDone} />
        <Button testID="group-save" title="Make group" style={{ flex: 1 }} disabled={!name.trim() || !pick.size} onPress={save} />
      </View>
    </Box>
  );
}
