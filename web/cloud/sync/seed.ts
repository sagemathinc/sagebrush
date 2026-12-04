// The SyncDoc's side of the seed (sync r9 amendment A5 r5 §3): a student's
// course document starts with its handout, never empty.
//
// - One in-memory attempt per document owns the fetched buffer, from the
//   fetch to cleanup, with a 30 s deadline for the whole operation
//   (CORR-SEED-3).  The durable lease (40 s) matters only after a restart.
// - The durable `meta.seed_attempt` is the one authority on an attempt's
//   outcome: started -> appended | retired, mutually exclusive and final,
//   each change one SyncDoc transaction (CORR-SEED-4).
// - The account is settled from that outcome after the SyncDoc's commit, and
//   re-settled from the alarm until it acknowledges; until then the document
//   accepts no client batch, so the seed's total is installed before any later
//   one.  A gate that stays closed is reported, never silent (a reviewer, r5 notes).
//
// The two seams are web/cloud/sync/seed-api.ts.  This module has no Cloudflare
// dependency: the SyncDoc supplies a SeedHost over its own storage.

import type { AttemptId, AttemptSeq, SeedAccount, SeedOutcomeAnswer, SeedSource, SettleAnswer } from "./seed-api.ts";

export const SEED_DEADLINE_MS = 30_000;
export const SEED_LEASE_MS = 40_000;
/** The settle re-send: at most one a minute per document. */
export const SETTLE_RETRY_MS = 60_000;
/** A settle unacknowledged this long is reported, then hourly while it lasts. */
export const SETTLE_STUCK_MS = 10 * 60_000;
export const SETTLE_STUCK_REPORT_MS = 60 * 60_000;
/** The seed's framing: u32 big-endian `len` in 1..1,048,576, then exactly `len` bytes. */
export const SEED_MAX_LEN = 1_048_576;
export const SEED_MIN_SIZE = 5;
export const SEED_MAX_SIZE = SEED_MAX_LEN + 4;

export type Outcome = "started" | "appended" | "retired";
/** `meta.seed_attempt`. */
export interface SeedAttempt {
  seq: AttemptSeq;
  id: AttemptId;
  outcome: Outcome;
  settled: boolean;
}
/** `meta.seed` (A5 r5 §2). */
export type SeedState =
  | { s: "unseeded" }
  | { s: "seeding"; attempt_id: AttemptId; attempt_seq: AttemptSeq; lease_until: number; admitted_epoch: number }
  | { s: "seeded"; recv: number };
export interface SeedRecord {
  seed: SeedState;
  attempt?: SeedAttempt;
}

// ---------------------------------------------------------------------------
// meta.seed_attempt's encoding: 26 bytes (≤ 32 B, a reviewer's bound)

export const SEED_ATTEMPT_BYTES = 26;
const OUTCOMES: Outcome[] = ["started", "appended", "retired"];
const HEX32 = /^[0-9a-f]{32}$/;

export function encodeSeedAttempt(a: SeedAttempt): Uint8Array {
  if (!Number.isSafeInteger(a.seq) || a.seq < 1) throw new Error("seed attempt: bad seq");
  if (!HEX32.test(a.id)) throw new Error("seed attempt: bad id");
  const b = new Uint8Array(SEED_ATTEMPT_BYTES);
  const v = new DataView(b.buffer);
  v.setBigUint64(0, BigInt(a.seq));
  for (let i = 0; i < 16; i++) b[8 + i] = parseInt(a.id.slice(2 * i, 2 * i + 2), 16);
  b[24] = OUTCOMES.indexOf(a.outcome);
  b[25] = a.settled ? 1 : 0;
  return b;
}

