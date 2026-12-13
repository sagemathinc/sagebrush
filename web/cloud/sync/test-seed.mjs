// ci: web-sync.12 order=90 runner=bun
// The seed's SyncDoc side (sync A5 r5 §3), with a fake SyncAccount that
// models the shared text (A5 r5 §3 = LTI seed r5 §5.5) and a fake Course.
// Every case is named after its finding.  Synthetic data only.
// Run with bun: `bun web/cloud/sync/test-seed.mjs`.

import {
  SeedDoc,
  encodeSeedAttempt,
  decodeSeedAttempt,
  settleAcked,
  outcomeFor,
  checkSeed,
  acceptsClientBatches,
  startAttempt,
  SEED_ATTEMPT_BYTES,
  SEED_DEADLINE_MS,
  SEED_LEASE_MS,
  SETTLE_RETRY_MS,
  SETTLE_STUCK_MS,
  SEED_MAX_LEN,
} from "./seed.ts";

let failures = 0;
let passed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else {
    failures++;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}
const flush = async (n = 8) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
function deferred() {
  let resolve;
  const p = new Promise((r) => (resolve = r));
  return { p, resolve };
}
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
async function sha256(b) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", b)));
}
function frame(text) {
  const body = new TextEncoder().encode(text);
  const b = new Uint8Array(4 + body.length);
  new DataView(b.buffer).setUint32(0, body.length);
  b.set(body, 4);
  return b;
}

// ---------------------------------------------------------------------------
// The fake SyncAccount: the shared text, transaction by transaction

const HOLD_TTL = 40_000;
class FakeAccount {
  constructor(clock) {
    this.clock = clock;
    this.rows = new Map(); // doc -> {attempt_seq, attempt_id, state, bytes, expires}
    this.live = new Set();
    this.held = new Map(); // doc -> charged held bytes
    this.docBytes = new Map(); // doc -> installed total
    this.refunds = []; // {doc, attempt_seq, bytes}
    this.calls = { hold: 0, settle: 0, outcome: 0 };
    this.holdApply = []; // per hold call: a promise to wait for before applying
    this.holdAnswer = []; // per hold call: a promise to wait for before answering
    this.settleLost = 0; // the next n settles are applied? no: lost before reaching the account
    this.violations = [];
    this.trace = [];
  }
  liveHolds(doc) {
    const r = this.rows.get(doc);
    return r && r.state === "held" ? 1 : 0;
  }
  heldBytes(doc) {
    return this.held.get(doc) ?? 0;
  }
  charge(doc, n) {
    this.held.set(doc, this.heldBytes(doc) + n);
  }
  refund(doc, r) {
    this.held.set(doc, this.heldBytes(doc) - r.bytes);
    this.refunds.push({ doc, attempt_seq: r.attempt_seq, bytes: r.bytes });
  }
  rowAnswer(doc) {
    const r = this.rows.get(doc);
    return { row: r ? { attempt_seq: r.attempt_seq, attempt_id: r.attempt_id, state: r.state } : null };
  }
  /** One SyncAccount transaction (no awaits inside). */
  holdTxn({ doc, attempt_seq, attempt_id, bytes }) {
    if (!this.live.has(doc)) return { ok: false, reason: "purged" };
    const r = this.rows.get(doc);
    if (!r) {
      this.charge(doc, bytes);
      this.rows.set(doc, { attempt_seq, attempt_id, state: "held", bytes, expires: this.clock.now + HOLD_TTL });
      return { ok: true };
    }
    if (r.attempt_seq > attempt_seq) return { ok: false, reason: "fenced" };
    if (r.attempt_seq === attempt_seq) {
      if (r.attempt_id !== attempt_id) {
        this.violations.push("hold: another id at this seq");
        return { ok: false, reason: "fenced" };
      }
      return r.state === "held" ? { ok: true } : { ok: false, reason: "released" };
    }
    if (r.state === "held") this.refund(doc, r);
    this.charge(doc, bytes);
    this.rows.set(doc, { attempt_seq, attempt_id, state: "held", bytes, expires: this.clock.now + HOLD_TTL });
    return { ok: true };
  }
  settleTxn({ doc, attempt_seq, attempt_id, outcome, total }) {
    if (!this.live.has(doc)) return { purged: true };
    const r = this.rows.get(doc);
    if (outcome === "appended") {
      if (r && r.attempt_seq === attempt_seq && r.attempt_id === attempt_id && r.state === "held") {
        this.held.set(doc, this.heldBytes(doc) - r.bytes);
        this.docBytes.set(doc, total);
        r.state = "converted";
      }
    } else if (r && r.attempt_seq === attempt_seq && r.attempt_id === attempt_id) {
      if (r.state === "held") {
        this.refund(doc, r);
        r.state = "released";
      }
    } else if (!r || r.attempt_seq < attempt_seq) {
      if (r && r.state === "held") this.refund(doc, r);
      this.rows.set(doc, { attempt_seq, attempt_id, state: "released", bytes: 0, expires: 0 });
    }
    return this.rowAnswer(doc);
  }
  async holdServerBatch(a) {
    const i = this.calls.hold++;
    if (this.holdApply[i]) await this.holdApply[i];
    const ans = this.holdTxn(a);
    this.trace.push(["hold", a.attempt_seq, ans]);
    if (this.holdAnswer[i]) await this.holdAnswer[i];
    return ans;
  }
  async settleServerBatch(a) {
    this.calls.settle++;
    if (this.settleLost > 0) {
      this.settleLost--;
      throw new Error("lost");
    }
    const ans = this.settleTxn(a);
    this.trace.push(["settle", a.attempt_seq, a.outcome, ans]);
    return ans;
  }
  /** The account's alarm: a held row past `expires` is a question, not a refund. */
  expiry(docs, reachable = () => true) {
    for (const [doc, r] of this.rows) {
      if (r.state !== "held" || r.expires > this.clock.now || !this.live.has(doc)) continue;
      this.calls.outcome++;
      const d = docs.get(doc);
      if (!d || !reachable(doc)) {
        r.expires = this.clock.now + 60_000; // ask again in a minute
        continue;
      }
      const ans = d().seedOutcome(r.attempt_seq, r.attempt_id);
      if (ans.outcome === "appended") this.settleTxn({ doc, attempt_seq: r.attempt_seq, attempt_id: r.attempt_id, outcome: "appended", total: ans.total });
      else if (ans.outcome === "retired") this.settleTxn({ doc, attempt_seq: r.attempt_seq, attempt_id: r.attempt_id, outcome: "retired" });
      else r.expires = this.clock.now + 60_000;
    }
  }
  purge(doc) {
    const r = this.rows.get(doc);
    if (r && r.state === "held") this.refund(doc, r);
    this.rows.delete(doc);
    this.live.delete(doc);
    this.docBytes.delete(doc);
  }
}

