// Settings > Money > Categories: your own categories (edit name, icon and words, or remove) and the built-in
// ones (hide from the picker; entries keep them). The same sheet as "+ New" in the entry screen.
import { useState } from "react";
import { Switch, View } from "react-native";
import { catKey, toggleHidden } from "../lib/catlist";
import { removeCategory, saveSettings, useCategories, useSettings } from "../lib/hooks";
import { isCustomCat, type CustomCat, type TxnKind } from "../lib/money";
import { catIcon } from "../ui/Icon";
import { Card, IconButton, Row, Section, Segmented, T, haptic } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";
import { NewCategory } from "./CategoryPicker";

export function CategoriesSettings() {
  const t = useTheme();
  const s = useSettings();
  const [kind, setKind] = useState<TxnKind>("expense");
  const all = useCategories(kind);
  const custom = s.categories || [];
  const mine = all.filter(([n]) => isCustomCat(kind, n));
  const builtIn = all.filter(([n]) => !isCustomCat(kind, n) && n !== "Other");
  const [sheet, setSheet] = useState<{ editing?: CustomCat } | null>(null);
  const remove = (name: string) => openMenu({ title: name, sub: "Entries keep this name.", items: [
    { label: "Remove category", icon: "trash", danger: true, testID: "cat-remove", onPress: () => {
      removeCategory(kind, name).then(() => toast(`${name} removed`)).catch(() => toast("Could not remove it. Try again.", { error: true }));
    } },
  ] });
  const hide = (name: string) => {
    haptic.tap();
    saveSettings({ hiddenCats: toggleHidden(s.hiddenCats, catKey(kind, name)) }).catch(() => toast("Could not save. Try again.", { error: true }));
  };
  return (
    <>
      <View style={{ marginTop: space.l }}>
        <Segmented value={kind} options={[["expense", "Spent"], ["income", "Got"]]} onChange={(v) => { haptic.tap(); setKind(v); }} />
      </View>
      <Section title="Yours">
        <Card pad={false}>
          {mine.map(([name], i) => (
            <Row key={name} testID={`cats-${name}`} icon={catIcon(kind, name)} tint={t.accent} title={name}
              sub={custom.find((c) => c.kind === (kind === "income" ? "income" : "expense") && c.name === name)?.words?.join(", ") || undefined}
              onPress={() => setSheet({ editing: custom.find((c) => c.kind === (kind === "income" ? "income" : "expense") && c.name === name) })}
              right={<IconButton icon="trash" label={`Remove ${name}`} tint={t.label3} bg="transparent" onPress={() => remove(name)} />} />
          ))}
          <Row testID="cats-new" icon="add" tint={t.accent} title="New category" last onPress={() => { haptic.tap(); setSheet({}); }} />
        </Card>
      </Section>
      <Section title="Built in">
        <Card pad={false}>
          {builtIn.map(([name], i) => (
            <Row key={name} icon={catIcon(kind, name)} tint={t.label2} title={name} last={i === builtIn.length - 1}
              right={<Switch testID={`cats-show-${name}`} accessibilityLabel={`Show ${name}`} value={!(s.hiddenCats || []).includes(catKey(kind, name))} onValueChange={() => hide(name)} />} />
          ))}
        </Card>
        <T v="footnote" c="label3" style={{ marginTop: 8, marginHorizontal: 4 }}>Hidden ones leave the picker. Entries keep them.</T>
      </Section>
      {sheet ? <NewCategory editing={sheet.editing} kind={kind} onClose={() => setSheet(null)} onMade={(n) => { setSheet(null); toast(`${n} saved`); }} /> : null}
    </>
  );
}