export function decodeSeedAttempt(b: Uint8Array): SeedAttempt {
  if (b.length !== SEED_ATTEMPT_BYTES) throw new Error("seed attempt: bad length");
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const seq = v.getBigUint64(0);
  if (seq < 1n || seq > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("seed attempt: bad seq");
  const outcome = OUTCOMES[b[24]];
  if (!outcome || b[25] > 1) throw new Error("seed attempt: bad state");
  let id = "";
  for (let i = 8; i < 24; i++) id += b[i].toString(16).padStart(2, "0");
  return { seq: Number(seq), id, outcome, settled: b[25] === 1 };
}

// ---------------------------------------------------------------------------
// The pure rules, each applied inside one SyncDoc transaction

/** start: raises seq and retires any older one; refused once an attempt is appended. */
export function startAttempt(cur: SeedAttempt | undefined, id: AttemptId): { ok: true; next: SeedAttempt } | { ok: false } {
  if (cur?.outcome === "appended") return { ok: false };
  return { ok: true, next: { seq: (cur?.seq ?? 0) + 1, id, outcome: "started", settled: false } };
}

const same = (cur: SeedAttempt | undefined, seq: AttemptSeq, id: AttemptId) => cur !== undefined && cur.seq === seq && cur.id === id;

/** append: conditional on {seq, id} being current and started. */
export function appendAttempt(cur: SeedAttempt | undefined, seq: AttemptSeq, id: AttemptId): SeedAttempt | undefined {
  return same(cur, seq, id) && cur!.outcome === "started" ? { ...cur!, outcome: "appended", settled: false } : undefined;
}

/** retire: conditional on the outcome still being started. */
export function retireAttempt(cur: SeedAttempt | undefined, seq: AttemptSeq, id: AttemptId): SeedAttempt | undefined {
  return same(cur, seq, id) && cur!.outcome === "started" ? { ...cur!, outcome: "retired", settled: false } : undefined;
}

/**
 * The answer to the account's expiry question.  A started seq with no live
 * in-memory owner (e.g. after a restart) is retired in the answering
 * transaction, so `pending` lasts at most the 30 s deadline.  A question the
 * document can't place (a seq above its own, or another id at its seq) is
 * answered `pending`, which keeps the bytes charged: never a refund on doubt.
 */
export function outcomeFor(
  cur: SeedAttempt | undefined,
  seq: AttemptSeq,
  id: AttemptId,
  ownerLive: boolean,
): { answer: "appended" | "retired" | "pending"; retire: boolean; violation?: string } {
  if (cur === undefined || seq < cur.seq) return { answer: "retired", retire: false };
  if (seq > cur.seq) return { answer: "pending", retire: false, violation: "seedOutcome asked about a seq above the document's" };
  if (id !== cur.id) return { answer: "pending", retire: false, violation: "seedOutcome asked with another attempt_id at this seq" };
  if (cur.outcome === "appended") return { answer: "appended", retire: false };
  if (cur.outcome === "retired") return { answer: "retired", retire: false };
  return ownerLive ? { answer: "pending", retire: false } : { answer: "retired", retire: true };
}

/**
 * Whether a settle answer acknowledges this attempt's outcome.  The ack is
 * bound to the exact {seq, id} (a reviewer, r5): `appended` is acknowledged only by
 * this attempt's row `converted`; `retired` by its row `released`, or by a
 * newer seq's row (whose hold superseded, and refunded, this one).  `purged`
 * acknowledges both: the document is gone.  Anything else is retried, and an
 * impossible answer is reported as a violation.
 */
export function settleAcked(a: { seq: AttemptSeq; id: AttemptId; outcome: "appended" | "retired" }, ans: SettleAnswer): { acked: boolean; violation?: string } {
  if (ans.purged) return { acked: true };
  const row = ans.row;
  if (row === null) return { acked: false };
  if (row.attempt_seq < a.seq) return { acked: false };
  if (row.attempt_seq > a.seq) {
    return a.outcome === "retired" ? { acked: true } : { acked: false, violation: "a newer seq's row after this attempt appended" };
  }
  if (row.attempt_id !== a.id) return { acked: false, violation: "another attempt_id at this seq" };
  if (a.outcome === "appended") {
    if (row.state === "converted") return { acked: true };
    return row.state === "released" ? { acked: false, violation: "an appended attempt's hold was released" } : { acked: false };
  }
  if (row.state === "released") return { acked: true };
  return row.state === "converted" ? { acked: false, violation: "a retired attempt's hold was converted" } : { acked: false };
}

/**
 * Whether the document may take a client batch: only once it is seeded, its
 * seed appended and the account's settlement acknowledged (A5 r5 §3 step 7
 * and the shared text's gate, CORR-SEEDMOD-2).  Unseeded, started, retired and
 * appended-but-unsettled documents all refuse (`not_seeded` before the seed,
 * `busy` while it is unsettled; the SyncDoc picks the code).
 */
export function acceptsClientBatches(r: SeedRecord): boolean {
  return r.seed.s === "seeded" && r.attempt?.outcome === "appended" && r.attempt.settled;
}

/** The seed's framing and announced identity, checked before any transaction (A5 r5 §3 step 3). */
export function checkSeed(bytes: Uint8Array, announced: { sha256: string; size: number }, sha256: string): { ok: true } | { ok: false; reason: string } {
  if (bytes.length !== announced.size) return { ok: false, reason: "size" };
  if (sha256 !== announced.sha256) return { ok: false, reason: "sha256" };
  if (bytes.length < SEED_MIN_SIZE || bytes.length > SEED_MAX_SIZE) return { ok: false, reason: "framing" };
  const len = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0);
  if (len < 1 || len > SEED_MAX_LEN || len + 4 !== bytes.length) return { ok: false, reason: "framing" };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// The driver

/** What the SyncDoc supplies: its storage and clock.  Every method that writes is one SyncDoc transaction. */
export interface SeedHost {
  readonly doc: string;
  now(): number;
  epoch(): number;
  newId(): AttemptId;
  sha256(b: Uint8Array): Promise<string>;
  /** The seed batch's whole charge (192 B + envelopes as stored, ≥ 64 B each, + body + 32 B), r9 §5.7. */
  charge(seed: Uint8Array): number;
  /** The document's total (r9 §5.7). */
  total(): number;
  /** One transaction: `fn` sees the record and returns what to write (or nothing). */
  transact<T>(fn: (r: SeedRecord) => { write?: SeedRecord; result: T }): T;
  /**
   * The append transaction (A5 r5 §3 step 5): it assigns the batch's `recv`
   * by the batch rule, max(now, last_recv, recv_floor) (r9 §5.1), and if
   * `next(r, recv)` gives a record, it writes batch seq 1 with `seed` as
   * `system`'s patches, the chain, `meta.seed_sha`, the totals and that
   * record, and marks the progress fact `seeded` dirty, all at once; also
   * conditional on head = 0, the epoch and the document's live-doc and A4
   * fences.  Answers the total after it, or `ok: false` with nothing written.
   */
  append(seed: Uint8Array, sha256: string, next: (r: SeedRecord, recv: number) => SeedRecord | undefined): { ok: true; total: number } | { ok: false };
  log(event: string, fields: Record<string, unknown>): void;
}

interface Live {
  seq: AttemptSeq;
  id: AttemptId;
  deadline: number;
  buffer: Uint8Array | null;
  abort: AbortController;
  done: boolean;
}

export type RedeemAnswer = "seeded" | "seeding" | "started" | "busy";

export class SeedDoc {
  private live: Live | null = null;
  /** The one settle awaiting acknowledgement: the current durable attempt's (LIMIT-PR11-2). */
  private lastSettle: { key: string; at: number } | null = null;
  private stuck: { key: string; since: number; reported: number } | null = null;
  /** The running attempt's promise (tests await it). */
  running: Promise<void> | null = null;

  constructor(
    private host: SeedHost,
    private account: SeedAccount,
    private source: SeedSource,
  ) {}

  /** In-memory state, for the bounds' tests: ≤ 1 attempt, ≤ 1 buffer. */
  stats(): { attempts: number; retainedBytes: number; retryRecords: number } {
    return { attempts: this.live ? 1 : 0, retainedBytes: this.live?.buffer?.length ?? 0, retryRecords: this.lastSettle ? 1 : 0 };
  }

  acceptsClientBatches(): boolean {
    return this.host.transact((r) => ({ result: acceptsClientBatches(r) }));
  }

  /** An `rw` redemption (A5 r5 §3 step 1).  At most one in-memory attempt; a live lease without one waits. */
  redeem(actor: string): RedeemAnswer {
    if (this.live) return "seeding";
    const now = this.host.now();
    const id = this.host.newId();
    const epoch = this.host.epoch();
    const r = this.host.transact((rec): { write?: SeedRecord; result: { a: RedeemAnswer; seq?: AttemptSeq } } => {
      if (rec.seed.s === "seeded") return { result: { a: "seeded" } };
      if (rec.seed.s === "seeding" && rec.seed.lease_until > now) return { result: { a: "seeding" } };
      const st = startAttempt(rec.attempt, id);
      if (!st.ok) return { result: { a: "seeded" } };
      const seed: SeedState = { s: "seeding", attempt_id: id, attempt_seq: st.next.seq, lease_until: now + SEED_LEASE_MS, admitted_epoch: epoch };
      return { write: { seed, attempt: st.next }, result: { a: "started", seq: st.next.seq } };
    });
    if (r.a !== "started") return r.a;
    const live: Live = { seq: r.seq!, id, deadline: now + SEED_DEADLINE_MS, buffer: null, abort: new AbortController(), done: false };
    this.live = live;
    this.host.log("seed_start", { doc: this.host.doc, attempt_seq: live.seq });
    this.running = this.run(live, actor, epoch).catch((e) => this.retire(live, `error: ${(e as Error).message}`));
    return "started";
  }

  private current(l: Live): boolean {
    return this.live === l && !l.done;
  }

  private async run(l: Live, actor: string, epoch: number): Promise<void> {
    // (the fetch and checks run in their own frame, which has returned before the hold's await: from then
    // on `l.buffer` is the seed body's only reference, so a retirement's null really drops it, LIMIT-PR11-1)
    const got = await this.fetchSeed(l, actor);
    if (!got || !this.current(l)) return;
    const hold = await this.account.holdServerBatch({ doc: this.host.doc, attempt_seq: l.seq, attempt_id: l.id, bytes: got.charge, rows: 1 });
    if (!this.current(l)) return; // (retired meanwhile: its `retired` settle pre-empts or refunds this hold)
    if (!hold.ok) return this.retire(l, hold.reason);
    const bytes = l.buffer;
    if (!bytes) return this.retire(l, "buffer");
    const res = this.host.append(bytes, got.sha256, (rec, recv) => {
      if (rec.seed.s !== "seeding" || rec.seed.attempt_id !== l.id || rec.seed.admitted_epoch !== epoch) return undefined;
      const next = appendAttempt(rec.attempt, l.seq, l.id);
      return next ? { seed: { s: "seeded", recv }, attempt: next } : undefined;
    });
    if (!res.ok) return this.retire(l, "condition");
    l.done = true;
    l.buffer = null;
    this.live = null;
    this.host.log("seed_appended", { doc: this.host.doc, attempt_seq: l.seq });
    await this.settle({ seq: l.seq, id: l.id, outcome: "appended", total: res.total });
  }

  /**
   * Fetch, read and check the seed into `l.buffer`, answering only what the hold and the append need
   * (the announced sha256 and the charge), or null after retiring the attempt.
   */
  private async fetchSeed(l: Live, actor: string): Promise<{ sha256: string; charge: number } | null> {
    const f = await this.source.seed({ actor, doc: this.host.doc }, l.abort.signal);
    if (!this.current(l)) return null;
    if (!f.ok) return void (await this.retire(l, f.reason)), null;
    if (!Number.isSafeInteger(f.size) || f.size < SEED_MIN_SIZE || f.size > SEED_MAX_SIZE) return void (await this.retire(l, "framing")), null;
    // (the buffer belongs to the attempt; it never grows past the announced size)
    l.buffer = new Uint8Array(f.size);
    let n = 0;
    for await (const chunk of f.body) {
      if (!this.current(l) || !l.buffer) return null;
      if (n + chunk.length > f.size) return void (await this.retire(l, "size")), null;
      l.buffer.set(chunk, n);
      n += chunk.length;
    }
    if (!this.current(l) || !l.buffer) return null;
    if (n !== f.size) return void (await this.retire(l, "size")), null;
    const sha = await this.host.sha256(l.buffer);
    if (!this.current(l) || !l.buffer) return null;
    const ck = checkSeed(l.buffer, f, sha);
    if (!ck.ok) return void (await this.retire(l, ck.reason)), null;
    return { sha256: f.sha256, charge: this.host.charge(l.buffer) };
  }

  /** Every failure, and the deadline: drop the buffer, retire durably, then settle `retired`. */
  private async retire(l: Live, why: string): Promise<void> {
    if (l.done) return;
    l.done = true;
    l.buffer = null;
    l.abort.abort();
    if (this.live === l) this.live = null;
    const retired = this.host.transact((rec) => {
      const next = retireAttempt(rec.attempt, l.seq, l.id);
      if (!next) return { result: false };
      const seed: SeedState = rec.seed.s === "seeding" && rec.seed.attempt_id === l.id ? { s: "unseeded" } : rec.seed;
      return { write: { seed, attempt: next }, result: true };
    });
    this.host.log("seed_retired", { doc: this.host.doc, attempt_seq: l.seq, why });
    if (retired) await this.settle({ seq: l.seq, id: l.id, outcome: "retired" });
  }

  private async settle(a: { seq: AttemptSeq; id: AttemptId; outcome: "appended"; total: number } | { seq: AttemptSeq; id: AttemptId; outcome: "retired" }): Promise<boolean> {
    this.lastSettle = { key: `${a.seq}:${a.outcome}`, at: this.host.now() };
    let ans: SettleAnswer;
    try {
      const base = { doc: this.host.doc, attempt_seq: a.seq, attempt_id: a.id };
      ans = a.outcome === "appended" ? await this.account.settleServerBatch({ ...base, outcome: "appended", total: a.total }) : await this.account.settleServerBatch({ ...base, outcome: "retired" });
    } catch {
      return false;
    }
    const k = settleAcked(a, ans);
    if (k.violation) this.host.log("seed_settle_violation", { doc: this.host.doc, attempt_seq: a.seq, outcome: a.outcome, violation: k.violation });
    if (!k.acked) return false;
    this.host.transact((rec) => (same(rec.attempt, a.seq, a.id) && rec.attempt!.outcome === a.outcome && !rec.attempt!.settled ? { write: { ...rec, attempt: { ...rec.attempt!, settled: true } }, result: null } : { result: null }));
    if (this.lastSettle?.key === `${a.seq}:${a.outcome}`) this.lastSettle = null;
    if (this.stuck?.key === `${a.seq}:${a.outcome}`) {
      this.host.log("seed_settle_recovered", { doc: this.host.doc, attempt_seq: a.seq, outcome: a.outcome, after_ms: this.host.now() - this.stuck.since });
      this.stuck = null;
    }
    return true;
  }

  /** The deadline check (the SyncDoc arms it for `deadline`). */
  tick(): void {
    const l = this.live;
    if (l && this.host.now() >= l.deadline) void this.retire(l, "deadline");
  }

  /** The SyncDoc's alarm: the deadline, then the settle re-send (≤ 1 a minute), and a stuck gate reported. */
  async alarm(): Promise<void> {
    this.tick();
    const now = this.host.now();
    const rec = this.host.transact((r) => ({ result: r }));
    const a = rec.attempt;
    if (!a || a.settled || a.outcome === "started") return;
    const key = `${a.seq}:${a.outcome}`;
    const last = this.lastSettle?.key === key ? this.lastSettle.at : undefined;
    if (last !== undefined && now - last < SETTLE_RETRY_MS) return;
    if (!this.stuck || this.stuck.key !== key) this.stuck = { key, since: last ?? now, reported: 0 };
    const ok = a.outcome === "appended" ? await this.settle({ seq: a.seq, id: a.id, outcome: "appended", total: this.host.total() }) : await this.settle({ seq: a.seq, id: a.id, outcome: "retired" });
    if (ok || !this.stuck) return;
    const age = this.host.now() - this.stuck.since;
    if (age >= SETTLE_STUCK_MS && this.host.now() - this.stuck.reported >= SETTLE_STUCK_REPORT_MS) {
      this.stuck.reported = this.host.now();
      this.host.log("seed_settle_stuck", { doc: this.host.doc, attempt_seq: a.seq, outcome: a.outcome, gate_closed: a.outcome === "appended", age_ms: age });
    }
  }

  /** When the alarm should next run for the seed, or null. */
  nextAlarm(): number | null {
    const times: number[] = [];
    if (this.live) times.push(this.live.deadline);
    const a = this.host.transact((r) => ({ result: r.attempt }));
    if (a && !a.settled && a.outcome !== "started") times.push((this.lastSettle?.key === `${a.seq}:${a.outcome}` ? this.lastSettle.at : this.host.now()) + SETTLE_RETRY_MS);
    return times.length ? Math.min(...times) : null;
  }

  /** The account's expiry question (bounded at 2 s by the caller).  Never retains a seed body. */
  seedOutcome(seq: AttemptSeq, id: AttemptId): SeedOutcomeAnswer {
    const l = this.live;
    const ownerLive = !!l && l.seq === seq && l.id === id && !l.done;
    const r = this.host.transact((rec): { write?: SeedRecord; result: ReturnType<typeof outcomeFor> } => {
      const o = outcomeFor(rec.attempt, seq, id, ownerLive);
      if (!o.retire) return { result: o };
      const seed: SeedState = rec.seed.s === "seeding" && rec.seed.attempt_id === id ? { s: "unseeded" } : rec.seed;
      return { write: { seed, attempt: retireAttempt(rec.attempt, seq, id)! }, result: o };
    });
    if (r.violation) this.host.log("seed_outcome_violation", { doc: this.host.doc, attempt_seq: seq, violation: r.violation });
    if (r.answer === "appended") return { outcome: "appended", total: this.host.total() };
    return { outcome: r.answer };
  }
}