// ---------------------------------------------------------------------------
// The fake Course and SyncDoc storage

class FakeSource {
  constructor(bytes) {
    this.bytes = bytes;
    this.calls = 0;
    this.gates = []; // per call: a promise to wait for before answering
    this.announce = null; // override {sha256, size}
  }
  async seed(_a, signal) {
    const i = this.calls++;
    if (this.gates[i]) await this.gates[i];
    if (signal.aborted) return { ok: false, reason: "busy" };
    const bytes = this.bytes;
    const announced = this.announce ?? { sha256: await sha256(bytes), size: bytes.length };
    async function* body() {
      for (let o = 0; o < bytes.length; o += 1000) yield bytes.subarray(o, o + 1000);
    }
    return { ok: true, ...announced, body: body() };
  }
}

let idn = 0;
class FakeHost {
  constructor(doc, clock) {
    this.doc = doc;
    this.clock = clock;
    this.seedRec = { s: "unseeded" };
    this.attemptBytes = null; // meta.seed_attempt as stored
    this.batches = [];
    this.base = 4096; // meta's fixed charge
    this.logs = [];
    this.lastRecv = 0;
    this.recvFloor = 0;
    this.appendCalls = 0;
    this.charged = []; // WeakRefs of every buffer the module passed to charge(): its seed bodies
  }
  now() {
    return this.clock.now;
  }
  epoch() {
    return 1;
  }
  newId() {
    return (++idn).toString(16).padStart(32, "0");
  }
  sha256(b) {
    return sha256(b);
  }
  charge(seed) {
    this.charged.push(new WeakRef(seed.buffer));
    return 192 + 64 + seed.length + 32;
  }
  total() {
    return this.base + this.batches.reduce((s, b) => s + b.charge, 0);
  }
  read() {
    return { seed: this.seedRec, attempt: this.attemptBytes ? decodeSeedAttempt(this.attemptBytes) : undefined };
  }
  write(r) {
    this.seedRec = r.seed;
    this.attemptBytes = r.attempt ? encodeSeedAttempt(r.attempt) : null;
    if (this.attemptBytes && this.attemptBytes.length > 32) throw new Error("meta.seed_attempt over 32 B");
  }
  transact(fn) {
    const { write, result } = fn(this.read());
    if (write) this.write(write);
    return result;
  }
  append(seed, sha, next) {
    this.appendCalls++;
    if (this.batches.length !== 0) return { ok: false };
    const recv = Math.max(this.clock.now, this.lastRecv, this.recvFloor);
    const r = next(this.read(), recv);
    if (!r) return { ok: false };
    this.lastRecv = recv;
    this.batches.push({ seq: 1, recv, body: seed.slice(), sha, charge: 192 + 64 + seed.length + 32 });
    this.write(r);
    return { ok: true, total: this.total() };
  }
  log(event, fields) {
    this.logs.push({ event, ...fields });
  }
}

/** One document's world: a clock, the account, Course, storage, and the SyncDoc instance (restartable). */
function world(text = "{\"cells\":[]}") {
  const clock = { now: 1_000_000 };
  const acct = new FakeAccount(clock);
  const doc = "d" + ++idn;
  acct.live.add(doc);
  const src = new FakeSource(frame(text));
  const host = new FakeHost(doc, clock);
  const w = { clock, acct, src, host, doc, sd: new SeedDoc(host, acct, src), maxLive: 0 };
  w.restart = () => (w.sd = new SeedDoc(host, acct, src));
  w.docs = new Map([[doc, () => w.sd]]);
  // (≤ 1 live hold for the document, counted in the account, at every step)
  w.step = (name) => {
    w.maxLive = Math.max(w.maxLive, w.acct.liveHolds(doc));
    const live = w.acct.liveHolds(doc);
    check(`${name}: ≤ 1 live hold counted in SyncAccount`, live <= 1, String(live));
    const rowBytes = w.acct.heldBytes(doc);
    const r = w.acct.rows.get(doc);
    check(`${name}: held bytes match the live row`, rowBytes === (r && r.state === "held" ? r.bytes : 0), `${rowBytes}`);
    check(`${name}: ≤ 1 in-memory attempt and buffer`, w.sd.stats().attempts <= 1);
  };
  w.advance = (ms) => (w.clock.now += ms);
  return w;
}
const refundsOf = (w, seq) => w.acct.refunds.filter((r) => r.attempt_seq === seq).length;

// ---------------------------------------------------------------------------
// a reviewer's bounds: meta.seed_attempt ≤ 32 B

