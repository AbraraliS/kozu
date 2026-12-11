# Deals: shared investments, IPOs and profit shares

Status: plan only (2026-12-12). Not built.

## The kind of story it must handle

> "I applied for an IPO at 14,454 in 4 demat accounts: mine, my brother's, Papa's and Chirag's, all paid from my
> SBI. 3 were allotted, mine was not. Today I sold. In Papa's account I got 20,400. From the profit I give each
> account holder 1,000 or 15% of the profit, since it was their luck."

The same shape shows up in many other stories: money put into something in other people's names, money coming back
into their accounts, and a share agreed for them (IPO, a joint stock trade, a chit fund turn, a shared plot or
machine, a business trip where one person pays and others repay, a commission on a sale).

## What Kozu already has (enough to book it by hand)

- **Person pages** with a lena/dena balance (`lib/ledger.ts`): Dr = they owe me, Cr = I owe them.
- **Double entry with splits** (`lib/postings.ts`): one entry can move money from one page to several pages and
  categories.
- **Investments** (`lib/invest.ts`) for holdings, but not linked to people or pages.

Booked by hand with today's app, for Papa's account:

| Step | Entry | Papa's page after |
| --- | --- | --- |
| Apply | SBI → Papa 14,454 ("IPO for Papa's demat") | Papa owes 14,454 |
| Sale lands in Papa's bank | Papa page Dr 5,946 (income "IPO gain"), so Papa now holds 20,400 of mine | Papa owes 20,400 |
| His share (15% of 5,946 = 892) | Expense "Profit share", paid from Papa's page | Papa owes 19,508 |
| He sends money back | Papa → SBI 19,508 | 0 |

If he sends the full 20,400 instead, the last step is Papa → SBI 20,400 and his page shows **I owe Papa 892**, until
"paid Papa 892". The balance is always right as long as the share is a separate entry. The mistake to avoid is
booking only what arrived ("got 19,508 from Papa") with no share entry.

The refused application (mine) needs nothing: the money was only blocked, never left.

## What to add

1. **Deal page** (a new page kind, like a person or place): "IPO: <name>". It shows put in, came back, shares paid
   and profit, and closes the leftover into income ("IPO gain") or loss when you mark it done. Each person who held
   money for the deal is a line inside it, with their own lena/dena.
2. **Profit share rule** on the deal: a fixed amount, a percent of that person's profit, or "whichever is more" /
   "whichever is less". Kozu works out each share and books it. Shares that are already paid or deducted are
   marked, so nobody is paid twice.
3. **Guided "IPO" flow** in the plus menu: name, price per lot, which accounts (people), paid from which page, then
   later "allotted?" per person and "sold for" per person. Every step books the entries above.
4. **Kozu AI reads the story** (diary or Home): it turns the text into one proposal with all entries and the
   working shown ("profit 5,946 × 15% = 892"), and asks only what it cannot know ("1,000 or 15%: which one, or
   whichever is more?"). Everything goes through the review screen and one Undo (`applyProposals`).
5. **Settle-up view**: for each person, "send them" or "they send you" with one tap to book it, and a WhatsApp/share
   summary of the working.

## Open question for the owner

- "1,000 or 15% of profit": is it a choice per person, or a rule such as "whichever is more"?
