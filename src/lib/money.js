// Money flows: accounts (where money sits), entries (how it moves) and the maths on top.
// An entry is one of:
//   expense   money leaves an account to a category        { from, category }
//   income    money arrives in an account from a source    { to, category }
//   transfer  money moves between two accounts             { from, to }
// Credit cards and loans are accounts whose balance goes below zero; people are accounts too, so
// "lent ₹2,000 to Rahul" is a transfer and his balance shows what he owes you.

export const ACCOUNT_KINDS = [
  { id: "bank", label: "Bank", emoji: "🏦" },
  { id: "cash", label: "Cash", emoji: "💵" },
  { id: "wallet", label: "UPI / wallet", emoji: "📱" },
  { id: "card", label: "Credit card", emoji: "💳", liability: true },
  { id: "loan", label: "Loan / EMI", emoji: "🧾", liability: true },
  { id: "investment", label: "Investment", emoji: "📈" },
  { id: "gold", label: "Gold / assets", emoji: "🪙" },
  { id: "person", label: "Person", emoji: "🧑" },
  { id: "business", label: "Business", emoji: "🏪" },
  { id: "other", label: "Other", emoji: "📦" },
];
export const kindOf = (id) => ACCOUNT_KINDS.find((k) => k.id === id) || ACCOUNT_KINDS.at(-1);

export const EXPENSE_CATEGORIES = [
  ["Food", "🍔", ["food", "lunch", "dinner", "breakfast", "swiggy", "zomato", "restaurant", "tea", "chai", "snack", "pizza", "cafe"]],
  ["Groceries", "🛒", ["grocery", "groceries", "vegetable", "milk", "kirana", "blinkit", "zepto", "bigbasket", "dmart"]],
  ["Fuel", "⛽", ["petrol", "diesel", "fuel", "cng", "gas station"]],
  ["Travel", "🚕", ["uber", "ola", "auto", "rapido", "bus", "train", "flight", "taxi", "metro", "toll", "irctc", "travel"]],
  ["Bills", "💡", ["electricity", "bill", "recharge", "wifi", "internet", "broadband", "jio", "airtel", "vi ", "dth", "gas bill", "water"]],
  ["Rent", "🏠", ["rent", "maintenance"]],
  ["Shopping", "🛍️", ["amazon", "flipkart", "myntra", "shopping", "clothes", "shoes", "meesho"]],
  ["Health", "💊", ["medicine", "doctor", "hospital", "pharmacy", "medical", "gym", "health"]],
  ["Education", "📚", ["fees", "school", "college", "course", "book", "tuition"]],
  ["EMI", "🧾", ["emi", "loan", "installment"]],
  ["Subscriptions", "🔁", ["netflix", "spotify", "prime", "hotstar", "youtube", "subscription", "icloud", "google one"]],
  ["Family", "👪", ["family", "home", "mom", "dad", "gift"]],
  ["Business", "🏪", ["stock", "supplier", "business", "purchase", "inventory"]],
  ["Fees & tax", "🏛️", ["tax", "gst", "fee", "charges", "fine", "penalty"]],
  ["Other", "📦", []],
];
export const INCOME_CATEGORIES = [
  ["Salary", "💼", ["salary", "payroll", "stipend"]],
  ["Business", "🏪", ["sale", "sales", "business", "client", "invoice", "payment received", "order"]],
  ["Freelance", "🧑‍💻", ["freelance", "project", "gig"]],
  ["Interest", "🏦", ["interest", "dividend", "fd"]],
  ["Refund", "↩️", ["refund", "cashback", "reversal"]],
  ["Gift", "🎁", ["gift", "shagun"]],
  ["Other", "📦", []],
];
export const catEmoji = (kind, name) => (kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).find(([n]) => n === name)?.[1] || "📦";

export const sortByDate = (a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0);

export function balances(accounts, txns) {
  const bal = {};
  for (const a of accounts) bal[a.id] = Number(a.opening) || 0;
  for (const t of txns) {
    const amt = Number(t.amount) || 0;
    if ((t.kind === "expense" || t.kind === "transfer") && t.from && t.from in bal) bal[t.from] -= amt;
    if ((t.kind === "income" || t.kind === "transfer") && t.to && t.to in bal) bal[t.to] += amt;
  }
  return bal;
}