{
  const a = { seq: 2 ** 53 - 1, id: "ab".repeat(16), outcome: "appended", settled: true };
  const b = encodeSeedAttempt(a);
  check("REV-D-R5 meta.seed_attempt ≤ 32 B", b.length === SEED_ATTEMPT_BYTES && b.length <= 32, String(b.length));
  check("REV-D-R5 meta.seed_attempt round-trips", JSON.stringify(decodeSeedAttempt(b)) === JSON.stringify(a));
  for (const o of ["started", "appended", "retired"]) for (const s of [false, true]) {
    const x = { seq: 7, id: "0f".repeat(16), outcome: o, settled: s };
    check(`REV-D-R5 round-trip ${o}/${s}`, JSON.stringify(decodeSeedAttempt(encodeSeedAttempt(x))) === JSON.stringify(x));
  }
  let threw = 0;
  for (const bad of [{ seq: 0, id: "00".repeat(16) }, { seq: 1, id: "AB".repeat(16) }, { seq: 1, id: "00" }, { seq: 1.5, id: "00".repeat(16) }])
    try {
      encodeSeedAttempt({ ...bad, outcome: "started", settled: false });
    } catch {
      threw++;
    }
  check("REV-D-R5 bad seq or id is refused at encode", threw === 4);
  const corrupt = encodeSeedAttempt({ seq: 1, id: "00".repeat(16), outcome: "started", settled: false });
  corrupt[24] = 9;
  let t2 = false;
  try {
    decodeSeedAttempt(corrupt);
  } catch {
    t2 = true;
  }
  check("REV-D-R5 a corrupt outcome is refused at decode", t2);
}

// The pure rules

{
  check("CORR-SEED-4 start after appended is refused", startAttempt({ seq: 3, id: "00".repeat(16), outcome: "appended", settled: false }, "11".repeat(16)).ok === false);
  const st = startAttempt({ seq: 3, id: "00".repeat(16), outcome: "started", settled: false }, "11".repeat(16));
  check("CORR-SEED-4 start raises seq (retiring the older)", st.ok && st.next.seq === 4 && st.next.outcome === "started");
  const cur = { seq: 4, id: "11".repeat(16), outcome: "started", settled: false };
  check("CORR-SEED-4 outcome: lower seq is retired", outcomeFor(cur, 3, "00".repeat(16), false).answer === "retired");
  check("CORR-SEED-4 outcome: started with a live owner is pending", outcomeFor(cur, 4, cur.id, true).answer === "pending");
  const o = outcomeFor(cur, 4, cur.id, false);
  check("CORR-SEED-4 outcome: started without an owner is retired in the answer", o.answer === "retired" && o.retire);
  const hi = outcomeFor(cur, 5, cur.id, false);
  check("CORR-SEED-4 outcome: an unknown seq keeps the bytes (pending, reported)", hi.answer === "pending" && !!hi.violation);
  const other = outcomeFor(cur, 4, "22".repeat(16), false);
  check("CORR-SEED-4 outcome: another id at this seq keeps the bytes (pending, reported)", other.answer === "pending" && !!other.violation);
  const seeding = { s: "seeding", attempt_id: cur.id, attempt_seq: 4, lease_until: 0, admitted_epoch: 1 };
  const seeded = { s: "seeded", recv: 1 };
  check("CORR-SEEDMOD-2 gate: closed for a fresh, unseeded document", !acceptsClientBatches({ seed: { s: "unseeded" } }));
  check("CORR-SEEDMOD-2 gate: closed while an attempt is started", !acceptsClientBatches({ seed: seeding, attempt: cur }));
  check("CORR-SEEDMOD-2 gate: closed after a retirement (unseeded again)", !acceptsClientBatches({ seed: { s: "unseeded" }, attempt: { ...cur, outcome: "retired", settled: true } }));
  check("CORR-SEEDMOD-2 gate: closed while appended and unsettled", !acceptsClientBatches({ seed: seeded, attempt: { ...cur, outcome: "appended", settled: false } }));
  check("CORR-SEEDMOD-2 gate: open only seeded, appended and settled", acceptsClientBatches({ seed: seeded, attempt: { ...cur, outcome: "appended", settled: true } }));
  check("CORR-SEEDMOD-2 gate: closed for an inconsistent record (seeded without an appended attempt)", !acceptsClientBatches({ seed: seeded }) && !acceptsClientBatches({ seed: seeded, attempt: { ...cur, outcome: "retired", settled: true } }));
}

// a reviewer's r5 notes: the settle ack is bound to the exact {seq, id}; appended needs converted

{
  const id = "aa".repeat(16);
  const app = { seq: 5, id, outcome: "appended" };
  const ret = { seq: 5, id, outcome: "retired" };
  const row = (attempt_seq, state, attempt_id = id) => ({ row: { attempt_seq, attempt_id, state } });
  check("REV-A-R5-ACK appended acked by its own converted row", settleAcked(app, row(5, "converted")).acked);
  check("REV-A-R5-ACK appended NOT acked by a held row (retry)", !settleAcked(app, row(5, "held")).acked);
  const rel = settleAcked(app, row(5, "released"));
  check("REV-A-R5-ACK appended NOT acked by released, reported", !rel.acked && !!rel.violation);
  const fen = settleAcked(app, row(6, "held"));
  check("REV-A-R5-ACK appended NOT acked by a newer seq's row (fenced is not success)", !fen.acked && !!fen.violation);
  const oid = settleAcked(app, row(5, "converted", "bb".repeat(16)));
  check("REV-A-R5-ACK appended NOT acked by another id's converted row", !oid.acked && !!oid.violation);
  check("REV-A-R5-ACK appended NOT acked by a lower seq's row", !settleAcked(app, row(4, "converted")).acked);
  check("REV-A-R5-ACK appended NOT acked by no row", !settleAcked(app, { row: null }).acked);
  check("REV-A-R5-ACK retired acked by its own released row", settleAcked(ret, row(5, "released")).acked);
  check("REV-A-R5-ACK retired acked by a newer seq's row (superseded)", settleAcked(ret, row(6, "held")).acked);
  const rc = settleAcked(ret, row(5, "converted"));
  check("REV-A-R5-ACK retired NOT acked by converted, reported", !rc.acked && !!rc.violation);
  check("REV-A-R5-ACK retired NOT acked by another id's released row", !settleAcked(ret, row(5, "released", "bb".repeat(16))).acked);
  check("REV-A-R5-ACK purged acks both (document gone)", settleAcked(app, { purged: true }).acked && settleAcked(ret, { purged: true }).acked);
}

