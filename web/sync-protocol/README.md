# web/sync-protocol

The document sync protocol's contract (doc-protocol.ts, protocol.ts), its vectors (doc-vectors.json, made by
gen-doc-vectors.py; doc-claim-vectors.json) and core's reference server (reference-server.ts).

## doc-vectors.json's `refusals`: comparing a refusal with a case

Each case of `refusals` names the request (`for`), the situation (`when`) and when it may be sent again (`again`),
and in `error` gives a refusal's `code` and, if it has one, its `detail`: the refusal's own fields (`why`, `limit`,
`retry_after_*`, `latest_at_seq`).

On a document socket a refusal arrives as `{t: "error", req, code, detail: {message, ...the refusal's own fields}}`, as
every socket error has since slice 1. So `detail` may also carry a human-readable `message`.

`detail.message` is **not part of a case**. A strict comparison with a vector leaves it out, and everything else must
match: the code, the detail's keys and strings, and each number's zero or non-zero (the server's test of 2b-7 does
exactly this). The client's `refusalOf` (protocol.ts) keeps `detail` as it arrived, so the extra `message` changes
nothing there; the client decides on the code and the refusal's own fields.

An accepted snapshot is acknowledged as `{t: "ack", req, snapshot: {}}`.

## doc-vectors.json's `answers`: comparing an answer with its shape

Each case of `answers` names a request (`for`), the situation (`when`) and the `shape` of the frame a server sends for it.
`shapeMismatch(frame, shape)` (doc-protocol.ts) returns null when the frame matches, or the first path where it doesn't:
- an object in a shape has exactly those keys, no more and no fewer;
- `{"*": s}` is a map whose every value is `s` (a batch ack's `resent`, by patch id);
- `[s]` is an array whose every element is `s`;
- `"number"`, `"string"`, `"boolean"`, `"null"`, `"string|null"` and `"array"` are a value of that type;
- `"=x"` is exactly the string `x`.

Pinned so far:
- pull's page: no `snapshot` key, and every item carries `device`;
- a batch's ack: `seq` only when a patch was new, and `resent` as an object;
- the cleared history's refusal on batch and pull (`epoch`), as against a claim's `stale_epoch`.

The reference server is checked against them in test-reference-server.mjs, and cloud's server in its test-sync.

## The marks (marks.ts)

A device proves its place in an account's index log with up to 40 marks, `{seq, digest}`, in `hello`. A mark's digest
covers the log from its first entry up to that `seq`, each entry's digest taking in the one before. `welcome` answers
`common`, the seq of the newest mark the log has too, and `place`, the digest at `index_after`, from which a device that
has no marks starts. Less than the device's place: the server went back to older data (a restore, a snapshot). No
`common`: the server is still reading its log, and nothing follows. test-marks.mjs pins the digest's bytes, as devices
keep digests.

## The force-reload floors (plan force-reload r7.2 §1-§2)

A client may declare its release in hello: `release: {n, core}`, a registered build's ordinal and the exact core sha it
was built from (protocol.ts `checkRelease`). A build that declares none is `n = 0`. This is a compatibility and
accident guard, not attestation.

`releaseRefusal` decides admission for every state-changing message, and for hello itself, against the floors
`{reload, compat, served}`. The bound is $\max(\min(R, \text{served}), C)$. A registered release is an exact `{n, core}`
pair of the registry. `n = 0` is refused once the bound is above 0.

**How a refusal is delivered.** A server never answers a page's request with `stale_build`. A build from before these
codes reads an unknown refusal as final (`refusalOf`), and a final refusal is never sent again. So the refusal is pushed
without a `req`, and then the socket closes with 4426. Whatever the page sent stays its own to send again after it
reloads.

A blob PUT carries `x-sync-release: <n>:<sha>`. A stale one is refused with 409 `stale_build` and a `retry_after`,
never with 400/413, which a build from before these codes treats as final.

`floor_refresh` is the cloud server's retryable refusal when its floors went stale between a commit's two stages.

The reference server has no caches, so a floor holds at once. Its `/api/sync/v1/compat` answers in seconds
(`set_at`, `d1now`), as D1's `unixepoch('subsec')` does.

**The old front against it (PR 0b).** `CASES=floors OLD_FRONT=<dir> bun web/workspace/test-sync-client-ref.mjs` runs the
real page of the last build before these codes, c1df54b2e, against this server's floors (web/workspace/sync-floor-cases.js:
rows P0-0, P0-pos, P0-a, P0-b and P0-c). `<dir>` is a clean detached checkout of c1df54b2e (with a `node_modules` link);
the runner refuses it unless every file of the page's bundle is that commit's, byte for byte, and prints one `ROW` line
per row. These rows must pass before any deployed server may refuse with `stale_build`, or any floor is set above 0.
