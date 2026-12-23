// Live prices, fetched only when the owner taps "Update prices". What leaves the phone: fund codes, stock symbols
// and coin ids, never amounts or units. Free sources without keys:
// - Mutual funds: mfapi.in (AMFI NAVs), https://api.mfapi.in/mf/{code}/latest
// - Crypto in the home currency: CoinGecko public API, /api/v3/simple/price
// Shares have no free keyless source that allows apps, so their price is typed by hand on the holding.
import { homeCurrency } from "./currency";
import type { Holding } from "./invest";

const get = async (url: string) => {
  const r = await fetch(url, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
};

export async function fetchPrices(list: Holding[]): Promise<{ prices: Record<string, number>; failed: string[] }> {
  const prices: Record<string, number> = {};
  const failed: string[] = [];
  const open = list.filter((h) => !h.closed && h.code?.trim());
  // Crypto: one call for all coins.
  const coins = open.filter((h) => h.asset === "crypto");
  if (coins.length) {
    try {
      const ids = [...new Set(coins.map((h) => h.code!.trim().toLowerCase()))].join(",");
      const cur = homeCurrency().toLowerCase();
      const j = await get(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=${cur}`);
      for (const h of coins) {
        const p = j?.[h.code!.trim().toLowerCase()]?.[cur];
        if (typeof p === "number") prices[h.id] = p; else failed.push(h.name);
      }
    } catch { failed.push(...coins.map((h) => h.name)); }
  }
  await Promise.all(open.filter((h) => h.asset === "mf").map(async (h) => {
    try {
      const j = await get(`https://api.mfapi.in/mf/${encodeURIComponent(h.code!.trim())}/latest`);
      const p = parseFloat(j?.data?.[0]?.nav);
      if (p > 0) prices[h.id] = p; else failed.push(h.name);
    } catch { failed.push(h.name); }
  }));
  return { prices, failed };
}

/** Find a mutual fund's AMFI code by name (mfapi.in search). */
export async function searchFunds(q: string): Promise<{ code: string; name: string }[]> {
  if (q.trim().length < 3) return [];
  const j = await get(`https://api.mfapi.in/mf/search?q=${encodeURIComponent(q.trim())}`);
  return (Array.isArray(j) ? j : []).slice(0, 8).map((x: any) => ({ code: String(x.schemeCode), name: String(x.schemeName) }));
}

/** Find a coin's CoinGecko id by name or ticker. */
export async function searchCoins(q: string): Promise<{ code: string; name: string }[]> {
  if (q.trim().length < 2) return [];
  const j = await get(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q.trim())}`);
  return (j?.coins || []).slice(0, 8).map((x: any) => ({ code: String(x.id), name: `${x.name} (${String(x.symbol).toUpperCase()})` }));
}
