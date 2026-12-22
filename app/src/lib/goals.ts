// Savings goals: an amount to reach, by a day if you like. The money is either a page's own balance ("Emergency fund"
// kept in one bank) or what you have put aside so far. Goals never change a balance. Pure, tested.
export type Goal = { id: string; name: string; target: number; by?: string; /** Follow this page's balance. */ page?: string; /** Put aside by hand. */ saved?: number; at: number; done?: boolean };
const r2 = (n: number) => Math.round(n * 100) / 100;

export function goalState(g: Goal, bal: Record<string, number>, day: string) {
  const saved = r2(Math.max(0, g.page ? bal[g.page] || 0 : g.saved || 0));
  const left = r2(Math.max(0, g.target - saved));
  const share = g.target > 0 ? Math.min(1, saved / g.target) : 0;
  const days = g.by ? Math.round((Date.parse(g.by) - Date.parse(day)) / 86400000) : null;
  // Full months left, at least one, so the last weeks do not ask for a tiny divisor.
  const perMonth = left > 0 && days != null && days > 0 ? Math.ceil(left / Math.max(1, days / 30.44)) : null;
  return { saved, left, share, days, perMonth, late: left > 0 && days != null && days < 0 };
}
export function checkGoal(g: Partial<Goal>): string | null {
  if (!g.name?.trim()) return "Give it a name.";
  if (!(Number(g.target) > 0) || !Number.isSafeInteger(Math.round(Number(g.target) * 100))) return "Enter the amount to reach.";
  if (g.by && !/^\d{4}-\d{2}-\d{2}$/.test(g.by)) return "Pick a day.";
  return null;
}
