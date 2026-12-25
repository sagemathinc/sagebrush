// The fleet Worker's D1 store (FLEET_DB): the atomic contracts the core's pure handlers state, met by single D1
// statements or single D1 batches (fleet Worker design r1.6 §2). D1 runs a batch as one transaction and serializes write
// batches, so every condition of a decision is evaluated by SQL inside its batch, never from values read before it.
// (no import of the fleet core here: the Worker reaches it only through its installer, in server.ts)

/** The first-lease gate's margin: the core's LEASE_GATE_MARGIN_MS, which test-fleet.mjs checks this equals. */
export const GATE_MARGIN_MS = 300_000;

export interface D1Result<T> { results: T[]; meta?: { changes?: number } }
export interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result<unknown>>;
}
export interface D1 { prepare(sql: string): D1Stmt; batch(s: D1Stmt[]): Promise<D1Result<unknown>[]> }

export const MAX_SAFE = Number.MAX_SAFE_INTEGER;

/**
 * G3 (Open in Sagebrush: a GPU course machine is its own member's only): TRUE when `host` carries the gpu-course marker
 * (migration 0019) under a fleet other than `fleet`. Every statement that binds a host to anything (a grant, an agent,
 * a transfer, a lease) is decided with this refused, so nothing binds a gpu-course host outside its member's fleet.
 * Today every such write is already within one fleet; this is the fail-closed guard for any later path that isn't (a
 * share, a team, a host invite), and test-fleet-g3.mjs's census pins that every binding write is decided with it.
 * SEC (Dec 7 2026): any team or multi-person host feature refuses gpu-course hosts, and its design goes to SEC first.
 */
export const gpuCourseForeign = (host: string, fleet: string) => `EXISTS (SELECT 1 FROM fleet_host_liveness WHERE host = ${host} AND fleet <> ${fleet})`;
/** The closed set of decisions the batch may store (§2.4). */
export const DECISIONS = Object.freeze(["ok", "unknown_host", "host_revoked", "agent_revoked", "not_granted", "stale_generation"]);
const ID = /^[a-z2-7]{25}[aeimquy4]$/;

/**
 * The first-lease gate, ONE fragment for both of its uses (the lease decision and a transfer's apply, §2.3, §2.5): TRUE
 * or FALSE, never NULL, over the pending row `p`, with the decision's time bound at ?8. Open when the old host's
 * verified ack for this move is recorded, when the old host never held a lease, or strictly after its last expiry plus
 * the margin. Every term is EXISTS / NOT EXISTS or COALESCE: a NULL anywhere keeps it closed.
 */
export const GATE_OPEN_SQL =
  `(COALESCE(p.acked, 0) = 1` +
  ` OR NOT EXISTS (SELECT 1 FROM lease_clock c WHERE c.agent = p.agent AND c.host = p.from_host)` +
  ` OR EXISTS (SELECT 1 FROM lease_clock c WHERE c.agent = p.agent AND c.host = p.from_host AND ?8 > c.expires_at + ${GATE_MARGIN_MS}))`;

/** How long a lease nonce is kept: the core's NONCE_KEEP_MS (2 x LEASE_SKEW_MS + LEASE_TTL_MS, 20 minutes), which
 * test-fleet.mjs checks this equals. A request decided at t has at_ms <= t + LEASE_SKEW_MS, and a copy of it is refused
 * for clock skew once now > at_ms + LEASE_SKEW_MS, so its row is needed only until t + 2 x LEASE_SKEW_MS (10 minutes). */
export const LEASE_NONCE_KEEP_MS = 1_200_000;
/** The most expired nonce rows one decision deletes (B08 F1). Each decision inserts at most one row, so with any value
 * of at least 1 the expired rows can't accumulate, and a backlog drains by up to this many minus one per decision. */
export const LEASE_NONCE_SWEEP = 16;
/** The longest a lease request may take from its arrival (before its at_ms is checked) to the batch's issue-time sample:
 * server.ts refuses past it (503, unsigned). */
export const LEASE_ISSUE_DEADLINE_MS = 60_000;
/** How far below the batch's `now` the nonce floor must be for the batch to reserve its nonce (#2539 SEC hold). A copy of
 * a request decided at t has at_ms <= t + LEASE_SKEW_MS, passed its check at c <= at_ms + LEASE_SKEW_MS, and samples
 * now <= c + LEASE_ISSUE_DEADLINE_MS; so its original row was created at t >= now - LEASE_NONCE_GUARD_MS, and it can
 * only have been swept if the floor is at or above that. t, now and each sweep's cut come from different Worker
 * instances' clocks, so the guard carries LEASE_CLOCK_MARGIN_MS for their difference. test-fleet.mjs checks this is
 * 2 x the core's LEASE_SKEW_MS plus the deadline plus the margin. */
