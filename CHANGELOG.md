# Changelog

## 1.0.4

### Security
- Removed the hidden automatic newsletter FOLLOW action that ran whenever the WhatsApp connection opened.
- Kept `newsletterFollow(jid)` available for explicit, caller-initiated follows.
- Bumped the package version to 1.0.4. This source change removes the exact flagged auto-follow code; it does not itself clear third-party malware advisories or prove the host system is clean.


## 1.0.3

### Fixed
- **Sound stickers were dropped on receive.** `Message.audioStickerMessage` (field 134, `FutureProofMessage`) was
  missing from WAProto, so incoming native sound stickers decoded to an empty message. Added to `WAProto/index.js`
  and `index.d.ts` (same pattern as `lottieStickerMessage`) and to `normalizeMessageContent` so it is unwrapped
  like the other sticker wrappers.

## 1.0.2

### Added
- `getMediaType` returns `chat_theme` for `protocolMessage.chatThemeSetting`, so group chat theme / wallpaper
  messages are sent with the `mediatype="chat_theme"` attribute. (`lib/Socket/messages-send.js`)

## 1.0.1

Stability / correctness release. No public API removed or renamed; custom features (newsletter media upload,
interactive messages, albums, extra message types) were not modified.

### Fixed
- **WebSocket `close()` could hang forever** on an already-closed socket, or on a peer that never completes the
  close handshake. It now returns immediately for CLOSED sockets and falls back to `terminate()` after a timeout.
  (`lib/Socket/Client/websocket.js`)
- **`send()` on a missing socket never invoked its callback**, leaving promisified callers waiting for the full
  connect timeout. It now calls back with an error. (`websocket.js`)
- **Unhandled rejections from incoming frames**: a throwing listener or malformed frame inside
  `onMessageReceived` was an unhandled rejection. Now routed to `onUnexpectedError`. (`lib/Socket/socket.js`)
- **Unhandled rejections in `CB:message|call|receipt|notification` listeners** (e.g. the ACK for an ignored JID
  failing because the socket closed). (`lib/Socket/messages-recv.js`)
- **Orphan QR timer** if the server sent `pair-device` twice; **stacked keep-alive intervals** guard;
  **un-caught `sendNode` failures** in `pair-device` / `offline_preview` handlers. (`socket.js`)
- **Empty `catch {}`** around websocket close in `end()` now logs.
- **Error 463 details were never fetched**: the `isReachoutTimelocked` branch was unreachable because the `463`
  branch matched first. The restriction details are now fetched (read-only query, de-duplicated across bursts).
  Messages still are **not** retried and are still reported as `ERROR`, never as sent.
- **Retry limit could be disabled**: `maxMsgRetryCount: undefined` made `count >= undefined` always false
  (unbounded retries). Invalid values now fall back to 5. (`lib/Utils/message-retry-manager.js`)
- **Retry cache index corruption**: evicting an old entry deleted the id→key index of a newer entry with the same id.
- **Rejecting phone-request callback** was an unhandled rejection.
- **Auth state**: `creds.json`/key files are now written via temp-file + rename (a crash mid-write used to leave a
  truncated file), and an unreadable/corrupt `creds.json` now throws instead of silently becoming a brand-new
  registration (which unlinks the session). Missing file (first run) behaves as before.
  (`lib/Utils/use-multi-file-auth-state.js`)

### Added
- `lib/Utils/proto-checker.js` + `npm run check:proto`: WAProto consistency checker (see docs/AUDIT.md for what it
  can and cannot prove).
- `lib/Utils/reconnect-manager.js`: opt-in reconnect policy (exponential backoff + jitter, reconnect lock,
  retry budget, disconnect classification; never auto-reconnects on logged-out / replaced / restriction).
- `tests/` (44 tests, `npm test`, Node's built-in runner, no network, no real WhatsApp traffic).

### Not changed (see docs/AUDIT.md)
- **WAProto was NOT updated.** No verifiable upstream source was reachable during this work.
