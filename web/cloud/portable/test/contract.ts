// Runtime contract tests that need no server class: a small test-only object
// exercises the generation fence and construction atomicity in one process.
//   bun web/cloud/portable/test/contract.ts <empty dir>

import { exitWithParent } from "./watchdog";
import { registerWorkersShim } from "../workers-shim";
import { PortableActor, PortableWebSocket, type PortableState } from "../actor";
import { PortableD1, gatedD1 } from "../d1";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";

registerWorkersShim();
type Row = Record<string, any>;

function check(cond: unknown, what: string, evidence: unknown): void {
  if (!cond) throw new Error(`FAILED: ${what}: ${JSON.stringify(evidence)}`);
}
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};
/** The instance's outbound gate (older runtimes had none on the state: the actor's own, unbound). */
const gateOf = (state: PortableState, actor: PortableActor) =>
  typeof (state as { beforeOutbound?: unknown }).beforeOutbound === "function" ? (w: string) => state.beforeOutbound(w) : () => (actor as unknown as { beforeOutbound: () => void }).beforeOutbound();

async function generationFence(root: string): Promise<Row> {
  // (a lost transaction resets the object; the old instance's continuation then tries SQL, a D1 write and a frame)
  const dir = join(root, "fence");
  mkdirSync(dir, { recursive: true });
  const d1 = new PortableD1(join(dir, "d1.sqlite"));
  await d1.exec("CREATE TABLE IF NOT EXISTS effects (gen INTEGER, what TEXT)");
  const hold = deferred();
  const attempts: Row = {};
  const sent: unknown[] = [];
  let actor!: PortableActor;
  actor = new PortableActor({
    name: "probe:fence",
    file: join(dir, "objects", "probe.sqlite"),
    stateDir: join(dir, "state"),
    construct: (state) => {
      const sql = state.storage.sql;
      const D = gatedD1(d1, gateOf(state, actor));
      sql.exec("CREATE TABLE IF NOT EXISTS local (x TEXT)");
      return {
        gen: state.gen,
        async slow(ws: PortableWebSocket) {
          sql.exec("INSERT INTO local VALUES ('before')");
          await hold.promise;
          for (const [k, f] of Object.entries({
            sql: async () => sql.exec("INSERT INTO local VALUES ('after')"),
            d1: async () => D.prepare("INSERT INTO effects VALUES (?, 'old continuation')").bind(state.gen).run(),
            frame: async () => ws.send("old continuation"),
          })) {
            try {
              await f();
              attempts[k] = "ran";
            } catch (e) {
              attempts[k] = (e as Error).constructor.name + ": " + (e as Error).message.slice(0, 80);
            }
          }
        },
        ping() {
          sql.exec("SELECT 1");
          return "pong";
        },
      };
    },
  });
  await actor.open();
  const ws = new PortableWebSocket(actor, { send: (d) => sent.push(d), close: () => sent.push("close") });
  actor.stateObject.acceptWebSocket(ws);
  const old = actor.instance as Row;
  const slow = actor.submit("rpc", () => old.slow(ws)).then(() => "resolved", (e) => `rejected: ${(e as Error).constructor.name}`);
  await Bun.sleep(20);
  // (a statement opens the next transaction; SQLite then ends it, as it may on an error: the next statement finds it
  // gone and resets the object)
  void actor.submit("rpc", () => old.ping()).catch(() => null);
  actor.database.run("ROLLBACK");
  const ping = await actor.submit("rpc", () => old.ping()).then((v) => v, (e) => `rejected: ${(e as Error).constructor.name}`);
  for (let i = 0; i < 100 && actor.state !== "ready"; i++) await Bun.sleep(5);
  const genAfter = actor.generation;
  hold.resolve();
  const slowOutcome = await slow;
  await Bun.sleep(30);
  const effects = d1.db.query("SELECT count(*) AS n FROM effects").get() as Row;
  const local = (actor.database.query("SELECT x FROM local").all() as Row[]).map((r) => r.x);
  const framesAfterReset = sent.filter((m) => m === "old continuation");
  check(effects.n === 0, "no D1 effect from a retired instance", { effects, attempts });
  check(!local.includes("after"), "no SQL effect from a retired instance", local);
  check(framesAfterReset.length === 0, "no frame from a retired instance", sent);
  check(actor.state === "ready" && genAfter >= 1, "the object was reset and serves", actor.health());
  actor.close();
  return { resets: actor.metrics.resets, generation: genAfter, ping, slow: slowOutcome, oldContinuation: attempts, d1Effects: effects.n, local, frames: sent };
}

