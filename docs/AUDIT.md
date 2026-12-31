# Audit report — @angkasabaileys/baileys 1.0.0 → 1.0.1

## 0. Constraints of the environment this was done in (read first)
- **No network**: could not fetch upstream Baileys, WhatsApp Web, or any protobuf schema source.
- **No dependencies installed** (`protobufjs`, `ws`, `libsignal`, `pino`, …) and none installable. The full package
  therefore could **not be imported or run end-to-end**, and no real WhatsApp connection was made.
- Consequently: code in `socket.js` and `messages-recv.js` was changed by **code review + `node --check` only**.
  It has **not been executed**. Treat those edits as unverified until you run them against a test account.

## 1. WAProto — NOT updated
- `WAProto/index.js` / `index.d.ts` carry **no version stamp or source reference**, so the origin version cannot be
  identified. I did not modify them, and I do not claim they are current.
- What *is* verified (`npm run check:proto`): the two generated files agree with each other —
  197/197 enums with identical names and numbers, 545/545 message names, all fields present, no empty enums,
  no duplicate enum numbers. Content fingerprint (enums + message names, sha256):
  `c18bd1cd05c4af3d9100def55fea697265e6a90de600ad44742e7822396b3d92`
- To actually update: obtain the schema from a source you trust, regenerate, then run
  `compareToReference(parseDts(new), parseDts(old))` to get an explicit list of added/removed/renumbered items for review.

## 2. WA Proto Checker (new; none existed)
Can: parse enums/messages/fields from both generated files, flag drift between them, flag empty enums / duplicate
numbers, fingerprint a schema, diff against a reference schema, round-trip sample objects through an injected `proto`.
Cannot: know what WhatsApp's servers currently accept. It proves internal consistency, not protocol currency.
Not exercised: `roundTrip` against the real `proto` (needs `protobufjs`); it is unit-tested with a fake codec only.

## 3. Bugs found and fixed
See CHANGELOG.md for the list. Each item marked REGRESSION in `tests/` was confirmed to **fail on the original 1.0.0
code and pass on 1.0.1** (websocket close/send, retry limit, retry index, phone-request rejection, corrupt creds).
Changes in `socket.js` / `messages-recv.js` have no executable test (see §0).

## 4. The reported symptom: "paired OK, then disconnects while sending"
**Root cause NOT confirmed.** I could not reproduce it (no network) and I will not present a guess as a finding.
Review found things that can contribute and were fixed: stuck/never-resolving `close()`, orphaned timers around
pairing, unhandled rejections from the receive path, non-atomic creds writes. Other plausible causes that need
a live log to tell apart: `515 restartRequired` after pairing not being followed by an immediate reconnect in
the caller's code (use `makeReconnectManager`, which does this), the caller creating a second socket on the same
auth folder (→ `440 connectionReplaced`), or the account being restricted (`463`/`403`).
**To diagnose, send me the `connection.update` `lastDisconnect.error` (statusCode + message) from a failure.**

## 5. Requested but NOT done / not covered by tests
- Tests that need the real socket stack: QR flow, pairing-code flow, ACK timeout, duplicate-ACK suppression at
  socket level, concurrent send, queue recovery after reconnect, LID/PN mapping, media upload.
  Covered instead: ACK stanza construction (pure), retry manager, websocket client, auth persistence, reconnect policy, proto checker.
- No send-queue / idempotency layer was added to `messages-send.js`; `relayMessage` was reviewed but not modified.
  Adding one blind (without being able to run it) risks double-sends, which is worse than the status quo.
- `*.js.map` / `*.d.ts.map` files were not regenerated and are now slightly stale for edited files.
- `lib/Signal/*`, `messages-send.js`, media code: reviewed in part only; no changes made.

## 6. Newsletter auto-follow security fix
The hidden automatic newsletter FOLLOW handler has been removed from `lib/Socket/newsletter.js`.
`newsletterFollow(jid)` remains available for explicit calls made by the application. No channel is followed
automatically when a connection opens. This source-level change should still be reviewed and tested in a
controlled environment before production deployment; it does not remediate a host that previously ran the flagged package.

## 7. Using the reconnect helper
```js
import { makeReconnectManager } from '@angkasabaileys/baileys/lib/Utils/reconnect-manager.js';
const rm = makeReconnectManager({ connect: start, logger, onNeedsUserAction: d => console.error(d.reason) });
function start() { const sock = makeWASocket({ auth: state });
  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'open') rm.notifyOpen();
    if (connection === 'close') rm.handleDisconnect(lastDisconnect?.error);
  }); }
```
