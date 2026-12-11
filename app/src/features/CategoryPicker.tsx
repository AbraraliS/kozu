// Category chips for Spent and Got, with "+ New" to make your own (name, icon, a few words that mean it).
// Long-press one of your own to remove it. Kozu AI can also make new ones (hooks.addCategories).
import { useMemo, useState } from "react";
import { router } from "expo-router";
import { Modal, Pressable, TextInput, View } from "react-native";
import { useBackClose } from "../lib/back";
import { addCategories, removeCategory, saveSettings, useSettings, useCategories, useTxns } from "../lib/hooks";
import { cleanCatName, isCustomCat, knownCat, type CustomCat, type TxnKind } from "../lib/money";
import { CAT_ICON_CHOICES, catIcon, Icon, type IconName } from "../ui/Icon";
import { Button, Chip, Press, T, haptic } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { catKey, rankCats, toggleHidden, visibleCats } from "../lib/catlist";
import { font, radius, space, useTheme } from "../ui/theme";

const SHOWN = 8;

export function CategoryPicker({ kind, value, onChange }: { kind: TxnKind; value?: string; onChange: (name: string) => void }) {
  const t = useTheme();
  const settings = useSettings();
  const txns = useTxns();
  // Most used first (last 90 days), so the usual few are one tap away; the rest open with More and a search.
  const cats = useCategories(kind);
  const all = useMemo(() => rankCats(visibleCats(cats, settings.hiddenCats, kind, value), txns, kind), [cats, kind, settings.hiddenCats, value, txns]);
  const custom = settings.categories || [];
  const [editing, setEditing] = useState<CustomCat>();
  const [making, setMaking] = useState(false);
  const [more, setMore] = useState(false);
  const [q, setQ] = useState("");
  const shown = more ? all.filter(([n]) => !q.trim() || n.toLowerCase().includes(q.trim().toLowerCase())) : all.filter(([n], i) => i < SHOWN || n === value);
  // A category not in the list (an old entry, or one AI just named) still shows, marked new.
  const extra = value && !all.some(([n]) => n === value) ? value : null;
  // Long-press any category: yours can be edited or removed; built-in ones can be hidden from the picker.
  const hold = (name: string) => isCustomCat(kind, name)
    ? openMenu({ title: name, sub: "Your category. Entries keep it.", items: [{ label: "Edit category", icon: "edit", onPress: () => { setEditing(custom.find((c) => c.kind === kind && c.name === name)); setMaking(true); } }, { label: "Remove category", icon: "trash", danger: true, onPress: () => { removeCategory(kind, name).catch(() => toast("Could not remove the category. Try again.", { error: true })); } }] })
    : openMenu({ title: name, sub: "Built in. Entries keep it.", items: [
        ...(name === "Other" ? [] : [{ label: "Hide from this list", icon: "hideEye" as const, onPress: () => { saveSettings({ hiddenCats: toggleHidden(settings.hiddenCats, catKey(kind, name)) }).then(() => toast(`${name} hidden. Show it again in Settings › Money › Categories.`)).catch(() => toast("Could not hide it. Try again.", { error: true })); } }]),
        { label: "All categories", icon: "settings", onPress: () => router.push({ pathname: "/settings", params: { section: "categories" } }) },
      ] });
  return (
    <>
      {more && all.length > SHOWN ? (
        <TextInput testID="cat-search" value={q} onChangeText={setQ} placeholder="Find a category" placeholderTextColor={t.label3} autoFocus
          style={{ height: 40, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 12, color: t.label, fontFamily: font.regular, fontSize: 15, marginBottom: 8 }} />
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {shown.map(([name]) => (
          <Chip key={name} testID={`cat-${name}`} label={name} icon={catIcon(kind, name)} active={value === name} onPress={() => { onChange(name); if (more) { setMore(false); setQ(""); } }} onLongPress={() => hold(name)} />
        ))}
        {extra ? <Chip label={`${extra} (new)`} icon="tag" active onPress={() => {}} /> : null}
        {all.length > SHOWN ? <Chip testID="cat-more" label={more ? "Fewer" : `More (${all.length - SHOWN})`} icon={more ? "close" : "more"} onPress={() => { haptic.tap(); setMore(!more); setQ(""); }} /> : null}
        <Chip testID="cat-new" label="New" icon="add" active={false} onPress={() => { haptic.tap(); setMaking(true); }} />
      </View>
      {making ? <NewCategory editing={editing} kind={kind} onClose={() => { setEditing(undefined); setMaking(false); }} onMade={(n) => { onChange(n); setEditing(undefined); setMaking(false); }} /> : null}
    </>
  );
}

export function NewCategory({ editing, kind, onClose, onMade }: { editing?: CustomCat; kind: TxnKind; onClose: () => void; onMade: (name: string) => void }) {
  const t = useTheme();
  const custom = useSettings().categories || [];
  const [name, setName] = useState(editing?.name || "");
  const [words, setWords] = useState(editing?.words?.join(", ") || "");
  const [icon, setIcon] = useState<IconName>((editing?.icon || "tag") as IconName);
  useBackClose(true, onClose);
  const clean = cleanCatName(name);
  const save = async () => {
    if (!clean) return;
    const known = knownCat(kind, clean);
    if (editing) {
      if (known && known !== editing.name) return toast("That category name is already used.", { error: true });
      try {
        await saveSettings({ categories: custom.map((c) => c.kind === editing.kind && c.name === editing.name
          ? { ...c, name: clean, icon, words: words.split(/[,\n]/).map((w) => w.trim()).filter(Boolean) } : c) });
        onMade(clean);
      } catch {
        toast("Could not save the category. Try again.", { error: true });
      }
      return;
    }
    if (!known) {
      try { await addCategories([{ name: clean, kind: kind === "income" ? "income" : "expense", icon, words: words.split(/[,\n]/).map((w) => w.trim()).filter(Boolean) }]); }
      catch { return toast("Could not add the category. Try again.", { error: true }); }
    }
    haptic.success();
    if (known) toast(`${known} is already there`);
    onMade(known || clean);
    setName(""); setWords(""); setIcon("tag");
  };
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-start", padding: space.l, paddingTop: "14%" }}>
        <Pressable testID="cat-sheet" onPress={() => {}} style={{ backgroundColor: t.elevated, borderRadius: 28, padding: space.l, gap: space.m }}>
          <T v="headline">{editing ? "Edit category" : kind === "income" ? "New income category" : "New spending category"}</T>
          <TextInput testID="cat-name" autoFocus value={name} onChangeText={setName} placeholder="Name, like Pet care" placeholderTextColor={t.label3} maxLength={24}
            style={{ height: 48, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 14, color: t.label, fontFamily: font.semibold, fontSize: 17 }} />
          <TextInput testID="cat-words" value={words} onChangeText={setWords} placeholder="Words that mean it (optional): vet, dog food" placeholderTextColor={t.label3}
            style={{ height: 44, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 14, color: t.label, fontFamily: font.regular, fontSize: 15 }} />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {CAT_ICON_CHOICES.map((n) => (
              <Press key={n} accessibilityLabel={n} onPress={() => setIcon(n)} scaleTo={0.9}
                style={{ width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: icon === n ? t.accent : t.fill }}>
                <Icon name={n} size={20} color={icon === n ? t.accentInk : t.label2} />
              </Press>
            ))}
          </View>
          <Button testID="cat-save" title={editing ? "Save changes" : clean ? `Add "${clean}"` : "Add"} onPress={save} disabled={!clean} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
