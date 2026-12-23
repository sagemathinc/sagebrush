// The portable server's alarms: the real LtiContentGate and its D1, its
// persistent alarm, and recovery after SIGKILL.
//
//   scripts/with-core.sh -- bun web/cloud/portable/test/alarms.ts <run-dir> [scenarios]
//
// The parent orchestrates; each server is a child (`--serve <dir>`) killed with
// SIGKILL.  Requests reach the gate as the LTI Worker's calls would (one RPC
// each); nothing but the runtime's own alarm dispatch touches the gate after a
// restart unless a scenario says so.

import { exitWithParent } from "./watchdog";
import { registerWorkersShim } from "../workers-shim";
import { PortableRuntime } from "../runtime";
import { ActorRefused, type FaultPhase, type GroupInfo } from "../actor";
import { PortableD1, gatedD1 } from "../d1";
import { DiskGate, setGate } from "../disk-gate";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { Database } from "bun:sqlite";

type Row = Record<string, any>;
const GATE = "LtiContentGate";
const NAME = "gate";

// ------------------------------------------------------------------ server

async function serve(dir: string): Promise<void> {
  exitWithParent();
  registerWorkersShim();
  (globalThis as { __SAGEBRUSH_LTI_TEST__?: boolean }).__SAGEBRUSH_LTI_TEST__ = true;
  mkdirSync(join(dir, "state"), { recursive: true });
  // (as a served site: every database through the disk gate)
  setGate(new DiskGate(join(dir, "state")));
  const content = new PortableD1(join(dir, "lti-content.sqlite"));
  if (!content.db.query("SELECT 1 FROM sqlite_master WHERE name = 'gate_calls'").get()) {
    const migrations = join(dirname(import.meta.path), "../../lti/migrations/content");
    for (const f of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) await content.exec(readFileSync(join(migrations, f), "utf8"));
  }
  const { LtiContentGate } = await import("../../lti/gate.ts");
  let armed: { phase: FaultPhase; kind?: string; what?: string; alarm?: boolean } | null = null;
  const commits: Row[] = [];
  const runtime = new PortableRuntime({
    dataDir: dir,
    stateDir: join(dir, "state"),
    hooks: {
      fault(phase: FaultPhase, g: GroupInfo) {
        if (phase === "after-commit") commits.push({ at: Date.now(), kinds: g.kinds, events: g.events, alarm: g.alarm });
        if (!armed || armed.phase !== phase) return;
        if (armed.kind && !g.kinds.includes(armed.kind)) return;
        if (armed.what && !(g.what ?? "").includes(armed.what)) return;
        if (armed.alarm !== undefined && !!g.alarm !== armed.alarm) return;
        process.stdout.write(JSON.stringify({ killed: phase, group: g }) + "\n");
        process.kill(process.pid, "SIGKILL");
      },
    },
    classes: {
      [GATE]: {
        construct: (state) => {
          const env = process.env.SB_GATE_NO_D1 === "1" ? {} : { LTI_CONTENT: gatedD1(content, (w) => state.beforeOutbound(w), (w) => state.afterOutbound(w)) };
          const gate = new LtiContentGate(state as never, env as never);
          // (tests: an alarm handler that always fails, put in place at construction; the class itself is unchanged)
          if (process.env.SB_ALARM_THROW === "1") (gate as unknown as { alarm: () => Promise<void> }).alarm = async () => { throw new Error("alarm fault (test)"); };
          return gate;
        },
      },
    },
  });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      try {
        if (url.pathname === "/call") {
          // (one RPC to the gate, as the LTI Worker makes them)
          const { m, args } = (await req.json()) as { m: string; args: unknown[] };
          const actor = await runtime.get(GATE, NAME);
          const t0 = Date.now();
          const out = await actor.submit("rpc", () => (actor.instance as Record<string, (...a: unknown[]) => unknown>)[m](...(args ?? [])));
          return Response.json({ out, ms: Date.now() - t0 });
        }
        if (url.pathname === "/fault") { armed = (await req.json()) as never; return Response.json({ ok: true }); }
        if (url.pathname === "/health") return Response.json({ ...(await runtime.health()), commits: commits.slice(-30) });
        if (url.pathname === "/d1") {
          const { sql, params } = (await req.json()) as { sql: string; params?: unknown[] };
          return Response.json(content.db.query(sql).all(...((params ?? []) as never[])));
        }
      } catch (e) {
        if (e instanceof ActorRefused) return Response.json({ refused: e.message }, { status: 503 });
        return Response.json({ error: String((e as Error)?.message ?? e) }, { status: 500 });
      }
      return new Response("not found", { status: 404 });
    },
  });
  runtime.start();
  process.stdout.write(JSON.stringify({ ready: true, url: `http://127.0.0.1:${server.port}` }) + "\n");
  await new Promise(() => {});
}