// The seed's framing (A5 r5 §3 step 3)

{
  const f = frame("x");
  const sha = await sha256(f);
  check("A5-R5-FRAMING 5 bytes is the smallest seed", f.length === 5 && checkSeed(f, { sha256: sha, size: 5 }, sha).ok);
  check("A5-R5-FRAMING size mismatch refused", !checkSeed(f, { sha256: sha, size: 6 }, sha).ok);
  check("A5-R5-FRAMING sha256 mismatch refused", !checkSeed(f, { sha256: "0".repeat(64), size: 5 }, sha).ok);
  const bad = f.slice();
  new DataView(bad.buffer).setUint32(0, 2);
  check("A5-R5-FRAMING len mismatch refused", !checkSeed(bad, { sha256: await sha256(bad), size: 5 }, await sha256(bad)).ok);
  const zero = new Uint8Array(4);
  check("A5-R5-FRAMING len 0 refused", !checkSeed(zero, { sha256: await sha256(zero), size: 4 }, await sha256(zero)).ok);
  const big = new Uint8Array(SEED_MAX_LEN + 4);
  new DataView(big.buffer).setUint32(0, SEED_MAX_LEN);
  const bs = await sha256(big);
  check("A5-R5-FRAMING the cap (1,048,576 B) is accepted", checkSeed(big, { sha256: bs, size: big.length }, bs).ok);
  const over = new Uint8Array(SEED_MAX_LEN + 5);
  new DataView(over.buffer).setUint32(0, SEED_MAX_LEN + 1);
  const os = await sha256(over);
  check("A5-R5-FRAMING cap + 1 refused", !checkSeed(over, { sha256: os, size: over.length }, os).ok);
}

// ---------------------------------------------------------------------------
// The happy path, and the client-batch gate

{
  const w = world();
  check("CORR-SEEDMOD-2 a fresh document refuses client batches", !w.sd.acceptsClientBatches());
  const settleHeld = deferred();
  const realSettle = w.acct.settleServerBatch.bind(w.acct);
  w.acct.settleServerBatch = async (a) => (await settleHeld.p, realSettle(a));
  check("A5-R5-HAPPY redeem starts", w.sd.redeem("student") === "started");
  check("CORR-SEEDMOD-2 a started attempt refuses client batches", !w.sd.acceptsClientBatches());
  await flush(20);
  check("CORR-SEEDMOD-2 appended and unsettled refuses client batches", w.host.batches.length === 1 && !w.sd.acceptsClientBatches());
  settleHeld.resolve();
  w.step("A5-R5-HAPPY started");
  await w.sd.running;
  w.step("A5-R5-HAPPY done");
  const r = w.host.read();
  check("A5-R5-HAPPY seeded with one batch", r.seed.s === "seeded" && w.host.batches.length === 1);
  check("A5-R5-HAPPY settled; the gate is open", r.attempt.outcome === "appended" && r.attempt.settled && w.sd.acceptsClientBatches());
  check("A5-R5-HAPPY seeded.recv is the append's assigned recv", r.seed.recv === w.host.batches[0].recv);
  check("A5-R5-HAPPY the account installed the seed's total and holds nothing", w.acct.docBytes.get(w.doc) === w.host.total() && w.acct.heldBytes(w.doc) === 0);
  check("A5-R5-HAPPY a later redeem answers seeded, no second fetch", w.sd.redeem("student") === "seeded" && w.src.calls === 1);
  check("A5-R5-HAPPY no buffer retained", w.sd.stats().retainedBytes === 0 && w.sd.stats().attempts === 0);
}

// A5 r5 §3 step 5: the seed's recv is the batch rule's, never backdated

{
  const w = world();
  w.host.recvFloor = w.clock.now + 50_000; // a collection's cutoff already set
  w.sd.redeem("student");
  await w.sd.running;
  check("A5-R5-RECV the seed's recv ≥ recv_floor", w.host.batches[0].recv === w.host.recvFloor && w.host.read().seed.recv === w.host.recvFloor);
}

// CORR-SEED-3: one in-memory attempt and buffer per document

{
  const w = world();
  const g = deferred();
  w.src.gates[0] = g.p;
  const answers = [];
  for (let i = 0; i < 8; i++) answers.push(w.sd.redeem("student"));
  check("CORR-SEED-3 eight redemptions: one starts, seven answer seeding", answers[0] === "started" && answers.slice(1).every((a) => a === "seeding"));
  w.advance(SEED_LEASE_MS + 1);
  check("CORR-SEED-3 even past the lease, a live attempt keeps others out", w.sd.redeem("student") === "seeding");
  g.resolve();
  await w.sd.running;
  check("CORR-SEED-3 one Course.seed call", w.src.calls === 1);
  w.step("CORR-SEED-3");
}

