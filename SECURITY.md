# Security policy

Kozu holds money records, passwords and ID numbers, so security reports matter most.

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private report instead:
**Security → Report a vulnerability** on this repository. You will get a reply as soon as possible, and
credit in the release notes if you want it.

## Supported versions

Only the latest release gets fixes. The app offers new releases inside Settings → Updates.

## How Kozu protects data

- Records are encrypted with AES-256-GCM under a random vault key (`app/src/lib/crypto.ts`).
- The vault key is wrapped by the password (Argon2id) and by a recovery code; fingerprint unlock keeps
  it in the Android Keystore.
- The key is wiped when the app goes to the background.
- The sync server (`worker/`) stores only ciphertext and a hash of the sync token.
- Password items, card numbers and ID numbers are never put into AI prompts.