export function totals(accounts, bal) {
  let assets = 0;
  let debts = 0;
  let owedToMe = 0;
  let iOwe = 0;
  for (const a of accounts) {
    if (a.archived) continue;
    const v = bal[a.id] || 0;
    if (a.kind === "person") {
      if (v > 0) owedToMe += v;
      else iOwe += -v;
    } else if (kindOf(a.kind).liability) {
      // A credit card or loan below zero is money owed; above zero is a credit balance.
      if (v < 0) debts += -v;
      else assets += v;
    } else assets += v;
  }
  return { assets, debts, owedToMe, iOwe, net: assets + owedToMe - debts - iOwe };
}

export const monthKey = (date) => String(date || "").slice(0, 7);
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function inPeriod(t, period) {
  if (!period || period === "all") return true;
  return monthKey(t.date) === period;
}

export function periodSummary(txns, period) {
  let income = 0;
  let expense = 0;
  const byCat = {};
  for (const t of txns) {
    if (!inPeriod(t, period)) continue;
    const amt = Number(t.amount) || 0;
    if (t.kind === "income") income += amt;
    if (t.kind === "expense") {
      expense += amt;
      byCat[t.category || "Other"] = (byCat[t.category || "Other"] || 0) + amt;
    }
  }
  return { income, expense, saved: income - expense, byCat: Object.entries(byCat).sort((a, b) => b[1] - a[1]) };
}

// Sankey data: income sources -> accounts -> spending, plus net transfers between accounts.
// Edges that would make a loop are dropped (a Sankey cannot draw loops); they stay in the list view.
export function flowGraph(accounts, txns, period) {
  const nodes = [];
  const index = new Map();
  const node = (key, name, color) => {
    if (!index.has(key)) {
      index.set(key, nodes.length);
      nodes.push({ name, color });
    }
    return index.get(key);
  };
  const accName = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const edges = new Map();
  const add = (a, b, v) => {
    if (a === b || v <= 0) return;
    edges.set(`${a}>${b}`, (edges.get(`${a}>${b}`) || 0) + v);
  };
  for (const t of txns) {
    if (!inPeriod(t, period)) continue;
    const v = Number(t.amount) || 0;
    if (t.kind === "income" && accName[t.to]) add(`in:${t.category || "Other"}`, `acc:${t.to}`, v);
    if (t.kind === "expense" && accName[t.from]) add(`acc:${t.from}`, `out:${t.category || "Other"}`, v);
    if (t.kind === "transfer" && accName[t.from] && accName[t.to]) add(`acc:${t.from}`, `acc:${t.to}`, v);
  }
  // Net opposite transfers.
  for (const [k, v] of [...edges]) {
    const [a, b] = k.split(">");
    const back = edges.get(`${b}>${a}`);
    if (back && edges.has(k)) {
      if (v > back) {
        edges.set(k, v - back);
        edges.delete(`${b}>${a}`);
      } else if (back > v) {
        edges.set(`${b}>${a}`, back - v);
        edges.delete(k);
      } else {
        edges.delete(k);
        edges.delete(`${b}>${a}`);
      }
    }
  }
  // Drop edges that close a loop, biggest first kept.
  const kept = [];
  const adj = new Map();
  const reaches = (from, to, seen = new Set()) => {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (adj.get(from) || []).some((n) => reaches(n, to, seen));
  };
  for (const [k, v] of [...edges].sort((a, b) => b[1] - a[1])) {
    const [a, b] = k.split(">");
    if (reaches(b, a)) continue;
    adj.set(a, [...(adj.get(a) || []), b]);
    kept.push([a, b, v]);
  }
  const label = (key) => {
    const [p, rest] = key.split(/:(.*)/s);
    if (p === "acc") return [accName[rest]?.name || "Account", accName[rest]?.color || "#94a3b8"];
    if (p === "in") return [`${catEmoji("income", rest)} ${rest}`, "#34d399"];
    return [`${catEmoji("expense", rest)} ${rest}`, "#fb7185"];
  };
  const links = kept.map(([a, b, v]) => ({ source: node(a, ...label(a)), target: node(b, ...label(b)), value: v }));
  return { nodes, links };
}

