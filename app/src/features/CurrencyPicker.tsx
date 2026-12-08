// Searchable list of currencies. Shows the chosen one first; typing filters by code, name or symbol.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { currencyOf, searchCurrencies } from "../lib/currency";
import { Icon } from "../ui/Icon";
import { Card, Field, Row, T } from "../ui/kit";
import { useTheme } from "../ui/theme";

export function CurrencyPicker({ value, onChange, limit = 40, testID = "currency" }: { value?: string; onChange: (code: string) => void; limit?: number; testID?: string }) {
  const t = useTheme();
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const found = searchCurrencies(q);
    if (q || !value) return found.slice(0, limit);
    const cur = currencyOf(value);
    return [cur, ...found.filter((c) => c.code !== cur.code)].slice(0, limit);
  }, [q, value, limit]);
  return (
    <View>
      <Field testID={`${testID}-search`} placeholder="Search: dollar, EUR, $" value={q} onChangeText={setQ} autoCapitalize="none" autoCorrect={false} />
      <Card pad={false}>
        {list.length ? list.map((c, i) => (
          <Row key={c.code} testID={`${testID}-${c.code}`} title={c.name} sub={c.code} last={i === list.length - 1}
            right={<View style={{ flexDirection: "row", alignItems: "center", gap: 10, minWidth: 44, justifyContent: "flex-end" }}>
              <T v="callout" c="label2">{c.symbol}</T>
              {c.code === value ? <Icon name="check" size={18} color={t.accent} /> : null}
            </View>}
            onPress={() => onChange(c.code)} />
        )) : <Row title="No match" />}
      </Card>
    </View>
  );
}