async function constructorBarrier(root: string): Promise<Row> {
  // (a constructor's blockConcurrencyWhile writes, awaits 20 ms, then throws: nothing it wrote may commit)
  const dir = join(root, "barrier");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "objects", "probe.sqlite");
  const actor = new PortableActor({
    name: "probe:barrier",
    file,
    stateDir: join(dir, "state"),
    construct: (state) => {
      state.blockConcurrencyWhile(async () => {
        state.storage.sql.exec("CREATE TABLE barrier_probe (x INTEGER)");
        state.storage.sql.exec("INSERT INTO barrier_probe VALUES (1)");
        await Bun.sleep(20);
        throw new Error("barrier fault (test)");
      });
      return {};
    },
  });
  await actor.open();
  const state = actor.state, reason = actor.reason;
  actor.close();
  const db = new Database(file, { readonly: true });
  const table = db.query("SELECT 1 FROM sqlite_master WHERE name = 'barrier_probe'").get();
  db.close();
  const markers = existsSync(join(dir, "state")) ? readdirSync(join(dir, "state")).filter((m) => m.startsWith("refused-")) : [];
  check(state === "refused" && markers.length === 1, "refused, durably", { state, reason, markers });
  check(!table, "the barrier's writes were rolled back", { table });
  return { state, reason, tableAfter: !!table, record: markers.length };
}

async function retiredBarrierNoNew(root: string): Promise<Row> {
  // (an old instance's barrier, still pending at a reset, must not block a new instance that set none)
  const dir = join(root, "retired-barrier-2");
  mkdirSync(dir, { recursive: true });
  const oldGate = deferred();
  const actor = new PortableActor({
    name: "probe:retired-barrier-2",
    file: join(dir, "objects", "probe.sqlite"),
    stateDir: join(dir, "state"),
    construct: (state) => {
      const sql = state.storage.sql;
      return { holdOld: () => state.blockConcurrencyWhile(() => oldGate.promise), ping: () => (sql.exec("SELECT 1"), "pong") };
    },
  });
  await actor.open();
  const first = actor.instance as Row;
  void actor.submit("rpc", () => { first.ping(); void first.holdOld(); return 1; }).catch(() => null);
  actor.database.run("ROLLBACK");
  try {
    first.ping();
  } catch {}
  for (let i = 0; i < 100 && actor.state !== "ready"; i++) await Bun.sleep(5);
  let answered = false;
  const p = actor.submit("rpc", () => (actor.instance as Row).ping()).then(() => (answered = true));
  await Bun.sleep(50);
  const whileOldPending = answered;
  oldGate.resolve();
  await p;
  actor.close();
  check(whileOldPending, "a new instance isn't blocked by a retired instance's barrier", { whileOldPending });
  return { answeredWhileOldBarrierPending: whileOldPending };
}

