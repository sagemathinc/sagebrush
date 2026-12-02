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
  - `session` is the session's **key**: the full sha256 of the notebook's canonical path (project-relative, NFC,
    `/`-separated), written as 52 lowercase base32 characters. It must match `^[a-z0-9][a-z0-9-]{0,63}$`.
  - `title` is a display label only (the notebook's name, at most 64 characters). It is never used to find a session.
- With no `session`, the stream gets a private kernel, exactly as today (#3405's single-page mode).
- Only the person's host-scope streams may name a session. The agent's tools reach a session host-locally through the
  provider (section 3), never over the network.
- Refusals are in words and end the stream:
  - another `lang` than the session's: `the session is <lang>`;
  - a malformed key or title;
  - more than 8 named sessions on the host;
  - more than 8 attachments to one session.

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
- **No race with revocation.** Authorizing an agent call and dispatching it to the gateway happen under the same lock
  and generation check. A call authorized before revocation can't start after it.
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
  `{binding, role: "observer", driver, epoch, incarnation, state}`.
- **Observers** may use `g.bind`, `g.record`, `g.events`, `g.watch` (section 6) and the transitions below.
  - `g.run`, `g.interrupt`, `g.restart` and `g.complete` from a non-driver get `409 {error: "not-driver", driver}`
    and have no effect.
- **Every mutating request** is serialized, and checked against the driver's `page` and `epoch` when it is decoded and
  again when it executes. A request queued under an earlier epoch is refused with `409 {error: "stale"}` and never
  starts.
- **Transitions** are asymmetric. There is no generic takeover:
  - `g.takeover` by a **person** attachment always succeeds. It bumps the epoch, interrupts the run in flight if the
    driver was an agent, and admits no run of the person's until that interrupted run has reached a terminal state
    (done, interrupted or cancelled: the barrier).
  - `g.takeover` by an **agent** attachment succeeds only if there is no driver. Against any driver it is refused:
    `409 {error: "not-allowed", driver}`.
  - `g.handover {to: <agent id>}` may be sent only by the **person** while driving, naming one attached agent with a
    live share. It makes that agent the driver, with a new epoch.
  - When the driving agent's attachment closes (revocation, or the agent leaving), the driver becomes none, with the
    same barrier for the run it had in flight.
  - When the driving person's attachment closes, the driver becomes none. The run in flight finishes; nothing new is
    admitted until someone takes over.
- **Interrupting on a transition** is today's `g.interrupt`. The run's outcome records which actor's transition
  interrupted it.
- **Single-page mode** (no `--pages`) keeps today's fence unchanged: bind owns, and `g.takeover` moves the binding to
  the newer page.

## 6. Watching the session: `g.watch`

`g.events` is per run, so observers need a session-level stream to see the driver change and runs start.

- `g.watch` is `GET /bindings/{b}/watch?after=<seq>`, read-only and streamed like `g.events` (chunks, then end).
- Its entries, in sequence:
  - `{driver: {actor, epoch} | null}`: always first on a new watch, then on every transition;
  - `{run: {request, actor, state: "running" | "done"}}`: a run admitted, and its end. An observer opens that run's
    `g.events` to show its output live;
  - `{transition: {from, to, interrupted: <request> | null}}`.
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