// ------------------------------------------------------------------ processes

type Child = { proc: ChildProcess; url: string; out: Row[] };

async function start(dir: string, extraEnv: Record<string, string> = {}): Promise<Child> {
  const proc = spawn(process.execPath, [import.meta.path, "--serve", dir], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...extraEnv } });
  const out: Row[] = [];
  let buf = "", err = "";
  proc.stderr!.on("data", (d) => { err += String(d); });
  const url = await Promise.race([
    new Promise<string>((resolve, reject) => {
      proc.stdout!.on("data", (d) => {
        buf += String(d);
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          try {
            const m = JSON.parse(line);
            out.push(m);
            if (m.ready) resolve(m.url);
          } catch {}
        }
      });
      proc.once("exit", (code, sig) => reject(new Error(`server exited before ready (${code}/${sig}): ${err.slice(-2000)}`)));
    }),
    Bun.sleep(20_000).then(() => { throw new Error(`server ready timeout: ${err.slice(-2000)}`); }),
  ]);
  return { proc, url, out };
}

async function kill(c: Child): Promise<void> {
  if (c.proc.exitCode !== null || c.proc.signalCode !== null) return;
  const exited = new Promise<void>((resolve) => c.proc.once("exit", () => resolve()));
  c.proc.kill("SIGKILL");
  await exited;
}

async function died(c: Child, timeout = 30_000): Promise<string | null> {
  if (c.proc.signalCode || c.proc.exitCode !== null) return c.proc.signalCode ?? String(c.proc.exitCode);
  return Promise.race([
    new Promise<string>((resolve) => c.proc.once("exit", (code, sig) => resolve(sig ?? String(code)))),
    Bun.sleep(timeout).then(() => null),
  ]);
}

const post = async (c: Child, path: string, body: unknown): Promise<Row> => {
  const r = await fetch(c.url + path, { method: "POST", body: JSON.stringify(body) });
  const text = await r.text();
  try {
    return { status: r.status, ...JSON.parse(text) };
  } catch {
    return { status: r.status, text };
  }
};
const call = (c: Child, m: string, ...args: unknown[]) => post(c, "/call", { m, args });
const health = async (c: Child) => (await (await fetch(c.url + "/health")).json()) as Row;
const d1 = async (c: Child, sql: string, ...params: unknown[]) => (await post(c, "/d1", { sql, params })) as unknown as Row[];
const d1rows = async (c: Child, sql: string, ...params: unknown[]): Promise<Row[]> => {
  const r = (await fetch(c.url + "/d1", { method: "POST", body: JSON.stringify({ sql, params }) })).json();
  return (await r) as Row[];
};

async function until<T>(f: () => Promise<T | undefined | false>, what: string, timeout = 20_000): Promise<T> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await f();
    if (v) return v;
    await Bun.sleep(50);
  }
  throw new Error(`timeout waiting for ${what}`);
}

function check(cond: unknown, what: string, evidence: unknown): void {
  if (!cond) throw new Error(`FAILED: ${what}: ${JSON.stringify(evidence)}`);
}

/** The gate's own database, read directly while no server runs. */
function gateDb<T>(dir: string, f: (db: Database) => T): T {
  const objects = join(dir, "objects", GATE);
  const file = readdirSync(objects).find((f) => f.endsWith(".sqlite"))!;
  const db = new Database(join(objects, file), { readonly: true });
  try {
    return f(db);
  } finally {
    db.close();
  }
}
const indexRows = (dir: string, table = "object_alarms"): Row[] => {
  const db = new Database(join(dir, "state", "runtime.sqlite"), { readonly: true });
  try {
    return db.query(`SELECT class, name, at FROM ${table}`).all() as Row[];
  } finally {
    db.close();
  }
};
const chain = (c: Child) => d1rows(c, "SELECT seq, kind, nonce FROM gate_calls ORDER BY seq");

// ------------------------------------------------------------------ scenarios