export const LEASE_CLOCK_MARGIN_MS = 60_000;
export const LEASE_NONCE_GUARD_MS = 2 * 300_000 + LEASE_ISSUE_DEADLINE_MS + LEASE_CLOCK_MARGIN_MS;

// ---- leases.issue: the seven statements of one batch (§2), each with its own bindings
//   (reserve binds ?4 = now, ?5 = now - LEASE_NONCE_GUARD_MS; sweep binds ?1 = now - LEASE_NONCE_KEEP_MS,
//    ?2 = LEASE_NONCE_SWEEP; floor binds ?1 = that cut; the others:)
//   ?1 host  ?2 nonce  ?3 lease_id  ?4 fleet  ?5 agent  ?6 host_key  ?7 gen  ?8 now  ?9 ttl_ms  ?10 request
export const ISSUE_SQL = Object.freeze({
  // (only while no sweep can have taken the row this one would duplicate: else nothing is written, the read finds no
  // row of ours, and the handler answers 503 unsigned; a live duplicate is still there and reads as the replay)
  // (v = 2 marks this reserve: migration 0015's trigger refuses any insert without it, so no older Worker's reserve can
  // recreate a swept nonce, #2688 SEC hold)
  reserve: "INSERT OR IGNORE INTO lease_nonces (host, nonce, lease_id, decided, created_ms, v) SELECT ?1, ?2, ?3, NULL, ?4, 2" +
    " WHERE (SELECT cut FROM lease_nonce_floor WHERE id = 1) < ?5",
  decide:
    "UPDATE lease_nonces SET decided = CASE" +
    " WHEN NOT EXISTS (SELECT 1 FROM fleet_hosts WHERE host = ?1 AND fleet = ?4) THEN 'unknown_host'" +
    ` WHEN ${gpuCourseForeign("?1", "?4")} THEN 'not_granted'` +
    " WHEN EXISTS (SELECT 1 FROM fleet_hosts WHERE host = ?1 AND revoked = 1) THEN 'host_revoked'" +
    " WHEN NOT EXISTS (SELECT 1 FROM fleet_hosts WHERE host = ?1 AND fingerprint = ?6) THEN 'not_granted'" +
    // (no agent row: refused BEFORE any agent-field condition, so a missing row can never fall through, §2 H1)
    " WHEN NOT EXISTS (SELECT 1 FROM fleet_agents WHERE agent = ?5) THEN 'not_granted'" +
    " WHEN NOT EXISTS (SELECT 1 FROM fleet_agents WHERE agent = ?5 AND fleet = ?4) THEN 'not_granted'" +
    " WHEN EXISTS (SELECT 1 FROM fleet_agents WHERE agent = ?5 AND revoked = 1) THEN 'agent_revoked'" +
    " WHEN NOT EXISTS (SELECT 1 FROM fleet_agents WHERE agent = ?5 AND host = ?1) THEN 'not_granted'" +
    " WHEN NOT EXISTS (SELECT 1 FROM fleet_agents WHERE agent = ?5 AND entry_gen = ?7) THEN 'stale_generation'" +
    ` WHEN EXISTS (SELECT 1 FROM lease_pending p WHERE p.agent = ?5 AND p.to_host = ?1 AND NOT ${GATE_OPEN_SQL}) THEN 'not_granted'` +
    " ELSE 'ok' END" +
    " WHERE host = ?1 AND nonce = ?2 AND lease_id = ?3 AND decided IS NULL",
  clock:
    "INSERT INTO lease_clock (agent, host, expires_at, lease_id, gen, request)" +
    " SELECT ?5, ?1, ?8 + ?9, ?3, ?7, ?10 WHERE EXISTS (SELECT 1 FROM lease_nonces WHERE host = ?1 AND nonce = ?2 AND lease_id = ?3 AND decided = 'ok')" +
    " ON CONFLICT (agent, host) DO UPDATE SET expires_at = MAX(expires_at, excluded.expires_at), lease_id = excluded.lease_id," +
    " gen = excluded.gen, request = excluded.request",
  settle:
    "DELETE FROM lease_pending WHERE agent = ?5 AND to_host = ?1" +
    " AND EXISTS (SELECT 1 FROM lease_nonces WHERE host = ?1 AND nonce = ?2 AND lease_id = ?3 AND decided = 'ok')",
  read: "SELECT lease_id, decided FROM lease_nonces WHERE host = ?1 AND nonce = ?2",
  // (after the read: the oldest expired rows, any host's, by migration 0014's index; the row this batch wrote is
  // created at now, so it is never one of them)
  sweep: "DELETE FROM lease_nonces WHERE rowid IN (SELECT rowid FROM lease_nonces WHERE created_ms < ?1 ORDER BY created_ms LIMIT ?2)",
  // (the floor: the newest cut any sweep has used, never lowered)
  floor: "UPDATE lease_nonce_floor SET cut = MAX(cut, ?1) WHERE id = 1",
});