async function retiredBarrier(root: string): Promise<Row> {
  // (an old instance's blockConcurrencyWhile, still running at a reset, must not release the new instance's barrier)
  const dir = join(root, "retired-barrier");
  mkdirSync(dir, { recursive: true });
  const oldGate = deferred(), newGate = deferred();
  let built = 0;
  const actor = new PortableActor({
    name: "probe:retired-barrier",
    file: join(dir, "objects", "probe.sqlite"),
    stateDir: join(dir, "state"),
    construct: (state) => {
      built++;
      const sql = state.storage.sql;
      // (the second instance holds its own barrier until the test opens it)
      if (built === 2) state.blockConcurrencyWhile(() => newGate.promise);
      return {
        holdOld: () => state.blockConcurrencyWhile(() => oldGate.promise),
        ping: () => (sql.exec("SELECT 1"), "pong"),
      };
    },
  });
  await actor.open();
  const first = actor.instance as Row;
  // (an event opens a transaction and starts a barrier of the first instance; SQLite then ends the transaction)
  void actor.submit("rpc", () => { first.ping(); void first.holdOld(); return 1; }).catch(() => null);
  actor.database.run("ROLLBACK");
  // (the old instance's next statement finds no transaction: reset; the second instance's constructor sets its barrier)
  try {
    first.ping();
  } catch {}
  for (let i = 0; i < 100 && actor.state !== "ready"; i++) await Bun.sleep(5);
  oldGate.resolve();
  await Bun.sleep(20);
  let answered = false;
  const p = actor.submit("rpc", () => (actor.instance as Row).ping()).then(() => (answered = true));
  await Bun.sleep(50);
  const whileNewBarrier = answered;
  newGate.resolve();
  await p;
  actor.close();
  check(!whileNewBarrier, "an event waits for the new instance's barrier, whatever the old one's did", { whileNewBarrier });
  return { instances: built, answeredWhileNewBarrier: whileNewBarrier, answeredAfter: answered };
}

async function queuedClose(root: string): Promise<Row> {
  // (the class closes a socket while its write is uncommitted; the transaction is then lost: the application's close is
  // never published, and the runtime's 1013 reaches the socket exactly once)
  const dir = join(root, "queued-close");
  mkdirSync(dir, { recursive: true });
  const closes: unknown[][] = [], frames: unknown[] = [];
  const actor = new PortableActor({
    name: "probe:queued-close",
    file: join(dir, "objects", "probe.sqlite"),
    stateDir: join(dir, "state"),
    construct: (state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE IF NOT EXISTS local (x TEXT)");
      return {
        writeThenClose(ws: PortableWebSocket) {
          sql.exec("INSERT INTO local VALUES ('uncommitted')");
          ws.close(4000, "scheduled");
        },
        ping: () => (sql.exec("SELECT 1"), "pong"),
      };
    },
  });
  await actor.open();
  const ws = new PortableWebSocket(actor, { send: (d) => frames.push(d), close: (c, r) => closes.push([c, r]) });
  actor.stateObject.acceptWebSocket(ws);
  const first = actor.instance as Row;
  void actor.submit("rpc", () => first.writeThenClose(ws)).catch(() => null);
  actor.database.run("ROLLBACK");
  try {
    first.ping();
  } catch {}
  for (let i = 0; i < 100 && actor.state !== "ready"; i++) await Bun.sleep(5);
  await Bun.sleep(20);
  let lateSend = "sent";
  try {
    ws.send("old generation");
  } catch (e) {
    lateSend = (e as Error).message;
  }
  await Bun.sleep(20);
  const local = (actor.database.query("SELECT x FROM local").all() as Row[]).map((r) => r.x);
  actor.close();
  check(closes.length === 1 && closes[0][0] === 1013, "the socket closed exactly once, with 1013", closes);
  check(!closes.some((c) => c[0] === 4000), "the uncommitted application close was not published", closes);
  check(frames.length === 0 && lateSend !== "sent", "nothing from the old generation afterwards", { frames, lateSend });
  check(local.length === 0, "the write was lost with its transaction", local);
  return { closes, frames, lateSend, readyState: ws.readyState, generation: actor.generation };
}