async function created(root: string): Promise<Row> {
  // (criterion 1: the real probe() stores its result and arms the first checkpoint alarm (rearm, gate.ts:1001-1009); both
  // commit together, before the answer)
  const results: Row = {};
  const stored = (dir: string) => gateDb(dir, (db) => ({
    probeOk: (db.query("SELECT v FROM meta WHERE k = 'probe_ok'").get() as Row | null)?.v ?? null,
    alarm: db.query("SELECT at, retries FROM _cf_portable_alarm").get() as Row | null,
  }));
  for (const phase of ["after-mutation", "after-commit"] as FaultPhase[]) {
    const dir = join(root, `create-${phase}`);
    const s = await start(dir);
    await post(s, "/fault", { phase, kind: "rpc", alarm: true });
    const answer = call(s, "probe").catch((e) => ({ error: String(e) }));
    const how = await died(s);
    const got = await answer;
    check(how === "SIGKILL", "killed at the phase", { how, out: s.out });
    const st = stored(dir);
    if (phase === "after-mutation") check(st.probeOk === null && st.alarm === null, "nothing of the uncommitted probe result or alarm survives", st);
    else check(st.probeOk === "1" && st.alarm !== null, "probe result and alarm committed together", st);
    // (the index was written before the COMMIT: a committed alarm is always findable at startup)
    const idx = existsSync(join(dir, "state", "runtime.sqlite")) ? indexRows(dir) : [];
    if (st.alarm) check(idx.some((r) => r.at <= st.alarm!.at), "the index already holds the committed alarm", { idx, alarm: st.alarm });
    results[phase] = { answered: !("error" in got) && got.status === 200, ...st, indexed: idx.length };
  }
  // (a clean run: once the answer arrives, the result, the alarm row and the index entry are all on disk)
  const dir = join(root, "create-clean");
  const s = await start(dir);
  const t0 = Date.now();
  const probed = await call(s, "probe");
  await kill(s);
  const st = stored(dir);
  const idx = indexRows(dir);
  if (!(st.probeOk === "1" && st.alarm)) {
    // (forensics, should it ever recur: the same file read-write, and what is in the directory; the run dir is kept)
    const objects = join(dir, "objects", GATE);
    const file = join(objects, readdirSync(objects).find((f) => f.endsWith(".sqlite"))!);
    const rw = new Database(file);
    const again = { probeOk: (rw.query("SELECT v FROM meta WHERE k = 'probe_ok'").get() as Row | null)?.v ?? null, alarm: rw.query("SELECT at FROM _cf_portable_alarm").get() };
    rw.close();
    check(false, "the answered probe's result and its alarm are durable", { probed, readonly: st, readWrite: again, files: readdirSync(objects), dir });
  }
  check(probed.out?.ok && st.alarm && st.alarm.at - t0 < 5000, "the answered probe's alarm is the first checkpoint's, due within seconds", { probed, st });
  check(idx.length === 1 && idx[0].at === st.alarm!.at, "the alarm index holds it", idx);
  results.clean = { answer: probed.out, alarmInMs: st.alarm!.at - t0, indexed: idx[0] };
  return results;
}

async function overdue(root: string): Promise<Row> {
  // (criterion 2: the first checkpoint alarm comes due while the server is down; the restarted runtime runs it with no
  // request; its D1 consequence is the chain's checkpoint row, which the gate's log names)
  const dir = join(root, "overdue");
  let s = await start(dir);
  await call(s, "probe");
  const issued = await call(s, "issue", "upload", "owner-overdue");
  await kill(s);
  const at = gateDb(dir, (db) => (db.query("SELECT at FROM _cf_portable_alarm").get() as Row).at as number);
  check(at > Date.now(), "killed before the deadline", { at, now: Date.now() });
  await Bun.sleep(Math.max(0, at - Date.now()) + 2000);
  const restartedAt = Date.now();
  s = await start(dir);
  // (only the runtime's health, never the gate: it reports what the dispatcher did)
  const ran = await until(async () => { const h = await health(s); return h.alarmLog.find((l: Row) => l.outcome === "ran") ? h : undefined; }, "the overdue alarm ran", 30_000);
  const calls = await chain(s);
  await kill(s);
  const log = gateDb(dir, (db) => ({ checkpoints: db.query("SELECT k, nonce FROM checkpoints").all() as Row[], alarm: db.query("SELECT at, retries FROM _cf_portable_alarm").get() as Row | null, tickets: (db.query("SELECT count(*) AS n FROM tickets").get() as Row).n }));
  const cps = calls.filter((c) => c.kind === "checkpoint");
  check(cps.length === 1 && log.checkpoints.length === 1 && log.checkpoints[0].k === cps[0].seq && log.checkpoints[0].nonce === cps[0].nonce, "one checkpoint: D1's chain row and the gate's log agree", { calls, log });
  check(log.alarm && log.alarm.at > restartedAt, "the alarm is armed again, for later", log.alarm);
  const entry = ran.alarmLog.find((l: Row) => l.outcome === "ran");
  return { issuedTicket: issued.out.ok, alarmDueBeforeRestartMs: restartedAt - at, ranMsAfterDue: entry.ran - at, d1Chain: calls.map((c) => `${c.seq}:${c.kind}`).join(" "), gateLog: log.checkpoints, rearmedInMs: log.alarm!.at - entry.ran, ticketsKept: log.tickets };
}

