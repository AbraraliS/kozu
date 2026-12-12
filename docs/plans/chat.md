# Kozu Chat (plan only, not built)

Owner request 2026-12-12: optional end-to-end encrypted chat with unique, Telegram-style IDs, full featured
(not only text), on the app and the web. Off unless the user turns it on. Research: `research-2026-12.md` §7.

## Goals
- Opt in. A user without chat sees nothing new and the server stores nothing for them.
- A short, unique handle per user (`@name`, changeable) mapped to a random account id; find people by handle or by
  scanning a QR. No phone number or email needed.
- Messages, photos, voice notes, files, replies, reactions, edits, deletes, read receipts (can be turned off),
  groups. Same history on phone and web.
- End-to-end encrypted: the server sees only ciphertext, sizes and timing.

## Approach
- Protocol: MLS (RFC 9420) for both 1:1 and groups, using OpenMLS (MIT) compiled to WebAssembly for the web
  and through a small native module for Android. One protocol, no separate double-ratchet code.
  Ciphersuite MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519.
- Each device (phone, each linked browser) is its own MLS client. A new device is added by an existing one
  (same QR linking as the web login), so history can be shared without the server.
- Identity: an Ed25519 key per account, signed device keys; safety number shown as words + QR to compare in person.
- Server (same Kozu Worker, new tables, Durable Object per group for ordering):
  `handles`, `key_packages` (one-use), `mls_messages` (queue per device, deleted after delivery + 30 days max),
  `blobs` in R2 for media, each encrypted with a random key sent inside the MLS message.
- Delivery: WebSocket from the Durable Object while open; Android wakes through a silent push with no content
  (UnifiedPush or FCM data message with only "new"), then fetches.
- Abuse: rate limits per account, block and report (a report sends the reported messages, which the reporter
  can read, nothing else), invite-only server stays possible with INVITE_CODE.

## Out of scope for the first version
Voice and video calls, channels, bots, stickers store.

## Open questions for the owner
- Same server as sync, or a separate Worker so sync-only users can skip it? (Suggested: same Worker, off by `CHAT=off`.)
- Keep history forever on devices, or offer disappearing messages by default?