export interface IssueDecision { fleet: string; agent: string; host: string; host_key: string; gen: number; nonce: string; request: string; lease_id: string; ttl_ms: number; now: number }

/** The store's half of leases.issue (lease-service.mjs's contract): one batch, then step 5's strict reading. The same
 * batch deletes expired nonce rows, so the table holds about one row per decision of the last LEASE_NONCE_KEEP_MS. */
export async function issueLease(db: D1, d: IssueDecision): Promise<{ ok: true } | { refused: string }> {
  // (the safe-integer bound, before the batch and without a rounded sum: the CHECK on expires_at is the second guard)
  if (!Number.isSafeInteger(d.now) || !Number.isSafeInteger(d.ttl_ms) || d.now < 0 || d.ttl_ms <= 0 || d.ttl_ms > MAX_SAFE - d.now) throw new Error("the lease's expiry is out of range");
  const S = ISSUE_SQL;
  const res = await db.batch([
    db.prepare(S.reserve).bind(d.host, d.nonce, d.lease_id, d.now, d.now - LEASE_NONCE_GUARD_MS),
    db.prepare(S.decide).bind(d.host, d.nonce, d.lease_id, d.fleet, d.agent, d.host_key, d.gen, d.now),
    db.prepare(S.clock).bind(d.host, d.nonce, d.lease_id, null, d.agent, null, d.gen, d.now, d.ttl_ms, d.request),
    db.prepare(S.settle).bind(d.host, d.nonce, d.lease_id, null, d.agent),
    db.prepare(S.read).bind(d.host, d.nonce),
    db.prepare(S.sweep).bind(d.now - LEASE_NONCE_KEEP_MS, LEASE_NONCE_SWEEP),
    db.prepare(S.floor).bind(d.now - LEASE_NONCE_KEEP_MS),
    // (a gpu-course host's liveness, migration 0019: the handler verified the host's signature before this batch, and
    //  only a nonce this request reserved, under its own lease_id, refreshes it, whatever the decision; as in
    //  spendRequestNonce, never an expired row)
    db.prepare("UPDATE fleet_host_liveness SET seen_ms = ?3 WHERE host = ?1 AND fleet = ?4 AND expired_ms IS NULL AND seen_ms < ?3" +
      " AND EXISTS (SELECT 1 FROM lease_nonces WHERE host = ?1 AND nonce = ?2 AND lease_id = ?5)").bind(d.host, d.nonce, d.now, d.fleet, d.lease_id),
  ]);
  return readDecision(res[4]?.results, d.lease_id);
}

/**
 * Step 5's reading (§2.4, SEC H4): exactly one row, its stored decision a non-NULL member of the closed set, its
 * lease_id well formed; then another lease_id is the ordinary replay, and ours is its decision. Anything else throws,
 * which the handler answers 503 with nothing signed.
 */
export function readDecision(rows: unknown, leaseId: string): { ok: true } | { refused: string } {
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error("the lease decision: not exactly one row");
  const r = rows[0] as { lease_id?: unknown; decided?: unknown };
  if (typeof r.lease_id !== "string" || !ID.test(r.lease_id)) throw new Error("the lease decision: a malformed lease_id");
  if (typeof r.decided !== "string" || !DECISIONS.includes(r.decided)) throw new Error("the lease decision: no closed decision");
  if (r.lease_id !== leaseId) return { refused: "replay" };
  return r.decided === "ok" ? { ok: true } : { refused: r.decided };
}