/** A gate whose next alarm is a checkpoint, due in `ms`; its probe done. */
async function primed(dir: string, ms = 300): Promise<Child> {
  const s = await start(dir);
  check((await call(s, "probe")).out?.ok, "the probe passes", null);
  await call(s, "testSeam", { alarm_in: ms });
  return s;
}

async function crashInAlarm(root: string, phase: FaultPhase, what: string): Promise<Row> {
  // (criterion 3: SIGKILL around the alarm's checkpoint call; the restart's alarm resolves it; nothing doubles)
  const dir = join(root, `alarm-${phase}`);
  let s = await primed(dir, 60_000);
  await post(s, "/fault", { phase, kind: "alarm", what });
  await call(s, "testSeam", { alarm_in: 200 });
  const how = await died(s);
  check(how === "SIGKILL", "killed inside the alarm", { how, out: s.out });
  const before = gateDb(dir, (db) => ({ calls: db.query("SELECT seq, kind FROM calls").all() as Row[], checkpoints: db.query("SELECT k FROM checkpoints").all() as Row[], alarm: db.query("SELECT at, retries FROM _cf_portable_alarm").get() as Row | null }));
  s = await start(dir);
  await until(async () => { const h = await health(s); return h.alarmLog.find((l: Row) => l.outcome === "ran") ? h : undefined; }, "the alarm ran after restart", 30_000);
  // (one more look a few seconds later: nothing runs again)
  await Bun.sleep(3000);
  const calls = await chain(s);
  const h = await health(s);
  await kill(s);
  const after = gateDb(dir, (db) => ({ calls: db.query("SELECT seq, kind FROM calls").all() as Row[], checkpoints: db.query("SELECT k, nonce FROM checkpoints").all() as Row[] }));
  const seqs = calls.map((c) => c.seq);
  check(new Set(seqs).size === seqs.length && seqs.every((q, i) => i === 0 || q === seqs[i - 1] + 1), "the D1 chain has each seq once, in order", calls);
  check(after.calls.length === 0, "no call is left unresolved", after.calls);
  check(after.checkpoints.length === 1, "one logged checkpoint", after.checkpoints);
  const logged = calls.find((c) => c.seq === after.checkpoints[0].k);
  check(logged?.kind === "checkpoint" && logged.nonce === after.checkpoints[0].nonce, "the logged checkpoint is D1's row", { logged, after });
  return { phase, beforeRestart: before, d1Chain: calls.map((c) => `${c.seq}:${c.kind}`).join(" "), gateLog: after.checkpoints.map((c) => c.k), alarmRuns: h.alarmLog.map((l: Row) => l.outcome) };
}

async function afterCompletion(root: string): Promise<Row> {
  // (criterion 3, last phase: SIGKILL right after the alarm's completion committed; the restart doesn't run it again)
  const dir = join(root, "alarm-completed");
  let s = await primed(dir, 60_000);
  await post(s, "/fault", { phase: "after-commit", kind: "alarm", alarm: true });
  await call(s, "testSeam", { alarm_in: 200 });
  check((await died(s)) === "SIGKILL", "killed after the alarm's commit", s.out);
  s = await start(dir);
  await Bun.sleep(5000);
  const calls = await chain(s);
  const h = await health(s);
  await kill(s);
  const cps = calls.filter((c) => c.kind === "checkpoint");
  const log = gateDb(dir, (db) => db.query("SELECT k FROM checkpoints").all() as Row[]);
  // (a kill before the exact index write leaves the widened entry: the restart may wake the gate once, which finds its
  // own alarm later and runs nothing; the index is then exact)
  const ran = h.alarmLog.filter((l: Row) => l.outcome === "ran");
  check(cps.length === 1 && log.length === 1 && ran.length === 0, "the completed alarm doesn't run again", { calls, log, alarmLog: h.alarmLog });
  check(h.alarms.overdue === 0, "the index is exact again after the stale wake", h.alarms);
  return { d1Checkpoints: cps.length, gateLog: log.length, alarmRunsAfterRestart: ran.length, staleWakes: h.alarmLog.filter((l: Row) => l.outcome === "later").length, nextAlarmInMs: (h.alarms.next ?? 0) - Date.now() };
}

