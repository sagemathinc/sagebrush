// The site's disk gate (disk-gate.ts): armed before the first write after idle, cleared after idle; a failure to arm
// stops the write; a disk error stops the whole site (no read served, no database closed, the -wal untouched).  A
// restart in the same boot: refused after a disk error; after a kill, only once the disk equals the cache in every file
// (disk-compare.ts).  After a reboot every database is checked first.
//
//   scripts/with-core.sh -- bun web/cloud/portable/test/disk-gate.ts <run-dir>
//
// The record's own write, fsync and rename failures are real: a directory in the way of the temp file or the record,
// and the fsync shim (fsync-fail.c, LD_PRELOAD) in a child process.  SQLite's I/O and full-disk errors are thrown by the
// gate's test seam where a statement or a bucket write would raise them.
import { Database } from "bun:sqlite";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { exitWithParent } from "./watchdog";
import { compareSince, compareWithDisk as compareAsHere, type Compared, filesToCompare, type ToCompare, tryRoots, type CompareSeams } from "../disk-compare";
import { databasesUnder, ownLostFound, DiskGate, DiskPoisoned, emptyLog, type GateTestHooks, integrityCheck, keepStopped, readRecord, recovery, setGate, freshSite, openDatabase, syncNew } from "../disk-gate";
import { PortableD1 } from "../d1";
import { PortableDiskBucket } from "../r2-disk";
import { PortableRuntime } from "../runtime";
import { FileLedgers } from "../../store/ledger-disk";

let count = 0, failures = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) failures++;
  console.log(`${c ? "ok  " : "FAIL"} ${what}`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rows = (file: string, sql: string) => {
  const d = new Database(file, { readonly: true });
  try {
    return d.query(sql).all() as Record<string, unknown>[];
  } finally {
    d.close();
  }
};
const SELF = import.meta.path;
const CLI = join(import.meta.dir, "..", "cli.ts");
const cli = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 120_000, env: { ...process.env, ...env } });

// ------------------------------------------------------------------ children

/** child: a gate and one database; a write; then the case's ending */
async function child(mode: string, dir: string): Promise<void> {
  exitWithParent();
  if (mode === "wal-frames") {
    // (no gate here: a raw connection, as a killed server left it)
    // (frames left in share.sqlite's WAL, as a killed server leaves them: written, then SIGKILL, never checkpointed)
    const raw = new Database(join(dir, "data", "share.sqlite"));
    raw.run("CREATE TABLE IF NOT EXISTS gate_probe (x)");
    for (let i = 0; i < 50; i++) raw.run("INSERT INTO gate_probe VALUES (randomblob(1000))");
    (globalThis as { keep?: unknown }).keep = raw;
    process.kill(process.pid, "SIGKILL");
  }
  if (mode === "half-made") {
    // (killed in a transaction of a database that has no write-ahead log yet: its undo journal is left beside it)
    const raw = new Database(join(dir, "data", "new.sqlite"), { create: true });
    raw.run("PRAGMA cache_size = 2");
    raw.run("BEGIN");
    raw.run("CREATE TABLE t (x)");
    for (let i = 0; i < 100; i++) raw.run("INSERT INTO t VALUES (randomblob(3000))");
    process.kill(process.pid, "SIGKILL");
  }
  const state = join(dir, "state");
  const hooks: GateTestHooks = {};
  const g = new DiskGate(state, hooks);
  setGate(g);
  const db = g.open(join(dir, "data", "c.sqlite"));
  db.run("PRAGMA journal_mode=WAL");
  db.run("PRAGMA synchronous=FULL");
  db.run("CREATE TABLE IF NOT EXISTS t (x)");
  if (mode === "short-write") {
    // (under a file size limit, SIGXFSZ ignored: the write that crosses it stores a part and says so by its count
    // alone, as on a disk with room for a part; only the next one fails)
    const b = new PortableDiskBucket(join(dir, "bucket"));
    await b.put("small", "fits");
    const threw = await b.put("big", new Uint8Array(1_500_000).fill(7)).then(() => null, (e) => String((e as Error).message));
    process.stdout.write(JSON.stringify({ threw, poisoned: g.poisoned, record: readRecord(state)?.state }) + "\n");
    process.kill(process.pid, "SIGKILL");
  }
  if (mode === "arm-fail") {
    // (idle first, so the next statement arms; then every fsync of the record fails (LD_PRELOAD): arming fails, so the
    // INSERT must not run; the poison record can't be made durable either, so the process must stop at once)
    await sleep(2300);
    process.stdout.write(JSON.stringify({ before: readRecord(state)?.state }) + "\n");
    writeFileSync(process.env.SB_FSYNC_FAIL_FILE!, "");
    try {
      db.run("INSERT INTO t VALUES ('after-arm-failure')");
    } catch {}
    process.stdout.write(JSON.stringify({ survived: true }) + "\n");
    await new Promise(() => {});
  }
  if (mode === "left-alone") {
    // (errors nobody waits for, on the stopped site: a promise left alone and a timer's throw; then one that isn't the
    // stopped site's)
    keepStopped(g);
    g.poison("an injected disk error (test)", Object.assign(new Error("disk I/O error"), { code: "SQLITE_IOERR" }));
    void (async () => db.run("INSERT INTO t VALUES (1)"))();
    setTimeout(() => db.run("INSERT INTO t VALUES (2)"));
    await sleep(300);
    process.stdout.write(JSON.stringify({ alive: true, state: readRecord(state)?.state }) + "\n");
    void Promise.reject(new Error("a bug, not the disk"));
    await sleep(300);
    process.stdout.write(JSON.stringify({ outlived: true }) + "\n");
    process.kill(process.pid, "SIGKILL");
  }
  if (mode === "left-alone-running") {
    keepStopped(g);
    setTimeout(() => { throw new Error("a bug, on a running site"); });
    await sleep(300);
    process.stdout.write(JSON.stringify({ outlived: true }) + "\n");
    process.kill(process.pid, "SIGKILL");
  }
  if (mode === "refused-object" || mode === "refused-object-running") {
    // (one object with several callbacks waiting, as a document's queued presence updates are: two timers and a promise
    // left alone; and one of an instance that was reset before.  Then a write meets a full disk, or, on the running
    // site, the object alone is refused)
    keepStopped(g);
    const { PortableActor } = await import("../actor");
    const open = async (name: string) => {
      const a = new PortableActor({ name, file: join(dir, "objects", name + ".sqlite"), stateDir: state, construct: (st) => (st.storage.sql.exec("CREATE TABLE IF NOT EXISTS t (x)"), {}) });
      await a.open();
      return a;
    };
    const a = await open("one"), b = await open("two"), of = a.stateObject, before = b.stateObject;
    const met: string[] = [];
    const read = (st: typeof of) => {
      try {
        st.storage.sql.exec("SELECT x FROM t");
        met.push("read");
      } catch (e) {
        met.push((e as Error).constructor.name);
        throw e;
      }
    };
    if (mode === "refused-object-running") {
      setTimeout(() => read(of), 100);
      a.refuse("refused alone (test)");
      await sleep(300);
      process.stdout.write(JSON.stringify({ outlived: true }) + "\n");
      process.kill(process.pid, "SIGKILL");
    }
    (b as unknown as { reset(why: string): void }).reset("a reset (test)");
    await sleep(100);
    for (const ms of [100, 101]) setTimeout(() => read(of), ms);
    void sleep(102).then(() => read(of));
    setTimeout(() => read(before), 103);
    hooks.fault = (_, sql) => {
      if (sql?.startsWith("INSERT")) throw Object.assign(new Error("database or disk is full"), { code: "SQLITE_FULL" });
    };
    const write = await a.submit("write", () => void of.storage.sql.exec("INSERT INTO t VALUES (1)")).then(() => "written", (e) => (e as Error).constructor.name);
    await sleep(400);
    process.stdout.write(JSON.stringify({ alive: true, write, met, objects: [a.state, b.state], state: readRecord(state)?.state }) + "\n");
    void Promise.reject(new Error("a bug, not the disk"));
    await sleep(300);
    process.stdout.write(JSON.stringify({ outlived: true }) + "\n");
    process.kill(process.pid, "SIGKILL");
  }
  if (mode === "sigkill-armed") {
    db.run("INSERT INTO t VALUES ('armed')");
    process.stdout.write(JSON.stringify({ armed: readRecord(state)?.state }) + "\n");
    process.kill(process.pid, "SIGKILL");
  }
  if (mode === "barrier-order") {
    // (an object whose file exists, opened on a clean, idle site: its open barrier fsyncs that file; the record must
    // be armed (its fsync in the trace) before that)
    await sleep(2300);
    const { PortableActor } = await import("../actor");
    const f = join(dir, "objects", "o.sqlite");
    mkdirSync(dirname(f), { recursive: true });
    { const raw = new Database(f, { create: true }); raw.run("PRAGMA journal_mode=WAL"); raw.run("CREATE TABLE IF NOT EXISTS t (x)"); raw.close(); }
    writeFileSync(process.env.SB_FSYNC_TRACE_FILE!, "");
    const a = new PortableActor({ name: "o", file: f, stateDir: state, construct: () => ({}) });
    await a.open();
    process.stdout.write(JSON.stringify({ opened: a.state }) + "\n");
    process.exit(0);
  }
  if (mode === "poison-exit") {
    // (a checkpoint first, so the database file's size is the baseline; then writes that stay in the WAL)
    db.run("PRAGMA wal_checkpoint(TRUNCATE)");
    for (let i = 0; i < 200; i++) db.run("INSERT INTO t VALUES (randomblob(1000))");
    g.poison("an injected disk error (test)", Object.assign(new Error("disk I/O error"), { code: "SQLITE_IOERR_FSYNC" }));
    process.stdout.write(JSON.stringify({ poisoned: g.poisoned }) + "\n");
    // (a shutdown after a disk error: SIGKILL, never an exit that would close and checkpoint)
    g.closeAll();
    await new Promise(() => {});
  }
}

function runChild(mode: string, dir: string, env: Record<string, string> = {}): Promise<{ out: string; code: number | null; signal: string | null }> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [SELF, "--child", mode, dir], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
    let out = "";
    p.stdout!.on("data", (d) => {
      out += d;
      if (/"survived"/.test(out)) p.kill("SIGKILL");
    });
    p.stderr!.on("data", (d) => (out += d));
    p.once("exit", (code, signal) => resolve({ out, code, signal }));
  });
}

// ------------------------------------------------------------------ cases

