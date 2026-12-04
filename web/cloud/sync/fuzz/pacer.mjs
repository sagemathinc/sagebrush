// The DEV run's pacers (plan-sync-fuzz phase 1 r3 §7, phase 2 r1 §1): one per limit domain, each spending at
// most HALF of the server's limit, by account, device, session, writer-and-document, or the whole VM.  Every
// request the harness makes spends from its domains first: reconnect catch-up, quiescence, clears and retries
// included.  A `rate` or `busy` answer pauses only its own bucket, for at least its retry_after plus seeded
// jitter.  In the paced profile an unexpected `rate` is a failure, except the pre-auth 429, which is back-off
// (sync-docs, Oct 27: the site's SYNC_PREAUTH is per source IP and William's own requests may share it).
//
// Each domain is a token bucket of capacity C refilled at r per ms.  For a server limit L per window W, a bucket
// can admit at most C + r*W in any window W, so C = r*W = L/4 keeps every window at or under L/2: a plain bucket
// at half the rate (C = L/2, r = L/(2W)) would admit C + r*W = L in one window, the full limit.  The server's
// own token bucket (batches: 4/s, burst 20) is matched bucket to bucket at half both (2/s, burst 10).

/** The domains: limit per window (or a server bucket's rate and burst), the scope a key is made of. */
export const DOMAINS = {
  batches: { bucket: { rate: 4, burst: 20, per: 1000 }, scope: "account" },
  pulls: { window: { limit: 4, ms: 1000 }, inflight: 4, scope: "device" }, // and 8 unanswered on the server: 4 here
  ticket_session: { window: { limit: 60, ms: 60_000 }, scope: "session" },
  ticket_account: { window: { limit: 240, ms: 60_000 }, scope: "account" },
  account_ops: { window: { limit: 2000, ms: 60_000 }, scope: "account" },
  claims: { window: { limit: 8, ms: 60_000 }, scope: "writer-doc" },
  fences: { window: { limit: 1, ms: 1000 }, scope: "writer-doc" }, // a limit of 1: one per 2 s (C = 1 below)
  blob_urls: { window: { limit: 600, ms: 60_000 }, scope: "account" },
  preauth: { window: { limit: 60, ms: 60_000 }, scope: "vm", back_off: true }, // per IP: the whole VM shares it
};

/** A domain's bucket parameters: capacity (tokens) and refill (tokens per ms), at most half the limit. */
export function shape(d) {
  if (d.bucket) return { cap: d.bucket.burst / 2, refill: d.bucket.rate / 2 / d.bucket.per, window_ms: d.bucket.per, limit: d.bucket.rate };
  const { limit, ms } = d.window;
  // (C = r*W = L/4, so C + r*W <= L/2.  A limit under 4 can't be quartered into whole tokens: it takes C = 1 and
  // a refill of L per 2 W, half the rate.  Fences' 1/s is then one per 2 s, the plan's figure; a window W can
  // still hold one, which is within the server's limit but not half of it)
  if (limit / 4 >= 1) return { cap: limit / 4, refill: limit / 4 / ms, window_ms: ms, limit };
  return { cap: 1, refill: limit / (2 * ms), window_ms: ms, limit };
}

