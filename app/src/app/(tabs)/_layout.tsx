// The platform's own tab bar: Material 3 navigation bar on Android, the iOS tab bar on iPhone.
import { NativeTabs } from "expo-router/native-tabs";
import { usePending } from "../../lib/hooks";
import { useTheme } from "../../ui/theme";

export default function Tabs() {
  const t = useTheme();
  const pending = usePending();
  return (
    <NativeTabs
      backgroundColor={t.dark ? "#0E0E10" : "#FFFFFF"}
      tintColor={t.accent}
      iconColor={{ default: t.label2, selected: t.dark ? "#1A1407" : "#FFFFFF" }}
      indicatorColor={t.accent}
      rippleColor={t.accentSoft}
      labelStyle={{ default: { color: t.label2, fontFamily: "Inter_500Medium", fontSize: 12 }, selected: { color: t.label, fontFamily: "Inter_600SemiBold", fontSize: 12 } }}
      labelVisibilityMode="labeled"
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf={{ default: "book.pages", selected: "book.pages.fill" }} md={{ default: "menu_book", selected: "menu_book" }} />
        <NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
        {pending.length ? <NativeTabs.Trigger.Badge>{String(pending.length)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="khata">
        <NativeTabs.Trigger.Icon sf="indianrupeesign.circle" md="currency_rupee_circle" />
        <NativeTabs.Trigger.Label>Khata</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="wallet">
        <NativeTabs.Trigger.Icon sf={{ default: "wallet.bifold", selected: "wallet.bifold.fill" }} md="wallet" />
        <NativeTabs.Trigger.Label>Wallet</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="notes">
        <NativeTabs.Trigger.Icon sf={{ default: "note.text", selected: "note.text" }} md="sticky_note_2" />
        <NativeTabs.Trigger.Label>Notes</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
