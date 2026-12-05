# Kozu security

Kozu holds bank logins, card numbers, IDs and passwords, so it is built so that losing the phone, the sync
server or a backup file does not give anyone those secrets. This page says how, and what it cannot protect.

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

- Leaving Kozu locks it and wipes the key from memory. Screenshots and the recent-apps preview are blocked.
- A **second check** (fingerprint, face, or the phone's PIN) is needed before a password, card number or
  secret is shown, copied, edited, shared or filled, even while Kozu is open. One check covers 30 seconds.
- **Two-step login (2FA)** with any authenticator app (Google Authenticator, Authy, Aegis, 2FAS). Kozu asks for
  the code when it matters, not every time: a password unlock every 14 days on a phone, linking a new phone
  (checked by the sync server, which refuses a used code and locks for 15 minutes after 5 wrong ones),
  changing the master password, making a new recovery key, and turning 2FA off. Fingerprint unlock does not
  ask. The recovery key turns 2FA off if the authenticator is lost.
- After 5 wrong master passwords each next try waits longer (30 s, doubling, up to 15 minutes).
- Copied secrets are marked sensitive (hidden from keyboard clipboard previews) and cleared after 45 s.
- Android backups of the app's data are off (`allowBackup=false`).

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
- The API is rate limited per address (120 calls a minute, 5 new vaults a minute).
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

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private report instead:
**Security → Report a vulnerability** on this repository. You will get a reply as soon as possible, and
credit in the release notes if you want it.

## Supported versions

Only the latest release gets fixes. The app offers new releases inside Settings → Updates.
