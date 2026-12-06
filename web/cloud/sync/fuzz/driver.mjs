// The fuzz harness's driver interface and its phase-1 implementation (plan-sync-fuzz r1 §3).
//
// A Device is what the scheduler drives:
//   connect(), disconnect({midBatch}), restart()   restart loses memory, keeps the local store
//   open(doc, {watch}), close(doc)                 watch: also a document socket (live batches)
//   edit(doc, rng), flush(doc), pull(doc), clear(doc)
//   quiesce()                                      outbox empty, pulls caught up
//   value(doc) -> canonical JSON                   the materialized value, for invariant 1
//   ids(doc) -> Set of patch ids the value holds   for invariant 2 (phase 1: the stub's fold)
// Phase 2 puts core's web/workspace/sync-client.ts behind the same methods, its sockets made
// by the world (so the wire tap sees them).
//
// StubDevice is a protocol-level client, not a re-implementation of the core client: payloads
// are opaque JSON ops, and its value is the set of patches (id -> payload), a root's entries
// folded in.  So invariant 1 checks the transport and the history exactly; the merge is phase 2's.

const enc = new TextEncoder();
export const pid = (t, client) => t.toString(36).padStart(11, "0") + "_" + client;
const b64 = (bytes) => Buffer.from(bytes).toString("base64");

/** A document's local state; it survives restart() (the device's local store). */
function freshDoc(kind) {
  return { epoch: 1, client: null, claimed: false, fgen: 0, cseq: 1, t: 1000, lastId: null, kinded: false, kind, outbox: [], patches: new Map(), lastSeq: 0, superseded: [], refused: [], unsure: new Set() };
}

/** Fold a history (patch id -> payload text) into entries: a root's payload {"root": [[id, payload]...]} is expanded. */
export function fold(patches) {
  const entries = new Map();
  for (const [id, payload] of patches) {
    let j = null;
    try {
      j = JSON.parse(payload);
    } catch {}
    if (j && Array.isArray(j.root)) for (const [eid, ep] of j.root) entries.set(eid, ep);
    else entries.set(id, payload);
  }
  return entries;
}
/** A clear's root payload for a prefix (id -> payload): its fold, sorted, so any party can recompute it. */
export const rootPayload = (prefix) => JSON.stringify({ root: [...fold(prefix)].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) });
export const canonical = (entries) => JSON.stringify([...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));