/**
 * peekBucket(key, limit, window_ms): true while `key` is under `limit` in the window, writing nothing: the same rows
 * bucket() counts (the fleet core's ctx.peek, sagebrush-agent #212's failure-charged source bound). A peek and the
 * later charge aren't one transaction, so concurrent failures can pass the limit by at most the number in flight;
 * that bound is accepted (SEC W2).
 */
export async function peekBucket(db: D1, key: string, limit: number, windowMs: number, now: number): Promise<boolean> {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM fleet_bucket_hits WHERE key = ?1 AND t > ?2 - ?3").bind(key, now, windowMs).first<{ n: number }>();
  return (r?.n ?? 0) < limit;
}

/**
 * The agents currently bound to a host and not revoked: the binding lease issuance checks (SEC W3). The lease
 * service scales the host's lease budget with it (sagebrush-agent #212's ctx.grantedAgents).
 */
export async function grantedAgentCount(db: D1, fleet: string, host: string): Promise<number> {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM fleet_agents WHERE fleet = ?1 AND host = ?2 AND revoked = 0").bind(fleet, host).first<{ n: number }>();
  return r?.n ?? 0;
}

/**
 * A request's source for the per-source bound (SEC W1): an IPv4 address as itself; an IPv6 address by its /64 (the
 * first four groups, expanded), so one machine rotating through its /64 is one source; an IPv4-mapped IPv6 address as
 * its IPv4 address, in any of its written forms (::ffff:a.b.c.d, ::ffff:hhhh:hhhh, fully expanded). Anything that
 * isn't one strict address is "unknown" (one shared bucket).
 * The input is trusted only because the fleet routes are reached through Cloudflare's edge, which sets
 * cf-connecting-ip itself: any other path to them (a service binding, a preview route, a forwarding Worker) must set
 * the source itself or be refused.
 */
export function sourceOf(ip: string | null): string {
  if (!ip || ip.length > 64) return "unknown";
  const v4 = ipv4Octets(ip);
  if (v4) return v4.join(".");
  const pct = ip.indexOf("%");
  // (a zone id, when present, is non-empty and has no further "%")
  if (pct === 0 || pct === ip.length - 1 || ip.indexOf("%", pct + 1) >= 0) return "unknown";
  const g = ipv6Groups((pct < 0 ? ip : ip.slice(0, pct)).toLowerCase());
  if (!g) return "unknown";
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join(".");
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
}

/** Dotted-quad IPv4: four decimal octets of at most 255, no leading zeros. Else null. */
function ipv4Octets(s: string): number[] | null {
  const p = s.split(".");
  return p.length === 4 && p.every((o) => /^(0|[1-9][0-9]{0,2})$/.test(o) && Number(o) <= 255) ? p.map(Number) : null;
}

/** An IPv6 address (lowercase, no zone) as its 8 groups: at most one "::" standing for at least one group, 1-4 hex
 * digits per group, and a dotted IPv4 only as the last 32 bits. Else null. */
function ipv6Groups(s: string): number[] | null {
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const part = (text: string, last: boolean): number[] | null => {
    if (text === "") return [];
    const items = text.split(":"), out: number[] = [];
    for (let i = 0; i < items.length; i++) {
      const v4 = last && i === items.length - 1 ? ipv4Octets(items[i]) : null;
      if (v4) out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      else if (/^[0-9a-f]{1,4}$/.test(items[i])) out.push(parseInt(items[i], 16));
      else return null;
    }
    return out;
  };
  const head = part(halves[0], halves.length === 1);
  if (!head) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const tail = part(halves[1], true);
  if (!tail || head.length + tail.length > 7) return null;
  return [...head, ...Array(8 - head.length - tail.length).fill(0), ...tail];
}

/** bucket(key, limit, window_ms): at most `limit` trues for `key` in ANY window of `window_ms`, across instances. */
export async function bucket(db: D1, key: string, limit: number, windowMs: number, now: number, id: string): Promise<boolean> {
  const res = await db.batch([
    db.prepare("DELETE FROM fleet_bucket_hits WHERE key = ?1 AND t <= ?2 - ?3").bind(key, now, windowMs),
    db.prepare("INSERT INTO fleet_bucket_hits (key, t, id) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM fleet_bucket_hits WHERE key = ?1 AND t > ?2 - ?4) < ?5")
      .bind(key, now, id, windowMs, limit),
  ]);
  return (res[1]?.meta?.changes ?? 0) === 1;
}

/** The host's CURRENT pairing, or null. */
export async function hostRow(db: D1, host: string): Promise<{ fleet: string; sign_key: string; fingerprint: string; revoked: number } | null> {
  return db.prepare("SELECT fleet, sign_key, fingerprint, revoked FROM fleet_hosts WHERE host = ?1").bind(host).first();
}