async function failing(root: string): Promise<Row> {
  // (criterion 4: an alarm handler that always throws: a durable next attempt, backing off; never dropped, never spun)
  const dir = join(root, "failing");
  let s = await primed(dir, 60_000);
  await kill(s);
  // (the alarm is now due: the next start runs it, failing)
  gateDb(dir, () => undefined);
  s = await start(dir, { SB_ALARM_THROW: "1" });
  await call(s, "testSeam", { alarm_in: 0 }).catch(() => null);
  await Bun.sleep(9000);
  const h1 = await health(s);
  await kill(s);
  const stored1 = gateDb(dir, (db) => db.query("SELECT at, retries FROM _cf_portable_alarm").get() as Row);
  // (a restart, still failing: the stored attempt count carries on)
  s = await start(dir, { SB_ALARM_THROW: "1" });
  await Bun.sleep(Math.max(0, stored1.at - Date.now()) + 1500);
  const h2 = await health(s);
  await kill(s);
  const stored2 = gateDb(dir, (db) => db.query("SELECT at, retries FROM _cf_portable_alarm").get() as Row);
  // (fixed: the real alarm runs and succeeds)
  s = await start(dir);
  await until(async () => { const h = await health(s); return h.alarmLog.find((l: Row) => l.outcome === "ran") ? h : undefined; }, "the fixed alarm ran", Math.max(0, stored2.at - Date.now()) + 20_000);
  const calls = await chain(s);
  await kill(s);
  const stored3 = gateDb(dir, (db) => db.query("SELECT at, retries FROM _cf_portable_alarm").get() as Row | null);
  const attempts1 = h1.alarmLog.filter((l: Row) => l.outcome === "failed");
  const gaps = attempts1.slice(1).map((a: Row, i: number) => a.ran - attempts1[i].ran);
  check(attempts1.length >= 2 && attempts1.length <= 5, "a few attempts in 9 s, not a loop", attempts1);
  check(gaps.every((g: number, i: number) => i === 0 || g > gaps[i - 1]), "each wait longer than the last", gaps);
  check(stored2.retries > stored1.retries, "the attempt count survives a restart", { stored1, stored2 });
  check(stored3 === null || stored3.retries === 0, "success clears the retries", stored3);
  check(calls.some((c) => c.kind === "checkpoint"), "the real alarm then did its work", calls);
  return { attemptsIn9s: attempts1.length, gapsMs: gaps, storedAfterFirstProcess: stored1, storedAfterRestart: stored2, afterFix: { alarm: stored3, d1Chain: calls.map((c) => `${c.seq}:${c.kind}`) } };
}

async function renamed(root: string): Promise<Row> {
  // (the runtime's tables by their names before December 23, 2026: "old": a first upgrade, the data an older build's;
  // "both": an older build ran again on newer data and set an alarm of its own; "unseen": it ran again, opened the
  // object, didn't see the newer build's alarm and removed its own index's entry.  Each alarm runs, with the disk gate on)
  const out: Row = {};
  for (const how of ["old", "both", "unseen"]) {
    const dir = join(root, `renamed-${how}`);
    let s = await primed(dir, 60_000);
    await kill(s);
    const objects = join(dir, "objects", GATE);
    const db = new Database(join(objects, readdirSync(objects).find((f) => f.endsWith(".sqlite"))!));
    const index = new Database(join(dir, "state", "runtime.sqlite"));
    const due = Date.now() + 1000;
    const table = "(id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL, retries INTEGER NOT NULL DEFAULT 0)";
    if (how === "old") {
      db.run("ALTER TABLE _cf_portable_alarm RENAME TO _portable_alarm");
      db.query("UPDATE _portable_alarm SET at = ?").run(due);
      index.run("DROP TABLE object_alarms");
    } else if (how === "both") {
      db.run(`CREATE TABLE _portable_alarm ${table}`);
      db.query("INSERT INTO _portable_alarm VALUES (1, ?, 0)").run(due);
    } else {
      db.run(`CREATE TABLE _portable_alarm ${table}`);
      db.query("UPDATE _cf_portable_alarm SET at = ?").run(due);
      index.query("UPDATE object_alarms SET at = ?").run(due);
    }
    if (how !== "unseen") index.query("INSERT INTO alarms VALUES (?, ?, ?)").run(GATE, NAME, due);
    db.close();
    index.close();
    s = await start(dir);
    await until(async () => { const h = await health(s); return h.alarmLog.find((l: Row) => l.outcome === "ran") ? h : undefined; }, `the alarm ran (${how})`, 20_000);
    const calls = await chain(s);
    await kill(s);
    const tables = gateDb(dir, (d) => (d.query("SELECT name FROM sqlite_master WHERE name LIKE '%portable_alarm'").all() as Row[]).map((r) => r.name));
    const older = indexRows(dir, "alarms");
    check(calls.some((c) => c.kind === "checkpoint") && tables.join() === "_cf_portable_alarm" && older.length === 0, "the alarm did its work, only the new table is left, and nothing in the older index", { how, calls, tables, older });
    out[how] = tables;
  }
  return out;
}

