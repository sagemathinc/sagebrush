// The fuzz harness's ledger and continuous checks (plan-sync-fuzz r3 §4-§5). Every tapped
// message, whichever driver sent it, goes through `tap`.
//
// The ledger is independent of any label a message carries. An accepted patch's identity is
// (account, generation, doc, epoch, seq, id, cseq, sha256 of its envelope, sha256 of its payload;
// full digests, CORR-44-REV-A-1), recorded only from acks
// (tagged with the REQUEST's epoch) and from checkpoint pulls (fuzz.mjs). Every `batches`
// item, on any socket, is matched against it by id and payload digest. Invariants 3, 4 and 6
// are checked here as messages arrive; 1, 2 and 5 at quiescence (fuzz.mjs). The definitions
// are the notebook sync owner's (Oct 27).
import { createHash } from "node:crypto";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** A patch's payload digests, from a message's envelopes and base64 body. */
export function digests(patches, body) {
  const b = Buffer.from(body ?? "", "base64");
  let at = 0;
  return patches.map((e) => digest(b.subarray(at, (at += e.size))));
}
/** An envelope's canonical digest: its fields in a fixed order, blobs only if present (§5.2's Env). */
export const envDigest = (e) => digest(JSON.stringify([e.cseq, e.id, e.parents ?? [], e.size, ...(e.blobs ? [e.blobs] : [])]));
/** The identities a message's patches carry at (epoch, seq): {epoch, seq, cseq, env, dig} per envelope. */
export function identities(patches, body, epoch, seqOf) {
  const dg = digests(patches, body);
  return patches.map((e, i) => ({ id: e.id, epoch, seq: seqOf(e), cseq: e.cseq, env: envDigest(e), dig: dg[i] }));
}
const show = (x) => `${x.epoch}/${x.seq}/c${x.cseq}/e${x.env.slice(0, 8)}/p${x.dig.slice(0, 8)}`;
/** Which fields of two identities differ. */
const differ = (a, b) => ["epoch", "seq", "cseq", "env", "dig"].filter((f) => a[f] !== b[f]);

/** Codes a request may get, by type, before any justification (invariant 6 then asks for one, §5). */
const ALLOWED = {
  batch: ["limit", "storage_full", "rate", "busy", "epoch", "stale_epoch"],
  doc_claim: ["limit", "rate", "busy", "stale_epoch", "epoch"],
  doc_fence: ["rate", "busy", "stale_epoch", "epoch"],
  clear: ["limit", "storage_full", "rate", "busy", "epoch", "stale_epoch", "conflict"],
  pull: ["epoch", "rate", "busy"],
  ticket: ["rate", "busy"],
};
const LIMITS = new Set(["doc_bytes", "retired_epochs", "unused_claims", "epoch_clients"]);

export class Failure extends Error {
  constructor(inv, what, ctx) {
    super(`invariant ${inv}: ${what}`);
    this.inv = inv;
    this.ctx = ctx;
  }
}