export class Pacer {
  /** clock(): ms; sleep(ms): a promise; rng(): [0, 1) (seeded, for the retry jitter); profile: "paced" | "stress" */
  constructor({ clock = () => performance.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), rng = Math.random, profile = "paced", domains = DOMAINS } = {}) {
    Object.assign(this, { clock, sleep, rng, profile, domains });
    this.buckets = new Map();
    this.report = {}; // domain -> { taken, waited_ms, paused, rate_answers, back_offs, by_op: { op: n } }
    this.failures = [];
  }
  bucket(domain, scope) {
    const d = this.domains[domain];
    if (!d) throw new Error("pacer: unknown domain " + domain);
    const k = domain + "\u0000" + scope;
    let b = this.buckets.get(k);
    if (!b) this.buckets.set(k, (b = { ...shape(d), tokens: shape(d).cap, at: this.clock(), until: 0, inflight: 0, d, domain }));
    return b;
  }
  rec(domain) {
    return (this.report[domain] ??= { taken: 0, waited_ms: 0, paused: 0, rate_answers: 0, back_offs: 0, by_op: {} });
  }
  refill(b) {
    const now = this.clock();
    b.tokens = Math.min(b.cap, b.tokens + (now - b.at) * b.refill);
    b.at = now;
    return now;
  }
  /** Spend each [domain, scope, cost = 1] in turn, waiting as needed; op names what it was for.  A cost is what the
   * server charges (an ops frame: its op count, up to 500, a reviewer PACER-P2-1).  A cost above the bucket's capacity
   * waits for a full bucket and then goes into debt, so the next request waits the debt off: the long-run rate holds. */
  async take(pairs, op = "?") {
    let waited = 0;
    for (const [domain, scope, cost = 1] of pairs) {
      if (!(cost >= 0)) throw new Error("pacer: a bad cost " + cost);
      if (cost === 0) continue;
      const b = this.bucket(domain, scope);
      const need = Math.min(cost, b.cap);
      for (;;) {
        const now = this.refill(b);
        const wait = Math.max(b.until - now, b.tokens >= need ? 0 : (need - b.tokens) / b.refill);
        if (wait <= 0) break;
        waited += wait;
        this.rec(domain).waited_ms += wait;
        await this.sleep(wait);
      }
      b.tokens -= cost;
      const r = this.rec(domain);
      r.taken += cost;
      r.by_op[op] = (r.by_op[op] ?? 0) + cost;
    }
    return waited;
  }
  /** An unanswered-request slot (pulls: at most `inflight`); returns its release. */
  // (a queue of waiters, never a poll: a poll on a simulated clock spins on microtasks and starves the run)
  async slot(domain, scope) {
    const b = this.bucket(domain, scope);
    b.waiters ??= [];
    if (b.inflight >= (b.d.inflight ?? Infinity)) await new Promise((r) => b.waiters.push(r));
    b.inflight++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      b.inflight--;
      b.waiters.shift()?.();
    };
  }
  /** A `rate` or `busy` answer (or the pre-auth 429): pause that bucket for retry_after plus up to 25% jitter. */
  answered(domain, scope, { code, retry_after = 1000 }) {
    const b = this.bucket(domain, scope);
    const pause = retry_after * (1 + 0.25 * this.rng());
    b.until = Math.max(b.until, this.clock() + pause);
    const r = this.rec(domain);
    r.paused++;
    if (code === "rate" || code === 429) {
      if (b.d.back_off) r.back_offs++;
      else {
        r.rate_answers++;
        if (this.profile === "paced") this.failures.push({ domain, scope, code, retry_after, why: "an unexpected rate answer in the paced profile" });
      }
    }
    return pause;
  }
}

// The read-bytes budget (phase 1 r3 §7; a reviewer on phase 2 r1): every pulled body and every signed blob URL
// at its blob's full size is debited, by the kind of action that spent it (reconnect catch-up, retry, quiesce,
// clear, edit...).  The preflight estimate must be at most 60% of read_bytes_per_day, or the run is refused
// before it starts.  Before each action, its WORST-CASE charge is admitted against 80%: an action that could
// cross it is never started, and the run ends INCOMPLETE there (never a truncated PASS).
export class ReadBudget {
  constructor(perDay, { preflight = 0.6, stop = 0.8 } = {}) {
    if (!(perDay > 0)) throw new Error("read budget: no read_bytes_per_day from welcome's limits");
    Object.assign(this, { perDay, preflightAt: preflight, stopAt: stop, spent: 0, byKind: {}, incomplete: null });
  }
  /** The run's estimate before it starts: { ok } or { ok: false, why } (refused at over 60%). */
  preflight(estimate) {
    const limit = this.preflightAt * this.perDay;
    return estimate <= limit ? { ok: true, estimate, limit } : { ok: false, estimate, limit, why: `read estimate ${estimate} B is over ${Math.round(this.preflightAt * 100)}% of read_bytes_per_day (${limit} B)` };
  }
  /** May an action that could read up to `worst` bytes start?  false ends the run INCOMPLETE (and stays false). */
  admit(worst, kind = "?") {
    if (this.incomplete) return false;
    if (!(worst >= 0)) throw new Error("read budget: an action with no worst-case charge");
    if (this.spent + worst > this.stopAt * this.perDay) {
      this.incomplete = { why: `the next ${kind} could read ${worst} B: ${this.spent} B spent, the stop is ${Math.round(this.stopAt * 100)}% (${this.stopAt * this.perDay} B)`, spent: this.spent };
      return false;
    }
    return true;
  }
  /** What an action actually read (pulled bodies; a signed blob URL at its blob's full size). */
  debit(bytes, kind) {
    this.spent += bytes;
    this.byKind[kind] = (this.byKind[kind] ?? 0) + bytes;
  }
}