async function leftAlone(root: string) {
  const dir = (n: string) => {
    const d = join(root, n);
    mkdirSync(join(d, "data"), { recursive: true });
    freshSite(join(d, "state"));
    return d;
  };
  const a = await runChild("left-alone", dir("left-alone"));
  ok(/"alive":true,"state":"poisoned"/.test(a.out), `work in the background that meets the stopped site doesn't end the process (${a.out.slice(-200)})`);
  ok(/a bug, not the disk/.test(a.out) && !/"outlived"/.test(a.out) && a.signal === "SIGKILL", `…another error does, with no database closed (${a.code} ${a.signal})`);
  const b = await runChild("left-alone-running", dir("left-alone-running"));
  ok(/a bug, on a running site/.test(b.out) && !/"outlived"/.test(b.out) && b.code === 1, `on a running site an error left to itself is printed and ends the process (${b.code} ${b.signal})`);
  const c = await runChild("refused-object", dir("refused-object"));
  ok(/"alive":true,"write":"DiskPoisoned"/.test(c.out) && /"objects":\["refused","ready"\],"state":"poisoned"/.test(c.out), `several callbacks waiting on one object when a write meets a full disk: none of them ends the process (${c.out.slice(-300)})`);
  ok((c.out.match(/"ActorRefused"/g)?.length ?? 0) >= 2 && /"ActorRetry"\]/.test(c.out), "…refused by the object itself, once it is refused, and by an instance that was reset");
  ok(/a bug, not the disk/.test(c.out) && !/"outlived"/.test(c.out) && c.signal === "SIGKILL", `…another error does (${c.code} ${c.signal})`);
  const d = await runChild("refused-object-running", dir("refused-object-running"));
  ok(/one is refused: refused alone/.test(d.out) && !/"outlived"/.test(d.out) && d.code === 1, `on a running site a refused object's callback is printed and ends the process, as before (${d.code} ${d.signal})`);
}

async function armAndClear(root: string) {
  const dir = join(root, "arm-clear"), state = join(dir, "state");
  mkdirSync(dir, { recursive: true });
  freshSite(state);
  const g = new DiskGate(state);
  setGate(g);
  ok(readRecord(state)?.state === "clean", "a fresh site's record: clean");
  const db = g.open(join(dir, "a.sqlite"));
  ok(readRecord(state)?.state === "armed" && g.metrics.arms === 1, "opening a database read-write arms the record first (the open may create files)");
  await sleep(2300);
  ok(readRecord(state)?.state === "clean", "…cleared after idle");
  db.run("CREATE TABLE t (x)");
  ok(readRecord(state)?.state === "armed" && g.metrics.arms === 2, "the first statement after idle armed the record before it ran");
  db.run("INSERT INTO t VALUES (1)");
  db.query("SELECT * FROM t").all();
  ok(g.metrics.arms === 2, "statements while armed don't arm again");
  db.run("BEGIN");
  db.run("INSERT INTO t VALUES (2)");
  await sleep(2300);
  ok(readRecord(state)?.state === "armed", "an open transaction keeps the record armed past the idle time");
  db.run("COMMIT");
  await sleep(2300);
  ok(readRecord(state)?.state === "clean" && g.metrics.clears === 2, "cleared after 2 s with no statement and no open transaction");
  setGate(null);
}