export class Checker {
  /** deviceAccount(device) -> account id; lose: the doc whose answers are lost (SYNC_TEST_LOSE). */
  constructor({ deviceAccount, lose, transcript }) {
    this.deviceAccount = deviceAccount;
    this.lose = lose;
    this.transcript = transcript;
    this.generation = new Map(); // account -> its current generation
    this.docs = new Map(); // ledger key -> doc ledger
    this.pending = new Map(); // sock.id:req -> {m, epochAtSend, at}
    this.sockEpoch = new Map(); // sock.id:key -> highest item epoch seen there
    this.expected = new Set(); // codes a scenario constructed: "t:code:doc"
    this.retries = new Map(); // a request's fingerprint -> rate/busy answers in a row
    this.failures = [];
    this.refusals = [];
    this.justified = new Set(); // patch ids whose size refusal a cap explained (fuzz.mjs justifies them)
    this.step = 0;
  }
  gen(account) {
    return this.generation.get(account) ?? 1;
  }
  key(account, doc, gen = this.gen(account)) {
    return `${account}#${gen}:${doc}`;
  }
  doc(k) {
    let d = this.docs.get(k);
    if (!d) this.docs.set(k, (d = { epoch: 1, clears: [], ids: new Map(), unverified: new Map(), attempts: new Map() }));
    return d;
  }
  fail(inv, what, ctx = {}) {
    const f = new Failure(inv, what, { step: this.step, ...ctx });
    this.failures.push(f);
    this.transcript.write({ fail: inv, what, ctx: f.ctx });
  }
  /** A purge confirmed: the account's generation g is retired; its ledger is kept to detect resurrection. */
  retireGeneration(account, next) {
    this.generation.set(account, next);
  }
  /** A scenario constructed this refusal: it is expected once, nowhere else. */
  expect(t, code, doc) {
    this.expected.add(`${t}:${code}:${doc}`);
  }
  tap = (sock, dir, m) => {
    const account = this.deviceAccount(sock.device);
    if (dir === "out") {
      if (m.req !== undefined) {
        const k = m.doc ? this.key(account, m.doc) : null;
        const p = { m, k, epochAtSend: k ? this.doc(k).epoch : null, at: this.transcript.n, t: Date.now(), sock, answer: null };
        this.pending.set(`${sock.id}:${m.req}`, p);
        // (r3 §5: every attempt of every id is kept, with its answer or none)
        if (m.t === "batch") {
          const d = this.doc(k);
          for (const e of m.patches) {
            let a = d.attempts.get(e.id);
            if (!a) d.attempts.set(e.id, (a = []));
            a.push(p);
          }
          p.known = new Set(m.patches.filter((e) => d.ids.has(e.id)).map((e) => e.id));
        }
      }
      return;
    }
    const p = m.req !== undefined ? this.pending.get(`${sock.id}:${m.req}`) : undefined;
    if (p) {
      this.pending.delete(`${sock.id}:${m.req}`);
      // (`busy` decides nothing: "send again", and a lost answer after a commit comes back as busy too ("the
      // document didn't answer"), so its attempt's outcome is unknown, like one never answered)
      p.answer = m.t === "error" && m.code === "busy" ? "unknown" : m.t;
    }
    if (m.t === "batches") this.onBatches(sock, account, m, p);
    else if (m.t === "ack" && p) this.onAck(sock, m, p);
    else if (m.t === "error" && p) this.onError(sock, m, p);
  };
  /**
   * Record an identity, or check it against the one recorded: one id, one epoch, seq, cseq, envelope and payload
   * (invariant 3; another epoch is invariant 4). Live observations made before it was known are resolved here, with
   * the post-clear attachment rule applied to each of them (CORR-44-REV-A-2).
   */
  identity(d, k, x, src) {
    const id = x.id;
    for (const u of d.unverified.get(id) ?? []) {
      const f = differ(u, x);
      if (f.includes("epoch")) this.fail(4, `${id} arrived on ${u.sock} as ${show(u)}, its identity is ${show(x)} (${src})`, { doc: k });
      else if (f.length) this.fail(3, `${id} arrived on ${u.sock} as ${show(u)}, its identity is ${show(x)} (${src}): ${f.join(", ")} differ`, { doc: k });
      const retiredBy = d.clears.find((c) => c.from >= x.epoch && c.at <= u.attachedAt);
      if (retiredBy) this.fail(4, `${id} (epoch ${x.epoch}) had reached ${u.sock}, attached after the clear of epoch ${retiredBy.from}`, { doc: k, sock: u.sock });
    }
    d.unverified.delete(id);
    const was = d.ids.get(id);
    if (!was) return void d.ids.set(id, { ...x, src });
    const f = differ(was, x);
    if (f.length) this.fail(f.includes("epoch") ? 4 : 3, `${id} is ${show(x)} (${src}), first ${show(was)} (${was.src}): ${f.join(", ")} differ`, { doc: k });
  }
  onAck(sock, m, p) {
    const out = p.m;
    const k = p.k;
    if (out.t === "doc_claim" || out.t === "doc_fence") this.retries.delete(`${out.t}:${k}:${out.client ?? ""}`);
    if (!m.batch || (out.t !== "batch" && out.t !== "clear")) return;
    const d = this.doc(k);
    if (out.t === "clear") {
      // the root is the new epoch's first batch; E's head at the clear is the root's seq - 1 (sync-docs)
      const from = out.expect_head.epoch;
      const to = m.batch.head.epoch;
      d.clears.push({ from, to, headAtClear: m.batch.seq - 1, rootSeq: m.batch.seq, at: this.transcript.n, step: this.step, rootDigest: digests(out.root.patches, out.root.body)[0] });
      if (to > d.epoch) d.epoch = to;
      // §4: no identity may be acknowledged in E above its head at the clear
      for (const [id, x] of d.ids) if (x.epoch === from && x.seq > m.batch.seq - 1) this.fail(4, `${id} acknowledged in epoch ${from} at seq ${x.seq}, above its head at the clear (${m.batch.seq - 1})`, { doc: k });
      for (const x of identities(out.root.patches, out.root.body, to, () => m.batch.seq)) this.identity(d, k, x, "clear-ack");
      return;
    }
    this.retries.delete(`batch:${k}:${out.patches[0]?.id}`);
    const epoch = out.epoch; // (the request's epoch, not the device's when the reply lands)
    const resent = m.batch.resent ?? {};
    for (const x of identities(out.patches, out.body, epoch, (e) => (Object.hasOwn(resent, e.id) ? resent[e.id] : m.batch.seq))) this.identity(d, k, x, Object.hasOwn(resent, x.id) ? "resent" : "ack");
    // (a delayed ack of a commit before the clear is legitimate: only a seq above E's head at the clear is not)
    const c = d.clears.find((c) => c.from === epoch);
    if (c) for (const e of out.patches) if (!Object.hasOwn(resent, e.id) && m.batch.seq > c.headAtClear) this.fail(4, `${e.id} accepted in epoch ${epoch} at seq ${m.batch.seq}, above its head at the clear (${c.headAtClear})`, { doc: k });
  }
  onBatches(sock, account, m, p) {
    const k = this.key(account, m.doc);
    const d = this.doc(k);
    const E = m.epoch;
    const sk = `${sock.id}:${k}`;
    if (p?.m.t === "pull") {
      // (c) a pull answers in the epoch it named; after the clear, a pull of E answers `epoch`, never items
      if (p.m.epoch !== E) this.fail(4, `a pull of epoch ${p.m.epoch} answered with epoch ${E}`, { doc: k, sock: sock.id });
      if (p.epochAtSend !== null && E < p.epochAtSend && m.items?.length) this.fail(4, `a pull of retired epoch ${E} (sent after the clear to ${p.epochAtSend}) answered with items`, { doc: k, sock: sock.id });
    }
    if (!m.items?.length) return;
    // (a) one socket's sends are ordered: no epoch-E item after an E+1 item on it
    const hi = this.sockEpoch.get(sk) ?? 0;
    if (E < hi) this.fail(4, `epoch ${E} items after epoch ${hi} items on the same socket`, { doc: k, sock: sock.id });
    if (E > hi) this.sockEpoch.set(sk, E);
    const c = d.clears.find((c) => c.from === E);
    // (b) by the label: a socket attached after the clear of E gets no epoch-E item at all (CORR-44-REV-A-2). "After"
    // is by the transcript: the socket's attachedAt is the last line written before its upgrade was requested, so a
    // clear acknowledged at that line or before it was acknowledged before the attach began (<=)
    const retiredBy = d.clears.find((c) => c.from >= E && c.at <= sock.attachedAt);
    if (retiredBy) this.fail(4, `epoch ${E} items reached ${sock.id}, attached after the clear of epoch ${retiredBy.from}`, { doc: k, sock: sock.id });
    for (const it of m.items) {
      // (a) a socket attached before the clear: epoch-E items only up to E's head at the clear
      if (c && it.seq > c.headAtClear) this.fail(4, `epoch ${E} item at seq ${it.seq} above its head at the clear (${c.headAtClear})`, { doc: k, sock: sock.id });
      for (const x of identities(it.patches ?? [], it.body, E, () => it.seq)) {
        const was = d.ids.get(x.id);
        if (was) {
          // the identity, not the label: a retired body relabelled into the current epoch is caught here (#42 m22)
          const f = differ(was, x);
          if (f.length) this.fail(f.includes("epoch") ? 4 : 3, `${x.id} arrived as ${show(x)}, its identity is ${show(was)}: ${f.join(", ")} differ`, { doc: k, sock: sock.id });
          // (b) by the identity: a socket attached after the clear's ack gets no retired identity, ever
          const by = d.clears.find((c) => c.from >= was.epoch && c.at <= sock.attachedAt);
          if (by) this.fail(4, `${x.id} (epoch ${was.epoch}) reached a socket attached after the clear of epoch ${by.from}`, { doc: k, sock: sock.id });
        } else {
          // (unknown yet: every observation is kept, and checked when an ack or a checkpoint resolves it)
          let us = d.unverified.get(x.id);
          if (!us) d.unverified.set(x.id, (us = []));
          if (us.length && differ(us[0], x).length) this.fail(3, `${x.id} arrived at two identities before any ack or checkpoint: ${show(us[0])}, ${show(x)}`, { doc: k, sock: sock.id });
          us.push({ ...x, sock: sock.id, attachedAt: sock.attachedAt });
        }
      }
    }
  }
  /**
   * A checkpoint: raw pull records of epoch E up to a fixed head, from fuzz.mjs. Identities are recorded and checked;
   * duplicates in the raw records fail (before any fold); pending items from other sockets are verified.
   */
  checkpoint(k, epoch, items) {
    const d = this.doc(k);
    const seen = new Set();
    for (const it of items) {
      for (const x of identities(it.patches ?? [], it.body, epoch, () => it.seq)) {
        const e = x;
        if (seen.has(e.id)) this.fail(3, `${e.id} twice in one checkpoint of epoch ${epoch}`, { doc: k });
        seen.add(e.id);
        this.identity(d, k, x, "checkpoint");
        // r3 §5: a refused attempt's fresh suffix must be absent, unless another attempt of the id accounts for it
        // (an accepted one, or one whose answer never came: a lost ack, a mid-batch drop, a timeout)
        const at = d.attempts.get(e.id) ?? [];
        if (at.length && at.every((a) => a.answer === "error")) this.fail(6, `${e.id} is in the history, but every attempt of it was refused`, { doc: k, attempts: at.map((a) => a.at) });
      }
    }
    return seen;
  }
  /** At quiescence: everything seen live must be accounted for by the ledger. */
  unverifiedLeft(k) {
    return [...this.doc(k).unverified].map(([id, us]) => [id, us[0]]);
  }
  onError(sock, m, p) {
    const t = p.m.t;
    const code = m.code;
    const k = p.k;
    const rec = { step: this.step, t, code, limit: m.detail?.limit, doc: p.m.doc, sock: sock.id, device: sock.device };
    this.refusals.push(rec);
    const exp = `${t}:${code}:${p.m.doc}`;
    if (this.expected.has(exp)) return void this.expected.delete(exp);
    // (a lost answer, SYNC_TEST_LOSE: the document object threw after its commit; logged, not a refusal)
    if (this.lose && p.m.doc === this.lose && t === "batch" && !(ALLOWED[t] ?? []).includes(code)) return void (p.answer = "lost");
    // (a document nobody has claimed yet doesn't exist: unknown_doc is right until the ledger has anything of it)
    if (code === "unknown_doc" && (t === "pull" || t === "ticket")) {
      if (this.doc(k).ids.size) this.fail(6, `${t} answered unknown_doc for a document with ${this.doc(k).ids.size} accepted patches`, rec);
      return;
    }
    if (!(ALLOWED[t] ?? []).includes(code)) return this.fail(6, `${t} refused with ${code}`, { ...rec, detail: m.detail });
    if (code === "limit" && !LIMITS.has(m.detail?.limit)) this.fail(6, `${t} refused with limit ${JSON.stringify(m.detail?.limit)}`, { ...rec, detail: m.detail });
    if (code === "rate" && !(m.detail?.retry_after > 0)) this.fail(6, `${t} refused with rate but no retry_after`, { ...rec, detail: m.detail });
    // (a batch's or a claim's size refusal must be justified by its cap, r3 §5; a batch's also has no new effect: checkpoint)
    if ((code === "limit" || code === "storage_full") && (t === "batch" || t === "doc_claim" || t === "clear")) {
      // (the request's fresh part, at the refusal: what the server would have charged, CORR-44-REV-A-3)
      const d = this.doc(k);
      const es = t === "batch" ? p.m.patches : t === "clear" ? p.m.root.patches : [];
      const body = Buffer.from((t === "clear" ? p.m.root.body : p.m.body) ?? "", "base64");
      let at = 0;
      const fresh = [], freshBody = [];
      for (const e of es) {
        const slice = body.subarray(at, (at += e.size));
        if (!d.ids.has(e.id)) fresh.push(e), freshBody.push(slice);
      }
      this.justify?.(rec, p.m, m.detail, { fresh, freshBytes: freshBody.reduce((n, b) => n + b.length, 0) });
    }
    if (code === "rate" || code === "busy") {
      const f = `${t}:${k}:${p.m.patches?.[0]?.id ?? p.m.client ?? ""}`;
      const n = (this.retries.get(f) ?? 0) + 1;
      this.retries.set(f, n);
      if (n > 20) this.fail(6, `${t} answered ${code} ${n} times in a row`, rec);
    }
  }
}