async function outboundCommitted(root: string): Promise<Row> {
  // (A writes, then calls B by stub, and fetches a server: when each call arrives, A's write is already committed,
  // read from A's database file by a separate connection)
  const { PortableRuntime } = await import("../runtime");
  const { installFetchGate } = await import("../actor");
  installFetchGate();
  const dir = join(root, "outbound");
  mkdirSync(dir, { recursive: true });
  let rt!: InstanceType<typeof PortableRuntime>;
  const seenByB: unknown[] = [], seenByFetch: unknown[] = [];
  const readA = (tag: string) => {
    const f = rt.file("A", "a");
    const db = new Database(f, { readonly: true });
    try {
      return (db.query("SELECT count(*) AS n FROM t WHERE tag = ?").get(tag) as Row).n;
    } finally {
      db.close();
    }
  };
  const web = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => (seenByFetch.push(readA(new URL(req.url).searchParams.get("tag")!)), new Response("ok")) });
  rt = new PortableRuntime({
    dataDir: dir,
    stateDir: join(dir, "state"),
    classes: {
      A: {
        construct: (state) => {
          const B = rt.namespace("B", state);
          state.storage.sql.exec("CREATE TABLE IF NOT EXISTS t (tag TEXT)");
          return {
            async go(tag: string) {
              state.storage.sql.exec("INSERT INTO t VALUES (?)", tag + "-rpc");
              await (B.get(B.idFromName("b")) as Row).check(tag + "-rpc");
              state.storage.sql.exec("INSERT INTO t VALUES (?)", tag + "-fetch");
              await fetch(`http://127.0.0.1:${web.port}/?tag=${tag}-fetch`);
              return "done";
            },
          };
        },
      },
      B: { construct: () => ({ check: (tag: string) => (seenByB.push(readA(tag)), true) }) },
    },
  });
  const a = await rt.get("A", "a");
  for (const tag of ["x", "y", "z"]) await a.submit("rpc", () => (a.instance as Row).go(tag));
  web.stop(true);
  rt.close();
  check(seenByB.every((n) => n === 1), "an RPC arrives after the caller's earlier write committed", seenByB);
  check(seenByFetch.every((n) => n === 1), "a fetch leaves after the caller's earlier write committed", seenByFetch);
  return { rpc: seenByB, fetch: seenByFetch };
}

