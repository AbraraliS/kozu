# Card bills: CardDocket's features in Kozu

Status: built in 1.30.0 (branch `card-bills`, on top of 1.29.0). Source: https://github.com/kartikpuri95/carddocket at
`f1a731e`, MIT, Copyright (c) 2026 krtk.dev. CardDocket runs on a laptop, reads Gmail every 15 minutes and serves a page to
the phone. Kozu does the same job on the phone itself, with no server.

| CardDocket | In Kozu | Where |
| --- | --- | --- |
| Finds statements in Gmail (OAuth, 15-minute sync) | Kept, for any number of Gmail accounts, off until connected. Bank SMS and a PDF opened or shared into Kozu work without it | `lib/imap.ts`, `lib/mail.ts`, `lib/mailstore.ts`, `lib/billsms.ts`, `lib/sharedfile.ts` |
| Unlocks PDFs with rules from name, birth date, card | Kept. Uses names, birth dates and digits already in the Wallet, keeps the one that worked with the card | `cardbill.ts` `passwords`, `billstore.ts` |
| Reads HDFC, ICICI, IDFC FIRST, Axis statements | Kept, rewritten for the phone with Kozu's own PDF reader | `lib/pdf.ts`, `lib/cardbill.ts` |
| Checks that the lines add up to the total | Kept, shown on the bill | `cardbill.ts` |
| Merchant names and categories | Kept, mapped to Kozu's own categories | `lib/shops.ts` |
| Dues list, days left, overdue | Kept | `bills.tsx`, Today, Wallet |
| Spend by category, all lines, past bills | Kept | `bill/[key].tsx` |
| Same charge twice, fees marked | Kept | `bills.ts` `twice` |
| UPI link and QR, card UPI IDs per bank, 1 rupee test | Kept. The payee is never taken from a message or a statement | `bills.ts` `cardVpa`, `features/bills.tsx` |
| Payment seen in mail marks the bill paid | Kept, and in bank SMS and Khata too | `mail.ts`, `billsms.ts`, `bills.ts` `paidOn` |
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

## Second look at CardDocket (1 Jan 2027)

What it had and Kozu lacked, now built: its CRED receipts counted once beside the bank's own message (3 days), the card's
product name read from the statement mail, a drawing of its own on each card, a category the owner picks for a shop, a finder
across every card's spends, opening an unfinished UPI payment again, and "your bank confirmed this ID" once the bank reported a
payment to it. Its statement password check now also runs natively, about ten times faster.

Left out on purpose: its laptop server and web page and its Gmail sign-in through a Google project of the
user's own.

## Not proven yet

- No real statement, bank message or bank mail was used, only made-up ones, and Gmail itself was not reached: the mail part was
  tested against a pretend Gmail and a real mail server (Dovecot). The four layouts follow CardDocket's rules.
- Axis's UPI ID form comes from CardDocket; ICICI's and IDFC FIRST's were read on the banks' own pages.

## Mail

| | App password (built) | Google sign-in, read only |
| --- | --- | --- |
| Set up by | each user, about 2 minutes, needs 2-Step Verification | the owner first makes a Google Cloud project |
| Google's rules | works today; Google says app passwords "aren't recommended" | `gmail.readonly` is a restricted permission: the app must be verified, again every year. Unverified: a warning, and 100 new users for the life of the project. In testing: 100 named users, signed out every 7 days |
| A stolen key can | read, send and delete all mail, until it is deleted at Google | read all mail, until it is revoked |

Sources, read 1 Jan 2027: support.google.com/mail/answer/185833, support.google.com/cloud/answer/15549945 and 9110914,
developers.google.com/workspace/gmail/imap/imap-extensions.

Neither can be limited to bank mail, so Kozu limits itself: the phone's part can reach only imap.gmail.com, the mailbox is
opened read-only, and the searches name the banks' addresses. Reading sits behind `Imap`, so a read-only sign-in can take its
place later without touching the rest. Outlook.com no longer takes passwords over IMAP; Yahoo, iCloud and Zoho do, but how
they mark a signed mail is not documented well enough to trust, so they are left out. Their bank mail can be forwarded to
Gmail: the bank's signature stays on it.

Speed: nothing runs until 6 seconds after Kozu opens, then at most twice an hour. Accounts are read side by side, each mail
once, alerts only their first 96 KB.
