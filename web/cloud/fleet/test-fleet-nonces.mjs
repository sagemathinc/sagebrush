// ci: web-sync.1 order=13
// The lease nonce table's bound at scale (B08 F1): store.ts's real issueLease batch, run against the migrations' own
// schema in SQLite (node:sqlite, one transaction per batch, as D1 runs it), for 20,000 agents on 50 hosts renewing
// every 2 minutes for 52 cycles. After every cycle the table holds at most one row per decision of the last
// LEASE_NONCE_KEEP_MS (plus the one row exactly at the cut), and no row older than that; a backlog left by the
// earlier, unswept batch drains at LEASE_NONCE_SWEEP - 1 rows per decision.
//   node web/cloud/fleet/test-fleet-nonces.mjs [agents]
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as core from "../../workspace/fleet/core/index.mjs";

core.useCrypto(core.webCrypto());

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
const tmp = mkdtempSync(join(tmpdir(), "fleet-nonces-"));
writeFileSync(join(tmp, "store.mjs"), execFileSync("bun", ["build", join(here, "store.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const { issueLease, LEASE_NONCE_KEEP_MS, LEASE_NONCE_SWEEP } = await import(pathToFileURL(join(tmp, "store.mjs")).href);
rmSync(tmp, { recursive: true, force: true });

// ---- a D1-shaped adapter over SQLite: prepare/bind/first/all/run, and batch as ONE transaction (rolled back whole on
// any failure), the unit D1 gives a batch
function d1Of(sqlite) {
  const cache = new Map();
  const stmtOf = (sql) => { let s = cache.get(sql); if (!s) { s = sqlite.prepare(sql); cache.set(sql, s); } return s; };
  const exec1 = (sql, v) => {
    const s = stmtOf(sql);
    if (s.columns().length > 0) return { results: s.all(...v), meta: { changes: 0 } };
    const r = s.run(...v);
    return { results: [], meta: { changes: Number(r.changes) } };
  };
  const make = (sql, v = []) => ({
    bind: (...w) => make(sql, w),
    first: async () => exec1(sql, v).results[0] ?? null,
    all: async () => exec1(sql, v),
    run: async () => exec1(sql, v),
    _sql: sql, _v: v,
  });
  return {
    prepare: (sql) => make(sql),
    batch: async (stmts) => {
      sqlite.exec("BEGIN");
      try { const out = stmts.map((s) => exec1(s._sql, s._v)); sqlite.exec("COMMIT"); return out; }
      catch (e) { sqlite.exec("ROLLBACK"); throw e; }
    },
  };
}
/** A migration's statements: split on ";", except inside a trigger's BEGIN ... END (migration 0015 has one). */
function statementsOfSql(src) {
  const out = []; let cur = "", depth = 0;
  for (const part of src.replace(/--[^\n]*/g, "").split(";")) {
    cur = cur ? `${cur};${part}` : part;
    depth += (part.match(/\bBEGIN\b/gi) ?? []).length;
    if (/^\s*END\s*$/i.test(part)) depth--;
    if (depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; }
  }
  return out;
}
const stmtsOf = statementsOfSql;
function freshDb() {
  const sqlite = new DatabaseSync(":memory:");
  for (const m of ["0001_fleet_leases.sql", "0014_fleet_lease_nonces_by_created.sql", "0015_fleet_lease_nonce_floor.sql", "0019_fleet_host_liveness.sql"])
    for (const x of stmtsOf(readFileSync(join(here, "migrations", m), "utf8"))) sqlite.exec(x);
  return sqlite;
}

// ---- the fleet: 50 hosts, `agents` agents spread over them, each bound at entry_gen 1
const AGENTS = Number(process.argv[2] ?? 20_000), HOSTS = 50, CYCLE_MS = 120_000, CYCLES = 52, TTL = core.LEASE_TTL_MS;
const PER = LEASE_NONCE_KEEP_MS / CYCLE_MS; // (10 cycles inside the retention window)
ok(Number.isInteger(PER) && PER === 10, "the retention window is 10 renewal cycles", PER);
const fleet = core.newId();
const hosts = Array.from({ length: HOSTS }, () => ({ host: core.newId(), fp: core.b64(new Uint8Array(32).fill(3)) }));
const agents = Array.from({ length: AGENTS }, (_, i) => ({ agent: core.newId(), h: hosts[i % HOSTS] }));
function seed(sqlite) {
  sqlite.exec("BEGIN");
  const hi = sqlite.prepare("INSERT INTO fleet_hosts (host, fleet, sign_key, fingerprint, revoked) VALUES (?, ?, ?, ?, 0)");
  for (const h of hosts) hi.run(h.host, fleet, core.b64(new Uint8Array(32).fill(5)), h.fp);
  const ai = sqlite.prepare("INSERT INTO fleet_agents (agent, fleet, host, entry_gen, revoked) VALUES (?, ?, ?, 1, 0)");
  for (const a of agents) ai.run(a.agent, fleet, a.h.host);
  sqlite.exec("COMMIT");
}
// (a nonce of the request's exact shape: 16 bytes, unique per decision)
const nonceOf = (n) => { const b = new Uint8Array(16); new DataView(b.buffer).setUint32(0, n); b[15] = 1; return core.b64(b); };
const REQ = core.b64(new Uint8Array(32).fill(2));
const T0 = 1_800_000_000_000;

// ---- N-1: 52 cycles at the normal cadence; every agent renews once a cycle, agent i at T0 + c * CYCLE_MS + i
{
  const sqlite = freshDb(); seed(sqlite);
  const db = d1Of(sqlite);
  const total = sqlite.prepare("SELECT COUNT(*) AS n FROM lease_nonces"), older = sqlite.prepare("SELECT COUNT(*) AS n FROM lease_nonces WHERE created_ms < ?");
  let n = 0, granted = 0, maxRows = 0, worst = null;
  const started = Date.now();
  for (let c = 0; c < CYCLES; c++) {
    let now = 0;
    for (let i = 0; i < AGENTS; i++) {
      now = T0 + c * CYCLE_MS + i;
      const a = agents[i];
      const r = await issueLease(db, { fleet, agent: a.agent, host: a.h.host, host_key: a.h.fp, gen: 1, nonce: nonceOf(n++), request: REQ, lease_id: core.newId(), ttl_ms: TTL, now });
      if (r.ok === true) granted++;
    }
    // (the bound after the cycle: the decisions of the last PER cycles, plus at most the one row exactly at the cut;
    // and none older than LEASE_NONCE_KEEP_MS before the last decision)
    const rows = Number(total.get().n), stale = Number(older.get(now - LEASE_NONCE_KEEP_MS).n);
    const want = Math.min(c + 1, PER) * AGENTS + (c >= PER ? 1 : 0);
    if (rows > maxRows) maxRows = rows;
    if ((rows !== want || stale !== 0) && worst === null) worst = { cycle: c, rows, want, stale };
  }
  ok(worst === null, `N-1: after every one of ${CYCLES} cycles, ${AGENTS} agents x ${HOSTS} hosts: exactly the last ${PER} cycles' rows (plus the one at the cut), none expired`, worst);
  ok(granted === AGENTS * CYCLES, "N-1: every renewal was granted", { granted });
  ok(maxRows <= PER * AGENTS + 1, `N-1: the table never held more than ${PER * AGENTS + 1} rows`, { maxRows });
  ok(Number(sqlite.prepare("SELECT COUNT(*) AS n FROM lease_clock").get().n) === AGENTS, "N-1: one grant-clock row per agent");
  const plan = sqlite.prepare("EXPLAIN QUERY PLAN SELECT rowid FROM lease_nonces WHERE created_ms < ? ORDER BY created_ms LIMIT ?").all(0, 16).map((r) => r.detail).join(" | ");
  ok(/lease_nonces_by_created/.test(plan), "N-1: the sweep reads migration 0014's index", plan);
  console.log(`N-1: ${AGENTS * CYCLES} decisions, max ${maxRows} rows, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  sqlite.close();
}

// ---- N-2: a backlog the unswept batch left (here 10 cycles' worth, all expired) drains at LEASE_NONCE_SWEEP - 1 rows
// per decision while the live rows stay bounded
{
  const sqlite = freshDb(); seed(sqlite);
  const db = d1Of(sqlite);
  const BACKLOG = PER * AGENTS;
  sqlite.exec("BEGIN");
  const put = sqlite.prepare("INSERT INTO lease_nonces (host, nonce, lease_id, decided, created_ms, v) VALUES (?, ?, ?, 'ok', ?, 2)");
  for (let k = 0; k < BACKLOG; k++) put.run(agents[k % AGENTS].h.host, nonceOf(1e9 + k), core.newId(), T0 - LEASE_NONCE_KEEP_MS - 1 - k);
  sqlite.exec("COMMIT");
  const older = sqlite.prepare("SELECT COUNT(*) AS n FROM lease_nonces WHERE created_ms < ?");
  let n = 0, decisions = 0, drainedAt = null;
  for (let c = 0; c < 2 && drainedAt === null; c++) {
    for (let i = 0; i < AGENTS; i++) {
      const now = T0 + c * CYCLE_MS + i, a = agents[i];
      await issueLease(db, { fleet, agent: a.agent, host: a.h.host, host_key: a.h.fp, gen: 1, nonce: nonceOf(n++), request: REQ, lease_id: core.newId(), ttl_ms: TTL, now });
      decisions++;
      if (decisions === 100) ok(Number(older.get(now - LEASE_NONCE_KEEP_MS).n) === BACKLOG - 100 * LEASE_NONCE_SWEEP, "N-2: each decision deletes LEASE_NONCE_SWEEP expired rows while a backlog lasts");
      if (Number(older.get(now - LEASE_NONCE_KEEP_MS).n) === 0) { drainedAt = decisions; break; }
    }
  }
  ok(drainedAt === Math.ceil(BACKLOG / LEASE_NONCE_SWEEP), `N-2: a ${BACKLOG}-row backlog is gone after ceil(${BACKLOG} / ${LEASE_NONCE_SWEEP}) decisions`, { drainedAt });
  sqlite.close();
}

console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
