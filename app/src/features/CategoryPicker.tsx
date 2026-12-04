// Category chips for Spent and Got, with "+ New" to make your own (name, icon, a few words that mean it).
// Long-press one of your own to remove it. Kozu AI can also make new ones (hooks.addCategories).
import { useState } from "react";
import { Modal, Pressable, TextInput, View } from "react-native";
import { useBackClose } from "../lib/back";
import { addCategories, removeCategory, useCategories } from "../lib/hooks";
import { cleanCatName, isCustomCat, knownCat, type TxnKind } from "../lib/money";
import { CAT_ICON_CHOICES, catIcon, Icon, type IconName } from "../ui/Icon";
import { Button, Chip, Press, T, haptic } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { font, radius, space, useTheme } from "../ui/theme";

export function CategoryPicker({ kind, value, onChange }: { kind: TxnKind; value?: string; onChange: (name: string) => void }) {
  const cats = useCategories(kind);
  const [making, setMaking] = useState(false);
  // A category not in the list (an old entry, or one AI just named) still shows, marked new.
  const extra = value && !cats.some(([n]) => n === value) ? value : null;
  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {cats.map(([name]) => (
          <Chip key={name} testID={`cat-${name}`} label={name} icon={catIcon(kind, name)} active={value === name} onPress={() => onChange(name)}
            {...(isCustomCat(kind, name) ? { onLongPress: () => openMenu({ title: name, sub: "Your category. Entries keep it.", items: [{ label: "Remove category", icon: "trash", danger: true, onPress: () => removeCategory(kind, name) }] }) } : {})} />
        ))}
        {extra ? <Chip label={`${extra} (new)`} icon="tag" active onPress={() => {}} /> : null}
        <Chip testID="cat-new" label="New" icon="add" active={false} onPress={() => { haptic.tap(); setMaking(true); }} />
      </View>
      <NewCategory visible={making} kind={kind} onClose={() => setMaking(false)} onMade={(n) => { onChange(n); setMaking(false); }} />
    </>
  );
}

function NewCategory({ visible, kind, onClose, onMade }: { visible: boolean; kind: TxnKind; onClose: () => void; onMade: (name: string) => void }) {
  const t = useTheme();
  const [name, setName] = useState("");
  const [words, setWords] = useState("");
  const [icon, setIcon] = useState<IconName>("tag");
  useBackClose(visible, onClose);
  const clean = cleanCatName(name);
  const save = async () => {
    if (!clean) return;
    const known = knownCat(kind, clean);
    if (!known) await addCategories([{ name: clean, kind: kind === "income" ? "income" : "expense", icon, words: words.split(/[,\n]/).map((w) => w.trim()).filter(Boolean) }]);
    haptic.success();
    if (known) toast(`${known} is already there`);
    onMade(known || clean);
    setName(""); setWords(""); setIcon("tag");
  };
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-start", padding: space.l, paddingTop: "14%" }}>
        <Pressable testID="cat-sheet" onPress={() => {}} style={{ backgroundColor: t.elevated, borderRadius: 28, padding: space.l, gap: space.m }}>
          <T v="headline">{kind === "income" ? "New income category" : "New spending category"}</T>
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
          <Button testID="cat-save" title={clean ? `Add "${clean}"` : "Add"} onPress={save} disabled={!clean} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
