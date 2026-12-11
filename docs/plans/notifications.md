# Plan: payment-app notifications (Google Pay, PhonePe, Paytm)

Status: not built. SMS reading and the SMS alert notification were made more accurate in 1.23.0 (tested formats
in `app/tests/fixtures/sms-in.ts`). Some payments send no SMS (UPI Lite, wallets, some banks), only an app
notification. This plan reads those too.

## How

- A `NotificationListenerService` in our own module (`app/modules/kosh-sms`, Kotlin). The person turns it on in
  Android's "Notification access" screen; Kozu opens that screen from Settings › Auto-fill. Off by default.
- Allow-list of package names only (Google Pay, PhonePe, Paytm, BHIM, bank apps the person picks). Every other app's
  notifications are ignored at the first line, never read.
- The same filter as SMS: `OTP_RE` drops codes at once; only lines with a money verb and an amount pass. The text
  is parsed by a shared `readPaymentText` (the SMS reader generalised), kept as a summary only (amount, direction,
  party, time). It goes into the encrypted vault the next time Kozu is open; until then it waits in app-private
  storage as that summary, never the notification text.
- Duplicates: the same amount and party within 10 minutes of an SMS with the same amount is one item.

## Why not now

It needs a device to test (Android notification access behaves differently per maker) and a careful look at
what a listener may keep while the vault is locked. Do it in its own batch with a phone at hand.

## Tests

- Made-up notification texts for each app (paid, received, failed, request, cashback offer) in the fixtures.
- Kotlin allow-list and code filter kept the same as the TypeScript side, checked by a test like the SMS one.
