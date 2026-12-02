// The browser channel's streams mode (reachability #8a; frames.mjs's st kind): one session per browser and host,
// carrying many streams (browser, chat, fleet, files, kernel, terminal), across its transports (links). The client (the
// browser) opens streams; the server (the host) decides each open with its accept hook, before any data can flow,
// and answers open_ok or refuse, then runs that type's handler. The rules:
//   - every st is one frame, numbered by one seq per direction; the owned header field acknowledges the peer's st
//     cumulatively. A sent st is kept until the peer acknowledges it. Past SENT_PAUSE kept bytes no more data is
//     sent (the session waits for acknowledgements); past SENT_BYTES or SENT_COUNT the session ends, so a peer that
//     withholds its acknowledgement can't grow what is kept. On a new link each side first sends ctl ping (its
//     acknowledgement), waits for the peer's first frame, then replays every st above the peer's acknowledgement, in
//     order and paced under the link's queue;
//   - a stream's messages go as data chunks of at most CHUNK bytes; a chunk's first byte is its flags (bit 0: the
//     message's last chunk). Only a last chunk may be empty. The receiver reassembles a message, up to its type's cap
//     (CAPS), and holds at most INBOX untaken messages per stream;
//   - credit: each direction of each stream holds at most `initial` (<= INITIAL) credit. A chunk costs its payload
//     plus one, so even an empty message is paid for. The receiver grants back what it received (window, once half
//     the window is due) while its consumer keeps up, never while a message waits untaken. Data on a stream that
//     isn't open, data beyond its credit, or a window past `initial` ends the session;
//   - stream ids rise: an open must name a higher id than any before it, so none is reused and no list of old ids is
//     kept. A stream is gone once both ends have closed it: a close is answered by a close, and until the answer
//     comes the stream counts toward STREAMS. Frames for a stream this end closed, crossing the close in flight, are
//     dropped (data still pays its credit). The server refuses an open past STREAMS with "limit", an unknown type
//     with "unknown-type", and one its accept hook declines with the hook's reason ("forbidden" unless it names
//     another refuse reason: "limit", "engine-off", "no-engine-right"); only it may close with "superseded" or
//     "engine-off";
//   - what a stream may queue to send is bounded (QUEUE_BYTES per stream, SESSION_QUEUE in all): a send past it
//     waits, uncopied, for room (at most WAITING sends and WAITING_BYTES per stream), and any room freed in the
//     session goes round the waiting streams. A close is answered "done"; one the peer never answers stops counting
//     after CLOSE_MS. An accept hook that never settles holds its slot (bounded by STREAMS) until the session ends;
//   - chunks from streams with credit go out round-robin, so one stream's flood never holds up another's;
//   - an open's meta is opaque handler input, at most 4096 bytes of canonical JSON (frames.mjs); each handler checks
//     its own;
//   - a lost link may resume within RESUME_MS; past that, and on any protocol error, every stream ends. close(reason)
//     ends the session and every stream at once and tells the peer, which ends at once too: the hub calls it when the
//     grant goes (4001) and on any fatal close.

import { FleetError } from "../core/bytes.mjs"; // (the browser-safe module: no node: import reaches streams)
import { BODY_MAX, CLOSE_REASONS, encodeBody, REFUSE_REASONS, SERVER_CLOSE, STREAM_TYPES } from "./frames.mjs";
import { link, SYSTEM_CLOCK } from "./link.mjs";