async function outboundNotOnFailedCommit(root: string): Promise<Row> {
  // (A writes and fetches a server, in a child whose fsync fails for A's files: with the gate, the commit before the
  // fetch fails and the request never leaves; A is refused)
  const { spawnSync, spawn } = await import("node:child_process");
  const dir = join(root, "outbound-fail");
  mkdirSync(dir, { recursive: true });
  const shim = join(root, "fsync-fail.so");
  const cc = spawnSync("cc", ["-shared", "-fPIC", "-O2", "-o", shim, join(import.meta.dir, "fsync-fail.c"), "-ldl"], { encoding: "utf8" });
  if (cc.status !== 0) throw new Error("building the fsync shim failed: " + cc.stderr);
  const arrived: string[] = [];
  const web = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => (arrived.push(new URL(req.url).search), new Response("ok")) });
  const trigger = join(root, "fail-now");
  const child = spawn(process.execPath, [import.meta.path, "--outbound-child", dir, String(web.port), trigger], { env: { ...process.env, LD_PRELOAD: shim, SB_FSYNC_FAIL_FILE: trigger, SB_FSYNC_FAIL_MATCH: "/objects/A/" }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout!.on("data", (d) => (out += String(d)));
  await new Promise((r) => child.once("exit", r));
  await Bun.sleep(100);
  web.stop(true);
  const result = JSON.parse(out.trim().split("\n").at(-1) ?? "{}") as Row;
  check(result.before === "ok" && arrived.includes("?n=before"), "a fetch after a good commit arrives", { result, arrived });
  check(!arrived.includes("?n=after") && /refused/.test(result.after ?? ""), "a fetch whose caller's commit fails never leaves", { result, arrived });
  return { arrived, child: result };
}

async function resultOnFailedCommit(root: string): Promise<Row> {
  // (an event writes and returns: its result waits on the commit; the commit fails (fsync EIO for the object's
  // files): the caller is rejected at once with the refusal, never left waiting)
  const { spawnSync, spawn } = await import("node:child_process");
  const dir = join(root, "result-fail");
  mkdirSync(dir, { recursive: true });
  const shim = join(root, "fsync-fail.so");
  const cc = spawnSync("cc", ["-shared", "-fPIC", "-O2", "-o", shim, join(import.meta.dir, "fsync-fail.c"), "-ldl"], { encoding: "utf8" });
  if (cc.status !== 0) throw new Error("building the fsync shim failed: " + cc.stderr);
  const trigger = join(root, "result-fail-now");
  const child = spawn(process.execPath, [import.meta.path, "--result-child", dir, trigger], { env: { ...process.env, LD_PRELOAD: shim, SB_FSYNC_FAIL_FILE: trigger, SB_FSYNC_FAIL_MATCH: "/objects/A/" }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout!.on("data", (d) => (out += String(d)));
  const exited = await Promise.race([new Promise((r) => child.once("exit", () => r(true))), Bun.sleep(15_000).then(() => false)]);
  if (!exited) child.kill("SIGKILL");
  const result = JSON.parse(out.trim().split("\n").at(-1) || "{}") as Row;
  check(exited && /refused/.test(result.outcome ?? "") && result.ms < 5000, "a result waiting on a failed commit is rejected with the refusal, at once", { exited, result });
  return result;
}

if (process.argv[2] === "--result-child") {
  exitWithParent();
  const [dir, trigger] = process.argv.slice(3);
  const { PortableRuntime } = await import("../runtime");
  const { writeFileSync } = await import("node:fs");
  const rt = new PortableRuntime({
    dataDir: dir,
    stateDir: join(dir, "state"),
    classes: { A: { construct: (state) => ({ write: () => (state.storage.sql.exec("CREATE TABLE IF NOT EXISTS t (x)"), state.storage.sql.exec("INSERT INTO t VALUES (1)"), "written") }) } },
  });
  const a = await rt.get("A", "a");
  writeFileSync(trigger, "");
  const t0 = performance.now();
  const outcome = await a.submit("rpc", () => (a.instance as Row).write()).then((v) => String(v), (e) => `refused: ${(e as Error).message.slice(0, 80)}`);
  console.log(JSON.stringify({ outcome, ms: Math.round(performance.now() - t0) }));
  process.exit(0);
}

if (process.argv[2] === "--outbound-child") {
  exitWithParent();
  const [dir, port, trigger] = process.argv.slice(3);
  const { PortableRuntime } = await import("../runtime");
  const { installFetchGate } = await import("../actor");
  const { writeFileSync } = await import("node:fs");
  installFetchGate();
  const rt = new PortableRuntime({
    dataDir: dir,
    stateDir: join(dir, "state"),
    classes: {
      A: {
        construct: (state) => {
          state.storage.sql.exec("CREATE TABLE IF NOT EXISTS t (n TEXT)");
          return {
            async go(n: string) {
              state.storage.sql.exec("INSERT INTO t VALUES (?)", n);
              await fetch(`http://127.0.0.1:${port}/?n=${n}`);
              return "ok";
            },
          };
        },
      },
    },
  } as never);
  const a = await rt.get("A", "a");
  const run = (n: string) => a.submit("rpc", () => (a.instance as Row).go(n)).then((v) => String(v), (e) => `refused: ${(e as Error).message.slice(0, 80)}`);
  const before = await run("before");
  writeFileSync(trigger, "");
  const after = await run("after");
  console.log(JSON.stringify({ before, after, state: a.state }));
  process.exit(0);
}

const root = process.argv[2] ?? "/tmp/sagebrush-portable-contract";
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
const only = process.argv[3]?.split(",");
const want = (k: string) => !only || only.includes(k);
const result: Row = { bun: Bun.version };
if (want("fence")) result.generationFence = await generationFence(root);
if (want("barrier")) result.constructorBarrier = await constructorBarrier(root);
if (want("retired")) result.retiredBarrier = await retiredBarrier(root);
if (want("retired2")) result.retiredBarrierNoNew = await retiredBarrierNoNew(root);
if (want("close")) result.queuedClose = await queuedClose(root);
if (want("outbound")) {
  result.outboundCommitted = await outboundCommitted(root);
  result.outboundNotOnFailedCommit = await outboundNotOnFailedCommit(root);
}
if (want("awaiting")) result.resultOnFailedCommit = await resultOnFailedCommit(root);
result.ok = true;
console.log(JSON.stringify(result, null, 2));