/** A fleet's chain entries, in order (the core replays them). */
export async function chainEntries(db: D1, fleet: string): Promise<string[]> {
  const r = await db.prepare("SELECT bytes FROM fleet_chain_entries WHERE fleet = ?1 ORDER BY seq").bind(fleet).all<{ bytes: string }>();
  return r.results.map((x) => x.bytes);
}

// ---- the chain read (chain-read note r1.2): the host's generation, its nonce, and one page of the chain

/** The host's current generation: its latest accepted grant's, or 1 with none (the chain read's floor, §1.1). */
export async function hostGen(db: D1, fleet: string, host: string): Promise<number> {
  const r = await db.prepare("SELECT COALESCE(MAX(gen), 1) AS gen FROM fleet_grants WHERE fleet = ?1 AND host = ?2").bind(fleet, host).first<{ gen: number }>();
  if (!r || !Number.isSafeInteger(r.gen) || r.gen < 1) throw new Error("the host's generation");
  return r.gen;
}

/**
 * Spend a read's nonce: ONE batch, this host's nonces older than keep_ms pruned, then the insert if absent. True only
 * if the insert wrote its row. (The window is 5 minutes, so a pruned nonce's request is refused before it gets here.)
 * The same batch refreshes a gpu-course host's liveness (migration 0019): every route spends its nonce only after the
 * host's signature verified, so only a host-signed request refreshes it, and only one whose nonce is spent now (a
 * replay's row keeps its older time). An expired row is never refreshed: a quiet host stays revoked.
 */
export async function spendRequestNonce(db: D1, d: { fleet: string; host: string; nonce: string; now: number }, keepMs: number): Promise<boolean> {
  const res = await db.batch([
    db.prepare("DELETE FROM fleet_request_nonces WHERE fleet = ?1 AND host = ?2 AND created_ms < ?3").bind(d.fleet, d.host, d.now - keepMs),
    db.prepare("INSERT INTO fleet_request_nonces (fleet, host, nonce, created_ms) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING").bind(d.fleet, d.host, d.nonce, d.now),
    db.prepare("UPDATE fleet_host_liveness SET seen_ms = ?4 WHERE host = ?2 AND fleet = ?1 AND expired_ms IS NULL AND seen_ms < ?4" +
      " AND EXISTS (SELECT 1 FROM fleet_request_nonces WHERE fleet = ?1 AND host = ?2 AND nonce = ?3 AND created_ms = ?4)").bind(d.fleet, d.host, d.nonce, d.now),
  ]);
  return (res[1]?.meta?.changes ?? 0) === 1;
}

// ---- the grant read (the grant-read note r0.4 §4): a host's accepted grant with its stored pairs, from ONE statement

/**
 * A host's accepted grant at `gen` (null: its newest) with the stored result of the request that applied it, from ONE
 * statement, so the grant and its pairs come from one snapshot (the writer stores both in one batch). `n` counts the
 * stored results naming this grant's hash: the writer makes it at most 1, and the core's handler refuses more (a store
 * fault). null when no such accepted grant exists. Nothing here or in the writers deletes a grant or a result: both are
 * kept for the fleet's life, which is what lets a host read every generation it missed.
 */
export async function grantRead(db: D1, fleet: string, host: string, gen: number | null): Promise<{ gen: number; bytes: string; result: string | null; n: number } | null> {
  const rows = (await db.prepare("SELECT g.gen AS gen, g.bytes AS bytes, r.result AS result," +
    " (SELECT COUNT(*) FROM fleet_transfer_results x WHERE x.fleet = g.fleet AND x.grant_hash = g.hash) AS n" +
    " FROM fleet_grants g LEFT JOIN fleet_transfer_results r ON r.fleet = g.fleet AND r.grant_hash = g.hash" +
    " WHERE g.fleet = ?1 AND g.host = ?2 AND g.gen = COALESCE(?3, (SELECT MAX(gen) FROM fleet_grants WHERE fleet = ?1 AND host = ?2))")
    .bind(fleet, host, gen).all<{ gen: number; bytes: string; result: string | null; n: number }>()).results;
  if (rows.length === 0) return null;
  const r = rows[0];
  return { gen: r.gen, bytes: r.bytes, result: r.result, n: Math.max(r.n, rows.length) };
}