async function armFailures(root: string, shim: string) {
  // (each: the record can't be armed; the statement never runs; the site stops)
  for (const how of ["write", "rename"] as const) {
    const dir = join(root, `arm-${how}`), state = join(dir, "state");
    mkdirSync(state, { recursive: true });
    freshSite(state);
    let killed = "";
    const g = new DiskGate(state, { kill: (why) => void (killed = why) });
    setGate(g);
    const file = join(dir, "a.sqlite");
    const db = g.open(file);
    // (the open armed the record: idle first, so the statement below has to arm it again)
    await sleep(2300);
    // (a directory where the record's temp file (write) or the record itself (rename) would go)
    if (how === "write") mkdirSync(join(state, "disk-state.json.tmp"));
    else {
      rmSync(join(state, "disk-state.json"));
      mkdirSync(join(state, "disk-state.json"));
    }
    let threw: unknown = null;
    try {
      db.run("CREATE TABLE t (x)");
    } catch (e) {
      threw = e;
    }
    ok(threw instanceof DiskPoisoned && g.poisoned, `the record's ${how} fails: the statement is refused and the site stops`);
    ok(rows(file, "SELECT count(*) AS n FROM sqlite_master")[0].n === 0, `…and the statement never ran (${how})`);
    // (the poison record can't be written either, the same way: the process ends at once)
    ok(/couldn't be recorded/.test(killed), `…and with no record possible, the process stops at once (${how})`);
    setGate(null);
  }
  {
    const dir = join(root, "arm-fsync"), state = join(dir, "state");
    mkdirSync(state, { recursive: true });
    freshSite(state);
    const trigger = join(root, "arm-fsync-now");
    const r = await runChild("arm-fail", dir, { LD_PRELOAD: shim, SB_FSYNC_FAIL_FILE: trigger, SB_FSYNC_FAIL_MATCH: "disk-state.json" });
    rmSync(trigger, { force: true });
    ok(/"before":"clean"/.test(r.out) && r.signal === "SIGKILL" && !/"survived"/.test(r.out) && /couldn't be recorded/.test(r.out), "the record's fsync fails (EIO): arming fails, and with no record possible the process stops at once");
    ok(rows(join(dir, "data", "c.sqlite"), "SELECT count(*) AS n FROM t")[0].n === 0, "…and the statement never ran (fsync)");
    ok(readRecord(state)?.state === "clean", "…the record still says clean: nothing was written, so nothing is unknown");
  }
}

async function poisonServesNothing(root: string) {
  // (a whole site: a D1 statement fails with SQLITE_IOERR; then nothing is served on either origin, and no read runs)
  const dir = join(root, "poison-site"), state = join(dir, "state");
  mkdirSync(dir, { recursive: true });
  freshSite(state);
  let fault: string | null = null;
  const g = new DiskGate(state, {
    fault: (where, sql) => {
      if (fault && where === "statement" && sql && sql.includes(fault)) throw Object.assign(new Error("disk I/O error (test)"), { code: "SQLITE_IOERR_WRITE", errno: 778 });
    },
  });
  setGate(g);
  const { startSyncServer } = await import("../sync-server");
  const s = await startSyncServer({
    dataDir: join(dir, "data"), stateDir: state, bucket: new PortableDiskBucket(join(dir, "bucket")),
    vars: { SESSION_KEY: "disk-gate-test-session-key-0123456789", SHARE_DEV: "1", DEV_AUTH_TOKEN: "t" }, port: 0,
  });
  const before = await fetch(s.url + "/api/share/me");
  ok(before.status !== 503, `before the fault the site answers (${before.status})`);
  await s.d1.prepare("CREATE TABLE IF NOT EXISTS probe (x)").run();
  fault = "INSERT INTO probe";
  let threw: unknown = null;
  try {
    await s.d1.prepare("INSERT INTO probe VALUES (1)").run();
  } catch (e) {
    threw = e;
  }
  const rec = readRecord(state);
  ok(g.poisoned && rec?.state === "poisoned" && /disk I\/O error/.test(rec.reason ?? ""), "an I/O error on a D1 write stops the site, recorded durably");
  ok(!!threw, "the failing write fails");
  fault = null;
  const after = await fetch(s.url + "/api/share/me");
  const asset = await fetch(s.url + "/");
  ok(after.status === 503 && asset.status === 503, `after it every request is refused, any path (${after.status}, ${asset.status})`);
  let read = "";
  try {
    s.d1.db.query("SELECT count(*) FROM probe").get();
  } catch (e) {
    read = (e as Error).constructor.name;
  }
  ok(read === "DiskPoisoned", "a direct read of the database is refused too");
  ok(g.held.length > 0 && g.held.every((d) => { try { d.query("SELECT 1").get(); return true; } catch { return false; } }), "every database is still open (never closed after the error)");
  s.server.stop(true);
  setGate(null);
}

async function fullDisk(root: string) {
  // (ENOSPC on a bucket write: the reserve given back, then the record written; the site stopped)
  const dir = join(root, "enospc"), state = join(dir, "state");
  mkdirSync(dir, { recursive: true });
  freshSite(state);
  ok(existsSync(join(state, "reserve")) && statSync(join(state, "reserve")).size === 1 << 20, "a fresh site has its 1 MiB reserve");
  let full = false;
  const g = new DiskGate(state, { fault: (where) => { if (full && where === "bucket") throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" }); } });
  setGate(g);
  const b = new PortableDiskBucket(join(dir, "bucket"));
  await b.put("first", "bytes");
  full = true;
  let threw: unknown = null;
  try {
    await b.put("second", "more bytes");
  } catch (e) {
    threw = e;
  }
  const rec = readRecord(state);
  ok(threw instanceof DiskPoisoned && g.poisoned && rec?.state === "poisoned" && /no space/.test(rec.reason ?? ""), "ENOSPC on a bucket write stops the site, recorded");
  ok(!existsSync(join(state, "reserve")), "…the reserve given back first");
  let read = "";
  try {
    await b.get("first");
  } catch (e) {
    read = (e as Error).constructor.name;
  }
  ok(read === "DiskPoisoned", "…and a read of an object already there is refused");
  // (SQLITE_FULL is the same class: classified as the disk's)
  const { isDiskError } = await import("../disk-gate");
  ok(isDiskError(Object.assign(new Error("database or disk is full"), { code: "SQLITE_FULL", errno: 13 })) && isDiskError({ code: "EDQUOT" }) && !isDiskError(Object.assign(new Error("UNIQUE"), { code: "SQLITE_CONSTRAINT_UNIQUE", errno: 2067 })), "SQLITE_FULL and EDQUOT are disk errors; a constraint isn't");
  setGate(null);
}

async function bucketFaults(root: string) {
  // (every filesystem operation of the bucket goes through the gate: an EIO in any of them stops the site, recorded,
  // and the bucket's reads are refused after it)
  const eio = () => Object.assign(new Error("i/o error (test)"), { code: "EIO", syscall: "unlink" });
  const cases: Array<[string, (b: PortableDiskBucket, dir: string) => Promise<unknown>]> = [
    ["delete-rm", async (b) => b.delete("k1")],
    ["rm-old", async (b) => b.put("k1", "replaced bytes")],
    ["sweep-rm", async (b, dir) => (writeFileSync(join(dir, "bucket", "data", `${"0".repeat(32)}.tmp`), "x"), b.sweep())],
    ["sweep-readdir", async (b) => b.sweep()],
    ["sweep-sync", async (b) => b.sweep()],
    ["read", async (b) => { const o = (await b.get("k1")) as { body: ReadableStream } | null; return new Response(o!.body).arrayBuffer(); }],
  ];
  for (const [op, act] of cases) {
    const dir = join(root, `bucket-${op}`), state = join(dir, "state");
    mkdirSync(dir, { recursive: true });
    freshSite(state);
    let armed = false;
    const g = new DiskGate(state, { fault: (where, what) => { if (armed && where === "bucket" && what?.startsWith(op)) throw eio(); } });
    setGate(g);
    const b = new PortableDiskBucket(join(dir, "bucket"));
    await b.put("k1", "first bytes");
    armed = true;
    let threw: unknown = null;
    try {
      await act(b, dir);
    } catch (e) {
      threw = e;
    }
    armed = false;
    let after = "";
    try {
      await b.head("k1");
    } catch (e) {
      after = (e as Error).constructor.name;
    }
    ok(!!threw && g.poisoned && readRecord(state)?.state === "poisoned" && after === "DiskPoisoned", `an EIO in the bucket's ${op}: the site stops, recorded, and the bucket's reads are refused after it`);
    setGate(null);
  }
}

async function shortWrite(root: string) {
  const dir = join(root, "short-write"), state = join(dir, "state");
  mkdirSync(join(dir, "data"), { recursive: true });
  freshSite(state);
  const p = spawnSync("bash", ["-c", `trap '' XFSZ; ulimit -f 1024; exec "$@"`, "-", process.execPath, SELF, "--child", "short-write", dir], { encoding: "utf8", timeout: 60_000 });
  const got = JSON.parse(p.stdout.trim() || "null") as { threw: string | null; poisoned: boolean; record: string } | null;
  const raw = new Database(join(dir, "bucket", "index.sqlite"));
  const kept = (raw.query("SELECT id, size FROM objects").all() as { id: string; size: number }[]).map((o) => [o.size, statSync(join(dir, "bucket", "data", o.id)).size]);
  raw.close();
  ok(!!got?.threw && got.poisoned && got.record === "poisoned", `a write the disk took only a part of: the put fails and the site stops, recorded (${JSON.stringify(got)} ${p.stderr.slice(-200)})`);
  ok(JSON.stringify(kept) === "[[4,4]]", `…and the index has no object whose file is short: [size, on the disk] ${JSON.stringify(kept)}`);
}

async function bodyReadRace(root: string) {
  // (a body read waiting on the disk while another read stops the site: when its bytes arrive they aren't served.
  // The source is a stream whose read this test releases by hand)
  const { guardedBody } = await import("../r2-disk");
  for (const poisonFirst of [true, false]) {
    const dir = join(root, `race-${poisonFirst}`), state = join(dir, "state");
    mkdirSync(dir, { recursive: true });
    freshSite(state);
    const g = new DiskGate(state);
    setGate(g);
    let release!: () => void;
    const source = new ReadableStream<Uint8Array>({
      pull: (c) => new Promise<void>((done) => (release = () => (c.enqueue(new TextEncoder().encode("bytes read before the error")), done()))),
    });
    const reader = guardedBody("k", source).getReader();
    const pending = reader.read().then((x) => ({ value: x.value ? new TextDecoder().decode(x.value) : null }), (e) => ({ error: (e as Error).constructor.name }));
    await sleep(50);
    if (poisonFirst) g.poison("another read failed (test)", Object.assign(new Error("i/o error"), { code: "EIO" }));
    release();
    const got = await pending;
    if (poisonFirst) ok("error" in got && got.error === "DiskPoisoned", `a body read pending when another read stops the site: no bytes served (${JSON.stringify(got)})`);
    else ok("value" in got && got.value === "bytes read before the error", "…and the same read, with the site running, delivers its bytes (control)");
    setGate(null);
  }
}

/** A bucket's file that isn't what was stored: never served, not its good part either, and the site stops */
async function damagedFiles(root: string) {
  const { guardedBody } = await import("../r2-disk");
  const site = (name: string) => {
    const dir = join(root, "damaged-" + name), state = join(dir, "state");
    mkdirSync(dir, { recursive: true });
    freshSite(state);
    const g = new DiskGate(state);
    setGate(g);
    return { dir, g, stopped: () => g.poisoned && readRecord(state)?.state === "poisoned" };
  };
  const text = async (b: PortableDiskBucket, key: string, opts = {}) => {
    try { return await new Response(((await b.get(key, opts)) as unknown as { body: ReadableStream<Uint8Array> }).body).text(); }
    catch (e) { return (e as Error).constructor.name; }
  };
  const range = { range: { offset: 1, length: 2 } };
  const damage: Record<string, (f: string) => void> = {
    emptied: (f) => writeFileSync(f, ""), cut: (f) => writeFileSync(f, "ABCD"), longer: (f) => writeFileSync(f, "ABCDEx"), missing: (f) => rmSync(f),
    // (root reads any file: there it is a folder in its place)
    unreadable: (f) => { if (process.getuid?.() !== 0) return chmodSync(f, 0o000); rmSync(f); mkdirSync(f); },
  };
  const wrong: string[] = [];
  let tried = 0;
  for (const sealed of [false, true]) for (const [what, harm] of Object.entries(damage)) for (const opts of [{}, range]) {
    const s = site(`${what}-${sealed}-${"range" in opts}`), at = join(s.dir, "b");
    let b = new PortableDiskBucket(at);
    await b.put("k", "ABCDE");
    await b.put("good", "fine");
    const file = join(at, "data", (b as unknown as { row(k: string): { id: string } }).row("k").id);
    if (sealed) b.seal(), (b = new PortableDiskBucket(at, { readonly: true }));
    const before = await text(b, "k", opts);
    harm(file);
    const got = await text(b, "k", opts), next = await text(b, "good");
    tried++;
    if (before !== ("range" in opts ? "BC" : "ABCDE") || got !== "DiskPoisoned" || next !== "DiskPoisoned" || !s.stopped() || !/bucket read \(k\)/.test(s.g.reason)) wrong.push(`${what} ${sealed ? "sealed" : "writable"} ${JSON.stringify(opts)}: ${before}, ${got}, ${next}, ${s.g.reason}`);
    if (existsSync(file)) chmodSync(file, 0o700);
  }
  ok(tried === 20 && wrong.length === 0, `a stored file emptied, cut, longer, missing or unreadable, read whole or in part: nothing of it served, and the site stops (${tried} cases) ${wrong.join("; ")}`);
  {
    const s = site("none"), b = new PortableDiskBucket(join(s.dir, "b"));
    await b.put("empty", "");
    await b.put("k", "ABCDE");
    const got = [await text(b, "empty"), await text(b, "k", { range: { offset: 5 } }), await text(b, "k", { range: { offset: 3, length: 9 } }), await text(b, "k", { range: { suffix: 2 } })];
    ok(JSON.stringify(got) === '["","","DE","DE"]' && !s.g.poisoned, `…an empty one, and parts at its end, are what they are (${JSON.stringify(got)} ${s.g.reason})`);
  }
  // (changed after get() gave it, before it is read: a part of it too; deleted or put again meanwhile is no damage)
  {
    const said: Record<string, string> = {};
    for (const [what, opts, change] of [["cut", range, (f) => writeFileSync(f, "ABC")], ["longer", range, (f) => writeFileSync(f, "ABCDEF")], ["longer, whole", {}, (f) => writeFileSync(f, "ABCDEF")],
      ["deleted", range, (_f, b) => b.delete("k")], ["put again", range, (_f, b) => b.put("k", "another")]] as [string, object, (f: string, b: PortableDiskBucket) => unknown][]) {
      const s = site("then-" + what), at = join(s.dir, "b"), b = new PortableDiskBucket(at);
      await b.put("k", "ABCDE");
      const o = (await b.get("k", opts)) as unknown as { body: ReadableStream<Uint8Array> };
      await change(join(at, "data", readdirSync(join(at, "data"))[0]), b);
      said[what] = await new Response(o.body).text().catch((e) => (e as Error).constructor.name) + (s.stopped() ? " stopped" : "");
    }
    ok(JSON.stringify(said) === JSON.stringify({ cut: "DiskPoisoned stopped", longer: "DiskPoisoned stopped", "longer, whole": "DiskPoisoned stopped", deleted: "BC", "put again": "BC" }), "a file changed after get() gave it, before its bytes are read: refused, a part of it too, and the site stops; deleted or put again meanwhile, it is read as it was: " + JSON.stringify(said));
  }
  // (cut or grown after it was opened, a read that fails with no reason, this process's own limits, and a reader who leaves)
  const parts = (...p: (number | (() => void))[]) => new ReadableStream<Uint8Array>({ pull(c) { const x = p.shift(); if (x === undefined) c.close(); else if (typeof x === "number") c.enqueue(new Uint8Array(x)); else x(); } }, { highWaterMark: 0 });
  const code = (c: string) => Object.assign(new Error(c), { code: c });
  const cases: [string, () => ReadableStream<Uint8Array>, string][] = [
    ["whole", () => parts(3, 2), "5"], ["cut", () => parts(3), "DiskPoisoned stopped"], ["grown", () => parts(3, 3), "DiskPoisoned stopped"],
    ["no reason", () => new ReadableStream({ pull: (c) => c.error() }), "DiskPoisoned stopped"], ["null", () => new ReadableStream({ pull: (c) => c.error(null) }), "DiskPoisoned stopped"],
    ["EIO", () => new ReadableStream({ pull: (c) => c.error(code("EIO")) }), "DiskPoisoned stopped"],
    ["EMFILE", () => new ReadableStream({ pull: (c) => c.error(code("EMFILE")) }), "Error"], ["ENOMEM", () => new ReadableStream({ pull: (c) => c.error(code("ENOMEM")) }), "Error"],
  ];
  const said: Record<string, string> = {};
  for (const [name, make] of cases) {
    const s = site("body-" + name);
    const got = await new Response(guardedBody("k", make(), 5)).arrayBuffer().then((x) => String(x.byteLength), (e) => (e as Error)?.constructor?.name ?? String(e));
    said[name] = got + (s.stopped() ? " stopped" : "");
  }
  ok(JSON.stringify(said) === JSON.stringify(Object.fromEntries(cases.map(([n, , w]) => [n, w]))), "a body that isn't as long as what was stored, or whose read fails, for a reason or none, stops the site; this process's own limits fail that read alone: " + JSON.stringify(said));
  {
    const s = site("left");
    let release!: () => void;
    const b = guardedBody("k", new ReadableStream<Uint8Array>({ pull: (c) => new Promise<void>((done) => (release = () => { try { c.close(); } catch {} done(); })) }), 5);
    await sleep(20);
    await b.cancel();
    release();
    await sleep(50);
    ok(!s.g.poisoned, `a reader who leaves has fewer bytes than were stored, and that is no damage (${s.g.reason})`);
  }
  setGate(null);
}

/** A folder that can't be looked at may hold a damaged database: never "all is well", never "a new site" */
function unseenFolders(root: string) {
  if (process.getuid?.() === 0) return ok(true, "(root looks into any folder: not tried)");
  const site = (name: string, folder: string, mode: number, record: boolean) => {
    const dir = join(root, "unseen-" + name), state = join(dir, "state"), data = join(dir, "data"), sub = folder ? join(data, folder) : data;
    mkdirSync(sub, { recursive: true });
    mkdirSync(state);
    writeFileSync(join(sub, "x.sqlite"), "not a database, though it should be one");
    if (record) writeFileSync(join(state, "disk-state.json"), JSON.stringify({ state: "armed", boot_id: "an-earlier-boot", at: "earlier" }));
    chmodSync(sub, mode);
    const r = recovery(state, [data, state], [], () => integrityCheck([data, state], []));
    chmodSync(sub, 0o700);
    return { ok: r.ok, said: r.ok ? r.note : r.message, state: readRecord(state)?.state };
  };
  for (const [name, folder, mode, re] of [["closed", "hosts", 0o100, /hosts can't be listed/], ["the data itself", "", 0o100, /data can't be listed/], ["names only", "hosts", 0o400, /x\.sqlite can't be looked at/]] as const) {
    const r = site(name, folder, mode, true);
    ok(!r.ok && re.test(r.said) && r.state === "armed", `after a reboot, a folder that can't be looked at (${name}): the site stays refused, and says which (${r.said.slice(0, 200)})`);
  }
  const none = site("no record", "hosts", 0o100, false);
  ok(!none.ok && /can't be listed/.test(none.said), `…and without a record it is no new site (${none.said.slice(0, 200)})`);
  const named = site("named", "lost+found", 0o000, true), unrecorded = site("named, no record", "lost+found", 0o000, false);
  ok(!named.ok && /lost\+found can't be listed/.test(named.said) && !unrecorded.ok, `…nor is one that is only named lost+found passed over (${named.said.slice(0, 200)})`);
  const on = (own: { uid: number; top: number }) => ownLostFound("/v/data/lost+found", (p) => ({ uid: p.endsWith("found") ? own.uid : 1000, dev: p === "/v" ? 1 : own.top }));
  ok(on({ uid: 0, top: 2 }) && !on({ uid: 0, top: 1 }) && !on({ uid: 1000, top: 2 }) && !ownLostFound("/v/data/hosts", () => ({ uid: 0, dev: 1 })), "a mounted disk's own is: root's, at the top of that disk");
}

async function killWhileArmed(root: string) {
  const dir = join(root, "sigkill"), state = join(dir, "state");
  mkdirSync(dir, { recursive: true });
  freshSite(state);
  const r = await runChild("sigkill-armed", dir);
  ok(r.signal === "SIGKILL" && /"armed":"armed"/.test(r.out), "a process killed right after arming");
  const dirs = [join(dir, "data"), state];
  ok(readRecord(state)?.state === "armed", "…leaves the record armed");
  let checked = 0;
  const check = () => (checked++, integrityCheck(dirs, []));
  const same = recovery(state, dirs, [], check);
  ok(!same.ok && /reboot/.test(same.message) && checked === 0, "a restart in the same boot is refused, nothing opened");
  process.env.SAGEBRUSH_TEST_BOOT_ID = crypto.randomUUID();
  const later = recovery(state, dirs, [], check);
  ok(later.ok && checked === 1 && readRecord(state)?.state === "clean", "after a reboot: every database checked, then clean");
  ok(rows(join(dir, "data", "c.sqlite"), "SELECT x FROM t").some((r) => r.x === "armed"), "…and the committed row is there");
  // (a damaged database: after a reboot the check names it, and the site stays refused)
  {
    const d2 = join(root, "damaged"), s2 = join(d2, "state");
    mkdirSync(join(d2, "data"), { recursive: true });
    const db = new Database(join(d2, "data", "x.sqlite"), { create: true });
    db.run("CREATE TABLE t (x)");
    for (let i = 0; i < 300; i++) db.run("INSERT INTO t VALUES (randomblob(500))");
    db.close();
    const f = join(d2, "data", "x.sqlite");
    const bytes = readFileSync(f);
    bytes.fill(0x5a, 4096 * 2, 4096 * 2 + 3000);
    writeFileSync(f, bytes);
    mkdirSync(s2, { recursive: true });
    writeFileSync(join(s2, "disk-state.json"), JSON.stringify({ state: "poisoned", boot_id: "an-earlier-boot", at: "earlier", reason: "test" }));
    const r2 = recovery(s2, [join(d2, "data"), s2], [], () => integrityCheck([join(d2, "data"), s2], []));
    ok(!r2.ok && /x\.sqlite/.test(r2.message) && readRecord(s2)?.state === "poisoned", "after a reboot a damaged database is named, and the site stays refused");
  }
  // (a database killed in its first write, PRAGMA journal_mode=WAL: its page written, the undo journal not yet removed. It
  // is taken back to before that, and the site is served.  The journal is one of another first write, all alike.  Beside
  // any other database SQLite would play it back too, and empty it: that one is named, and nothing of it is touched)
  {
    const made = join(root, "first-write"), old = join(made, "data", "new.sqlite-journal");
    mkdirSync(join(made, "data"), { recursive: true });
    const k = await runChild("half-made", made);
    const table = (d: Database) => { d.run("CREATE TABLE o (x)"); for (let i = 0; i < 500; i++) d.run("INSERT INTO o VALUES (?)", [i]); };
    const cases: [string, boolean, (d: Database) => void, "log"?, number?][] = [
      ["killed in its first write", true, () => {}],
      ["with 500 rows", false, table],
      ["with 500 rows in its log", false, table, "log"],
      ["of one page, with a view", false, (d) => d.run("CREATE VIEW v AS SELECT 1")],
      ["of one page, all else in its log", false, (d) => { d.run("PRAGMA wal_checkpoint(TRUNCATE)"); table(d); }, "log"],
      ["of one page, with the journal of a later write", false, () => {}, undefined, 1],
    ];
    for (const [n, [what, good, fill, log, before = 0]] of cases.entries()) {
      const d3 = join(root, `half-made-${n}`), s3 = join(d3, "state"), f = join(d3, "data", "new.sqlite"), from = join(d3, "from.sqlite");
      mkdirSync(join(d3, "data"), { recursive: true });
      const db = new Database(from, { create: true });
      db.run("PRAGMA journal_mode=WAL");
      fill(db);
      // (its files as they are now, or once its log is written back and gone)
      if (!log) db.close();
      for (const x of log ? ["", "-wal"] : [""]) copyFileSync(from + x, f + x);
      if (log) db.close();
      const journal = readFileSync(old);
      journal.writeUInt32BE(before, 16);
      writeFileSync(f + "-journal", journal);
      const files = () => ["", "-wal", "-journal"].map((x) => (existsSync(f + x) ? readFileSync(f + x).toString("base64") : "none")).join(" "), as = files();
      let refused = "";
      try { rows(f, "SELECT * FROM sqlite_master"); } catch (e) { refused = String((e as { code?: string }).code); }
      mkdirSync(s3, { recursive: true });
      writeFileSync(join(s3, "disk-state.json"), JSON.stringify({ state: "armed", boot_id: "an-earlier-boot", at: "earlier" }));
      const r3 = recovery(s3, [join(d3, "data"), s3], [], () => integrityCheck([join(d3, "data"), s3], []));
      const right = good ? r3.ok && !existsSync(f + "-journal") && !rows(f, "SELECT name FROM sqlite_master").length : !r3.ok && /new\.sqlite/.test(r3.message) && files() === as;
      ok(k.signal === "SIGKILL" && refused === "SQLITE_READONLY_ROLLBACK" && right, `an undo journal beside a database ${what}: ${good ? "taken back to before that, and the site is served" : "named, the site stays refused, and its files are as they were"} (${refused}; ${r3.ok ? r3.note : r3.message.slice(0, 200)})`);
    }
  }
  // (a bucket whose index has no table yet: empty, unless a file is in it)
  {
    const b = join(root, "new-bucket"), index = () => integrityCheck([], [b]);
    mkdirSync(join(b, "data"), { recursive: true });
    new Database(join(b, "index.sqlite"), { create: true }).run("PRAGMA journal_mode = WAL");
    const empty = index();
    writeFileSync(join(b, "data", "0123"), "x");
    const lost = index();
    rmSync(join(b, "data"), { recursive: true });
    const gone = index();
    // (one that holds any table is no new one: here its file is gone, and the table's name is in capitals)
    const b2 = join(root, "renamed-bucket"), b3 = join(root, "other-bucket");
    for (const x of [b2, b3]) mkdirSync(join(x, "data"), { recursive: true });
    const i2 = new Database(join(b2, "index.sqlite"), { create: true }), i3 = new Database(join(b3, "index.sqlite"), { create: true });
    i2.run("CREATE TABLE OBJECTS (key BLOB, id TEXT, size INTEGER)");
    i2.run("INSERT INTO objects VALUES (x'61', '0123', 1)");
    i3.run("CREATE TABLE other (x)");
    i2.close();
    i3.close();
    const named = [integrityCheck([], [b2]), integrityCheck([], [b3])];
    ok(named.every((x) => x.length === 1) && /0123: missing/.test(named[0][0]) && /index\.sqlite/.test(named[1][0]), `an index with any table in it is no unused bucket's: what is missing is named (${named})`);
    // (a bucket is complete, or it isn't opened)
    const b4 = join(root, "incomplete-bucket"), index4 = join(b4, "index.sqlite"), one = new PortableDiskBucket(b4);
    await one.put("k", "v");
    one.close();
    const whole = [integrityCheck([], [b4]).length, readdirSync(join(b4, "data")).length];
    for (const x of ["", "-wal", "-shm"]) rmSync(index4 + x, { force: true });
    const said = integrityCheck([], [b4]);
    let no = "";
    try { new PortableDiskBucket(b4); } catch (e) { no = (e as Error).message; }
    // (nor with an index that has nothing in it, or not its table of files; the index stays as it is too)
    const others: string[] = [];
    for (const make of [() => writeFileSync(index4, ""), () => { const d = new Database(index4); d.run("CREATE TABLE other (x)"); d.close(); }, () => { writeFileSync(index4, ""); writeFileSync(index4 + "-wal", "a log"); }]) {
      rmSync(index4, { force: true });
      make();
      const before = readFileSync(index4).toString("hex");
      let why = "opened";
      try { new PortableDiskBucket(b4).close(); } catch (e) { why = (e as Error).message; }
      others.push(`${/without its table of files, with 1 of.*Restore/.test(why)} ${integrityCheck([], [b4]).length} ${readFileSync(index4).toString("hex") === before} ${readdirSync(join(b4, "data")).length}`);
    }
    const log4 = readFileSync(index4 + "-wal", "utf8");
    rmSync(index4 + "-wal");
    rmSync(index4);
    ok(log4 === "a log" && others.every((x) => x === "true 1 true 1"), `a bucket whose index doesn't list files isn't opened over them, and a log beside it stays (${others}; ${log4})`);
    // (nor with one that was killed in its first write: a page without a table, and its journal)
    {
      const d = new Database(index4, { create: true });
      d.run("PRAGMA journal_mode = WAL");
      d.close();
      const journal = Buffer.alloc(512);
      journal.write("d9d505f920a163d7", "hex");
      writeFileSync(index4 + "-journal", journal);
      const state = () => ["", "-journal"].map((x) => (existsSync(index4 + x) ? readFileSync(index4 + x).toString("base64") : "none")).join(" "), as = state();
      let why = "opened";
      try { new PortableDiskBucket(b4).close(); } catch (e) { why = (e as Error).message; }
      ok(/without its table of files, with 1 of.*Restore/.test(why) && state() === as && readdirSync(join(b4, "data")).length === 1, `nor is one whose index was killed in its first write, and both stay (${why.slice(-120)})`);
      for (const x of ["", "-journal", "-wal", "-shm"]) rmSync(index4 + x, { force: true });
    }
    // (nor one with an index and not one of its files)
    const b6 = join(root, "no-files-bucket"), six = new PortableDiskBucket(b6);
    await six.put("k", "v");
    await six.put("l", "w");
    six.close();
    const opens = () => { try { new PortableDiskBucket(b6).close(); return "opened"; } catch (e) { return (e as Error).message; } };
    const names6 = readdirSync(join(b6, "data"));
    rmSync(join(b6, "data", names6[0]));
    const one6 = opens();
    rmSync(join(b6, "data", names6[1]));
    const none6 = opens();
    rmSync(join(b6, "data"), { recursive: true });
    const gone6 = opens();
    ok(one6 === "opened" && [none6, gone6].every((x) => /none of the files its index lists.*Restore/.test(x)) && !existsSync(join(b6, "data")), `a bucket without any of its files isn't opened (${one6}; ${none6}; ${gone6})`);
    // (one that isn't used yet, with a file that isn't its own: opened)
    const b5 = join(root, "unused-bucket");
    mkdirSync(join(b5, "data"), { recursive: true });
    writeFileSync(join(b5, "data", "a note"), "x");
    mkdirSync(join(b5, "data", "a".repeat(32)));
    writeFileSync(join(b5, "data", `${"b".repeat(32)}.tmp`), "x");
    const unused = integrityCheck([], [b5]);
    new PortableDiskBucket(b5).close();
    ok(whole.join() === "0,1" && said.length === 1 && /index\.sqlite: missing/.test(said[0]) && /index\.sqlite: missing.*Restore/.test(no) && !existsSync(index4) && readdirSync(join(b4, "data")).length === 1 && !unused.length, `a bucket that isn't complete is named and not opened, and stays as it is (${said}; ${no.slice(-90)}; ${unused})`);
    ok(!empty.length && [lost, gone].every((x) => x.length === 1 && /index\.sqlite/.test(x[0])), `a bucket killed before its index had a table: nothing wrong, but with a file in it, or without its folder for them, named (${empty}; ${lost}; ${gone})`);
  }
  // (deleting the record clears nothing: the databases changed in this boot, so it counts as this boot's)
  {
    rmSync(join(state, "disk-state.json"));
    delete process.env.SAGEBRUSH_TEST_BOOT_ID;
    const gone = recovery(state, dirs, [], check);
    ok(!gone.ok && /no readable state\/disk-state\.json/.test(gone.message), "a deleted record, databases written this boot: refused, not cleared");
    writeFileSync(join(state, "disk-state.json"), "{not json");
    ok(!recovery(state, dirs, [], check).ok, "an unreadable record: refused the same way");
  }
}

/** The comparison on an ext4 taken to have its journal, for the rows that need one done: a disk made without a journal
 * (as our own CI runners' work disk is) is refused, rightly, and would decide them all.  The first case below asks the
 * machine itself */
const compareWithDisk = (what: ToCompare, say?: (line: string) => void, seams: CompareSeams = {}): Compared => compareAsHere(what, say, { journal: () => true, ...seams });

async function killedThenCompared(root: string) {
  // (a real kill while armed, on this directory's file system, then the start in the same boot.  The disk's side of each
  // failure is the comparison's test seam; with a disk that really fails: vm/disk-kill-e2e.sh)
  const site = async (name: string) => {
    const dir = join(root, "compare-" + name), state = join(dir, "state"), dirs = [join(dir, "data"), state];
    mkdirSync(dir, { recursive: true });
    freshSite(state);
    const k = await runChild("sigkill-armed", dir);
    if (k.signal !== "SIGKILL" || readRecord(state)?.state !== "armed") throw new Error("the case's own kill: " + JSON.stringify(k));
    let compared = 0, checked = 0;
    const start = (seams: CompareSeams = {}, compare = compareWithDisk) => recovery(state, dirs, [], () => (checked++, integrityCheck(dirs, [])), (armed) => (compared++, compare(filesToCompare(dirs, [], compareSince(armed)), () => {}, seams)));
    return { dir, state, start, db: join(dir, "data", "c.sqlite"), ran: () => [compared, checked].join() };
  };
  {
    // (nothing replaced: what this machine's own disk gets.  Either answer is right somewhere; on GitHub's machines, an
    // ext4 with its journal, it must be compared, so that finding the journal is checked for real)
    const s = await site("as here"), here = tryRoots([root]), r = s.start({}, compareAsHere), why = here && "cannot" in here ? here.cannot.replace(root, "") : null;
    ok(here === null ? r.ok && s.ran() === "1,1" : why !== null && !r.ok && r.message.includes("couldn't be compared without a reboot") && r.message.includes(why) && s.ran() === "1,0" && readRecord(s.state)?.state === "armed", `this machine's own disk, nothing replaced: ${here === null ? "can be compared, and the site starts" : "can't be compared, and the site is refused"}: ${JSON.stringify(here ?? r)}`);
    if (process.env.RUNNER_ENVIRONMENT === "github-hosted") ok(here === null, "…on a GitHub machine it can be compared, its journal found");
  }
  {
    const s = await site("fine"), r = s.start();
    ok(r.ok && /files \(\d+ MB\) are on the disk as written/.test(r.note) && s.ran() === "1,1" && readRecord(s.state)?.state === "clean", "killed while armed, the same boot: compared with the disk, checked, clean: " + JSON.stringify(r));
    ok(rows(s.db, "SELECT x FROM t").some((x) => x.x === "armed"), "…and the committed row is there");
  }
  {
    // (the kernel's copy is newer than the disk's: the write-back failed, and nobody was left to hear it)
    const s = await site("lost");
    const older = (fd: number, into: Uint8Array, at: number) => { const n = readSync(fd, into, 0, into.length, at); if (at === 0) into[Math.min(n, 5000) - 1] ^= 1; return n; };
    const r = s.start({ direct: older });
    ok(!r.ok && /the disk lost a write/.test(r.message) && /reboot/.test(r.message) && s.ran() === "1,0", "one byte on the disk isn't the cache's: refused, no database opened");
    ok(readRecord(s.state)?.state === "poisoned" && !s.start().ok && s.ran() === "1,0", "…recorded as a disk error: the next start in this boot is refused without comparing");
    process.env.SAGEBRUSH_TEST_BOOT_ID = crypto.randomUUID();
    ok(s.start().ok && s.ran() === "1,1", "…and after a reboot the check alone decides");
    delete process.env.SAGEBRUSH_TEST_BOOT_ID;
  }
  {
    const s = await site("fsync");
    const r = s.start({ fsync: (_fd, f) => { if (f.endsWith("-wal") || f.endsWith("c.sqlite")) throw Object.assign(new Error("EIO: i/o error, fsync"), { code: "EIO" }); } });
    ok(!r.ok && /EIO/.test(r.message) && readRecord(s.state)?.state === "poisoned" && s.ran() === "1,0", "an fsync error nobody had heard of: refused, recorded");
    let reads = 0;
    compareWithDisk(filesToCompare([join(s.dir, "data")], [], 0), () => {}, { fsync: () => { throw new Error("EIO"); }, probe: (_fd, into) => into.fill(0x5b).length, direct: () => (reads++, 0) });
    ok(reads === 0, "…and nothing is read after it");
  }
  for (const [name, left] of [["missing", null], ["unreadable", "{not json"]] as const) {
    // (no record says what happened: never decided by a comparison)
    const s = await site(name + " record");
    if (left === null) rmSync(join(s.state, "disk-state.json"));
    else writeFileSync(join(s.state, "disk-state.json"), left);
    const r = s.start();
    ok(!r.ok && /no readable state\/disk-state\.json/.test(r.message) && s.ran() === "0,0", `${name} record, databases written this boot: refused without comparing`);
  }
  // (the small file: its fsync or its folder's fails, or the disk gives other bytes back: a lost write as any other; and a
  // file the disk can't read)
  for (const [name, seams, says] of [
    ["probe fsync", { fsync: (_fd, f) => { if (f.includes(".disk-probe")) throw Object.assign(new Error("EIO: i/o error, fsync"), { code: "EIO", syscall: "fsync" }); } }, /to try: EIO/],
    ["probe folder", { fsync: (_fd, f) => { if (f.endsWith("/data")) throw Object.assign(new Error("ENOSPC: no space left, fsync"), { code: "ENOSPC" }); } }, /to try: ENOSPC/],
    ["direct read", { direct: () => { throw Object.assign(new Error("EIO: i/o error, read"), { code: "EIO" }); } }, /c\.sqlite: EIO: i\/o error, read/],
    ["probe zeros", { probe: (fd, into) => { const n = readSync(fd, into, 0, into.length, 0); into.fill(0); return n; } }, /to try: the disk doesn't have what was written/],
  ] as Array<[string, CompareSeams, RegExp]>) {
    const s = await site(name), r = s.start(seams);
    ok(!r.ok && says.test(r.message) && readRecord(s.state)?.state === "poisoned" && !s.start().ok && s.ran() === "1,0", `${name}: refused, recorded, and refused again without comparing: ` + JSON.stringify(r).slice(0, 220));
    ok(!readdirSync(join(s.dir, "data")).some((f) => f.startsWith(".disk-probe")), "…and the small file is gone");
  }
  {
    // (a comparison that was killed leaves its small file: in a bucket it is no object)
    const d = join(root, "compare-left"), b = join(d, "bucket");
    mkdirSync(join(b, "data"), { recursive: true });
    for (const f of [".disk-probe", ".disk-probe.tmp", ".disk-probe-0123abcd", ".disk-probe-0123abce.tmp", "data/.disk-probe", "x"]) writeFileSync(join(b, f), "y".repeat(9000));
    utimesSync(join(b, ".disk-probe-0123abcd"), new Date(0), new Date(0));
    const w = filesToCompare([], [b], 0), r = compareWithDisk(w);
    ok(w.files.map((f) => f.slice(b.length + 1)).join() === "data/.disk-probe,x" && r.cannot === null && !r.lost.length && r.files === 2, "a small file left by a comparison that was killed isn't compared, nor in the way: " + JSON.stringify(r));
    ok(readdirSync(b).join() === ".disk-probe-0123abce.tmp,data,x" || readdirSync(b).sort().join() === ".disk-probe-0123abce.tmp,data,x", "…it is removed, but one that a `check` may be using now: " + readdirSync(b).sort().join());
  }
  if (process.getuid?.() !== 0) {
    // (wrong bytes, and then the small file can't be removed either: still a lost write)
    const s = await site("probe stuck"), data = join(s.dir, "data");
    // (the first folder's only: the next one's bytes are right)
    let first = true;
    const r = s.start({ probe: (fd, into) => { if (!first) return readSync(fd, into, 0, into.length, 0); first = false; chmodSync(data, 0o500); return into.fill(0).length; } });
    chmodSync(data, 0o700);
    ok(!r.ok && /to try: the disk doesn't have what was written/.test(r.message) && readRecord(s.state)?.state === "poisoned", "wrong bytes read back, and a folder that takes no change after: a lost write: " + JSON.stringify(r).slice(0, 200));
  }
  {
    // (a `check` beside the comparison makes and removes its small file while the folders are listed)
    const d = join(root, "compare-beside");
    mkdirSync(d);
    const beside = spawn("bash", ["-c", `for i in $(seq 100000); do : > ${JSON.stringify(join(d, ".disk-probe-0123abcd.tmp"))}; rm ${JSON.stringify(join(d, ".disk-probe-0123abcd.tmp"))}; done`], { stdio: "ignore" });
    let threw = "", listed = 0, seen = 0;
    try {
      for (const end = Date.now() + 3000; Date.now() < end; ) {
        listed += filesToCompare([], [d], 0).files.length + databasesUnder([d]).length;
        if (existsSync(join(d, ".disk-probe-0123abcd.tmp"))) seen++;
      }
    } catch (e) { threw = (e as Error).message; }
    beside.kill("SIGKILL");
    mkdirSync(join(d, ".disk-probe-0123abce.tmp"));
    writeFileSync(join(d, ".disk-probe-0123abce.tmp", "x.sqlite"), "not a database");
    ok(databasesUnder([d]).length === 1, "…and a folder with such a name hides no database");
    ok(threw === "" && listed === 0 && seen > 0, `another process's small file coming and going isn't an error (there ${seen} times): ${threw}`);
  }
  {
    // (what the small file says of a disk: an I/O error or bytes gone, a disk that takes no write, or nothing known)
    const [d, e] = [join(root, "try-a"), join(root, "try-b")], real = tryRoots([root]);
    mkdirSync(d), mkdirSync(e);
    const err = (code: string) => { throw Object.assign(new Error(`${code}: made up`), { code }); };
    // (as on a file system that is believed, whatever this one is)
    const base: CompareSeams = { fsType: () => 0x58465342, probe: (_fd, into) => into.fill(0x5b).length, counted: (() => { let n = 0; return () => (n += 1 << 20); })() };
    const kind = (seams: CompareSeams, roots = [d, e], some = false) => { const r = tryRoots(roots, { ...base, ...seams }, undefined, some); return r === null ? "fine" : "lost" in r ? "lost" : r.disk ? "disk" : "cannot"; };
    let writes = 0, looks = 0;
    const got = {
      fine: kind({}),
      removal: kind({ remove: () => err("EIO") }),
      // (a write the disk took a part of, and then it can't be removed)
      "short, read-only": kind({ write: (fd, b) => writeSync(fd, b.subarray(0, 32768)), remove: () => err("EROFS") }, [d]),
      // (the direct read isn't taken here, and then the clean-up meets the disk's error)
      cleanup: kind({ probe: () => err("EINVAL"), remove: () => err("EIO") }),
      // (a file system nothing is known of: a write is tried there too)
      ...Object.fromEntries(["EROFS", "EIO", "EACCES"].map((c) => ["unknown " + c, kind({ fsType: () => 1, write: () => err(c) })])),
      unknown: kind({ fsType: () => 1 }),
      ...Object.fromEntries(["EIO", "ENOSPC", "EDQUOT", "EROFS", "EACCES", "EFBIG"].map((c) => [c, kind({ write: () => err(c) })])),
      short: kind({ write: (fd, b) => writeSync(fd, b.subarray(0, 32768)) }),
      type: kind({ fsType: () => err("EIO") }),
      later: kind({ fsType: (f) => (f === d ? 1 : 0x58465342), write: () => err("ENOSPC") }),
      // (only the first look at a folder fails, and all after it works)
      look: kind({ there: () => (++looks === 1 ? err("EIO") : true) }, [d, e], true),
      gone: kind({}, [d, join(root, "try-none")]),
      passed: kind({}, [join(root, "try-none"), d], true),
      worst: kind({ write: () => err(++writes === 1 ? "EACCES" : "EIO") }),
    };
    ok(JSON.stringify(got) === JSON.stringify({ fine: "fine", removal: "lost", "short, read-only": "disk", cleanup: "lost", "unknown EROFS": "disk", "unknown EIO": "lost", "unknown EACCES": "disk", unknown: "cannot", EIO: "lost", ENOSPC: "disk", EDQUOT: "disk", EROFS: "disk", EACCES: "disk", EFBIG: "cannot", short: "cannot", type: "lost", later: "disk", look: "lost", gone: "cannot", passed: "fine", worst: "lost" }), `what the small file says (here ${JSON.stringify(real)}): ` + JSON.stringify(got));
    ok([d, e].every((x) => readdirSync(x).length === 0 || readdirSync(x).every((f) => f.startsWith(".disk-probe-"))) && readdirSync(e).length === 0, "…and it isn't left behind: " + readdirSync(d).join());
    if (process.getuid?.() !== 0) {
      chmodSync(root, 0o000);
      let threw = "";
      try { filesToCompare([d], [], 0); } catch (x) { threw = (x as { code?: string }).code ?? "?"; }
      chmodSync(root, 0o700);
      ok(threw === "EACCES", "a data directory that can't be looked at isn't one that isn't there: " + threw);
    }
  }
  {
    // (the clock set back while the site runs, a write, and the clock right again before the start)
    const dir = join(root, "compare-clock"), state = join(dir, "state");
    freshSite(state);
    let clock = Date.now();
    const g = new DiskGate(state, { now: () => clock });
    g.enter("bucket", "put");
    const first = readRecord(state)!;
    clock -= 4 * 60_000;
    g.enter("bucket", "put");
    ok(typeof readRecord(state)!.up === "number", "the clock back by less than the margin: the record as it was");
    clock -= 3_600_000;
    g.enter("bucket", "put");
    const back = readRecord(state)!;
    ok(back.state === "armed" && back.at === first.at && back.up === undefined && compareSince(back, Date.parse(back.at) + 60_000, first.up! + 60) === -Infinity, "set back to before the record: recorded before the next write, so every file is compared, the clock right again or not: " + JSON.stringify(back));
    clock += 7_200_000;
    g.enter("bucket", "put");
    ok(readRecord(state)!.up === undefined, "…and it stays so");
    g.closeAll();
    // (on the disk before the write goes on: read back at the point where the write itself would begin)
    clock = Date.now();
    let seen: unknown = "none", refuse = false;
    const g1 = new DiskGate(state, { now: () => clock, kill: () => {}, fault: (where) => {
      if (where === "record" && refuse) throw Object.assign(new Error("i/o error (test)"), { code: "EIO" });
      if (where === "bucket") seen = readRecord(state);
    } });
    g1.enter("bucket", "put");
    ok(typeof (seen as { up?: number }).up === "number" && readRecord(state)!.at === new Date(clock).toISOString(), "the next arming is a new record, the note gone with the old one");
    clock -= 3_600_000;
    g1.enter("bucket", "put");
    ok((seen as { state: string; up?: number }).state === "armed" && !("up" in (seen as object)), "…the clock back again: the record on the disk says so before the write begins");
    // (closed, as every gate here before the next one: its timer would find the errors made up below, and write its own
    // "poisoned" over the record that a later gate keeps in this folder)
    g1.closeAll();
    const g3 = new DiskGate(state, { now: () => clock, kill: () => {}, fault: (where) => {
      if (where === "record" && refuse) throw Object.assign(new Error("i/o error (test)"), { code: "EIO" });
      if (where === "bucket") seen = "written";
    } });
    g3.enter("bucket", "put");
    clock -= 3_600_000;
    refuse = true;
    seen = "none";
    let stopped = "";
    try { g3.enter("bucket", "put"); } catch (e) { stopped = (e as Error).message; }
    ok(/the record couldn't be written/.test(stopped) && seen === "none" && g3.poisoned, "…and if that can't be recorded, the write doesn't happen: " + stopped);
    freshSite(state);
    // (with no write after it: the timer sees it)
    clock = Date.now();
    const g2 = new DiskGate(state, { now: () => clock }), db = g2.open(join(dir, "a.sqlite"));
    db.exec("BEGIN; CREATE TABLE t (x)");
    clock -= 3_600_000;
    for (let i = 0; i < 60 && readRecord(state)?.up !== undefined; i++) await sleep(100);
    ok(readRecord(state)?.state === "armed" && readRecord(state)?.up === undefined, "…and without another write, within seconds");
    db.exec("COMMIT");
    g2.closeAll();
  }
  for (const [name, seams, says] of [
    ["einval", { direct: () => { throw Object.assign(new Error("EINVAL: invalid argument, read"), { code: "EINVAL" }); } }, /can't be read past its cache/],
    // (a file system that takes O_DIRECT and answers from its cache: the same bytes, and the kernel's count stands still)
    ["cached", { direct: (_fd, into, at, f) => { const fd = openSync(f, "r"); try { return readSync(fd, into, 0, into.length, at); } finally { closeSync(fd); } } }, /answered from its cache/],
    ["uncounted", { counted: () => null }, /doesn't say what was read/],
    ["moving", { direct: (fd, into, at, f) => { const n = readSync(fd, into, 0, into.length, at); utimesSync(f, new Date(), new Date()); return n; } }, /changed while it was being read/],
    // (one that isn't on the list, whatever it says of itself)
    // (written by another program between the two reads: the bytes differ, and nothing was lost)
    ["written meanwhile", { direct: (fd, into, at, f) => { const n = readSync(fd, into, 0, into.length, at); into[0] ^= 1; utimesSync(f, new Date(), new Date()); return n; } }, /changed while it was being read/],
    ["no journal", { fsType: () => 0xef53, journal: () => false }, /ext4 whose own journal isn't found/],
    // (the small file's own read: the right bytes, and the kernel's count stands still)
    ["probe cached", { probe: (_fd, into) => into.fill(0x5b).length }, /to try: this file system answers a direct read from its cache/],
    ["unlisted", { fsType: () => 0x9123683e }, /isn't ext4 or XFS \(type 0x9123683e\)/],
  ] as Array<[string, CompareSeams, RegExp]>) {
    const s = await site(name), r = s.start(seams);
    ok(!r.ok && says.test(r.message) && /reboot/.test(r.message) && readRecord(s.state)?.state === "armed" && s.ran() === "1,0", `it can't be told (${name}): refused as before, not recorded as a disk error: ` + JSON.stringify(r).slice(0, 220));
    ok(s.start().ok, "…and a start that can tell serves");
  }
  {
    // (damaged for real, the disk and the cache alike: the comparison passes, the check doesn't)
    const s = await site("damaged");
    writeFileSync(join(s.dir, "data", "y.sqlite"), "not a database at all, ".repeat(400));
    const r = s.start();
    ok(!r.ok && /y\.sqlite/.test(r.message) && s.ran() === "1,1" && readRecord(s.state)?.state === "armed", "a damaged database is named, and the site stays refused");
  }
  {
    // (which files: databases and their logs whatever their age, a bucket's files from 10 minutes before the record)
    const d = join(root, "compare-files"), data = join(d, "data", "objects"), b = join(d, "bucket", "data");
    mkdirSync(data, { recursive: true });
    mkdirSync(b, { recursive: true });
    for (const f of ["a.sqlite", "a.sqlite-wal", "a.sqlite-shm", "a.sqlite-journal", "note.txt"]) writeFileSync(join(data, f), "x");
    writeFileSync(join(d, "bucket", "index.sqlite"), "x");
    writeFileSync(join(b, "obj"), "x");
    const list = (since: number) => filesToCompare([join(d, "data")], [join(d, "bucket")], since).files.map((f) => f.slice(d.length + 1)).join();
    const always = "data/objects/a.sqlite,data/objects/a.sqlite-journal,data/objects/a.sqlite-wal";
    ok(list(Date.now() - 60_000) === always + ",bucket/data/obj,bucket/index.sqlite", "compared: every database and log, and a bucket's file changed since: " + list(-Infinity));
    ok(list(Date.now() + 60_000) === always + ",bucket/index.sqlite", "…an older one isn't");
    // (written just now, but carrying an old time of its own: its change time counts)
    utimesSync(join(b, "obj"), new Date(0), new Date(0));
    ok(list(Date.now() - 60_000).includes("bucket/data/obj"), "…nor does an old modification time hide one written just now");
    const t = Date.now(), iso = new Date(t).toISOString();
    ok(compareSince({ at: iso, up: 1000 }, t + 60_000, 1060) === t - 600_000, "the clock and the machine agree on the time since: from the record, with the margin");
    ok([compareSince({ at: "no time", up: 1000 }, t, 1060), compareSince({ at: iso, up: 1000 }, t - 3_600_000, 1060), compareSince({ at: iso, up: 1000 }, t + 5_000, 1060), compareSince({ at: iso }, t, 1060), compareSince({ at: iso, up: 1000 }, t, 900), compareSince({ at: iso, up: 1000 }, t, null)].every((x) => x === -Infinity), "the clock set back since, or no time or uptime to tell by: every file");
    const w = filesToCompare([join(d, "data"), join(d, "none")], [join(d, "bucket")], 0);
    ok(w.folders.map((f) => f.slice(d.length + 1)).join() === "data,data/objects,bucket,bucket/data" && w.roots.length === 2, "every folder is made durable, and a write tried in each data directory: " + w.folders.length);
  }
  {
    // (larger than one chunk, not a whole number of blocks; and one with a hole, as SQLite leaves at 1 GiB)
    const d = join(root, "compare-large");
    mkdirSync(d, { recursive: true });
    const big = new Uint8Array(9_000_123);
    crypto.getRandomValues(big.subarray(0, 60_000));
    big.fill(7, 8_999_000);
    writeFileSync(join(d, "big"), big);
    const fd = openSync(join(d, "hole"), "w");
    writeSync(fd, big, 0, 8192, 0);
    writeSync(fd, big, 0, 8192, 20 << 20);
    closeSync(fd);
    writeFileSync(join(d, "empty"), "");
    const files = ["big", "hole", "empty"].map((f) => join(d, f)), all = { files, folders: [d], roots: [d] }, one = { files: [files[0]], folders: [], roots: [] }, c = compareWithDisk(all);
    ok(c.files === 3 && !c.lost.length && c.cannot === null, "a file of many chunks, one with a hole, an empty one: compared: " + JSON.stringify(c));
    let last = 0;
    const tail = compareWithDisk(one, () => {}, { direct: (fd2, into, at) => { const n = readSync(fd2, into, 0, into.length, at); if (at + n >= big.length) into[big.length - at - 1] ^= 1; last = at; return n; } });
    ok(tail.lost.length === 1 && last === 8 << 20, "…and a difference in the last byte is found");
    const short = compareWithDisk(one, () => {}, { direct: (fd2, into, at) => Math.min(readSync(fd2, into, 0, into.length, at), at ? 100 : into.length) });
    ok(short.lost.length === 1, "…and a file shorter on the disk");
    // (space given to a file and never written, as a log left by a failed disk has: zeros, from no disk)
    const spare = join(d, "spare");
    if (spawnSync("fallocate", ["-l", "8192", spare]).status === 0) {
      const z = compareWithDisk({ files: [spare], folders: [], roots: [d] });
      ok(z.cannot === null && z.files === 1 && !z.lost.length, "space never written reads as zeros everywhere: nothing lost: " + JSON.stringify(z));
      rmSync(spare);
    }
    // (a folder whose fsync fails: a lost name)
    const name = compareWithDisk({ ...all, roots: [] }, () => {}, { fsync: (_fd, f) => { if (f === d) throw new Error("EIO: i/o error, fsync"); } });
    ok(name.lost.length === 1 && name.lost[0].startsWith(d + ": EIO"), "…and a folder's own fsync error: " + name.lost.join());
    // (the first read's read-ahead through the cache doesn't count for the second: each direct read by itself)
    let near = 0;
    const second = compareWithDisk({ files: [join(d, "big")], folders: [], roots: [] }, () => {}, {
      counted: () => near,
      direct: (_fd, into, at) => { const c = openSync(join(d, "big"), "r"); try { const n = readSync(c, into, 0, into.length, at); if (at === 0) near += 3 * into.length; return n; } finally { closeSync(c); } },
    });
    writeFileSync(join(d, "full"), new Uint8Array(9 << 20).fill(7));
    near = 0;
    const later = compareWithDisk({ files: [join(d, "full")], folders: [], roots: [] }, () => {}, {
      counted: () => near,
      direct: (_fd, into, at) => { const c = openSync(join(d, "full"), "r"); try { const n = readSync(c, into, 0, into.length, at); if (at === 0) near += 3 * into.length; return n; } finally { closeSync(c); } },
    });
    ok(/bytes of .*full and 0 were read from it/.test(later.cannot ?? "") && later.bytes === 4 << 20 && /bytes of .*big and 0 were read/.test(second.cannot ?? ""), "a second read answered from the cache isn't hidden by what the first one fetched: " + later.cannot);
    // (the time each fsync takes, as a slow disk's: progress from the first ten seconds on)
    const said: string[] = [], real = Date.now;
    let skew = 0;
    Date.now = () => real() + skew;
    try {
      compareWithDisk({ files: [join(d, "big")], folders: [d], roots: [] }, (l) => said.push(l), { fsync: () => { skew += 6000; } });
    } finally {
      Date.now = real;
    }
    ok(said.length === 1 && /Writing out what the system still holds: 2 of 2/.test(said[0]), "a slow disk: progress while files are made durable too: " + said.join(" | "));
    const no = compareWithDisk({ ...all, roots: [join(d, "gone")] });
    ok(/ENOENT/.test(no.cannot ?? "") && !readdirSync(d).some((f) => f.startsWith(".disk-probe")), "a data directory where nothing can be written: can't be told: " + no.cannot);
    if (existsSync("/dev/shm")) {
      const m = join("/dev/shm", "sagebrush-compare-" + process.pid);
      mkdirSync(m);
      writeFileSync(join(m, "a.sqlite"), "x".repeat(10_000));
      const t = compareWithDisk({ files: [join(m, "a.sqlite")], folders: [m], roots: [] });
      // (and, if it were on the list: it takes O_DIRECT and answers from its cache, which the probe shows)
      const says = compareWithDisk({ files: [join(m, "a.sqlite")], folders: [m], roots: [m] }, () => {}, { fsType: () => 0xef53, journal: () => true });
      rmSync(m, { recursive: true });
      ok(/isn't ext4 or XFS/.test(t.cannot ?? ""), "a real file system that isn't on the list: " + t.cannot);
      ok(/to try: this file system answers a direct read from its cache/.test(says.cannot ?? ""), "…nor believed if it were: " + says.cannot);
    }
  }
}

async function barrierArmsFirst(root: string, shim: string) {
  const dir = join(root, "barrier"), state = join(dir, "state");
  mkdirSync(dir, { recursive: true });
  freshSite(state);
  const trace = join(root, "barrier-trace");
  const r = await runChild("barrier-order", dir, { LD_PRELOAD: shim, SB_FSYNC_TRACE_FILE: trace });
  const lines = readFileSync(trace, "utf8").split("\n").filter((l) => l.startsWith("F "));
  const rec = lines.findIndex((l) => l.includes("disk-state.json"));
  const obj = lines.findIndex((l) => l.includes("/objects/"));
  ok(/"opened":"ready"/.test(r.out) && rec >= 0 && obj >= 0 && rec < obj, `an object's open barrier on an idle site: the record armed (fsync ${rec}) before the barrier's first fsync (${obj})`);
}

async function poisonedExitKeepsWal(root: string) {
  const dir = join(root, "wal"), state = join(dir, "state");
  mkdirSync(dir, { recursive: true });
  freshSite(state);
  const r = await runChild("poison-exit", dir);
  const f = join(dir, "data", "c.sqlite");
  const wal = existsSync(f + "-wal") ? statSync(f + "-wal").size : 0;
  ok(r.signal === "SIGKILL", `a poisoned process ends by SIGKILL (${r.signal ?? r.code})`);
  ok(wal > 100_000 && statSync(f).size < 100_000, `…its -wal untouched (${wal} B) and the database file not checkpointed (${statSync(f).size} B)`);
}

async function flushOnClose(root: string) {
  // (SIGTERM's path: an object's pending group commit is committed when it closes, before the process exits)
  const dir = join(root, "flush"), state = join(dir, "state");
  mkdirSync(dir, { recursive: true });
  freshSite(state);
  const g = new DiskGate(state);
  setGate(g);
  const { PortableActor } = await import("../actor");
  const file = join(dir, "objects", "x.sqlite");
  const a = new PortableActor({ name: "flush", file, stateDir: state, construct: (st) => (st.storage.sql.exec("CREATE TABLE IF NOT EXISTS t (x)"), {}) });
  await a.open();
  const done = a.submit("write", () => void a.stateObject.storage.sql.exec("INSERT INTO t VALUES ('pending')"));
  // (the write ran; its commit is scheduled for the next turn of the event loop: close now, before it)
  const pending = a.health().txnOpen;
  a.close();
  // (bounded: a close that didn't commit would leave the event waiting on its commit for ever)
  await Promise.race([done.catch(() => {}), sleep(3000)]);
  ok(pending && rows(file, "SELECT x FROM t").some((r) => r.x === "pending"), "an object's pending group commit is committed when it closes (SIGTERM)");
  g.closeAll();
  ok(readRecord(state)?.state === "clean" && (!existsSync(file + "-wal") || statSync(file + "-wal").size === 0), "…then every database closed and the record clean");
  setGate(null);
}

async function commands(root: string, shim: string) {
  // (the offline commands write too: backup's checkpoints, admin's statements; a disk error there is recorded and ends
  // the process by SIGKILL, the WAL kept; check reads no database behind an unclean record)
  const site = (name: string) => {
    const d = join(root, name);
    const r = cli(["init", "--data", d, "--admin-email", "a@example.org"]);
    if (r.status !== 0) throw new Error(`init ${name}: ${r.stderr}`);
    return d;
  };
  const wal = (d: string) => (existsSync(join(d, "data", "share.sqlite-wal")) ? statSync(join(d, "data", "share.sqlite-wal")).size : 0);
  const fail = (d: string, match: string) => {
    const trigger = join(root, `${match.replace(/\W/g, "_")}-now`);
    writeFileSync(trigger, "");
    return { env: { LD_PRELOAD: shim, SB_FSYNC_FAIL_FILE: trigger, SB_FSYNC_FAIL_MATCH: match }, done: () => rmSync(trigger, { force: true }) };
  };
  {
    const d = site("cmd-backup");
    await runChild("wal-frames", d);
    const before = wal(d);
    const f = fail(d, "/data/share.sqlite");
    const r = cli(["backup", "--data", d, "--to", join(root, "cmd-backup-to")], f.env);
    f.done();
    ok(before > 0 && r.signal === "SIGKILL" && readRecord(join(d, "state"))?.state === "poisoned", `backup: a failed fsync while checkpointing is recorded and ends by SIGKILL (${r.signal ?? r.status})`);
    ok(wal(d) > 0, "…share.sqlite's WAL kept, not folded in by an exit");
  }
  {
    const d = site("cmd-backup-unclean");
    writeFileSync(join(d, "state", "disk-state.json"), JSON.stringify({ state: "armed", boot_id: "an-earlier-boot", at: "earlier" }));
    const r = cli(["backup", "--data", d, "--to", join(root, "cmd-backup-unclean-to")]);
    ok(r.status !== 0 && /isn't "clean"/.test(r.stderr) && readRecord(join(d, "state"))?.state === "armed", "backup refuses an unclean record and leaves it as it was (a gate that never armed writes nothing)");
  }
  {
    const d = site("cmd-admin");
    const f = fail(d, "share.sqlite-wal");
    const r = cli(["admin", "--data", d, "create", "b@example.org"], f.env);
    f.done();
    ok(r.signal === "SIGKILL" && readRecord(join(d, "state"))?.state === "poisoned", `offline admin: a failed fsync of its commit is recorded and ends by SIGKILL (${r.signal ?? r.status})`);
    ok(wal(d) > 0, "…share.sqlite's WAL kept");
  }
  {
    const d = site("cmd-check");
    writeFileSync(join(d, "state", "disk-state.json"), JSON.stringify({ state: "poisoned", boot_id: "an-earlier-boot", at: "earlier", reason: "test" }));
    const r = cli(["check", "--data", d]);
    ok(r.status !== 0 && /weren't read/.test(r.stdout) && !/migration/.test(r.stdout) && !/no drift/.test(r.stdout), "check behind a poisoned record: fails, and reads no database");
  }
  {
    // (the shim: nothing in the bucket's folder can be removed any more, as on a disk that has just turned read-only)
    const d = site("cmd-check-read-only");
    mkdirSync(join(d, "bucket"), { recursive: true });
    const fine = cli(["check", "--data", d]), r = cli(["check", "--data", d], { LD_PRELOAD: shim, SB_ROFS_MATCH: join(d, "bucket") });
    ok(fine.status === 0 && r.status === 1 && /^FAIL the disk takes no writes: .*bucket.*EROFS/m.test(r.stdout) && r.stdout.match(/^FAIL/gm)!.length === 1, `check on a disk that takes no write: fails, and says so (${fine.status}, ${r.status}: ${r.stdout.match(/^(FAIL|note this disk).*/gm)?.join(" | ")})`);
  }
}

async function pragmas(root: string) {
  let msg = "";
  try {
    new PortableD1(":memory:");
  } catch (e) {
    msg = (e as Error).message;
  }
  ok(/pragmas not in effect/.test(msg), "D1's pragmas are read back: a journal mode SQLite didn't take refuses to open");
  // (the undo journal of a new database's switch to its log is gone for good before anything is written to it)
  const made: [string, (dir: string) => unknown][] = [
    ["D1", (d) => new PortableD1(join(d, "share.sqlite")).prepare("CREATE TABLE t (x)").run()],
    ["the bucket's index", (d) => new PortableDiskBucket(d)],
    ["the alarms' index", (d) => new PortableRuntime({ dataDir: d, stateDir: d, classes: {} })],
    ["the ledger", (d) => new FileLedgers(d, undefined, undefined, openDatabase, syncNew)],
  ];
  for (const [n, [what, open]] of made.entries()) {
    const d = join(root, `synced-${n}`), ops: string[] = [];
    mkdirSync(d);
    let fail = false;
    const hooks: GateTestHooks = {
      fault: (_, op) => {
        ops.push(op ?? "");
        if (fail && /^sync/.test(op ?? "")) throw Object.assign(new Error("disk I/O error"), { code: "SQLITE_IOERR" });
      },
    };
    const g = new DiskGate(d, hooks);
    setGate(g);
    await open(d);
    const at = (x: RegExp) => ops.findIndex((o) => x.test(o)), order = [at(/journal_mode *= *WAL/), at(/^sync/), at(/^CREATE TABLE/)];
    fail = true;
    let e: unknown;
    try { await open(d); } catch (x) { e = x; }
    setGate(null);
    ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2] && e instanceof DiskPoisoned && g.poisoned, `${what}: its folder is made durable after it has its log, before its first table; where that fails the site stops (${order}; ${(e as Error)?.message?.slice(0, 80)})`);
  }
}

/** A log that something reads isn't emptied, and nobody waits for that: the site is served by the same process */
function emptiedOrNot(root: string) {
  const f = join(root, "emptied.sqlite"), db = openDatabase(f), waits = () => (db.query("PRAGMA busy_timeout").get() as { timeout: number }).timeout;
  db.run("PRAGMA journal_mode = WAL");
  db.run("CREATE TABLE t (v)");
  const reader = new Database(f, { readonly: true });
  reader.run("BEGIN");
  reader.query("SELECT * FROM t").all();
  db.run("INSERT INTO t VALUES ('later')");
  for (const own of [waits(), 250]) {
    db.run(`PRAGMA busy_timeout = ${own}`);
    const t = performance.now(), done = emptyLog(db), ms = performance.now() - t;
    ok(own > 0 && !done && ms < 200 && waits() === own, `a log that is being read isn't emptied, said at once, and the connection waits for a lock as before (${done}, ${ms.toFixed(0)} ms, ${waits()} of ${own})`);
  }
  reader.run("COMMIT");
  reader.close();
  ok(emptyLog(db) && statSync(`${f}-wal`).size === 0 && waits() === 250, "and it is once nobody reads it");
  db.close();
}

async function main() {
  if (process.argv[2] === "--child") return child(process.argv[3], process.argv[4]);
  const root = process.argv[2] ?? "/tmp/sagebrush-portable-disk-gate";
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const shim = join(root, "fsync-fail.so");
  const cc = spawnSync("cc", ["-shared", "-fPIC", "-O2", "-o", shim, join(dirname(import.meta.path), "fsync-fail.c"), "-ldl"], { encoding: "utf8" });
  if (cc.status !== 0) throw new Error("building the fsync shim failed: " + cc.stderr);
  await armAndClear(root);
  await leftAlone(root);
  await armFailures(root, shim);
  await poisonServesNothing(root);
  await fullDisk(root);
  await bucketFaults(root);
  await shortWrite(root);
  await bodyReadRace(root);
  await damagedFiles(root);
  unseenFolders(root);
  await killWhileArmed(root);
  await killedThenCompared(root);
  await barrierArmsFirst(root, shim);
  await commands(root, shim);
  await poisonedExitKeepsWal(root);
  await flushOnClose(root);
  await pragmas(root);
  emptiedOrNot(root);
  console.log(`${count - failures}/${count} checks passed`);
  process.exit(failures ? 1 : 0);
}

await main();