// LIMIT-SEED-R3-1: A's hold answer delayed past A's retirement; then B

{
  const w = world();
  const ansA = deferred();
  w.acct.holdAnswer[0] = ansA.p; // A's hold is applied at once; its answer is held
  w.sd.redeem("student");
  const runA = w.sd.running;
  await flush();
  w.step("LIMIT-SEED-R3-1 A reserved remotely");
  check("LIMIT-SEED-R3-1 A's hold is live in the account", w.acct.liveHolds(w.doc) === 1);
  check("LIMIT-SEED-R3-1 A retains one buffer meanwhile", w.sd.stats().retainedBytes > 0);
  w.advance(SEED_DEADLINE_MS);
  w.sd.tick();
  await flush();
  w.step("LIMIT-SEED-R3-1 A retired");
  check("LIMIT-SEED-R3-1 A's retired settle refunded its hold", w.acct.liveHolds(w.doc) === 0 && refundsOf(w, 1) === 1);
  check("LIMIT-SEED-R3-1 A's buffer dropped at retirement", w.sd.stats().retainedBytes === 0 && w.sd.stats().attempts === 0);
  check("LIMIT-SEED-R3-1 B starts", w.sd.redeem("student") === "started");
  await w.sd.running;
  w.step("LIMIT-SEED-R3-1 B appended");
  ansA.resolve();
  await runA;
  await flush();
  w.step("LIMIT-SEED-R3-1 A's late answer");
  check("LIMIT-SEED-R3-1 B appended once; A never committed", w.host.batches.length === 1 && w.host.read().attempt.seq === 2);
  check("LIMIT-SEED-R3-1 exact charge at the end", w.acct.heldBytes(w.doc) === 0 && w.acct.docBytes.get(w.doc) === w.host.total());
  check("LIMIT-SEED-R3-1 max live holds observed ≤ 1", w.maxLive <= 1);
}

// LIMIT-SEED-R3-1: A's settle (release) arrives before A's hold

{
  const w = world();
  const applyA = deferred();
  w.acct.holdApply[0] = applyA.p; // A's hold call hasn't reached the account
  w.sd.redeem("student");
  const runA = w.sd.running;
  await flush();
  w.advance(SEED_DEADLINE_MS);
  w.sd.tick();
  await flush();
  w.step("LIMIT-SEED-R3-1/early-settle A retired first");
  const r = w.acct.rows.get(w.doc);
  check("LIMIT-SEED-R3-1/early-settle the settle left a released row for A", r && r.attempt_seq === 1 && r.state === "released");
  applyA.resolve();
  await runA;
  await flush();
  w.step("LIMIT-SEED-R3-1/early-settle A's hold arrives");
  const t = w.acct.trace.find((x) => x[0] === "hold");
  check("LIMIT-SEED-R3-1/early-settle A's late hold answers released, nothing charged", t && t[2].reason === "released" && w.acct.heldBytes(w.doc) === 0);
}

// LIMIT-SEED-R3-1: A's hold arrives after B's

{
  const w = world();
  const applyA = deferred();
  w.acct.holdApply[0] = applyA.p;
  // (A's retired settle is lost: only B's start, which retired A's seq, and B's hold fence it)
  w.acct.settleLost = 1;
  w.sd.redeem("student");
  const runA = w.sd.running;
  await flush();
  w.advance(SEED_DEADLINE_MS);
  w.sd.tick();
  await flush();
  const holdB = deferred();
  w.acct.holdAnswer[1] = holdB.p;
  check("LIMIT-SEED-R3-1/late-A B starts", w.sd.redeem("student") === "started");
  const runB = w.sd.running;
  await flush();
  w.step("LIMIT-SEED-R3-1/late-A B held");
  applyA.resolve();
  await runA;
  await flush();
  w.step("LIMIT-SEED-R3-1/late-A A's hold applied after B's");
  const ta = w.acct.trace.filter((x) => x[0] === "hold" && x[1] === 1);
  check("LIMIT-SEED-R3-1/late-A A's hold answers fenced", ta.length === 1 && ta[0][2].reason === "fenced");
  check("LIMIT-SEED-R3-1/late-A B's hold is intact", w.acct.rows.get(w.doc).attempt_seq === 2 && w.acct.rows.get(w.doc).state === "held");
  holdB.resolve();
  await runB;
  w.step("LIMIT-SEED-R3-1/late-A B converted");
  check("LIMIT-SEED-R3-1/late-A B converts, exact charge", w.acct.rows.get(w.doc).state === "converted" && w.acct.heldBytes(w.doc) === 0 && w.acct.docBytes.get(w.doc) === w.host.total());
  // (A's lost settle isn't re-sent: meta.seed_attempt is B's now, and B's hold refunded A's)
  w.advance(SETTLE_RETRY_MS);
  await w.sd.alarm();
  check("LIMIT-SEED-R3-1/late-A no second refund or charge", w.acct.heldBytes(w.doc) === 0);
}

// LIMIT-SEED-R3-1: a duplicate of B's hold after B's append

{
  const w = world();
  w.sd.redeem("student");
  await w.sd.running;
  const a = w.host.read().attempt;
  const dup = await w.acct.holdServerBatch({ doc: w.doc, attempt_seq: a.seq, attempt_id: a.id, bytes: 999, rows: 1 });
  w.step("LIMIT-SEED-R3-1/duplicate");
  check("LIMIT-SEED-R3-1/duplicate answers released, no charge", !dup.ok && dup.reason === "released" && w.acct.heldBytes(w.doc) === 0);
}

// CORR-SEED-4: a lost settle after a committed append