/**
 * One page of a fleet's chain, from ONE statement: the head (the highest seq, -1 before genesis) from an always-one-row
 * select, LEFT JOINed to the first `max` entries after `after`, so an empty page still carries the true head.
 */
/** A chain page read's stored bytes: what one page can serve (the core's CHAIN_PAGE_BYTES, 1 MiB; an entry's stored
 * bytes are never more than its bytes on the wire). The read stops once this many bytes precede an entry, so it loads
 * at most this plus one entry (at most CHAIN_ENTRY_MAX, 9,000), whatever the entry count. */
export const CHAIN_READ_BYTES = 1_048_576;

export async function chainPage(db: D1, fleet: string, after: number, max: number, maxBytes = CHAIN_READ_BYTES): Promise<{ head: number; entries: { seq: number; bytes: string }[] }> {
  // (the page is cut by bytes inside D1: a window sum over bytes_len (migration 0009) keeps the entries whose bytes,
  // before each, are under maxBytes, so at most maxBytes plus one entry is read; the first entry is always kept)
  const rows = (await db.prepare("SELECT h.head AS head, e.seq AS seq, e.bytes AS bytes" +
    " FROM (SELECT COALESCE((SELECT MAX(seq) FROM fleet_chain_entries WHERE fleet = ?1), -1) AS head) h" +
    " LEFT JOIN (SELECT c.seq AS seq, c.bytes AS bytes FROM fleet_chain_entries c JOIN" +
    " (SELECT seq, SUM(bytes_len) OVER (ORDER BY seq ROWS UNBOUNDED PRECEDING) - bytes_len AS before FROM" +
    " (SELECT seq, bytes_len FROM fleet_chain_entries WHERE fleet = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3)) w" +
    " ON c.fleet = ?1 AND c.seq = w.seq WHERE w.before < ?4) e ON 1 ORDER BY e.seq")
    .bind(fleet, after, max, maxBytes).all<{ head: number; seq: number | null; bytes: string | null }>()).results;
  if (rows.length === 0) throw new Error("the page's head row");
  const head = rows[0].head;
  return { head, entries: rows.filter((r) => r.seq !== null).map((r) => ({ seq: r.seq as number, bytes: r.bytes as string })) };
}

// ---- the candidate lists (fleet reachability r2.2 §9 #2; core candidates-service.mjs, migration 0017)

/** A host's newest list, or null. */
export async function candidatesRow(db: D1, fleet: string, host: string): Promise<{ cert: string; rev: number; bytes: string; not_after_ms: number } | null> {
  return db.prepare("SELECT cert, rev, bytes, not_after_ms FROM fleet_host_candidates WHERE fleet = ?1 AND host = ?2").bind(fleet, host).first();
}

/**
 * The core's candidates.put: ONE statement, and only while the host's current pairing (fleet_host_certs) holds this
 * certificate, writes the row when none is held, the held one is under another certificate, or the held rev is lower.
 * When it writes nothing: "same" if these exact bytes are held under this certificate (a re-delivery), else "stale"
 * (a list at this rev or above, or the host re-paired since the PUT verified).
 */
export async function putCandidates(db: D1, d: { fleet: string; host: string; cert: string; rev: number; bytes: string; not_after_ms: number }): Promise<"written" | "same" | "stale"> {
  const r = await db.prepare("INSERT INTO fleet_host_candidates (fleet, host, cert, rev, bytes, not_after_ms) SELECT ?1, ?2, ?3, ?4, ?5, ?6" +
    " WHERE EXISTS (SELECT 1 FROM fleet_host_certs WHERE fleet = ?1 AND host = ?2 AND cert = ?3)" +
    " ON CONFLICT (fleet, host) DO UPDATE SET cert = excluded.cert, rev = excluded.rev, bytes = excluded.bytes, not_after_ms = excluded.not_after_ms" +
    " WHERE excluded.cert <> fleet_host_candidates.cert OR excluded.rev > fleet_host_candidates.rev")
    .bind(d.fleet, d.host, d.cert, d.rev, d.bytes, d.not_after_ms).run();
  if ((r.meta?.changes ?? 0) === 1) return "written";
  // (one read, so "same" holds at one instant: these exact bytes are held under this certificate AND the host's current
  //  pairing still holds it; a delayed old-certificate re-delivery after a re-pair is stale, not a success)
  const same = await db.prepare("SELECT 1 AS ok FROM fleet_host_candidates c JOIN fleet_host_certs h ON h.fleet = c.fleet AND h.host = c.host" +
    " WHERE c.fleet = ?1 AND c.host = ?2 AND c.cert = ?3 AND h.cert = ?3 AND c.rev = ?4 AND c.bytes = ?5")
    .bind(d.fleet, d.host, d.cert, d.rev, d.bytes).first<{ ok: number }>();
  return same ? "same" : "stale";
}