export const STREAMS = 16;
export const INITIAL = 256 * 1024;
export const CHUNK = BODY_MAX - 6; // (one frame: the st head and the flags byte)
// (browser: an agent's browser session (o11 §7), in agent scope; its pages and screenshots take kernel's cap)
export const CAPS = Object.freeze({ kernel: 4 * 1024 * 1024, browser: 4 * 1024 * 1024, terminal: 1024 * 1024, chat: 1024 * 1024, files: 1024 * 1024, fleet: 1024 * 1024 });
export const SENT_PAUSE = 4 * 1024 * 1024; // kept (unacknowledged) bytes past which no more data is sent
export const SENT_BYTES = 8 * 1024 * 1024; // kept bytes past which the session ends (under the link's cap)
export const SENT_COUNT = 4096;
export const INBOX = 256; // untaken messages per stream
export const QUEUE_BYTES = 8 * 1024 * 1024; // per stream, messages waiting for credit
export const SESSION_QUEUE = 16 * 1024 * 1024;
export const WAITING = 64; // sends waiting for queue room, per stream
export const WAITING_BYTES = 16 * 1024 * 1024; // and their bytes (held by reference, not copied)
export const CLOSE_MS = 30_000; // a close the peer never answers stops counting after this
export const KEEP_MS = CLOSE_MS; // what a peer's done kept is dropped after this, read or not
export const RETIRED = 256; // retired (timed-out) closes remembered, so their late frames are dropped quietly
export const RESUME_MS = 60_000;
export const ACK_MS = 50;
const HIGH = 1024 * 1024; // pump (and replay) no further while this much is queued on the link
const PUMP_MS = 10;
const ST_COST = 64; // what a kept st counts beyond its data payload
const DETAIL = 512;

const FIN = 1;

/** A queue that an async iterator drains. */
function inbox(onTake) {
  let items = [], waiters = [];
  let done = null, lost = null; // (lost: the error the next read gets, once, after kept messages were dropped unread)
  return {
    get waiting() { return items.length; },
    /** Drop what an ended inbox still holds (the session ended while a graceful end was being read). */
    discard() { items = []; },
    /** Drop what an ended inbox holds and make the loss seen: the next read rejects with `err`, once. */
    expire(err) { if (items.length) lost = err; items = []; },
    push(x) { if (done) return; const w = waiters.shift(); if (w) { w.resolve({ value: x, done: false }); onTake(x); } else items.push(x); },
    /** End the inbox. keep: what was received and not yet taken is still read before the end (a graceful close). */
    end(reason, keep = false) {
      if (done) return;
      done = reason;
      if (!keep) items = [];
      for (const w of waiters.splice(0)) w.resolve({ value: undefined, done: true });
      waiters = [];
    },
    next() {
      if (items.length) { const x = items.shift(); onTake(x); return Promise.resolve({ value: x, done: false }); }
      if (lost) { const e = lost; lost = null; return Promise.reject(e); }
      if (done) return Promise.resolve({ value: undefined, done: true });
      return new Promise((resolve) => waiters.push({ resolve }));
    },
  };
}

/** At most DETAIL UTF-16 units, cut on a code-point boundary. */
function detailText(s) {
  let out = "";
  for (const cp of String(s)) { if (out.length + cp.length > DETAIL) break; out += cp; }
  return out;
}

/**
 * A streams session. role: "client" or "server". Returns { attach, open (client), handle (server), close, closed,
 * state }. attach({ cipher, sink, onReadPause }) starts a link for a transport and returns it (the caller delivers
 * the peer's Noise messages with link.deliver(ct) and reports a dropped transport with link.lost()).
 */
