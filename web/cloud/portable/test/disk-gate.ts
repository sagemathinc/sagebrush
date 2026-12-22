// The site's disk gate (disk-gate.ts): armed before the first write after idle, cleared after idle; a failure to arm
// stops the write; a disk error stops the whole site (no read served, no database closed, the -wal untouched); a
// restart in the same boot is refused, and after a reboot every database is checked first.
//
//   scripts/with-core.sh -- bun web/cloud/portable/test/disk-gate.ts <run-dir>
//
// The record's own write, fsync and rename failures are real: a directory in the way of the temp file or the record,
// and the fsync shim (fsync-fail.c, LD_PRELOAD) in a child process.  SQLite's I/O and full-disk errors are thrown by the
// gate's test seam where a statement or a bucket write would raise them.
import { Database } from "bun:sqlite";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { exitWithParent } from "./watchdog";
import { DiskGate, DiskPoisoned, integrityCheck, readRecord, recovery, setGate, freshSite } from "../disk-gate";
import { PortableD1 } from "../d1";
import { PortableDiskBucket } from "../r2-disk";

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
  const state = join(dir, "state");
  const g = new DiskGate(state);
  setGate(g);
  const db = g.open(join(dir, "data", "c.sqlite"));
  db.run("PRAGMA journal_mode=WAL");
  db.run("PRAGMA synchronous=FULL");
  db.run("CREATE TABLE IF NOT EXISTS t (x)");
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
    ["sweep-rm", async (b, dir) => (writeFileSync(join(dir, "bucket", "data", "stray.tmp"), "x"), b.sweep())],
    ["sweep-readdir", async (b) => b.sweep()],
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
}

async function pragmas() {
  let msg = "";
  try {
    new PortableD1(":memory:");
  } catch (e) {
    msg = (e as Error).message;
  }
  ok(/pragmas not in effect/.test(msg), "D1's pragmas are read back: a journal mode SQLite didn't take refuses to open");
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
  await armFailures(root, shim);
  await poisonServesNothing(root);
  await fullDisk(root);
  await bucketFaults(root);
  await bodyReadRace(root);
  await killWhileArmed(root);
  await barrierArmsFirst(root, shim);
  await commands(root, shim);
  await poisonedExitKeepsWal(root);
  await flushOnClose(root);
  await pragmas();
  console.log(`${count - failures}/${count} checks passed`);
  process.exit(failures ? 1 : 0);
}

await main();