{
  const w = world();
  w.acct.settleLost = 1;
  w.sd.redeem("student");
  await w.sd.running;
  w.step("CORR-SEED-4/lost committed");
  const a = w.host.read().attempt;
  check("CORR-SEED-4/lost the append committed; unsettled", a.outcome === "appended" && !a.settled && w.host.batches.length === 1);
  check("CORR-SEED-4/lost the gate is closed", !w.sd.acceptsClientBatches());
  check("CORR-SEED-4/lost the hold stays charged", w.acct.liveHolds(w.doc) === 1);
  // a newer attempt can't start once appended
  check("CORR-SEED-4/lost no newer attempt after appended", w.sd.redeem("student") === "seeded");
  // past expiry: the account asks, and converts; never refunds
  w.advance(40_001);
  w.acct.expiry(w.docs);
  w.step("CORR-SEED-4/lost expiry asked");
  check("CORR-SEED-4/lost expiry converted, never refunded", w.acct.rows.get(w.doc).state === "converted" && refundsOf(w, a.seq) === 0);
  check("CORR-SEED-4/lost the account's total is the document's", w.acct.docBytes.get(w.doc) === w.host.total() && w.acct.heldBytes(w.doc) === 0);
  check("CORR-SEED-4/lost the gate stays closed until its own settle is acked", !w.sd.acceptsClientBatches());
  w.advance(SETTLE_RETRY_MS);
  await w.sd.alarm();
  check("CORR-SEED-4/lost the alarm's re-send is acked: settled, gate open", w.host.read().attempt.settled && w.sd.acceptsClientBatches());
}

{
  // the same, with a SyncDoc restart and the SyncDoc unreachable at expiry
  const w = world();
  w.acct.settleLost = 1;
  w.sd.redeem("student");
  await w.sd.running;
  const a = w.host.read().attempt;
  w.restart();
  w.advance(40_001);
  let reach = false;
  w.acct.expiry(w.docs, () => reach);
  w.step("CORR-SEED-4/unreachable");
  check("CORR-SEED-4/unreachable the hold stays charged, never refunded", w.acct.liveHolds(w.doc) === 1 && refundsOf(w, a.seq) === 0);
  w.advance(60_000);
  w.acct.expiry(w.docs, () => reach);
  check("CORR-SEED-4/unreachable still held a minute later", w.acct.liveHolds(w.doc) === 1 && refundsOf(w, a.seq) === 0);
  reach = true;
  w.advance(60_000);
  w.acct.expiry(w.docs, () => reach);
  w.step("CORR-SEED-4/unreachable answered");
  check("CORR-SEED-4/unreachable converges: converted after the restart", w.acct.rows.get(w.doc).state === "converted" && w.acct.docBytes.get(w.doc) === w.host.total());
  await w.sd.alarm();
  check("CORR-SEED-4/unreachable the restarted SyncDoc settles and opens the gate", w.host.read().attempt.settled && w.sd.acceptsClientBatches());
  check("CORR-SEED-4/unreachable exact charge", w.acct.heldBytes(w.doc) === 0 && w.acct.refunds.length === 0);
}

{
  // the settle lost, then the SyncDoc's own re-send converges before the account asks
  const w = world();
  w.acct.settleLost = 1;
  w.sd.redeem("student");
  await w.sd.running;
  w.advance(SETTLE_RETRY_MS);
  await w.sd.alarm();
  w.step("CORR-SEED-4/resend");
  check("CORR-SEED-4/resend converted by the re-send", w.acct.rows.get(w.doc).state === "converted" && w.host.read().attempt.settled);
  w.advance(40_001);
  w.acct.expiry(w.docs);
  check("CORR-SEED-4/resend nothing left for expiry; no refund", w.acct.calls.outcome === 0 && w.acct.refunds.length === 0);
}

// CORR-SEED-4: a restart mid-attempt; pending only while the owner lives

{
  const w = world();
  const holdAns = deferred();
  w.acct.holdAnswer[0] = holdAns.p;
  w.sd.redeem("student");
  await flush();
  const a = w.host.read().attempt;
  check("CORR-SEED-4/restart pending while the owner runs", w.sd.seedOutcome(a.seq, a.id).outcome === "pending");
  w.restart(); // the in-memory attempt and its buffer are gone
  check("CORR-SEED-4/restart no buffer after restart", w.sd.stats().retainedBytes === 0);
  w.advance(40_001);
  w.acct.expiry(w.docs);
  w.step("CORR-SEED-4/restart expiry");
  check("CORR-SEED-4/restart the answer retired it durably, and the hold was refunded", w.host.read().attempt.outcome === "retired" && refundsOf(w, a.seq) === 1);
  check("CORR-SEED-4/restart the document is unseeded and a new attempt starts", w.host.read().seed.s === "unseeded" && w.sd.redeem("student") === "started");
  holdAns.resolve();
  await w.sd.running;
  await flush();
  w.step("CORR-SEED-4/restart seeded by B");
  check("CORR-SEED-4/restart exact charge", w.acct.heldBytes(w.doc) === 0 && w.acct.docBytes.get(w.doc) === w.host.total() && w.host.batches.length === 1);
}

{
  // a restart without the account's question: the lease expires, B takes over, B's hold supersedes A's
  const w = world();
  const holdAns = deferred();
  w.acct.holdAnswer[0] = holdAns.p;
  w.sd.redeem("student");
  await flush();
  w.restart();
  check("CORR-SEED-4/takeover a live lease waits after restart", w.sd.redeem("student") === "seeding");
  w.advance(SEED_LEASE_MS + 1);
  check("CORR-SEED-4/takeover B starts after the lease", w.sd.redeem("student") === "started");
  await w.sd.running;
  w.step("CORR-SEED-4/takeover");
  check("CORR-SEED-4/takeover B's hold superseded A's (refunded once), B converted", refundsOf(w, 1) === 1 && w.acct.rows.get(w.doc).attempt_seq === 2 && w.acct.rows.get(w.doc).state === "converted");
  holdAns.resolve();
  await flush();
  check("CORR-SEED-4/takeover exact charge", w.acct.heldBytes(w.doc) === 0 && w.acct.docBytes.get(w.doc) === w.host.total());
}