export function streams({ role, clock = SYSTEM_CLOCK, resumeMs = RESUME_MS, initial = INITIAL, onSend = () => {} }) {
  if (role !== "client" && role !== "server") throw new Error("a streams session is the client's or the server's");
  if (!Number.isSafeInteger(initial) || initial < 2 || initial > INITIAL) throw new Error("initial credit within 2..INITIAL");
  const owns = role === "client" ? "recv" : "rack";
  const ack = () => (owns === "recv" ? { recv: recvSeq, rack: 0 } : { recv: 0, rack: recvSeq });

  let outSeq = 0, recvSeq = 0, peerAck = 0, ctlSeq = 0, highWater = 0;
  let sent = [], sentBytes = 0, replayAt = 0; // sent: { seq, value, size }; replayAt: the next one to (re)send
  let cur = null, synced = false, ended = null, resumeTimer = null, ackTimer = null, pumpTimer = null;
  let lastId = 0, rr = 0, queued = 0;
  const byId = new Map(); // id -> stream state, until both ends have closed it
  // (streams the peer ended "done" whose inbox still holds what came before it: each counts toward STREAMS until it is
  //  released, at the first of its last kept message taken, its reader letting go, its handler settling, KEEP_MS, or
  //  the session's end)
  const draining = new Set();
  const release = (st, why) => {
    st.released = true; // (nothing reads it any more: a later done keeps nothing)
    if (!draining.has(st)) return;
    if (st.keepTimer !== null) { clock.clearTimeout(st.keepTimer); st.keepTimer = null; }
    // (KEEP_MS dropped it unread: the reader's next read rejects, so a slow reader never takes the loss for a clean end)
    if (why === "expired") st.in.expire(new FleetError("limit", "expired")); else st.in.discard();
    draining.delete(st);
  };
  const handlers = new Map();
  let resolveClosed;
  const closed = new Promise((r) => { resolveClosed = r; });

  const fail = (code) => {
    if (ended) return;
    if (cur && !cur.ended) cur.fail(code);
    finish(code, false);
  };
  const finish = (reason, resumable) => {
    if (ended) return;
    ended = { reason, resumable };
    for (const t of [resumeTimer, ackTimer, pumpTimer]) if (t !== null) clock.clearTimeout(t);
    for (const st of byId.values()) {
      if (st.closeTimer !== null) { clock.clearTimeout(st.closeTimer); st.closeTimer = null; }
      endStream(st, reason);
    }
    byId.clear();
    // (a session end discards every kept inbox too: nothing of a stream is read after its session has ended)
    for (const st of [...draining]) release(st);
    sent = [];
    sentBytes = 0;
    resolveClosed(ended);
  };

  // ---- sending

  const transmitNext = () => {
    // (in order, paced: send kept st while the link's queue has room)
    while (cur && !cur.ended && synced && replayAt < sent.length && cur.queued <= HIGH) {
      const s = sent[replayAt++];
      if (!cur.send("st", s.seq, s.value, ack())) return fail("limit");
      onSend(s.value);
    }
    if (replayAt < sent.length && synced) schedule(cur && cur.queued > HIGH ? PUMP_MS : 0);
  };
  /** Keep and send one st. Its value is encoded (checked) before it takes a seq: a bad one throws, nothing taken. */
  const sendSt = (value) => {
    if (ended) return;
    encodeBody("st", value);
    const s = { seq: ++outSeq, value, size: (value.op === "data" ? value.bytes.length : 0) + ST_COST };
    sent.push(s);
    sentBytes += s.size;
    if (sentBytes > SENT_BYTES || sent.length > SENT_COUNT) return fail("limit");
    transmitNext();
  };
  const sendCtl = (value) => {
    if (!cur || cur.ended) return;
    cur.send("ctl", ++ctlSeq, value, ack());
  };
  const scheduleAck = () => {
    if (ackTimer !== null || ended) return;
    ackTimer = clock.setTimeout(() => { ackTimer = null; if (synced) sendCtl({ ctl: "ping", t: clock.now() }); }, ACK_MS);
  };

  const pump = () => {
    pumpTimer = null;
    if (ended) return;
    transmitNext();
    if (ended) return;
    const ids = [...byId.keys()];
    let moved = true;
    while (moved) {
      moved = false;
      if (sentBytes > SENT_PAUSE) return; // (waits for acknowledgements: onMessage kicks)
      if (cur && synced && cur.queued > HIGH) return schedule(PUMP_MS);
      for (let i = 0; i < ids.length; i++) {
        const st = byId.get(ids[(rr + i) % ids.length]);
        if (!st || !st.ready || st.done || !st.outq.length) continue;
        const m = st.outq[0];
        const n = Math.min(CHUNK, st.sendCredit - 1, m.bytes.length - m.at);
        const last = m.at + n === m.bytes.length;
        if (n < 0 || (n === 0 && !last)) continue; // (no credit for this chunk yet)
        const chunk = new Uint8Array(n + 1);
        chunk[0] = last ? FIN : 0;
        chunk.set(m.bytes.subarray(m.at, m.at + n), 1);
        m.at += n;
        st.sendCredit -= n + 1;
        sendSt({ op: "data", stream: st.id, bytes: chunk });
        if (ended) return;
        if (last) {
          st.outq.shift();
          st.queued -= m.bytes.length;
          queued -= m.bytes.length;
          m.resolve();
          admitAll();
        }
        moved = true;
      }
      rr = (rr + 1) % Math.max(1, ids.length);
    }
  };
  // (one timer slot: a pump is pending at most once; while the link is over HIGH it waits PUMP_MS, never 0 ms)
  const schedule = (ms) => {
    if (ended) return;
    if (pumpTimer !== null) clock.clearTimeout(pumpTimer);
    pumpTimer = clock.setTimeout(pump, ms);
  };
  const kick = () => { if (pumpTimer === null) schedule(cur && cur.queued > HIGH ? PUMP_MS : 0); };

  // (a waiting send is copied and queued once there's room for it, in its stream and in the session)
  const admit = (st) => {
    while (st.waiting.length) {
      const w = st.waiting[0];
      if (st.queued + w.bytes.length > QUEUE_BYTES || queued + w.bytes.length > SESSION_QUEUE) break;
      st.waiting.shift();
      st.waitingBytes -= w.bytes.length;
      st.queued += w.bytes.length;
      queued += w.bytes.length;
      st.outq.push({ bytes: w.bytes.slice(), at: 0, resolve: w.resolve, reject: w.reject });
    }
    kick();
  };
  // (session room freed: every stream with waiting sends gets its turn, starting past the last)
  let admitRr = 0;
  const admitAll = () => {
    const all = [...byId.values()].filter((x) => x.waiting.length && !x.done);
    for (let i = 0; i < all.length; i++) admit(all[(admitRr + i) % all.length]);
    admitRr = (admitRr + 1) % Math.max(1, all.length);
    kick();
  };

  // ---- streams

  // (keep: the peer's per-stream "done", whose earlier messages are still read; every other end discards them)
  const endStream = (st, reason, keep = false) => {
    if (st.done) return;
    st.done = true;
    const err = new FleetError(reason, `the stream ended (${reason})`);
    const freed = st.outq.length > 0;
    for (const m of st.outq.splice(0)) { queued -= m.bytes.length; m.reject(err); }
    for (const w of st.waiting.splice(0)) w.reject(err);
    st.queued = 0;
    st.waitingBytes = 0;
    if (st.closeTimer !== null) { clock.clearTimeout(st.closeTimer); st.closeTimer = null; }
    st.parts = [];
    st.size = 0;
    const kept = keep && !st.released && st.in.waiting > 0;
    st.in.end(reason, kept);
    if (kept) {
      draining.add(st);
      if (!ended) st.keepTimer = clock.setTimeout(() => { st.keepTimer = null; release(st, "expired"); }, KEEP_MS);
    }
    st.resolveClosed({ reason });
    if (st.resolveOpen) { st.resolveOpen.reject(err); st.resolveOpen = null; }
    if (freed && !ended) admitAll();
  };

  const makeStream = (id, type, meta) => {
    let resolveClosed;
    const st = {
      id, type, meta, ready: false, done: false, closedHere: false, openOwed: false, sendCredit: initial, recvCredit: initial, granted: 0,
      outq: [], waiting: [], waitingBytes: 0, queued: 0, parts: [], size: 0, resolveOpen: null, closeTimer: null,
      keepTimer: null, released: false,
      closed: new Promise((r) => { resolveClosed = r; }),
    };
    st.resolveClosed = resolveClosed;
    st.in = inbox(() => grant(st));
    st.api = Object.freeze({
      id, type, meta,
      send(bytes) {
        if (!(bytes instanceof Uint8Array)) return Promise.reject(new TypeError("a stream sends bytes"));
        if (st.done || ended) return Promise.reject(new FleetError("closed", "the stream has ended"));
        if (bytes.length > CAPS[type]) return Promise.reject(new FleetError("limit", `a ${type} message over its cap`));
        if (st.waiting.length >= WAITING || st.waitingBytes + bytes.length > WAITING_BYTES) return Promise.reject(new FleetError("limit", "too many sends waiting"));
        st.waitingBytes += bytes.length;
        return new Promise((resolve, reject) => { st.waiting.push({ bytes, resolve, reject }); admit(st); });
      },
      // (a reader letting go: an open stream is cancelled; an ended one's kept messages are dropped)
      [Symbol.asyncIterator]() { return { next: () => st.in.next(), return: () => { if (st.done) release(st); else st.api.close("cancel"); return Promise.resolve({ done: true, value: undefined }); } }; },
      close(reason = "done", detail) {
        if (st.done || ended) return;
        if (!CLOSE_REASONS.includes(reason)) throw new Error("a close reason");
        if (SERVER_CLOSE.includes(reason) && role !== "server") throw new Error(`only the server closes a stream "${reason}"`);
        sendSt(detail === undefined ? { op: "close", stream: id, reason } : { op: "close", stream: id, reason, detail: detailText(detail) });
        st.closedHere = true; // (it stays counted until the peer's close answers this one, or CLOSE_MS passes)
        st.openOwed = role === "client" && !st.ready; // (closed before the server answered the open)
        endStream(st, reason);
        if (!ended) st.closeTimer = clock.setTimeout(() => { st.closeTimer = null; retire(st); }, CLOSE_MS);
      },
      closed: st.closed,
    });
    return st;
  };

  // (received bytes come back as credit once half the window is due, but not while a message waits untaken)
  const grant = (st) => {
    if (st.done) { if (st.in.waiting === 0) release(st); return; } // (the last kept message taken)
    if (st.in.waiting > 0 || st.granted < initial / 2) return;
    const credit = st.granted;
    st.granted = 0;
    st.recvCredit += credit;
    sendSt({ op: "window", stream: st.id, credit });
  };

  // (an unanswered close past CLOSE_MS: the slot frees, but the stream's state is kept among the last RETIRED, so a
  // late answer or crossing frames are still checked exactly as before the timeout: data against its credit, a
  // window against what was spent, an open answer only if one was owed; this covers a close replayed after a resume)
  const retired = new Map();
  const retire = (st) => {
    if (byId.get(st.id) !== st) return;
    byId.delete(st.id);
    retired.set(st.id, st);
    if (retired.size > RETIRED) retired.delete(retired.keys().next().value);
  };

  // ---- receiving

  /** An accept hook's answer other than true: its refuse reason if it names one, else "forbidden". */
  const refusal = (x) => (typeof x === "string" && x !== "unknown-type" && REFUSE_REASONS.includes(x) ? x : "forbidden");

  const accept = (v, h) => {
    const s = makeStream(v.stream, v.type, v.meta);
    s.ready = true;
    byId.set(v.stream, s);
    sendSt({ op: "open_ok", stream: v.stream });
    Promise.resolve().then(() => h.run(s.api, v.meta)).catch(() => { if (!s.done) s.api.close("error"); })
      .finally(() => release(s)); // (the handler is done with it: nothing it kept, or keeps later, is read)
  };

  /** A data chunk's credit and shape, checked for a stream whether or not it's still open here. */
  const take = (st, v) => {
    const n = v.bytes.length - 1;
    if (n < 0 || (v.bytes[0] & ~FIN) !== 0) return fail("bad_form");
    const fin = (v.bytes[0] & FIN) !== 0;
    if (n === 0 && !fin) return fail("bad_form"); // (only a last chunk may be empty)
    if (n + 1 > st.recvCredit) return fail("credits");
    st.recvCredit -= n + 1;
    return { n, fin };
  };

  const onSt = (v) => {
    const st = byId.get(v.stream) ?? (v.op === "open" ? undefined : retired.get(v.stream));
    if (st && st.closedHere) {
      // (crossing our close: dropped, but checked as if still open; the peer's close is its answer)
      if (v.op === "data") take(st, v);
      else if (v.op === "window") { if (st.sendCredit + v.credit > initial) return fail("credits"); st.sendCredit += v.credit; }
      else if (v.op === "open_ok" || v.op === "refuse") { if (!st.openOwed) return fail("bad_form"); st.openOwed = false; }
      else if (v.op === "close") { if (st.closeTimer !== null) clock.clearTimeout(st.closeTimer); byId.delete(v.stream); retired.delete(v.stream); }
      else fail("bad_form");
      return;
    }
    switch (v.op) {
      case "open": { // (server)
        if (v.stream <= lastId) return fail("bad_form");
        lastId = v.stream;
        const h = handlers.get(v.type);
        if (!h) return sendSt({ op: "refuse", stream: v.stream, reason: "unknown-type" });
        if (byId.size + draining.size >= STREAMS) return sendSt({ op: "refuse", stream: v.stream, reason: "limit" });
        let ok;
        try { ok = h.accept(v.meta, v.type); } catch { ok = false; }
        if (ok && typeof ok.then === "function") {
          // (an async decision holds the id: the stream counts toward the limit until it's decided, and gets no data)
          const pending = makeStream(v.stream, v.type, v.meta);
          byId.set(v.stream, pending);
          ok.then((x) => x, () => false).then((x) => {
            if (ended || byId.get(v.stream) !== pending) return;
            byId.delete(v.stream);
            if (x === true) accept(v, h);
            else sendSt({ op: "refuse", stream: v.stream, reason: refusal(x) });
          });
          return;
        }
        if (ok !== true) return sendSt({ op: "refuse", stream: v.stream, reason: refusal(ok) });
        return accept(v, h);
      }
      case "open_ok": case "refuse": { // (client)
        if (!st || st.ready || !st.resolveOpen) return fail("bad_form");
        const p = st.resolveOpen;
        st.resolveOpen = null;
        if (v.op === "refuse") { byId.delete(v.stream); endStream(st, v.reason); p.reject(new FleetError(v.reason, `the host refused the ${st.type} stream`)); return; }
        st.ready = true;
        p.resolve(st.api);
        kick();
        return;
      }
      case "data": {
        if (!st || !st.ready || st.done) return fail("bad_form");
        const t = take(st, v);
        if (!t) return;
        st.size += t.n;
        if (st.size > CAPS[st.type]) return fail("limit");
        st.parts.push(v.bytes.subarray(1));
        st.granted += t.n + 1;
        if (t.fin) {
          if (st.in.waiting >= INBOX) return fail("limit");
          const msg = new Uint8Array(st.size);
          let at = 0;
          for (const p of st.parts) { msg.set(p, at); at += p.length; }
          st.parts = [];
          st.size = 0;
          st.in.push(msg);
        }
        grant(st);
        return;
      }
      case "window": {
        if (!st || !st.ready || st.done) return fail("bad_form");
        if (st.sendCredit + v.credit > initial) return fail("credits"); // (never more than was spent)
        st.sendCredit += v.credit;
        kick();
        return;
      }
      case "close": {
        if (!st || st.done) return fail("bad_form");
        if (SERVER_CLOSE.includes(v.reason) && role !== "client") return fail("bad_form"); // (server-only reasons)
        byId.delete(v.stream);
        sendSt({ op: "close", stream: v.stream, reason: "done" }); // (the answer, always "done": now both ends have closed it)
        endStream(st, v.reason, v.reason === "done"); // (a graceful close: the messages that came before it are still read)
        return;
      }
    }
  };

  const onMessage = (m) => {
    if (ended) return;
    const a = m.ack;
    if (a > peerAck) {
      peerAck = a;
      let k = 0;
      while (k < sent.length && sent[k].seq <= peerAck) { sentBytes -= sent[k].size; k++; }
      sent = sent.slice(k);
      replayAt = Math.max(0, replayAt - k);
      kick();
    }
    if (!synced) {
      // (the peer's first frame on this link: its acknowledgement is applied; now resend what it hasn't got)
      synced = true;
      replayAt = 0;
      transmitNext();
      kick();
    }
    if (m.kind === "ctl" && m.value.ctl === "paused") return finish("peer-closed", false); // (the peer ended the session)
    if (m.kind === "st") {
      if (m.seq !== recvSeq + 1) return fail("bad_form");
      recvSeq = m.seq;
      try { onSt(m.value); } catch (e) { if (e instanceof FleetError) return fail(e.code); throw e; }
      scheduleAck();
    }
  };

  return Object.freeze({
    get state() { return ended ? "closed" : !cur || cur.ended ? (outSeq || recvSeq ? "resuming" : "connecting") : synced ? "open" : "connecting"; },
    closed,
    /** Start a link on a new transport of this session. */
    attach({ cipher, sink, onReadPause }) {
      if (ended) throw new FleetError(ended.reason, "this session has ended");
      if (cur && !cur.ended) cur.lost("replaced");
      if (resumeTimer !== null) { clock.clearTimeout(resumeTimer); resumeTimer = null; }
      synced = false;
      ctlSeq = 0;
      const l = link({
        role, cipher, sink, clock, onReadPause, highWater,
        ackLimit: () => outSeq,
        onMessage,
        onEnd: (reason, fatal) => {
          highWater = l.highWater;
          if (cur !== l) return;
          synced = false;
          if (fatal) return finish(reason, false);
          if (reason === "closed" || ended) return;
          resumeTimer = clock.setTimeout(() => { resumeTimer = null; finish("transport-lost", false); }, resumeMs);
        },
      });
      cur = l;
      sendCtl({ ctl: "ping", t: clock.now() });
      return l;
    },
    /** (client) Open a stream: resolves to it once the server accepts, or rejects with the server's reason. */
    open(type, meta = {}) {
      if (role !== "client") return Promise.reject(new Error("only the client opens streams"));
      if (ended) return Promise.reject(new FleetError(ended.reason, "this session has ended"));
      if (!STREAM_TYPES.includes(type)) return Promise.reject(new FleetError("unknown-type", "an unknown stream type"));
      if (byId.size + draining.size >= STREAMS) return Promise.reject(new FleetError("limit", "too many open streams"));
      const value = { op: "open", stream: lastId + 1, type, meta };
      // (checked before it takes an id or a seq: a bad open is refused here, the session untouched)
      try { encodeBody("st", value); } catch (e) { return Promise.reject(e); }
      const id = ++lastId;
      const st = makeStream(id, type, meta);
      byId.set(id, st);
      return new Promise((resolve, reject) => {
        st.resolveOpen = { resolve, reject };
        sendSt(value);
      });
    },
    /**
     * (server) One stream type's handler: run(stream, meta) once per accepted open. accept(meta, type), required (no
     * default: a handler can't be registered open to everyone by omission), decides an
     * open before any data can flow: true (or a promise of true) accepts it; a refuse reason ("forbidden", "limit",
     * "engine-off", "no-engine-right") refuses it with that reason; anything else refuses it "forbidden".
     */
    handle(type, run, { accept } = {}) {
      if (role !== "server") throw new Error("only the server handles streams");
      if (!STREAM_TYPES.includes(type)) throw new Error("an unknown stream type");
      if (typeof accept !== "function") throw new Error("a stream handler needs its accept hook: there is no default"); // (fail closed)
      handlers.set(type, { run, accept });
    },
    /** End the session and every stream at once, and tell the peer (the grant gone, or any fatal close). */
    close(reason = "closed") {
      if (ended) return;
      if (cur && !cur.ended) cur.sendTerminal(++ctlSeq, { ctl: "paused" }, ack(), reason);
      finish(reason, false);
    },
  });
}
