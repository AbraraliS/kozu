# Card bills: CardDocket's features in Kozu

Status: built in 1.30.0 (branch `card-bills`, on top of 1.29.0). Source: https://github.com/kartikpuri95/carddocket at
`f1a731e`, MIT, Copyright (c) 2026 krtk.dev. CardDocket runs on a laptop, reads Gmail every 15 minutes and serves a page to
the phone. Kozu does the same job on the phone itself, with no server and no mail access.

| CardDocket | In Kozu | Where |
| --- | --- | --- |
| Finds statements in Gmail (OAuth, 15-minute sync) | Changed: bank SMS tell the bill; the PDF is opened or shared into Kozu. No mail access | `lib/billsms.ts`, `lib/sharedfile.ts` |
| Unlocks PDFs with rules from name, birth date, card | Kept. Uses names, birth dates and digits already in the Wallet, keeps the one that worked with the card | `cardbill.ts` `passwords`, `billstore.ts` |
| Reads HDFC, ICICI, IDFC FIRST, Axis statements | Kept, rewritten for the phone with Kozu's own PDF reader | `lib/pdf.ts`, `lib/cardbill.ts` |
| Checks that the lines add up to the total | Kept, shown on the bill | `cardbill.ts` |
| Merchant names and categories | Kept, mapped to Kozu's own categories | `lib/shops.ts` |
| Dues list, days left, overdue | Kept | `bills.tsx`, Today, Wallet |
| Spend by category, all lines, past bills | Kept | `bill/[key].tsx` |
| Same charge twice, fees marked | Kept | `bills.ts` `twice` |
| UPI link and QR, card UPI IDs per bank, 1 rupee test | Kept. The payee is never taken from a message or a statement | `bills.ts` `cardVpa`, `features/bills.tsx` |
| Payment seen in mail marks the bill paid | Changed: seen in bank SMS, and in Khata | `billsms.ts`, `bills.ts` `paidOn` |
| Spends since the last bill from alert mails | Already in Kozu: bank SMS go to Khata; the bill page adds them up | `bill/[key].tsx` |
| Next bill date | Kept | `bills.ts` `nextBill` |
| Groups of cards by person | Already in Kozu: "Whose" folders | Wallet |
| Hide a card | Kept | Settings `billHidden` |
| Due reminders | Kept, as Kozu's own reminders | `notify.ts` |
| PIN for the page | Already in Kozu: the vault and its lock | |
| Demo mode, autostart, Tailscale, landing page, keeping PDFs | Left out: they serve the laptop version | |

## Rules

- Bills are vault records of type `bill`. They stay on the phone like cards (`staysOnPhone`) and are never synced.
- Bill money is whole paise. Left to pay = total - the largest of (paid in Kozu, told by the bank, moved in Khata), never
  their sum, because all three describe the same money.
- One bill per card and closing day. A statement replaces what a message said and keeps its payments.
- An unknown layout never guesses: only labelled numbers are offered, and the owner saves them.

## Not proven yet

- No real statement or real bank message was used, only made-up ones. The four layouts follow CardDocket's rules.
- Axis's UPI ID form comes from CardDocket; ICICI's and IDFC FIRST's were read on the banks' own pages.

## Mail, later

Not built. Reading Gmail in the app needs Google's check of the app for a restricted permission; an app password gives the
whole mailbox. Sharing the PDF once a month needs neither.
