// A wallet card can count in your money: a bank account card becomes a bank page, a credit card a
// credit card page (what you owe), a debit card points at its bank page, prepaid/forex a wallet page.
// Changing the amount later books a "Balance fix" entry, so history stays right. Pure and tested.
import { BALANCE_FIX, type Account, type Kind, type Txn } from "./money";

type CardLike = { cardType: string; variant?: string; bank?: string; number?: string; limit?: string | number; title?: string };

/** What kind of page this card counts as, or null if it can't hold money. */
export function linkKind(c: CardLike): Kind | null {
  if (c.cardType === "account") return "bank";
  if (c.cardType !== "payment") return null;
  if (c.variant === "Credit") return "card";
  if (c.variant === "Prepaid" || c.variant === "Forex") return "wallet";
  return "bank";
}

/** Label for the amount field: credit cards ask what is used, the rest what is there now. */
export const amountLabel = (k: Kind) => (k === "card" ? "Used so far" : "Balance now");

/** Credit cards store what you owe as a minus balance. */
export const toBalance = (k: Kind, amount: number) => (k === "card" ? -Math.abs(amount) : amount);
export const fromBalance = (k: Kind, bal: number) => (k === "card" ? Math.max(0, -bal) : bal);

export function linkPlan(c: CardLike, opts: { account?: Account; current?: number; amount: number; day: string }) {
  const kind = linkKind(c)!;
  const digits = String(c.number || "").replace(/\D/g, "");
  const name = c.bank || c.title || (kind === "card" ? "Credit card" : kind === "wallet" ? "Prepaid card" : "Bank");
  const target = toBalance(kind, opts.amount);
  const limit = Number(c.limit) || undefined;
  if (!opts.account) {
    const account: Partial<Account> = { name, kind, opening: target, openingDate: opts.day, ...(digits.length >= 4 ? { last4: digits.slice(-4) } : {}), ...(kind === "card" && limit ? { limit } : {}) };
    return { account, fix: null as Partial<Txn> | null };
  }
  // The page follows the card: a credit card changed to a debit or savings card makes its page a bank page (and back).
  const account: Partial<Account> = { ...opts.account, kind, ...(kind === "card" && limit ? { limit } : {}), ...(!opts.account.last4 && digits.length >= 4 ? { last4: digits.slice(-4) } : {}) };
  const diff = Math.round((target - (opts.current || 0)) * 100) / 100;
  const fix: Partial<Txn> | null = diff
    ? { kind: diff > 0 ? "income" : "expense", amount: Math.abs(diff), ...(diff > 0 ? { to: opts.account.id } : { from: opts.account.id }), category: BALANCE_FIX, date: opts.day, note: "Balance fix", source: "manual" }
    : null;
  return { account, fix };
}

/** The wallet card after its Khata page changed kind (Edit page: Card -> Bank and back), so both say the same. */
export function cardForKind<C extends CardLike>(c: C, kind: Kind): C {
  const now = linkKind(c);
  if (!now || now === kind) return c;
  if (c.cardType === "account") return kind === "card" ? { ...c, cardType: "payment", variant: "Credit" } : c;
  if (kind === "card") return { ...c, variant: "Credit" };
  if (kind === "wallet") return { ...c, variant: "Prepaid" };
  if (kind === "bank") return { ...c, variant: "Debit" };
  return c;
}
