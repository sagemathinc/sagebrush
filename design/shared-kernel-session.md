# Shared kernel sessions: one kernel, a person and an agent

Status: spec for review (Dec 2 2026). M1 is **one driver plus observers**. Several pages may run at once ("free-for-all
writers") is deferred and needs its own review.

A person's notebook page and an agent working for that person share **one kernel** on the person's agent host. One of
them drives (runs cells) at a time. The others observe: they see every run and its output live. The person can always
take over. The agent drives only when the person has shared the session with that agent and handed control to it.

This document covers the gateway (`sagebrush --gateway-fd`, src/gateway-fd.ts, src/local-gateway.ts) and the host's
kernel provider (sagebrush-agent, lib/fleet/host/kernel-provider.mjs). The page's controls and the agent's notebook
tools are specified with their own code.

## 1. Opening a kernel stream

- The kernel stream's open meta becomes `{lang?, session?, title?}`.
  - `lang` is one of `sage`, `python`, `magma`, `matlab`, as today.
  - `session` is the session's **key**: the full sha256 of the notebook's canonical path, in RFC 4648 base32,
    lowercase, without padding. It must match exactly `^[a-z2-7]{52}$`; anything else is refused. The canonical path is
    project-relative, Unicode NFC, `/`-separated, with no leading `/` or `./` and no `.` or `..` segments, encoded
    as UTF-8 before hashing.
  - `title` is a display label only (the notebook's name, at most 64 characters). It is never used to find a session.
- With no `session`, the stream gets a private kernel, exactly as today (#3405's single-page mode).
- Only the person's host-scope streams may name a session. The agent's tools reach a session host-locally through the
  provider (section 3), never over the network.
- Refusals are in words and end the stream:
  - another `lang` than the session's: `the session is <lang>`;
  - a malformed key or title;
  - more than 8 named sessions on the host;
  - more than 8 attachments to one session;
  - a second attachment of an agent that already has one in this session. Each agent has at most one attachment per
    session, so a handover names exactly one page (section 5).

## 2. Actors

Every attachment to a session has an **actor**, assigned by the host and never by the attaching client:

- `person`: a host-scope stream of the person who owns the host;
- `agent:<id>`: the agent tool's attachment, where `<id>` is the agent's authenticated id on the host.

The gateway learns each attachment's actor from the host (section 4) and uses only that. No request body, label or
meta can set or change an actor. Every run record, watch entry and audit entry names the actor that the gateway holds
for the attachment that made it.

## 3. Shares (the host's table)

The provider keeps, in memory only, for each named session: `{key, lang, child, attachments, shares, share_gen,
idle_timer}`.

- **A share** is `{agent_id, owner_attachment, owner_browser_session, not_after, share_gen}`. It is created by an
  explicit action on the person's page, and never persisted.
- **The grant is necessary, not sufficient.** The agent tool may attach to a session, list it, or make any call on it
  only while a live share for exactly that session and that agent id exists. Every check is made under the session's
  lock, against the current `share_gen`.
- **Revocation.** Each of these atomically deletes the share and bumps `share_gen` under the session lock:
  - Stop sharing on the page (the host acknowledges, and the page shows Stop as done only then);
  - the sharing page's attachment closing, normally or abnormally (as soon as the host sees the close);
  - the owner browser session reaching `not_after` (a host timer);
  - the last person attachment detaching.

  Then, still in order, the host closes every agent attachment made under an older `share_gen`. That also ends its
  watch and event subscriptions. The gateway treats the close as in section 5.
- **No race with revocation.** An agent's attachment is bound to the `share_gen` it was made under. Authorizing an
  agent call and writing it to the child's fd happen under the session lock, after checking that generation. Revocation
  takes the same lock, bumps `share_gen`, and writes the attachment's `{p, close}` on the same ordered fd, after any
  message already written. The gateway handles that close as a driver change (section 5), so the epoch bump refuses any
  mutation from the old attachment that was decoded before it. A call authorized before revocation is therefore
  either already in the gateway ahead of the close, and fenced by it, or never written.
- **Lifetime.** The kernel child lives while any attachment is open, then for an idle grace (30 minutes, the host's
  `kernel_session_idle_ms`), then closes as streams close today. No share survives into the grace, and no agent may
  attach during it.

## 4. Transport: many pages on fd 3

`sagebrush --gateway-fd 3 --pages` serves several pages over the one inherited fd. Without `--pages`, the #3405
contract is unchanged. Each line is one JSON object:

- **Host to gateway**
  - `{p, open: {actor}}`: attachment `p` (an integer from 1 to 2^31-1, never reused in the child's life) opens, with
    the actor the host assigned;
  - `{p, m: <message>}`: that attachment's message (today's hello and frames, unchanged);
  - `{p, close: {reason}}`: the attachment left, or was revoked.
- **Gateway to host**
  - `{p, m: <message>}`;
  - `{p, close: {code, reason}}`: the gateway closed that attachment, with today's per-socket codes (1007, 1009, 1013
    and so on);
  - last, once, `{close, reason}` for the whole child, as today.
- **Per attachment, exactly as a paired socket today:** its own hello, token, DPoP key, jti cache, pre-hello bound and
  output gate. One total output gate covers all attachments.
- **Bounds:**
  - a line is at most the frame bound plus 64 bytes;
  - at most 8 open attachments; another `open` is closed at once with 1013, "too many pages".
- **A host protocol error** (a malformed line, an unknown or reused `p`, a message before `open`) closes the whole
  child with 1002. It is the host's error, never a page's.

## 5. The fence: one session-wide driver

Today the gateway's fence ties the binding to the one paired conn. With pages it becomes **one driver for the whole
session**: `{actor, page, epoch}`, or none.

- **Binding.** In `--pages` mode, `g.bind` binds as an **observer** and never changes the driver. It answers
  `{binding, role: "observer", self: {actor, page}, driver, epoch, incarnation, state}`. `self` is the caller's own
  attachment as the host assigned it, read-only: a page is driving exactly when `driver.page === self.page` (two
  tabs of one person are both `person`, so the actor alone can't tell).
- **Observers** may use `g.bind`, `g.record`, `g.events`, `g.watch` (section 6) and the transitions below.
  - `g.run`, `g.interrupt`, `g.restart` and `g.complete` from a non-driver get `409 {error: "not-driver", driver}`
    and have no effect.
- **Every mutating request** is serialized, and checked against the driver's `page` and `epoch` when it is decoded and
  again when it executes. A request queued under an earlier epoch is refused with `409 {error: "stale"}` and never
  starts.
- **Driver changes.** One rule covers every change of driver: takeover, handover, and the driving attachment's close.
  - If a run is in flight, it is interrupted (today's `g.interrupt`, with its fallback that ends the Worker after
    `fallbackMs`), the epoch is bumped, and the session holds a **barrier** on that run until it reaches a terminal
    state (done, interrupted or stopped). The fallback bounds the barrier's life.
  - While a barrier holds, every mutating request **and every transition** is refused with
    `409 {error: "barrier", run: <request>}`. A driver of none can't be acquired while a barrier holds. Only the
    barrier's own interrupt and fallback act during it.
  - Without a run in flight, the change takes effect at once with an epoch bump.
- **Transitions** are asymmetric. There is no generic takeover:
  - `g.takeover` by a **person** attachment succeeds whoever drives, unless a barrier holds. The person becomes the
    driver at once, and may run only after the barrier the takeover set has cleared. It answers
    `{role: "owner", self, driver: {actor, page}, epoch, barrier: <request> | null}`.
  - `g.takeover` by an **agent** attachment succeeds only if there is no driver and no barrier. Otherwise it is
    refused: `409 {error: "not-allowed", driver}`.
  - `g.handover {to: <agent id>}` may be sent only by the **person** while driving, and with no barrier. The gateway
    resolves the one attachment of that agent (section 1), refuses with `404 {error: "no-attachment"}` if there is
    none or more than one, and installs exactly that page. It answers `{driver: {actor, page}, epoch}`.
  - When the driving attachment closes (the person leaving, an agent leaving, or revocation), the driver becomes none,
    with the same interrupt and barrier for a run in flight.
- **Interrupting on a transition** is today's `g.interrupt`. The run's outcome records which transition interrupted
  it, and by which actor.
- **No automatic retry.** A page never retries a request refused with `not-driver`, `stale`, `barrier` or
  `not-allowed`, and never takes over on its own: a takeover is always the person's click. (Single-page mode's
  reconnect takeover stays as it is.)
- **Single-page mode** (no `--pages`) keeps today's fence unchanged: bind owns, and `g.takeover` moves the binding to
  the newer page.

## 6. Watching the session: `g.watch`

`g.events` is per run, so observers need a session-level stream to see the driver change and runs start.

- `g.watch` is `GET /bindings/{b}/watch?after=<seq>`, read-only and streamed like `g.events` (chunks, then end).
- **Opening.**
  - With `after` 0, or a cursor older than the retained entries, the first chunk is a **snapshot**:
    `{seq, self: {actor, page}, driver: {actor, page, epoch} | null, run: <request> | null, barrier: <request> | null}`.
    - `seq` is the sequence of the last entry the snapshot includes.
    - Taking the snapshot and registering the stream after `seq` happen in one synchronous step, so no entry can fall
      between them.
  - With a cursor inside the retained entries, the stream replays every entry after it, then continues live, with
    no snapshot.
- **Entries,** each with its `seq`:
  - `{driver: {actor, page, epoch} | null}` on every change;
  - `{run: {request, actor, state: "running" | "done"}}`: a run admitted, and its end. An observer opens that run's
    `g.events` to show its output live;
  - `{transition: {from, to, interrupted: <request> | null}}`;
  - `{barrier: <request> | null}`: a barrier set and cleared.
- Every entry comes from the same driver state that the fence uses.
- Bounds as for `g.events`: an entry cap and a byte cap per session. A watch that falls too far behind ends with
  `streamError: "slow"`, and the page reopens it from its last seq.
- A watch ends when its attachment closes.

## 7. Audit

Every run, transition, share and revocation is an audit record on the host: actor, session key, request id, a digest
of the code (not the code), and the outcome.

## 8. Not in M1

- Several drivers at once.
- Sessions that outlive the host's restart. The notebook file is the record.
- Sharing across hosts, or with agents on other hosts.