/**
 * The core's revokeHost (host-revoke-service.mjs), for a host's own self-revoke: ONE batch. The UPDATE revokes the host's
 * pairing only when its row still holds the key that authenticated the request (sign_key, base64url) and isn't revoked;
 * a host id's keys never change (writers.ts pairHost never rebinds an id), so the key names the pairing. The receipt
 * (migration 0018) records the first such request, idempotently. The read-back answers: "revoked" (this request did
 * it), "already" (that pairing was revoked before), "stale" (no pairing of this host holds that key).
 */
export async function revokeHostSelf(db: D1, d: { fleet: string; host: string; sign_key: string; gen: number; at_ms: number }): Promise<"revoked" | "already" | "stale"> {
  const res = await db.batch([
    db.prepare("UPDATE fleet_hosts SET revoked = 1 WHERE host = ?1 AND fleet = ?2 AND sign_key = ?3 AND revoked = 0").bind(d.host, d.fleet, d.sign_key),
    db.prepare("INSERT OR IGNORE INTO fleet_host_self_revocations (fleet, host, sign_key, gen, at_ms) SELECT ?2, ?1, ?3, ?4, ?5" +
      " WHERE EXISTS (SELECT 1 FROM fleet_hosts WHERE host = ?1 AND fleet = ?2 AND sign_key = ?3 AND revoked = 1)")
      .bind(d.host, d.fleet, d.sign_key, d.gen, d.at_ms),
    db.prepare("SELECT revoked FROM fleet_hosts WHERE host = ?1 AND fleet = ?2 AND sign_key = ?3").bind(d.host, d.fleet, d.sign_key),
  ]);
  if ((res[0]?.meta?.changes ?? 0) === 1) return "revoked";
  const row = (res[2]?.results?.[0] ?? null) as { revoked: number } | null;
  return row && row.revoked === 1 ? "already" : "stale";
}

// ---- the gpu-course liveness expiry (migration 0019; W3's backstop)

/** A gpu-course host unseen for MORE than this long (ms) is revoked: exactly 24 h is still live. */
export const LIVENESS_MS = 86_400_000;
const DUE = "kind = 'gpu-course' AND expired_ms IS NULL AND seen_ms < ?1";
/** The sweep's check on every fleet request: one search of migration 0019's index (test-fleet-liveness.mjs pins the plan). */
export const LIVENESS_DUE_SQL = `SELECT 1 AS due FROM fleet_host_liveness WHERE ${DUE} LIMIT 1`;

/**
 * Mark a host gpu-course, its liveness starting at `at_ms`: P1''s approval calls this for a host its verified attestation
 * names, and nothing else does (test-fleet-liveness.mjs pins the callers). Only a paired, unrevoked host of `fleet`; a
 * host already marked keeps its row. True if this call wrote the row.
 */
export async function markHostLiveness(db: D1, d: { fleet: string; host: string; at_ms: number }): Promise<boolean> {
  const r = await db.prepare(MARK_LIVENESS_SQL).bind(d.fleet, d.host, d.at_ms).run();
  return (r.meta?.changes ?? 0) === 1;
}
/** The marker's one statement (?1 fleet, ?2 host, ?3 at_ms): markHostLiveness's, and the attested pairing's (below). */
const MARK_LIVENESS_SQL = "INSERT INTO fleet_host_liveness (fleet, host, kind, seen_ms) SELECT ?1, ?2, 'gpu-course', ?3" +
  " WHERE EXISTS (SELECT 1 FROM fleet_hosts WHERE host = ?2 AND fleet = ?1 AND revoked = 0) ON CONFLICT DO NOTHING";

/**
 * The statements an attested approve adds to its pairing's own batch (writers.ts pairHost `extra`; pairing.ts approve):
 * the attestation's row (migration 0020: its single use by jti, and the host's G3 record: mch, inc) and the gpu-course
 * marker (migration 0019). Each is conditioned on the host's row as this pairing writes it (its id, fleet and keys,
 * unrevoked), so a pairing that wrote nothing records nothing. A jti already spent fails the batch (its primary key):
 * the approve, its pairing included, is rolled back.
 */