// CORR-SEED-5: nothing is written for a purged document

{
  const w = world();
  const applyA = deferred();
  w.acct.holdApply[0] = applyA.p;
  w.sd.redeem("student");
  const runA = w.sd.running;
  await flush();
  w.acct.purge(w.doc);
  w.advance(SEED_DEADLINE_MS);
  w.sd.tick(); // A's retired settle (with no prior row) reaches a purged document
  await flush();
  check("CORR-SEED-5 a settle after the purge writes no row", !w.acct.rows.has(w.doc));
  applyA.resolve();
  await runA;
  await flush();
  const t = w.acct.trace.find((x) => x[0] === "hold");
  check("CORR-SEED-5 a late hold after the purge answers purged, no row, no charge", t && t[2].reason === "purged" && !w.acct.rows.has(w.doc) && w.acct.heldBytes(w.doc) === 0);
  const s = await w.acct.settleServerBatch({ doc: w.doc, attempt_seq: 9, attempt_id: "00".repeat(16), outcome: "appended", total: 1 });
  check("CORR-SEED-5 an appended settle after the purge answers purged, no row", s.purged === true && !w.acct.rows.has(w.doc) && !w.acct.docBytes.has(w.doc));
  check("CORR-SEED-5 the SyncDoc treats purged as acknowledged", w.host.read().attempt.settled === true);
}

{
  // purge while held, then the alarm's question and a restart
  const w = world();
  const ans = deferred();
  w.acct.holdAnswer[0] = ans.p;
  w.sd.redeem("student");
  await flush();
  w.acct.purge(w.doc);
  check("CORR-SEED-5/held the purge refunded the held charge and deleted the row", !w.acct.rows.has(w.doc) && w.acct.heldBytes(w.doc) === 0 && refundsOf(w, 1) === 1);
  w.restart();
  w.advance(40_001);
  w.acct.expiry(w.docs);
  check("CORR-SEED-5/held the alarm writes nothing for a purged document", !w.acct.rows.has(w.doc) && w.acct.calls.outcome === 0);
  ans.resolve();
  await flush();
  check("CORR-SEED-5/held no orphan row after a restart either", !w.acct.rows.has(w.doc));
}

// a reviewer's r5 note: permanent communication loss keeps the gate closed, observably

{
  const w = world();
  w.acct.settleLost = Infinity;
  w.sd.redeem("student");
  await w.sd.running;
  const start = w.clock.now;
  const settleCalls0 = w.acct.calls.settle;
  // the alarm fires every 5 s for 2 hours; the re-send stays ≤ 1 a minute
  for (let t = 0; t < 2 * 3600_000; t += 5_000) {
    w.advance(5_000);
    await w.sd.alarm();
  }
  const sends = w.acct.calls.settle - settleCalls0;
  check("REV-A-R5-STUCK re-send ≤ 1 a minute (REV-D-R5)", sends <= 2 * 60 + 1, String(sends));
  check("REV-A-R5-STUCK the gate stays closed", !w.sd.acceptsClientBatches());
  const stuck = w.host.logs.filter((l) => l.event === "seed_settle_stuck");
  check("REV-A-R5-STUCK a stuck gate is reported", stuck.length >= 1 && stuck[0].gate_closed === true && stuck[0].age_ms >= SETTLE_STUCK_MS);
  check("REV-A-R5-STUCK reported at most hourly", stuck.length <= 2, String(stuck.length));
  check("REV-A-R5-STUCK no refund of committed bytes", w.acct.refunds.length === 0 && w.acct.liveHolds(w.doc) === 1);
  w.acct.settleLost = 0;
  w.advance(SETTLE_RETRY_MS);
  await w.sd.alarm();
  check("REV-A-R5-STUCK recovery is logged and opens the gate", w.sd.acceptsClientBatches() && w.host.logs.some((l) => l.event === "seed_settle_recovered"));
  check("REV-A-R5-STUCK nextAlarm is null once settled", w.sd.nextAlarm() === null);
  void start;
}

// a reviewer's bound: the outcome answer retains no seed body

{
  const w = world("y".repeat(200_000));
  const ans = deferred();
  w.acct.holdAnswer[0] = ans.p;
  w.sd.redeem("student");
  await flush(20);
  const a = w.host.read().attempt;
  check("REV-D-R5 the attempt holds its one buffer", w.sd.stats().retainedBytes > 200_000);
  w.advance(SEED_DEADLINE_MS);
  w.sd.tick();
  const o = w.sd.seedOutcome(a.seq, a.id);
  check("REV-D-R5 after the deadline: retired, no buffer retained", o.outcome === "retired" && w.sd.stats().retainedBytes === 0 && !("body" in o));
  ans.resolve();
  await flush();
}

// LIMIT-PR11-1: after retirement, nothing retains the seed body, even while the hold's answer is held

