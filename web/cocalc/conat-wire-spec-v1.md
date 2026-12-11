# Sagebrush page <-> CoCalc fs: wire spec v1 (Dec 11 2026)

Provenance: written by CoCalc's side of the pilot from cocalc-ai @ 88f576c170 (`src/packages/conat`) and sent to
Sagebrush on Dec 11 2026. The text below the rule is the spec as bundled here: its sha256 (the UTF-8 text after the
first rule, up to the v1 clarifications) is b24e7dfbf9313cb115e2391f77ecb530ef2430e1727a461fb573c2015a2ebe30. As relayed, the message's own digest had the prefix 528ad0ca12f6bbbb; the two differ
because the relay reformatted it (the sender's attribution line removed, markdown layout). The content is the
contract `web/cocalc/conat-wire.js` implements. Items marked **[PAGE, allowlist PR]** land in CoCalc's
allowlist PR (target Dec 12) and are pinned there; later changes come as a new spec version.

---

# Sagebrush page <-> CoCalc fs: wire spec v1 (Dec 11 2026)

This spec is for Sagebrush's own light client (web/cocalc/conat-wire.js: socket.io-client + @msgpack/msgpack). It is extracted from cocalc-ai @ 88f576c170 (`src/packages/conat`). Line references are into that tree.

Items marked **[PAGE, allowlist PR]** do not exist yet: they land in the allowlist PR (target Dec 12) and get pinned there. Everything else is conat as it is today.

## 1. Connect

- **URL:** from `connect_url`, `u = new URL(connect_url)`; the socket.io origin is `u.origin`, and the path is `u.pathname` (trailing `/` stripped) + `"/conat"` (`core/client.ts:583-591`).
- **Options:** `io(origin, {path, transports: ["websocket"], auth: {bearer: <page token>}})`.
  - websocket only; the server's `maxHttpBufferSize` is 8 MB per socket.io packet (`core/server.ts:662-679`).
  - The bearer goes in the handshake auth, not a message (`project-host/conat-auth.ts:120-133`). No cookies are needed: `withCredentials` is false.
- **Server `"info"` event (with an ack callback):** call `ack()` first, then read the payload `{max_payload: 8000000, id, clusterName, user}` (`core/server.ts:2974-3007`).
  - The server re-sends `"info"` until it is acked.
  - If `user.error` is set, sign-in was refused: `user.code` is `TOKEN_EXPIRED` | `PLACEMENT_STALE` | `EXAM_MODE` | `429`, and the server disconnects about 25 ms later.
- **Inbox prefix [PAGE, allowlist PR]:** `prefix = info.user.page_reply_prefix`. The host derives it from the verified token; the page never chooses it. Its form is pinned in the PR, likely `_INBOX.page-<uuid>`.
  - A page may subscribe ONLY to `prefix` and `prefix.*`. It may publish ONLY to `fs.project-<its project_id>`.
- **Lease:** the socket is disconnected when the page token's `exp` passes. Reconnect with the renewed token, and then subscribe again (subscriptions die with the socket).

## 2. Inbox subscription

- `inbox = prefix + "." + rid()`. `rid()` is 10 characters from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (`names.ts:25-39`).
- Subscribe with `emitWithAck("subscribe", {subject: inbox + ".*", queue: rid()})`. The ack is `{status: "added"|"already-added"}`, or `{error, code}` (403 forbidden; 429 over 500 subscriptions) (`core/server.ts:2864-2910`).
- Wait for the ack before the first request.
- **Delivery:** the server emits an event NAMED `inbox + ".*"` (the pattern) with `{subject, data}`. `subject` is the concrete reply subject (`core/server.ts:1620-1637`).
- After any reconnect, re-subscribe (on the re-sent `"info"`).

## 3. Request (one call)

- **Reply subject:** `reply = inbox + "." + rid()`.
- **Body:** `raw = msgpack.encode([methodName, argsArray], {ignoreUndefined: true})`; encoding id 0.
  - Omit trailing optional args: an `undefined` inside an array becomes nil.
- **Headers:** `{"CN-Reply": reply}`, on the LAST chunk only. No other headers are needed.
- **Chunked send** (`core/client.ts:2559-2599`):
  ```
  size = max(1000, info.max_payload - 100000)        // 7,900,000
  id = rid()
  for (i = 0, seq = 0; i < raw.length; i += size, seq++) {
    done = i + size >= raw.length ? 1 : 0
    v = [subject, id, seq, done, 0, raw.slice(i, i + size)]
    if (done) v.push({"CN-Reply": reply})            // v[6]; NEVER send v[7] (403)
    ack = await emitWithAck("publish", v)            // one event per chunk, in order
  }
  ```
- **Publish ack:** `{count, ...}` or `{error, code, retryMs?}`.
  - `code` 403 means not allowed, 400 a bad payload, 429 the per-socket event rate (10,000 events per 10 s; each chunk counts).
  - `count == 0` means nobody is serving the subject: either wait with `emitWithAck("wait-for-interest", {subject, timeout <= 90000})` and republish once, or fail with 503 (`core/client.ts:2459-2515, 2760-2768`).
- **Timeout:** client-side only (fsClient uses 5 min). There is no timeout header.

## 4. Response

- Chunks arrive on the pattern event as `data = [id, seq, done, encoding, buf, headers, <cluster>, caller]`. `buf` is an ArrayBuffer in browsers.
- **Reassemble per `id`:**
  - if the id is unknown and `seq != 0`, drop the chunk;
  - if `seq != last + 1`, drop the whole message (no retransmit);
  - on `done` (truthy: `1` or `true`), concatenate the chunks and take the headers from the done chunk.
  - Discard partial messages older than 120 s (`core/client.ts:3216-3426`).
- **Match** on `subject === reply` and take the first complete message.
- **Error:** if `headers.error` is set, it is an error, built as conat's `headerToError` does (`conat/util.ts:67-81`):
  - message = `headers.error` (trimmed);
  - copy every key of `headers.error_attrs` onto the error (`code`, and possibly `errno`, `path`, `syscall`, `retry_after_ms`);
  - if there is no code, use `headers.code`.

  The error body is msgpack nil.
- **Success:** `value = msgpack.decode(raw)`.
  - `Buffer`/`Uint8Array` come back as `Uint8Array` (msgpack bin).
  - `Date` comes back as `Date` (timestamp extension -1).
  - void methods give null.
- **Busy:** `code == 429` with `retry_after_ms` is an admission refusal and safe to retry: the call did not run. fsClient retries up to 3 times after `min(5000, retry_after_ms * (attempt + 1)) + rand(250)` ms.

## 5. fs calls a page may make (subject `fs.project-<project_id>`) [allowlist PR pins the final list]

| Call | Wire body | Returns |
|---|---|---|
| read | `["readFile", [path]]` | `Uint8Array`. The host reads at most the size admitted when the call started; if the file grew meanwhile, it fails retryably. |
| stat | `["stat", [path]]`, `["lstat", [path]]` | an object: `size`, `mtimeMs` (float, sub-ms), `ino`, `mode`, `atime`/`mtime`/`ctime`/`birthtime` (Date), ... Use `mode` for the type: `(mode & 0o170000) === 0o040000` is a directory, `0o100000` a file, `0o120000` a symlink. fsClient's `Stats` wrapper isn't needed. |
| list | `["readdir", [path, {withFileTypes: true}]]` | dirent-like objects `{name, parentPath, path, type}`, where `type` is a number from libuv: 1 file, 2 dir, 3 link, ... (`fs.ts:823-833`). Pinned in the PR. |
| exists | `["exists", [path]]` | boolean |
| CAS write [PAGE, allowlist PR] | `["writeFile", [path, {data: Uint8Array, sha256: "<hex sha256 of the bytes you based your edit on>"}]]` | null; `ETAG_MISMATCH` if the file changed or is missing. This is a NEW whole-content form, because the existing patch form needs a diff-match-patch patch. The write is atomic (temp file in the same folder, then rename). |
| create [PAGE, allowlist PR] | `["writeFile", [path, {data: Uint8Array, create: true}]]` | null; `EEXIST` if the file exists |
| rename / trash | `["move", [from, to, {overwrite: false}]]` | null; `EEXIST` if `to` exists |
| mkdir | `["mkdir", [path, {recursive: true}]]` | null |
| delete | `["unlink", [path]]` | null; only under `.local/share/sagebrush/trash/` |

**Everything else is refused with EACCES:** plain writeFile, appendFile, rm, cp, watch, `listing()`, and so on.

**Paths:** home-relative only.
- No leading `/`, no `..`, no `.` segments, no empty segments, no NUL or control characters.
- Dot segments are allowed only under `.local/share/sagebrush/`.
- Symlinks (the file, or any folder on the path) are refused.

**Errors:** `ENOENT`, `EEXIST`, `ETAG_MISMATCH`, `EACCES`, `EDQUOT`/`ENOSPC`, `429` + `retry_after_ms`, and the page-token codes `TOKEN_EXPIRED`, `PLACEMENT_STALE` and `EXAM_MODE`.

## 6. What to ignore

These events can be ignored: `"stats"`, `"subscriptions"`, `"permission"`, `"rpc-*"`, `"fast-rpc-request"` and `"cluster"`. socket.io's own ping/pong is automatic.

## 7. Conformance

cocalc-ai CI gets a test-only reference client written to this spec. It runs against the real conat server, the host auth with a real signed page token, and the allowlisted fsServer, and covers:
- large read and write round-trips across several chunks;
- a dropped or out-of-order chunk;
- a mid-message timeout;
- every allowed call, and refusal of the rest.

---

## v1 clarifications (pinned by CoCalc's side, Dec 11 2026)

Where these differ from §1/§5 above, these win. The body above is kept byte for byte as bundled, so its older
wording on subscriptions, the lease and `rm` is superseded here, never to be read alone.

- **Subscriptions:** a page may subscribe to `P`, or to any subject starting with `P.`, where `P` is its
  `page_reply_prefix`. Wildcards are allowed only after `P.`. It is never an exact `{P, P.*}` check, so §2's
  `P.<id>.*` is allowed.
- **Trash removal (§5):** `unlink` and `rm` with `{recursive: true}` are allowed ONLY for paths strictly under
  `.local/share/sagebrush/trash/`, never the trash folder itself. Any other `rm` is `EACCES`.
- **Lease expiry:** at the page token's `exp` the host calls `socket.disconnect(true)`, then closes the transport.
  - The client usually sees `"io server disconnect"`. socket.io does not reconnect on that reason, so the client calls
    `socket.connect()` itself, with the current token.
  - If the disconnect packet is lost, the client sees `"transport close"`, and socket.io reconnects on its own. The
    client must not connect a second time.
  - Either way the handshake auth must be the function form, `auth: (cb) => cb({bearer: token()})`, so every
    reconnect carries the current token. After either reason, the same inbox is re-subscribed on the re-sent `"info"`.
