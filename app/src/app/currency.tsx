// Home currency and exchange rates for pages kept in another currency.
import { useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { currencyOf, fetchRates, foreignCodes } from "../lib/currency";
import { saveSettings, useAccounts, useSettings } from "../lib/hooks";
import { CurrencyPicker } from "../features/CurrencyPicker";
import { Button, Card, Field, Section, T, haptic } from "../ui/kit";
import { NavHeader } from "../ui/Screen";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

export default function CurrencySettings() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const s = useSettings();
  const accounts = useAccounts();
  const home = currencyOf(s.currency || "INR");
  const codes = foreignCodes(accounts, home.code);
  const rates = s.rates || {};
  const [busy, setBusy] = useState(false);

  const setHome = (code: string) => {
    if (code === home.code) return;
    haptic.tap();
    // Rates were in the old home currency; they no longer mean anything.
    saveSettings({ currency: code, rates: {}, ratesAt: undefined });
    toast(`Amounts now in ${code}`);
  };
  const setRate = (code: string, text: string) => {
    const v = Number(text.replace(/[^\d.]/g, ""));
    const next = { ...rates };
    if (v > 0) next[code] = v; else delete next[code];
    saveSettings({ rates: next });
  };
  const update = async () => {
    setBusy(true);
    try {
      const got = await fetchRates(codes, home.code);
      if (!Object.keys(got).length) throw new Error("none");
      saveSettings({ rates: { ...rates, ...got }, ratesAt: Date.now() });
      haptic.success();
      toast("Rates updated");
    } catch {
      toast("Could not get rates. Check the internet, or type them.", { error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardAwareScrollView bottomOffset={32} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 60 }}>
        <NavHeader title="Currency" />
        {codes.length ? (
          <Section title="Rates">
            <Card>
              {codes.map((c) => (
                <Field key={c} testID={`rate-${c}`} label={`1 ${c} = ? ${home.code}`} keyboardType="decimal-pad" placeholder="Not set"
                  value={rates[c] ? String(rates[c]) : ""} onChangeText={(x) => setRate(c, x)} />
              ))}
              <Button testID="rates-update" title="Update rates" kind="secondary" small icon="sync" loading={busy} onPress={update} />
              <T v="footnote" c="label3" style={{ marginTop: space.s }}>
                {s.ratesAt ? `Updated ${new Date(s.ratesAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}. ` : ""}Pages without a rate stay out of totals.
              </T>
            </Card>
          </Section>
        ) : null}
        <Section title="Home currency">
          <CurrencyPicker value={home.code} onChange={setHome} testID="home-currency" />
        </Section>
      </KeyboardAwareScrollView>
    </View>
  );
}
