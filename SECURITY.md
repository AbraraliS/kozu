# Kozu security

Kozu holds bank logins, card numbers, IDs and passwords, so it is built so that losing the phone, the sync
server or a backup file does not give anyone those secrets. This page says how, and what it cannot protect.

## Threat model in short

Kozu tries to protect your data against:

- someone who gets the phone while Kozu is locked, or a copy of its database or backup file;
- the sync server, or whoever runs or takes over it (it is treated as untrusted);
- other apps on the same phone that are not rooted: overlays that trick you into tapping, apps that open
  Kozu with a crafted link, apps that read the clipboard or screenshots, and phone-to-phone or cloud copies
  made by Android itself.

It cannot protect against a phone that is rooted, infected with malware that has accessibility or root
access, or unlocked and in someone else's hands while Kozu is open. See **Limits** below.

## Encryption

- Every record is encrypted on the phone with AES-256-GCM before it is stored, synced or backed up. Each write
  gets a fresh random 96-bit IV, and the record's id is bound in as additional data, so a record cannot be
  changed or moved to another record without Kozu noticing (`app/src/lib/crypto.ts`).
- The vault key is a random 256-bit key. It is stored only wrapped:
  - by the master password through **Argon2id, 64 MiB, 3 passes, 4 lanes** (Bitwarden's default). Vaults made
    with the older 32 MiB setting move up on the next password unlock;
  - by a 200-bit printable recovery key through HKDF-SHA256, shown once;
  - on the phone, the password wrapping is also **bound to the phone's security chip**: the key from the
    password is mixed with a secret kept by the Android Keystore, which never leaves the chip. A copy of the
    database cannot be tried against passwords on any other machine. The password-only wrapping exists only
    on the sync server (behind the link code and 2FA) and, encrypted, for this phone to send there;
  - for fingerprint unlock, in the Android Keystore (`requireAuthentication`, strong biometrics; a new
    fingerprint on the phone invalidates it).
- Libraries: @noble ciphers and hashes (audited, MIT), native Argon2id from BouncyCastle for speed, the
  platform's secure random generator.

## On the phone

- Leaving Kozu locks it and wipes the key from memory. Screenshots, screen recording and the recent-apps
  preview are blocked by default. Settings › Security › Block screenshots turns that off for this phone after a
  fingerprint or password check; the lock screen stays blocked.
- A **second check** (fingerprint, face, or the phone's PIN) is needed before a password, card number or
  secret is shown, copied, edited, shared or filled, even while Kozu is open. One check covers 30 seconds.
- **Two-step login (2FA)** with any authenticator app (Google Authenticator, Authy, Aegis, 2FAS). Kozu asks for
  the code when it matters, not every time: a password unlock every 14 days on a phone, linking a new phone
  (checked by the sync server, which refuses a used code and locks for 15 minutes after 5 wrong ones),
  changing the master password, making a new recovery key, and turning 2FA off. Fingerprint unlock does not
  ask. The recovery key turns 2FA off if the authenticator is lost.
- After 5 wrong master passwords each next try waits longer (30 s, doubling, up to 15 minutes).
- Copied secrets are marked sensitive (hidden from keyboard clipboard previews) and cleared after 45 s (the
  recovery key after 2 minutes). Android 10+ does not let a background app read the clipboard, so when Kozu is
  not in front at that moment it clears the clipboard without checking what is there.
- Android backups of the app's data are off: `allowBackup=false` for Google Drive backups, and data extraction
  rules that exclude every file from both cloud backup and phone-to-phone transfer (which Android 12+ would
  otherwise still allow).
- **Overlays (tapjacking):** Kozu's windows ignore touches while another app's window covers them
  (`filterTouchesWhenObscured`), so a fake screen on top cannot make you tap "Copy" or "Fill" in Kozu.
  Android 12+ also blocks most such overlays itself.
- **Remote-control apps:** apps such as AnyDesk, and most screen-reading malware, use Android's Accessibility access.
  On Android 14+ Kozu lets only real accessibility tools read or press its screen. On every version, while an installed
  app holds that access, Kozu refuses to show, copy, fill or share a card or password and names the app. You can trust an app you
  chose yourself; that needs your fingerprint or the phone's PIN.
- **No way in from the internet:** Kozu has no remote commands, no push messages (Firebase's receiver is removed from the
  app), no open port and no code download. Every connection is made by Kozu itself, over HTTPS with the phone's own certificates, so a
  proxy in between cannot read it.
- **Links from other apps:** a `kosh://` link can open only the home page or the bank-message inbox, and
  any values in it are dropped. Notification taps open only the screens Kozu's own reminders use. Nothing
  can be pre-filled, saved or revealed from a link.
- **App components:** only what Android needs is reachable from outside: the launcher screen, the
  autofill service (only Android itself can bind it), and the new-SMS receiver (only the phone's SMS system
  can send to it). The autofill window is not exported.
- **Rooted or debugged phone:** release builds show a one-time warning when the phone looks rooted or a
  debugger is attached. These checks are hints that are easy to hide from; Kozu never relies on them.

## SMS and OTPs

Reading bank SMS is off until you turn it on, and needs Android's SMS permission.

- The SMS inbox is read on the phone by Kozu's own code (`app/modules/kosh-sms`). Before a message reaches
  the rest of the app, the native code blanks out the text and sender of any message that looks like a
  login or payment code (OTP, verification code, "do not share", "... is your code") and of any message
  with no money word in it (personal chats). Only the message id and time cross over for those.
- From bank and UPI messages Kozu keeps a short summary ("Debited INR 500 UPI"), the amount, the matched page,
  the merchant name and the bank reference. The message text itself is never stored, logged or synced.
- Payment app notifications are read only from the apps you picked, never from the phone's messages app, and with the
  same code filter.
- Items waiting for your tap (and their copies in the recycle bin) stay on the phone: they are left out of
  sync. An item you confirm becomes a normal diary entry, which syncs encrypted like every other entry.
- The optional "Alert me" notification shows only the amount and direction ("₹1,250 debited"), is hidden on
  the lock screen ("New bank message"), and disappears after 2 minutes. OTP and offer messages never cause
  one. It opens only Kozu's inbox.
- Kozu has no crash reporting or analytics, and release builds do not log message contents.
- The code-message pattern is one list, kept the same in the native filter (`SmsAlertReceiver.kt`) and in
  `lib/redact.ts`; a test fails if they drift apart. It also covers mandate PINs, UPI PIN, CVV and "use 123456 to".
- Nothing with a code reaches any AI: before every Kozu AI request (to your own server or a cloud provider) a
  sentence that looks like a login or payment code is removed (`dropCodes`), on top of the number masking for
  cloud providers.

## What leaves the phone

- **Sync server** (`worker/`): only ciphertext of the money side: pages, entries, notes and settings. Wallet
  cards, IDs, passwords, net banking, keys and their photos never sync; the server deletes any copy an
  earlier version sent. The server signs devices in with a random 256-bit token (stored hashed) and never
  sees a key.
- **The server is not trusted.** Even someone who takes it over cannot:
  - read anything: it holds ciphertext only;
  - get the password-wrapped key without the join secret from a link code, and with 2FA on, without the
    current authenticator code; a vault id alone gives nothing, and a link code cannot read, change or delete
    synced data;
  - swap the wrapped keys to lock the owner out: the key info carries a seal made with the vault key, and the
    app refuses key info without a valid one;
  - forge or replay records: every record opens only with the vault key under its own id, and an old copy
    passed off as newer is refused;
  - make the app do anything: the server only stores and returns blobs.
- The API is rate limited per address (120 calls a minute, 5 new vaults a minute). Request bodies are capped
  at 8 MB (checked on the bytes read, not only the declared length), ids are checked against a strict
  pattern, every database query is parameterised, secrets and hashes are compared in constant time, and the
  2FA counters are updated in one database statement, so many requests at once cannot skip the wrong-code
  lock or use one code twice. The server sends no CORS headers: browsers on other sites cannot call it.
- **Backup file**: everything, encrypted: the same ciphertext rows plus the password-wrapped key. There is
  no plain-text export of passwords or entries.
- **Kozu AI**: only the money side, with numbers masked. Passwords, card and ID numbers are never sent.
- **Autofill**: a password goes into another app only after the second check. A website address counts only
  when a real browser reports it (apps can write any address into their own screen), and a login whose name
  only looks like the app (fake apps copy bank names) is filled only after a warning.
- **Updates**: only APKs from this repository's GitHub Releases, over HTTPS. Android refuses any APK not
  signed with Kozu's key.

## Limits

- A rooted or infected phone can read what is on screen or in memory while Kozu is open. Keep the phone
  updated and locked, and do not install apps from unknown sources.
- Use a long master password. A copy of the phone's database cannot be guessed at without the phone; the
  sync server's copy can be, by someone who has the link code and, with 2FA on, the authenticator.
- If the phone has no screen lock, Kozu cannot do the second check and refuses to show secrets.
- The root and debugger warning is a hint, not a protection: rooting tools can hide from it.
- With the SMS permission granted, Kozu itself can read the whole inbox; the filtering above is Kozu's own
  code, not an Android limit. Other apps with that permission can read your SMS too, Kozu cannot stop them.
- The OTP filter is a list of common wordings. A code message worded in an unusual way could pass it; such a
  message is still dropped later unless it also reads as a bank debit or credit, and even then only the
  short summary is kept.
- Debug builds (for development only) allow screenshots and keep the vault open on the emulator.
- The public sync server has no storage quota per vault; a self-hosted server can require an invite code
  (`INVITE_CODE`).

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private report instead:
**Security → Report a vulnerability** on this repository. You will get a reply as soon as possible, and
credit in the release notes if you want it.

## Supported versions

Only the latest release gets fixes. The app offers new releases inside Settings → Updates.