// ---------- Quick entry parser (works offline, no AI needed) ----------
// "450 petrol from hdfc", "got 25000 salary in sbi", "lent 2000 to rahul", "1.5k cash to bank"
export function parseAmount(text) {
  const m = String(text).replace(/₹|rs\.?|inr/gi, " ").match(/(\d[\d,]*(?:\.\d+)?)\s*(k|l|lakh|lac|cr)?\b/i);
  if (!m) return null;
  let v = Number(m[1].replace(/,/g, ""));
  const unit = (m[2] || "").toLowerCase();
  if (unit === "k") v *= 1e3;
  if (unit === "l" || unit === "lakh" || unit === "lac") v *= 1e5;
  if (unit === "cr") v *= 1e7;
  return { value: v, raw: m[0] };
}

function findAccount(accounts, phrase) {
  if (!phrase) return null;
  const p = phrase.toLowerCase().trim();
  const words = p.split(/\s+/);
  let best = null;
  let score = 0;
  for (const a of accounts) {
    if (a.archived) continue;
    const name = a.name.toLowerCase();
    const names = [name, ...(a.aliases || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean)];
    for (const n of names) {
      let s = 0;
      if (p === n) s = 100;
      else if (p.startsWith(n) || n.startsWith(p)) s = 60;
      else if (words.some((w) => w.length > 2 && n.split(/\s+/).includes(w))) s = 40;
      else if (words.some((w) => w.length > 2 && n.includes(w))) s = 20;
      if (a.kind === words[0]) s = Math.max(s, 30);
      if (s > score) {
        score = s;
        best = a;
      }
    }
  }
  return best;
}

function guessCategory(list, text) {
  const t = ` ${text.toLowerCase()} `;
  for (const [name, , words] of list) if (words.some((w) => t.includes(w))) return name;
  return "Other";
}

export function parseQuick(text, accounts, defaultAccountId) {
  const raw = String(text || "").trim();
  const amt = parseAmount(raw);
  if (!amt) return null;
  const lower = raw.toLowerCase();
  const fromM = lower.match(/\b(?:from|via|using|by|with)\s+([a-z0-9 .&'-]+?)(?=\s+(?:to|into|in|for|on)\b|$)/);
  const toM = lower.match(/\b(?:to|into|in)\s+([a-z0-9 .&'-]+?)(?=\s+(?:from|via|using|for|on)\b|$)/);
  const from = findAccount(accounts, fromM?.[1]);
  const to = findAccount(accounts, toM?.[1]);
  const isIncome = /\b(got|received|receive|credited|salary|earned|income|refund|cashback)\b/.test(lower);
  const isLend = /\b(lent|lend|gave|give|paid back|returned)\b/.test(lower);
  const isBorrow = /\b(borrowed|took loan|got loan)\b/.test(lower);
  const desc = raw
    .replace(amt.raw, "")
    .replace(/\b(?:from|via|using|by|with|to|into|in)\s+([a-z0-9 .&'-]+?)(?=\s+(?:from|via|using|to|into|in|for|on)\b|$)/gi, (m, name) => (findAccount(accounts, name) ? "" : m))
    .replace(/\b(got|received|spent|paid|lent|gave|sent)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const base = { amount: amt.value, date: today(), note: desc };

  if (from && to && from.id !== to.id) return { ...base, kind: "transfer", from: from.id, to: to.id };
  if (to && (to.kind === "person" || isLend) && !isIncome) return { ...base, kind: "transfer", from: from?.id || defaultAccountId, to: to.id };
  if (isBorrow && from) return { ...base, kind: "transfer", from: from.id, to: defaultAccountId };
  if (isIncome) {
    const person = from && from.kind === "person" ? from : null;
    if (person) return { ...base, kind: "transfer", from: person.id, to: to?.id || defaultAccountId };
    return { ...base, kind: "income", to: (to || from)?.id || defaultAccountId, category: guessCategory(INCOME_CATEGORIES, lower) };
  }
  return { ...base, kind: "expense", from: (from || to)?.id || defaultAccountId, category: guessCategory(EXPENSE_CATEGORIES, lower) };
}

export function toCsv(accounts, txns) {
  const name = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [["Date", "Type", "Amount", "From", "To", "Category", "Note"]];
  for (const t of [...txns].sort(sortByDate)) rows.push([t.date, t.kind, t.amount, name[t.from] || "", name[t.to] || "", t.category || "", t.note || ""]);
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}