async function interleaved(root: string): Promise<Row> {
  // (criterion 5 and the Workers ordering: while the alarm's checkpoint sleeps its gaps, an issue() runs and answers 429
  // "checkpoint" at once; the alarm and the call are both in flight, and both show in health)
  const dir = join(root, "interleaved");
  const s = await primed(dir, 300);
  const during = await until(async () => { const h = await health(s); const a = h.actors[0]; return a?.inflightKinds?.includes("alarm") ? h : undefined; }, "the alarm in flight", 10_000);
  await Bun.sleep(300);
  const t = Date.now();
  const issued = await call(s, "issue", "assignment", "owner-during");
  const answeredMs = Date.now() - t;
  const mid = await health(s);
  await until(async () => { const h = await health(s); return h.alarmLog.find((l: Row) => l.outcome === "ran") ? h : undefined; }, "the alarm finished", 30_000);
  const calls = await chain(s);
  const after = await call(s, "issue", "assignment", "owner-after");
  await kill(s);
  check(issued.out?.ok === false && issued.out.code === "checkpoint" && issued.out.status === 429, "issue answers 429 checkpoint during the alarm's checkpoint", issued);
  check(answeredMs < 1000, "at once, not after the checkpoint", { answeredMs });
  check(after.out?.ok === true, "and issues again afterwards", after);
  return { duringAlarm: { answer: issued.out, answeredMs, inflightKinds: during.actors[0].inflightKinds, overdueIndexed: mid.alarms.overdue }, d1Chain: calls.map((c) => `${c.seq}:${c.kind}`).join(" "), afterAlarm: after.out.ok };
}

async function differential(root: string): Promise<Row> {
  // (the portable side of the Miniflare differential: differential-scenario.mjs, the same on both)
  const dir = join(root, "differential");
  const s = await start(dir);
  const { scenario, observe } = await import("./differential-scenario.mjs");
  const raw = await scenario({ call: async (m: string, ...args: unknown[]) => (await call(s, m, ...args)).out, chain: () => chain(s), sleep: Bun.sleep });
  await kill(s);
  const observed = observe(raw);
  console.error(JSON.stringify({ runtime: "portable", observed }));
  return observed;
}

async function main(): Promise<void> {
  if (process.argv[2] === "--serve") return serve(process.argv[3]);
  const root = process.argv[2] ?? "/tmp/sagebrush-portable-alarms";
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const only = process.argv[3]?.split(",");
  const want = (k: string) => !only || only.includes(k);
  const result: Row = { bun: Bun.version };
  if (want("create")) result.created = await created(root);
  if (want("interleave")) result.interleaved = await interleaved(root);
  if (want("crash")) {
    result.crashInAlarm = [
      await crashInAlarm(root, "before-outbound", "'checkpoint'"),
      await crashInAlarm(root, "after-outbound", "'checkpoint'"),
    ];
    result.afterCompletion = await afterCompletion(root);
  }
  if (want("failing")) result.failing = await failing(root);
  if (want("renamed")) result.renamed = await renamed(root);
  if (want("overdue")) result.overdue = await overdue(root);
  if (only?.includes("differential")) result.differential = await differential(root);
  result.ok = true;
  console.log(JSON.stringify(result, null, 2));
}

await main();
