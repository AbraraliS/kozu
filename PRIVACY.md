# Kozu privacy policy

Last updated: 4 December 2026

Kozu is built so that your data stays on your phone. The developer cannot see it.

## What Kozu stores

Everything you put in Kozu (entries, khata pages, passwords, cards, IDs, notes, photos) is encrypted on
your phone with AES-256-GCM before it is saved. The key is protected by your password and your recovery
code. Without one of them nobody, including the developer, can read it.

## What leaves your phone, and only when you turn it on

| Feature | What is sent | Where |
| --- | --- | --- |
| Sync (off by default) | Encrypted records only | The sync server you choose (by default the project's Cloudflare Worker), which cannot decrypt them |
| Kozu AI (off until you choose a provider) | The text you type or speak, page names, a money summary when you ask a question, and a bill photo when you scan one | The provider you pick: your own Ollama server, or a cloud service (Groq, Google Gemini, OpenAI, Anthropic, OpenRouter, Mistral, or a custom address) with your own key. Passwords, card numbers, ID numbers, CVV and PIN are never sent. For cloud providers Kozu first masks phone numbers, emails, UPI IDs, PAN, Aadhaar, IFSC, card and account numbers; amounts stay. Each cloud provider's own terms decide whether it keeps or trains on what it receives (for example, Google's free Gemini tier may use it). Your own server is not masked because it is yours |
| Tidy by itself (off by default) | Short notes of entries without a category | The Kozu AI provider you picked, masked the same way |
| Investment prices | Fund codes and coin names you track | mfapi.in and CoinGecko |
| Bank mail (off until you connect an account) | Your Gmail address and app password, to sign in, and a search for card mails | Gmail only (imap.gmail.com), straight from your phone |
| Update check | A normal request for the latest release | GitHub (api.github.com) |

Bank SMS are read on the phone and never uploaded. If you turn on "Alert me for new ones", a small part of Kozu runs when an SMS arrives, even while Kozu is closed: it checks on the phone whether the message is a bank or UPI payment and, if so, shows a notification with the amount only (the lock screen shows just "New bank message"). It stores nothing and sends nothing. It also tells you when a new card bill arrives, without the amount. NFC card reading happens on the phone.

Card statements (PDF) you open or share into Kozu are read on the phone. The PDF is not kept. The bill, its password and the card's UPI ID stay in the locked vault on this phone and are never synced or sent to Kozu AI. When you pay, Kozu hands the card's UPI ID and the amount to the UPI app you choose; it never moves money itself.

Bank mail is off until you connect a Gmail account, and you can connect several. Kozu then signs in from your phone, straight to Gmail, with an app password you make at Google. It asks only for card statements and card alerts from HDFC, ICICI, Axis, IDFC FIRST and CRED, opens the mailbox to look only, and has no way to send, move or delete mail. It trusts a mail only when Gmail confirms that the bank's own domain signed it. It keeps the bill or the payment, not the mail. The app password sits in the locked vault on this phone and is never synced, never put in a backup and never sent to Kozu AI. Be aware that an app password itself opens the whole mailbox: anyone who got it could read and send mail until you delete it at Google. Google also ends it when you change your Google password. Removing the account in Kozu deletes Kozu's copy; delete the app password at Google as well.

## What Kozu does not do

No ads, no analytics, no tracking, no Kozu account, and no selling or sharing of data.

## Permissions

Camera (scanning), microphone (speaking entries), SMS (reading bank messages, if you allow it),
notifications (reminders), NFC (tapping a card), fingerprint (unlock) and installing updates. Each is
used only for the feature named.

## Deleting your data

Settings → Your data → Erase everything removes all data from the phone, and uninstalling the app does
the same. If you used sync, the encrypted copy stays on the sync server, where it cannot be read without
your key; to have it removed from the project's server, open an issue with your vault ID.

## Contact

Open an issue at https://github.com/AbraraliS/kozu/issues. For security problems see
[SECURITY.md](SECURITY.md).