export class StubDevice {
  constructor({ world, account, idx, name, rng, transcript, docs }) {
    this.world = world;
    this.account = account;
    this.idx = idx;
    this.id = name; // the device id: [0-9A-Za-z_-]{8,64}
    this.rng = rng;
    this.transcript = transcript;
    this.store = new Map(docs.map(([doc, kind]) => [doc, freshDoc(kind)])); // the local store
    this.session = null;
    this.sock = null;
    this.docSocks = new Map();
    this.waitUntil = 0;
    this.dirty = new Set();
  }
  log(what, extra = {}) {
    this.transcript.write({ device: this.id, act: what, ...extra });
  }
  get online() {
    return this.sock !== null && this.sock.closed === null;
  }
  clientOf(doc, d) {
    const di = [...this.store.keys()].indexOf(doc);
    return `fz${this.idx.toString(36)}d${di}e${d.epoch}`;
  }
  async connect() {
    if (this.online) return true;
    this.session ??= await this.world.signIn(this.account);
    const s = await this.world.socket(this.session, { device: this.id });
    if (!s.ws) return this.log("connect refused", { status: s.status }), false;
    s.send({ t: "hello", v: 3, device: this.id, name: "fuzz", index_after: 0 });
    const w = await s.next((m) => m.t === "welcome" || m.t === "error");
    if (w?.t !== "welcome") {
      this.log("hello refused", { m: w });
      s.close();
      return false;
    }
    this.sock = s;
    // (another device's batch: pull that document later)
    s.ws.addEventListener("message", (e) => {
      try {
        const m = JSON.parse(e.data);
        if (m.t === "changed" && this.store.has(m.doc)) this.dirty.add(m.doc);
      } catch {}
    });
    return true;
  }
  /** Go offline; midBatch: send a batch first and drop the socket before its answer. */
  disconnect({ midBatch = false } = {}) {
    if (midBatch && this.online) {
      const doc = [...this.store.keys()].find((k) => this.store.get(k).outbox.length && this.store.get(k).claimed);
      if (doc) this.sock.fire(this.batchOf(doc, this.store.get(doc)));
    }
    this.sock?.close();
    this.sock = null;
    for (const s of this.docSocks.values()) s.close();
    this.docSocks.clear();
  }
  /** A crash: memory goes, the local store stays (its session too: a restarted page keeps its cookie). */
  restart() {
    this.disconnect();
    this.dirty.clear();
    this.waitUntil = 0;
  }
  async open(doc, { watch = false } = {}) {
    if (!this.online) return;
    await this.pull(doc);
    if (watch && !this.docSocks.has(doc)) {
      const t = await this.sock.ask({ t: "ticket", doc });
      if (t?.t !== "ticket") return;
      const ds = await this.world.socket(this.session, { device: this.id, doc, path: this.world.docPath(this.account, doc, t.ticket) });
      if (!ds.ws) return;
      this.docSocks.set(doc, ds);
      ds.ws.addEventListener("message", (e) => {
        try {
          const m = JSON.parse(e.data);
          if (m.t === "batches" && m.doc === doc) this.apply(doc, m);
        } catch {}
      });
    }
  }
  close(doc) {
    this.docSocks.get(doc)?.close();
    this.docSocks.delete(doc);
  }
  /** One random edit, online or not: into the outbox. */
  edit(doc, rng) {
    const d = this.store.get(doc);
    d.client ??= this.clientOf(doc, d);
    const op = rng.pick(["ins", "del", "set", "move"]);
    const payload = JSON.stringify({ op, k: rng.int(64), v: rng.int(1 << 20), by: this.id, n: d.t });
    const id = pid(++d.t, d.client);
    // (parents: this client's previous patch, and now and then another patch the device has)
    const parents = d.lastId ? [d.lastId] : [];
    if (rng.chance(0.2) && d.patches.size) {
      const other = [...d.patches.keys()][rng.int(d.patches.size)];
      if (!parents.includes(other) && !JSON.parse(d.patches.get(other) ?? "{}").root) parents.push(other);
    }
    d.outbox.push({ cseq: d.cseq++, id, parents, payload });
    d.lastId = id;
  }
  batchOf(doc, d) {
    const ps = d.outbox.slice(0, 50);
    const bodies = ps.map((p) => enc.encode(p.payload));
    const m = { t: "batch", doc, epoch: d.epoch, patches: ps.map((p, i) => ({ cseq: p.cseq, id: p.id, parents: p.parents, size: bodies[i].length })), body: b64(Buffer.concat(bodies.map((b) => Buffer.from(b)))), fgen: { [d.client]: d.fgen } };
    if (!d.kinded) m.kind = d.kind;
    return m;
  }
  async claim(doc, d, client = d.client, epoch = d.epoch) {
    const a = await this.sock.ask({ t: "doc_claim", doc, epoch, client });
    if (a?.t === "ack" && a.claim) return a.claim;
    if (a?.t === "error" && (a.code === "stale_epoch" || a.code === "epoch")) await this.onEpoch(doc, a.detail?.epoch);
    if (a?.t === "error" && a.code === "rate") this.waitUntil = Date.now() + Math.min(a.detail?.retry_after ?? 1000, 3000);
    // (a claim refused for a size: the document is full until its retired rows are deleted; leave it alone a while)
    if (a?.t === "error" && (a.code === "limit" || a.code === "storage_full")) this.waitUntil = Math.max(this.waitUntil, Date.now() + 1000);
    return null;
  }
  /** Send the outbox's first batch: its answer decides what leaves the outbox. */
  async flush(doc) {
    const d = this.store.get(doc);
    if (!this.online || !d.outbox.length || Date.now() < this.waitUntil) return;
    if (!d.claimed) {
      const c = await this.claim(doc, d);
      if (!c) return;
      d.claimed = true;
      d.fgen = c.fgen ?? 0;
    }
    const m = this.batchOf(doc, d);
    const a = await this.sock.ask(m);
    // (no definite answer: these patches may be stored, which a later size refusal must take into account)
    if (!a || (a.t === "error" && a.code === "busy")) for (const e of m.patches) d.unsure.add(e.id);
    if (a?.t === "ack" && a.batch) {
      d.kinded = true;
      for (const e of m.patches) d.unsure.delete(e.id);
      const resent = a.batch.resent ?? {};
      for (const e of m.patches) {
        const p = d.outbox.find((x) => x.id === e.id);
        d.patches.set(e.id, p.payload);
      }
      d.outbox = d.outbox.filter((x) => !m.patches.some((e) => e.id === x.id));
      void resent;
      return;
    }
    if (a?.t !== "error") return; // (no answer: lost, or the socket closed; the outbox resends it)
    if (a.code === "epoch" || a.code === "stale_epoch") return this.onEpoch(doc, a.detail?.epoch);
    if (a.code === "rate" || a.code === "busy") return void (this.waitUntil = Date.now() + Math.min(a.detail?.retry_after ?? 500, 3000));
    if (a.code === "limit" || a.code === "storage_full") {
      // (refused for a size: the batch's FRESH patches won't be stored, and a refusal is final. Its prefix may have been
      // stored by an earlier attempt whose answer was lost (r3 §5, a reviewer): the claim, sent again, says where the
      // client is, so what is below its next_cseq is stored, and the rest of the batch is given up)
      // (the claim is asked only when an earlier attempt of these patches had no definite answer: else all of them
      // are fresh, and the claim rate (8 a minute) isn't spent on every refusal at a full document)
      const c = m.patches.some((e) => d.unsure.has(e.id)) ? await this.claim(doc, d) : null;
      const next = c?.next_cseq ?? m.patches[0].cseq;
      for (const e of m.patches) d.unsure.delete(e.id);
      // (and a full document is left alone for a while: a client doesn't hammer a refusal)
      this.waitUntil = Math.max(this.waitUntil, Date.now() + 1000);
      const inBatch = new Set(m.patches.map((e) => e.id));
      const stored = d.outbox.filter((x) => inBatch.has(x.id) && x.cseq < next);
      for (const x of stored) d.patches.set(x.id, x.payload);
      d.refused.push(...m.patches.filter((e) => e.cseq >= next).map((e) => e.id));
      d.outbox = d.outbox.filter((x) => !inBatch.has(x.id));
      d.lastId = stored.at(-1)?.id ?? [...d.patches.keys()].filter((k) => k.endsWith("_" + d.client)).sort().at(-1) ?? null;
      // (the next patch's parents must be accepted ones, and its cseq the server's next)
      for (const x of d.outbox) x.parents = x.parents.filter((p) => d.patches.has(p) || d.outbox.some((y) => y.id === p && y.cseq < x.cseq));
      let n = next;
      for (const x of d.outbox) x.cseq = n++;
      d.cseq = n;
      if (d.outbox[0] && d.lastId && !d.outbox[0].parents.includes(d.lastId)) d.outbox[0].parents.unshift(d.lastId);
    }
  }
  /** Apply a `batches` message: its items' patches join the history. */
  apply(doc, m) {
    const d = this.store.get(doc);
    if (m.epoch !== d.epoch) return;
    for (const it of m.items ?? []) {
      const body = Buffer.from(it.body, "base64");
      let at = 0;
      for (const e of it.patches) d.patches.set(e.id, body.subarray(at, (at += e.size)).toString());
    }
  }
  /** Pull a document's history after lastSeq; `wait`: sit out a pause first (quiescence) instead of skipping. */
  async pull(doc, { wait = false } = {}) {
    const d = this.store.get(doc);
    if (wait && Date.now() < this.waitUntil) await new Promise((r) => setTimeout(r, this.waitUntil - Date.now()));
    if (!this.online || Date.now() < this.waitUntil) return;
    for (let page = 0; page < 50; page++) {
      const a = await this.sock.ask({ t: "pull", doc, epoch: d.epoch, after: d.lastSeq });
      if (a?.t === "batches") {
        this.apply(doc, a);
        for (const it of a.items ?? []) if (it.seq > d.lastSeq) d.lastSeq = it.seq;
        if (!a.more) return void this.dirty.delete(doc);
        continue;
      }
      if (a?.t === "error" && a.code === "epoch") return this.onEpoch(doc, a.detail?.epoch);
      if (a?.t === "error" && a.code === "unknown_doc") return void this.dirty.delete(doc); // (not made yet)
      if (a?.t === "error" && (a.code === "rate" || a.code === "busy")) this.waitUntil = Date.now() + Math.min(a.detail?.retry_after ?? 500, 3000);
      return;
    }
  }
  /**
   * The epoch moved on (a clear): drop the local history and pull the new root.  The stub's policy for its unacked
   * patches is to drop them (recorded as superseded); the real client's is sync-client's (plan §7).
   */
  async onEpoch(doc, epoch) {
    const d = this.store.get(doc);
    if (!(epoch > d.epoch)) return;
    this.log("epoch", { doc, from: d.epoch, to: epoch, superseded: d.outbox.length });
    d.superseded.push(...d.outbox.map((x) => x.id));
    Object.assign(d, { ...freshDoc(d.kind), kinded: true, epoch, t: d.t, superseded: d.superseded, refused: d.refused });
    await this.pull(doc);
  }
  /** Clear history (the owner): only with an empty outbox and caught up; the root is the device's value. */
  async clear(doc, { onPrefix } = {}) {
    const d = this.store.get(doc);
    if (!this.online || d.outbox.length || !d.kinded) return;
    await this.pull(doc);
    if (d.outbox.length || !d.lastSeq) return;
    // (the root is the reference fold of the exact prefix up to expect_head: a pull from 0 with upto, plan r2 §4;
    // live pushes past it are not in it)
    const H = d.lastSeq;
    const prefix = new Map();
    let after = 0;
    for (let page = 0; page < 200; page++) {
      const a = await this.sock.ask({ t: "pull", doc, epoch: d.epoch, after, upto: H });
      if (a?.t !== "batches") return;
      for (const it of a.items ?? []) {
        const body = Buffer.from(it.body, "base64");
        let at = 0;
        for (const e of it.patches) prefix.set(e.id, body.subarray(at, (at += e.size)).toString());
        if (it.seq > after) after = it.seq;
      }
      if (!a.more) break;
    }
    if (onPrefix && !(await onPrefix({ epoch: d.epoch, upto: H }))) return;
    const rootClient = "r" + this.clientOf(doc, d);
    const c = await this.claim(doc, d, rootClient, d.epoch);
    if (!c) return;
    const payload = enc.encode(rootPayload(prefix));
    const id = pid(++d.t, rootClient);
    const a = await this.sock.ask({ t: "clear", doc, expect_head: { epoch: d.epoch, seq: d.lastSeq }, root: { patches: [{ cseq: c.next_cseq ?? 1, id, parents: [], size: payload.length }], body: b64(payload) }, fgen: { [rootClient]: c.fgen ?? 0 } });
    if (a?.t === "ack" && a.batch) {
      const epoch = a.batch.head.epoch;
      this.log("cleared", { doc, from: d.epoch, to: epoch, root_seq: a.batch.seq });
      Object.assign(d, { ...freshDoc(d.kind), kinded: true, epoch, t: d.t, superseded: d.superseded, refused: d.refused });
      d.patches.set(id, Buffer.from(payload).toString());
      d.lastSeq = a.batch.seq;
    } else if (a?.t === "error" && a.code === "epoch") await this.onEpoch(doc, a.detail?.epoch);
  }
  async quiesce() {
    if (!(await this.connect())) return false;
    for (const doc of this.store.keys()) {
      for (let i = 0; i < 40 && this.store.get(doc).outbox.length; i++) {
        if (Date.now() < this.waitUntil) await new Promise((r) => setTimeout(r, this.waitUntil - Date.now()));
        await this.flush(doc);
      }
      await this.pull(doc, { wait: true });
    }
    return [...this.store.values()].every((d) => !d.outbox.length);
  }
  value(doc) {
    return canonical(fold(this.store.get(doc).patches));
  }
  ids(doc) {
    return new Set(fold(this.store.get(doc).patches).keys());
  }
}