export function attestedPairStmts(db: D1, d: { jti: string; fleet: string; host: string; sign_key: string; fingerprint: string; kid: string; mch: string; inc: string; exp_s: number; at_ms: number }): D1Stmt[] {
  return [
    db.prepare("INSERT INTO fleet_pair_attestations (jti, fleet, host, kid, mch, inc, exp_s, at_ms) SELECT ?1, ?2, ?3, ?6, ?7, ?8, ?9, ?10" +
      " WHERE EXISTS (SELECT 1 FROM fleet_hosts WHERE host = ?3 AND fleet = ?2 AND sign_key = ?4 AND fingerprint = ?5 AND revoked = 0)")
      .bind(d.jti, d.fleet, d.host, d.sign_key, d.fingerprint, d.kid, d.mch, d.inc, d.exp_s, d.at_ms),
    db.prepare(MARK_LIVENESS_SQL).bind(d.fleet, d.host, d.at_ms),
  ];
}

/** Whether an attestation's jti was spent (migration 0020). */
export async function attestationSpent(db: D1, jti: string): Promise<boolean> {
  return !!(await db.prepare("SELECT 1 AS x FROM fleet_pair_attestations WHERE jti = ?1").bind(jti).first());
}

/** A host's attestation record (migration 0020), or null. */
export async function attestationRow(db: D1, host: string): Promise<{ jti: string; fleet: string; kid: string; mch: string; inc: string; exp_s: number; at_ms: number } | null> {
  return db.prepare("SELECT jti, fleet, kid, mch, inc, exp_s, at_ms FROM fleet_pair_attestations WHERE host = ?1").bind(host).first();
}

/**
 * The sweep, before every fleet request (server.ts handleFleet): every gpu-course host unseen for more than LIVENESS_MS
 * at `now` is revoked. One indexed read (fleet_host_liveness_due) finds whether any is due; only then ONE batch, under
 * the same predicate: a due row whose host is already revoked another way (its own stop, the person) is dropped, so
 * expired_ms never claims a revocation it didn't make; then the rest are revoked (fleet_hosts.revoked = 1, so every
 * reader of a host's revocation applies unchanged) and their expired_ms recorded. Returns how many rows it expired.
 * A store fault throws: the caller answers 503.
 */
export async function expireQuietHosts(db: D1, now: number): Promise<number> {
  const cut = now - LIVENESS_MS;
  if (!(await db.prepare(LIVENESS_DUE_SQL).bind(cut).first())) return 0;
  const res = await db.batch([
    db.prepare(`DELETE FROM fleet_host_liveness WHERE ${DUE} AND host IN (SELECT host FROM fleet_hosts WHERE revoked = 1)`).bind(cut),
    db.prepare(`UPDATE fleet_hosts SET revoked = 1 WHERE revoked = 0 AND host IN (SELECT host FROM fleet_host_liveness WHERE ${DUE})`).bind(cut),
    db.prepare(`UPDATE fleet_host_liveness SET expired_ms = ?2 WHERE ${DUE}`).bind(cut, now),
  ]);
  return res[2]?.meta?.changes ?? 0;
}

/** A host's liveness row (migration 0019), or null. */
export async function livenessRow(db: D1, host: string): Promise<{ fleet: string; kind: string; seen_ms: number; expired_ms: number | null } | null> {
  return db.prepare("SELECT fleet, kind, seen_ms, expired_ms FROM fleet_host_liveness WHERE host = ?1").bind(host).first();
}

/** The receipt of a host's own revocation (migration 0018), or null. */
export async function selfRevocationRow(db: D1, fleet: string, host: string): Promise<{ sign_key: string; gen: number; at_ms: number } | null> {
  return db.prepare("SELECT sign_key, gen, at_ms FROM fleet_host_self_revocations WHERE fleet = ?1 AND host = ?2").bind(fleet, host).first();
}

/** The certificate a host's current, unrevoked pairing in `fleet` holds, its exact signed text, or null. */
export async function hostCertBytes(db: D1, fleet: string, host: string): Promise<string | null> {
  return (await db.prepare("SELECT c.bytes AS bytes FROM fleet_host_certs c JOIN fleet_hosts h ON h.host = c.host AND h.fleet = c.fleet" +
    " WHERE c.fleet = ?1 AND c.host = ?2 AND h.revoked = 0").bind(fleet, host).first<{ bytes: string }>())?.bytes ?? null;
}