{
  const w = world("z".repeat(300_000));
  const ans = deferred();
  w.acct.holdAnswer[0] = ans.p; // the hold is applied; its answer never comes until the end
  w.sd.redeem("student");
  const runA = w.sd.running;
  await flush(20);
  const ref = (() => new WeakRef(w.sd.live.buffer))(); // (no strong reference kept here)
  check("LIMIT-PR11-1 the attempt owns its buffer while the hold is outstanding", ref.deref() !== undefined && w.sd.stats().retainedBytes > 300_000);
  w.advance(SEED_DEADLINE_MS);
  w.sd.tick();
  await flush();
  for (let i = 0; i < 3; i++) {
    Bun.gc(true);
    await flush(2);
  }
  check("LIMIT-PR11-1 after retirement the body is collectable while A's hold call is still suspended", ref.deref() === undefined);
  // B fetches its own buffer: the two never coexist
  check("LIMIT-PR11-1 B starts", w.sd.redeem("student") === "started");
  await w.sd.running;
  ans.resolve();
  await runA;
  await flush();
  check("LIMIT-PR11-1 B seeded, A never committed", w.host.batches.length === 1 && w.host.read().attempt.seq === 2);
}

// CORR-SEEDMOD-1: four retired attempts, every hold reply held: no seed body stays reachable

{
  const w = world("q".repeat(1_000_000)); // a 1,000,004-byte frame, as a reviewer's probe
  const held = [];
  for (let i = 0; i < 4; i++) {
    const d = deferred();
    held.push(d);
    w.acct.holdAnswer[i] = d.p;
    check(`CORR-SEEDMOD-1 attempt ${i + 1} starts`, w.sd.redeem("student") === "started");
    await flush(20);
    w.advance(SEED_DEADLINE_MS);
    w.sd.tick();
    await flush();
  }
  for (let i = 0; i < 4; i++) {
    Bun.gc(true);
    await flush(2);
  }
  const alive = w.host.charged.filter((r) => r.deref() !== undefined).length;
  check("CORR-SEEDMOD-1 four attempts reached the hold (their buffers were charged)", w.host.charged.length === 4, String(w.host.charged.length));
  check("CORR-SEEDMOD-1 after forced GC, none of the four retired buffers is reachable", alive === 0, `${alive} reachable`);
  for (const d of held) d.resolve();
  await flush();
  check("CORR-SEEDMOD-1 the late replies commit nothing", w.host.batches.length === 0 && w.acct.heldBytes(w.doc) === 0);
}

// LIMIT-PR11-2 / CORR-SEEDMOD-3: many retired attempts with lost settles keep one retry record

{
  const w = world();
  w.acct.settleLost = Infinity;
  w.src.seed = async () => ({ ok: false, reason: "busy" });
  let max = 0;
  for (let i = 0; i < 200; i++) {
    if (i === 20) check("CORR-SEEDMOD-3 after 20 lost settles: one retry record", w.sd.stats().retryRecords === 1);
    check(`LIMIT-PR11-2 attempt ${i + 1} starts`, w.sd.redeem("student") === "started");
    await w.sd.running;
    await flush();
    max = Math.max(max, w.sd.stats().retryRecords);
    w.advance(5_000);
    await w.sd.alarm();
    max = Math.max(max, w.sd.stats().retryRecords);
  }
  check("LIMIT-PR11-2 retry bookkeeping stays at one record over 200 retired attempts", max === 1, String(max));
  check("LIMIT-PR11-2 the durable record is the last attempt's", w.host.read().attempt.seq === 200 && w.host.read().attempt.outcome === "retired");
  w.acct.settleLost = 0;
  w.advance(SETTLE_RETRY_MS);
  await w.sd.alarm();
  check("LIMIT-PR11-2 once acknowledged, no retry record remains", w.sd.stats().retryRecords === 0 && w.host.read().attempt.settled);
}

// The append's condition: a retired attempt never commits

{
  const w = world();
  const ans = deferred();
  w.acct.holdAnswer[0] = ans.p;
  w.sd.redeem("student");
  const run = w.sd.running;
  await flush();
  w.advance(SEED_DEADLINE_MS);
  w.sd.tick();
  ans.resolve();
  await run;
  await flush();
  check("CORR-SEED-3 a late hold answer for a retired attempt never commits", w.host.batches.length === 0 && w.host.read().seed.s === "unseeded");
  check("CORR-SEED-3 and is discarded before the append is even tried", w.host.appendCalls === 0);
  check("CORR-SEED-3 and nothing stays charged", w.acct.heldBytes(w.doc) === 0);
}

// A refusal from Course or the account leaves the document unseeded, nothing charged

{
  for (const reason of ["busy", "seeding", "not_found"]) {
    const w = world();
    w.src.seed = async () => ({ ok: false, reason });
    w.sd.redeem("student");
    await w.sd.running;
    await flush();
    check(`A5-R5-REFUSE Course ${reason}: unseeded, retired, nothing charged`, w.host.read().seed.s === "unseeded" && w.host.read().attempt.outcome === "retired" && w.acct.heldBytes(w.doc) === 0);
    check(`CORR-SEEDMOD-2 Course ${reason}: a retired document refuses client batches`, !w.sd.acceptsClientBatches());
    check(`A5-R5-REFUSE Course ${reason}: a later redemption starts again`, w.sd.redeem("student") === "started");
    await w.sd.running;
  }
  const w = world();
  w.acct.holdTxn = () => ({ ok: false, reason: "storage_full", retry_after: 30 });
  w.sd.redeem("student");
  await w.sd.running;
  await flush();
  check("A5-R5-REFUSE storage_full: unseeded, nothing written", w.host.read().seed.s === "unseeded" && w.host.batches.length === 0);
  const m = world();
  m.src.announce = { sha256: "0".repeat(64), size: m.src.bytes.length };
  m.sd.redeem("student");
  await m.sd.running;
  await flush();
  check("A5-R5-REFUSE an announced sha256 that doesn't match: nothing written or charged", m.host.batches.length === 0 && m.acct.calls.hold === 0);
}

console.log(`${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
