// The portable server's durability: two real SyncAccount protocol clients on one
// actor, the existing test-only ops-commit gate as the forced yield between
// receipt and commit, SIGKILL at every phase of a group, full reconstruction,
// operation-id replay, and injected disk faults.  Each server runs the site's disk gate (disk-gate.ts) as a served
// site does: a disk fault stops the whole site, a restart in the same boot is refused, and after a reboot (a new boot
// id, tests only: each start below is a new boot unless a case says otherwise) every database is checked first.
//
//   scripts/with-core.sh -- bun web/cloud/portable/test/durability.ts <run-dir>
//
// The parent process orchestrates; each server is a child process
// (`--serve <dir>`) that is killed with SIGKILL, never closed gracefully.

import { exitWithParent } from "./watchdog";
import { registerWorkersShim } from "../workers-shim";
import { PortableActor, PortableWebSocket, ActorRefused, type FaultPhase, type GroupInfo } from "../actor";
import { PortableD1, gatedD1 } from "../d1";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

type Row = Record<string, any>;

const account = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5";
const hash = "d".repeat(64);

// ------------------------------------------------------------------ server

async function serve(dir: string): Promise<void> {
  exitWithParent();
  registerWorkersShim();
  mkdirSync(dir, { recursive: true });
  // (the site's disk gate, as serve runs it: recovery before anything opens, then every database through the gate)
  const { DiskGate, setGate: setDiskGate, recovery, integrityCheck } = await import("../disk-gate");
  const rec = recovery(join(dir, "state"), [dir], [], () => integrityCheck([dir], []));
  if (!rec.ok) {
    process.stdout.write(JSON.stringify({ ready: true, url: "", startRefused: rec.message }) + "\n");
    process.exit(3);
  }
  const diskGate = new DiskGate(join(dir, "state"));
  setDiskGate(diskGate);
  const { migrations } = await import("../../share/migrations.mjs");
  const d1 = new PortableD1(join(dir, "d1.sqlite"));
  if (!d1.db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='accounts'").get()) {
    for (const { path } of migrations()) await d1.exec(readFileSync(path, "utf8"));
  }
  (globalThis as { __SAGEBRUSH_SYNC_TEST__?: boolean }).__SAGEBRUSH_SYNC_TEST__ = true;
  const { SyncAccount } = await import("../../sync/account.ts");
  const { setGate } = await import("../../../sync/env.ts");

  let armed: { phase: FaultPhase; kind: string } | null = null;
  const commits: Array<{ at: number; kinds: string[]; events: number }> = [];
  const env: Row = {
    SHARE_DEV: "1",
    SYNC_TEST_ACCOUNTS: account,
    SYNC_TEST_PIN_MS: "60000",
    SYNC_DOC: { idFromName: (x: string) => x, get: () => ({}) },
  };
  const actor = new PortableActor({
    name: `acct:${hash}`,
    file: join(dir, "objects", "sync-account", `${hash}.sqlite`),
    stateDir: join(dir, "state"),
    construct: (state) => {
      // (each instance gets bindings gated by its own generation)
      const o = new SyncAccount(state as never, { ...env, SHARE_DB: gatedD1(d1, (w) => state.beforeOutbound(w)) } as never);
      // (tests: a constructor that writes, then throws)
      if (process.env.SB_CONSTRUCT_FAIL === "1") {
        state.storage.sql.exec("CREATE TABLE IF NOT EXISTS construct_probe (x INTEGER)");
        state.storage.sql.exec("INSERT INTO construct_probe VALUES (1)");
        throw new Error("constructor fault (test)");
      }
      return o;
    },
    hooks: {
      beforeBegin() {
        // (tests: BEGIN fails with an I/O error while this file exists)
        const f = process.env.SB_BEGIN_FAIL_FILE;
        if (f && existsSync(f)) throw Object.assign(new Error("disk I/O error (test)"), { code: "SQLITE_IOERR" });
      },
      fault(phase: FaultPhase, g: GroupInfo) {
        if (phase === "after-commit") commits.push({ at: performance.timeOrigin + performance.now(), kinds: g.kinds, events: g.events });
        if (armed && armed.phase === phase && g.kinds.includes(armed.kind)) {
          process.stdout.write(JSON.stringify({ killed: phase, group: g }) + "\n");
          process.kill(process.pid, "SIGKILL");
        }
      },
    },
  });
  env.SYNC_ACCOUNT = { idFromName: (x: string) => x, get: () => actor.instance };
  await actor.open();
  const object = () => actor.instance as InstanceType<typeof SyncAccount>;
  const call = <T>(kind: string, f: () => Promise<T> | T) => actor.submit(kind, f);

  type SocketData = { wrapper?: PortableWebSocket };
  const server = Bun.serve<SocketData>({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req, srv) {
      const url = new URL(req.url);
      try {
        if (url.pathname === "/enable" && req.method === "POST") {
          // (the Worker's enable: the object, then D1, then the object's confirmation)
          const enabled = await call("rpc", () => object().enable({ account, hash })) as Row;
          if (!("ok" in enabled)) return Response.json(enabled, { status: 409 });
          await d1.prepare("INSERT INTO sync_accounts (account_hash, prefix, state, created, generation) VALUES (?, ?, 'active', ?, ?) ON CONFLICT(account_hash) DO UPDATE SET state='active', generation=excluded.generation")
            .bind(hash, hash.slice(0, 32), Math.floor(Date.now() / 1000), enabled.ok.generation).run();
          return Response.json(await call("rpc", () => object().confirm({ account, generation: enabled.ok.generation })));
        }
        if (url.pathname === "/gate/on") { setGate(env as never, "ops-commit", true); return Response.json({ ok: true }); }
        if (url.pathname === "/gate/off") { setGate(env as never, "ops-commit", false); return Response.json({ ok: true }); }
        if (url.pathname === "/fault") { armed = { phase: url.searchParams.get("phase") as FaultPhase, kind: url.searchParams.get("kind") ?? "message" }; return Response.json({ ok: true }); }
        if (url.pathname === "/health") return Response.json({ actor: actor.health(), disk: { state: diskGate.state, reason: diskGate.reason }, commits: commits.slice(-50), groupSizes: actor.metrics.groupSizes.slice(-200) });
        if (url.pathname === "/socket") {
          if (actor.state !== "ready") return new Response("refused: try again later", { status: 503, headers: { "retry-after": "5" } });
          if (srv.upgrade(req, { data: {} })) return undefined;
        }
      } catch (e) {
        if (e instanceof ActorRefused) return new Response(e.message, { status: 503, headers: { "retry-after": "5" } });
        throw e;
      }
      return new Response("not found", { status: 404 });
    },
    websocket: {
      open(ws) {
        // (the Worker authenticated the session; the object's fetch would accept it with this attachment and tag)
        const session = "local-session";
        const wrapper = new PortableWebSocket(actor, { send: (d) => ws.send(d as never), close: (c, r) => ws.close(c, r) });
        wrapper.serializeAttachment({ account, session, expires: Date.now() + 600_000, checked: Date.now() });
        actor.stateObject.acceptWebSocket(wrapper, [`s:${session}`]);
        ws.data.wrapper = wrapper;
      },
      message(ws, message) {
        const wrapper = ws.data.wrapper!;
        const raw = typeof message === "string" ? message : (message.buffer.slice(message.byteOffset, message.byteOffset + message.byteLength) as ArrayBuffer);
        call("message", () => object().webSocketMessage(wrapper as never, raw)).catch((e) => {
          if (e instanceof ActorRefused || (e as { retryable?: boolean }).retryable) wrapper.closeNow(1013, "try again");
          else console.error("message failed", e);
        });
      },
      close(ws, code) {
        const wrapper = ws.data.wrapper!;
        wrapper.readyState = 3;
        call("close", () => object().webSocketClose(wrapper as never, code)).catch(() => {}).finally(() => actor.sockets.delete(wrapper));
      },
    },
  });
  process.stdout.write(JSON.stringify({ ready: true, url: `http://127.0.0.1:${server.port}`, state: actor.state }) + "\n");
  await new Promise(() => {});
}

// ------------------------------------------------------------------ clients

class Client {
  readonly messages: Row[] = [];
  closed: { code: number; reason: string } | null = null;
  private waiters: Array<{ match: (m: Row) => boolean; resolve: (m: Row) => void }> = [];
  private constructor(readonly ws: WebSocket, readonly device: string) {
    ws.onmessage = (event) => {
      const m = JSON.parse(String(event.data)) as Row;
      m.received = performance.timeOrigin + performance.now();
      this.messages.push(m);
      for (const w of this.waiters.splice(0)) (w.match(m) ? w.resolve(m) : this.waiters.push(w));
    };
    ws.onclose = (e) => { this.closed = { code: e.code, reason: e.reason }; };
  }
  static async open(origin: string, device: string, expectWelcome = true): Promise<Client> {
    const ws = new WebSocket(origin.replace("http", "ws") + "/socket");
    await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error(`socket open refused for ${device}`)); });
    const c = new Client(ws, device);
    ws.send(JSON.stringify({ t: "hello", v: 3, device, name: device, index_after: 0 }));
    if (expectWelcome) await c.wait((m) => m.t === "welcome");
    return c;
  }
  op(path: string, dseq: number, req: number): void {
    this.ws.send(JSON.stringify({ t: "ops", req, ops: [{ dseq, t: 1, by: "person", op: "mkdir", path, kind: "folder" }] }));
  }
  wait(match: (m: Row) => boolean, timeout = 8000): Promise<Row> {
    const found = this.messages.find(match);
    if (found) return Promise.resolve(found);
    return Promise.race([
      new Promise<Row>((resolve) => this.waiters.push({ match, resolve })),
      Bun.sleep(timeout).then(() => { throw new Error(`timeout for ${this.device}: ${JSON.stringify(this.messages).slice(0, 800)} closed=${JSON.stringify(this.closed)}`); }),
    ]);
  }
  acks(): Row[] {
    return this.messages.filter((m) => m.t === "ack");
  }
  close(): void {
    try { this.ws.close(1000, "done"); } catch {}
  }
}

// ------------------------------------------------------------------ processes

type Child = { proc: ChildProcess; url: string; out: Row[] };

async function start(dir: string, extraEnv: Record<string, string> = {}): Promise<Child> {
  // (each start a new boot unless the case names one: a reboot between every kill and restart, as a served site needs)
  const proc = spawn(process.execPath, [import.meta.path, "--serve", dir], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, SAGEBRUSH_TEST_BOOT_ID: crypto.randomUUID(), ...extraEnv } });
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

async function exited(c: Child, timeout = 8000): Promise<string | null> {
  if (c.proc.signalCode || c.proc.exitCode !== null) return c.proc.signalCode ?? String(c.proc.exitCode);
  return Promise.race([
    new Promise<string>((resolve) => c.proc.once("exit", (code, sig) => resolve(sig ?? String(code)))),
    Bun.sleep(timeout).then(() => null),
  ]);
}

const post = async (c: Child, path: string) => {
  const r = await fetch(c.url + path, { method: "POST" });
  const text = await r.text();
  if (!r.ok) throw new Error(`POST ${path}: ${r.status} ${text}`);
  return JSON.parse(text);
};
const health = (c: Child) => fetch(c.url + "/health").then((r) => r.json()) as Promise<Row>;

async function until<T>(f: () => Promise<T | undefined | false>, what: string, timeout = 8000): Promise<T> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await f();
    if (v) return v;
    await Bun.sleep(5);
  }
  throw new Error(`timeout waiting for ${what}`);
}

/** The index as a fresh device reads it after restart: [path, seq, device, dseq] per op. */
async function readIndex(c: Child, device: string): Promise<Row[]> {
  const r = await Client.open(c.url, device);
  const idx = await r.wait((m) => m.t === "index");
  r.close();
  return ((idx.ops as Row[]) ?? []).map((o) => ({ path: o.path, seq: o.seq, device: o.device, dseq: o.dseq }));
}

// ------------------------------------------------------------------ scenarios

function check(cond: unknown, what: string, evidence: unknown): void {
  if (!cond) throw new Error(`FAILED: ${what}: ${JSON.stringify(evidence)}`);
}

async function heldCrash(root: string): Promise<Row> {
  // (criteria 1 and 2: both clients past hello; A and B both received and held at the gate before their writes; SIGKILL)
  const dir = join(root, "held-crash");
  let s = await start(dir);
  await post(s, "/enable");
  const a = await Client.open(s.url, "held-crash-device-a");
  const b = await Client.open(s.url, "held-crash-device-b");
  await post(s, "/gate/on");
  a.op("/unacked-a", 1, 1);
  b.op("/unacked-b", 1, 1);
  const held = await until(async () => { const h = await health(s); return h.actor.inflight >= 2 ? h : undefined; }, "A and B both in flight, held");
  await kill(s);
  const acks = a.acks().length + b.acks().length;
  s = await start(dir);
  const index = await readIndex(s, "held-crash-reader");
  await kill(s);
  check(acks === 0, "no acknowledgment for a write held before its commit", { acks });
  check(!index.some((o) => String(o.path).startsWith("/unacked-")), "neither held write exists after reconstruction", index);
  return { held: { inflight: held.actor.inflight, kinds: held.actor.inflightKinds }, acknowledgments: acks, recoveredOps: index.length };
}

async function releasedThenKilled(root: string): Promise<Row> {
  // (criteria 3 and 4, Workers semantics: A yields before writing, so B may commit first; every ack after its durable
  // commit; SIGKILL at once; both recovered once with their acknowledged seqs)
  const dir = join(root, "released");
  let s = await start(dir);
  await post(s, "/enable");
  const a = await Client.open(s.url, "released-device-a");
  const b = await Client.open(s.url, "released-device-b");
  await post(s, "/gate/on");
  a.op("/acked-a", 1, 1);
  b.op("/acked-b", 1, 1);
  await until(async () => { const h = await health(s); return h.actor.inflight >= 2 ? h : undefined; }, "A and B both in flight, held");
  await post(s, "/gate/off");
  const [ackA, ackB] = await Promise.all([a.wait((m) => m.t === "ack" && m.req === 1), b.wait((m) => m.t === "ack" && m.req === 1)]);
  const h = await health(s);
  await kill(s);
  const commits = (h.commits as Row[]).filter((c) => c.kinds.includes("message"));
  const commitBefore = (t: number) => commits.filter((c) => c.at <= t).at(-1);
  const seqA = Number(ackA.ops[0].seq), seqB = Number(ackB.ops[0].seq);
  s = await start(dir);
  const index = await readIndex(s, "released-reader-dev");
  await kill(s);
  const acked = index.filter((o) => String(o.path).startsWith("/acked-"));
  const byPath = new Map(acked.map((o) => [o.path, o]));
  check(acked.length === 2 && byPath.get("/acked-a")?.seq === seqA && byPath.get("/acked-b")?.seq === seqB, "both acknowledged writes, once each, with their acknowledged seqs", { acked, seqA, seqB });
  const cA = commitBefore(ackA.received), cB = commitBefore(ackB.received);
  check(cA && cB, "each ack follows a durable commit of its event", { ackA: ackA.received, ackB: ackB.received, commits });
  return {
    acknowledgments: { a: { seq: seqA, receivedAfterCommitMs: +(ackA.received - cA.at).toFixed(3) }, b: { seq: seqB, receivedAfterCommitMs: +(ackB.received - cB.at).toFixed(3) } },
    commitOrder: seqA < seqB ? "A then B" : "B then A",
    commitsWithBoth: commits.filter((c) => c.events >= 2).length,
    recovered: acked,
  };
}

async function burst(root: string, perClient = 50): Promise<Row> {
  // (group commit without the gate: two clients each send a burst; every ack recovered once after SIGKILL)
  const dir = join(root, "burst");
  let s = await start(dir);
  await post(s, "/enable");
  const a = await Client.open(s.url, "burst-device-aaaa");
  const b = await Client.open(s.url, "burst-device-bbbb");
  const h0 = await health(s);
  for (let i = 1; i <= perClient; i++) {
    a.op(`/burst-a-${i}`, i, i);
    b.op(`/burst-b-${i}`, i, i);
  }
  await Promise.all([a.wait((m) => m.t === "ack" && m.req === perClient, 20_000), b.wait((m) => m.t === "ack" && m.req === perClient, 20_000)]);
  const h = await health(s);
  await kill(s);
  const acked = new Map<string, number>();
  for (const c of [a, b]) for (const m of c.acks()) for (const o of m.ops) if (o.seq !== undefined) acked.set(`${c.device}:${o.dseq}`, o.seq);
  s = await start(dir);
  const index = await readIndex(s, "burst-reader-dev");
  await kill(s);
  const burstOps = index.filter((o) => String(o.path).startsWith("/burst-"));
  const seen = new Map<string, number>();
  for (const o of burstOps) seen.set(`${o.device}:${o.dseq}`, o.seq);
  check(burstOps.length === 2 * perClient && seen.size === 2 * perClient, "every burst op exactly once", { n: burstOps.length });
  for (const [k, seq] of acked) check(seen.get(k) === seq, "acknowledged seq recovered", { k, seq, got: seen.get(k) });
  // (per device, dseq order is seq order)
  for (const d of ["burst-device-aaaa", "burst-device-bbbb"]) {
    const ops = burstOps.filter((o) => o.device === d);
    for (let i = 1; i < ops.length; i++) check(ops[i].seq > ops[i - 1].seq && ops[i].dseq === ops[i - 1].dseq + 1, "receipt order kept per device", ops.slice(i - 1, i + 1));
  }
  const sizes = (h.groupSizes as number[]).slice(-(h.actor.commits - h0.actor.commits)).filter((n) => n > 0);
  return {
    ops: 2 * perClient,
    events: h.actor.events - h0.actor.events,
    durableCommits: h.actor.commits - h0.actor.commits,
    largestGroup: Math.max(...sizes),
    groupSizeHistogram: sizes.reduce((h: Row, n) => ((h[n] = (h[n] ?? 0) + 1), h), {}),
    recoveredOnce: burstOps.length,
  };
}

async function faultPhase(root: string, phase: FaultPhase): Promise<Row> {
  // (criterion 5: SIGKILL at one phase of the group holding the op; restart; replay the same operation id)
  const dir = join(root, `phase-${phase}`);
  const path = `/phase-${phase}`;
  const device = "phase-device-aaaa";
  let s = await start(dir);
  await post(s, "/enable");
  const a = await Client.open(s.url, device);
  await post(s, `/fault?phase=${phase}&kind=message`);
  a.op(path, 1, 1);
  const how = await exited(s);
  check(how === "SIGKILL", "the server was killed at the phase", { how, out: s.out });
  await Bun.sleep(50);
  const ackBefore = a.acks().find((m) => m.req === 1);
  s = await start(dir);
  const before = (await readIndex(s, "phase-reader-dev1")).filter((o) => o.path === path);
  const r = await Client.open(s.url, device);
  const welcome = await r.wait((m) => m.t === "welcome");
  r.op(path, 1, 7);
  const replay = await r.wait((m) => m.t === "ack" && m.req === 7);
  r.close();
  const after = (await readIndex(s, "phase-reader-dev2")).filter((o) => o.path === path);
  await kill(s);
  const committed = before.length === 1;
  const replaySeq = replay.ops[0].seq;
  check(after.length === 1, "exactly once after replay", after);
  check(before.length <= 1, "never duplicated by the crash", before);
  if (ackBefore) check(committed && ackBefore.ops[0].seq === after[0].seq, "an acknowledged op survived with its seq", { ackBefore, after });
  if (committed) check(replaySeq === before[0].seq, "a replay after commit returns the stored result", { replaySeq, before });
  if (phase === "before-begin" || phase === "after-mutation") check(!ackBefore && !committed, "nothing acknowledged or committed before COMMIT", { ackBefore, before });
  if (phase === "after-commit") check(!ackBefore && committed, "committed but not acknowledged: replay answers it", { ackBefore, before });
  return { phase, acknowledgedBeforeKill: !!ackBefore, committedBeforeKill: committed, nextDseqAfterRestart: welcome.next_dseq, replay: { seq: replaySeq, sameAsStored: committed ? replaySeq === before[0].seq : null }, occurrencesAfterReplay: after.length };
}

async function fsyncFailure(root: string, shim: string): Promise<Row> {
  // (criterion 6: a commit whose fsync fails: no success, the actor refused, and refused again after a restart)
  const dir = join(root, "fsync-failure");
  const trigger = join(root, "fsync-fail-now");
  const shimEnv = { LD_PRELOAD: shim, SB_FSYNC_FAIL_FILE: trigger, SB_FSYNC_FAIL_MATCH: "/objects/" };
  let s = await start(dir, shimEnv);
  await post(s, "/enable");
  const a = await Client.open(s.url, "fsync-device-aaaa");
  const healthy = await health(s);
  writeFileSync(trigger, "");
  a.op("/during-fsync-failure", 1, 1);
  await until(async () => a.closed ?? undefined, "the client's socket closed", 8000);
  unlinkSync(trigger);
  const refused = await health(s);
  // (no new socket is taken while stopped)
  const upgrade = await fetch(s.url + "/socket").then((r) => r.status);
  await kill(s);
  check(a.acks().length === 0, "no success for the failed commit", a.acks());
  check(refused.actor.state === "refused" && refused.disk.state === "poisoned", "the actor is refused and the whole site stopped", refused);
  const after = await afterDiskFault(dir, "/during-fsync-failure");
  return {
    pragmas: healthy.actor.pragmas,
    client: { acknowledgments: 0, closed: a.closed },
    stopped: { actor: refused.actor.state, disk: refused.disk, socketUpgradeStatus: upgrade },
    ...after,
  };
}

/**
 * After a disk fault (the server already killed): recorded in state/disk-state.json (no object's marker), refused in the
 * same boot, and after a reboot checked, then serving with every acknowledged op intact.  What the ambiguous op became
 * is reported, not assumed.
 */
async function afterDiskFault(dir: string, ambiguousPath: string | null, seedPath?: string): Promise<Row> {
  const record = JSON.parse(readFileSync(join(dir, "state", "disk-state.json"), "utf8"));
  check(record.state === "poisoned" && markers(dir).length === 0, "the stop is recorded for the site, not as one object's refusal", { record, markers: markers(dir) });
  const same = await start(dir, { SAGEBRUSH_TEST_BOOT_ID: record.boot_id });
  const refusedAtStart = same.out.find((m) => m.startRefused)?.startRefused ?? null;
  await kill(same);
  check(refusedAtStart && /reboot/.test(refusedAtStart), "a restart in the same boot is refused", { out: same.out });
  const s = await start(dir);
  const back = await health(s);
  const index = await readIndex(s, "rebooted-reader-dev");
  await kill(s);
  check(back.actor.state === "ready" && back.disk.state !== "poisoned" && (!seedPath || index.some((o) => o.path === seedPath)), "after a reboot: checked, serving, every acknowledged op intact", { back, index });
  return {
    record: { state: record.state, reason: record.reason },
    sameBoot: refusedAtStart,
    afterReboot: { actor: back.actor.state, ...(ambiguousPath ? { ambiguousOpPresent: index.some((o) => o.path === ambiguousPath) } : {}) },
  };
}

// ---- startup and BEGIN failures: refused durably, and still refused after a restart without the fault

const objectFile = (dir: string) => join(dir, "objects", "sync-account", `${hash}.sqlite`);
const markers = (dir: string) => (existsSync(join(dir, "state")) ? Bun.spawnSync(["ls", join(dir, "state")]).stdout.toString().trim().split("\n").filter((m) => m.startsWith("refused-")) : []);

/** A server with one acknowledged op, killed: the starting point of each startup fault. */
async function seeded(dir: string, path: string): Promise<void> {
  const s = await start(dir);
  await post(s, "/enable");
  const a = await Client.open(s.url, "seed-device-aaaa");
  a.op(path, 1, 1);
  await a.wait((m) => m.t === "ack" && m.req === 1);
  await kill(s);
}

/** After the fault: refused now, refused after a restart without it, and serving (with the seed op) once cleared. */
async function refusedAcrossRestart(dir: string, faulty: Child, seedPath: string): Promise<Row> {
  const during = (await health(faulty)).actor;
  await kill(faulty);
  check(during.state === "refused", "refused when the fault happens", during);
  const recorded = markers(dir);
  check(recorded.length === 1, "the refusal is recorded", recorded);
  let s = await start(dir);
  const after = (await health(s)).actor;
  let socket = "accepted";
  try {
    await Client.open(s.url, "after-device-aaaa");
  } catch (e) {
    socket = (e as Error).message;
  }
  await kill(s);
  check(after.state === "refused" && socket !== "accepted", "still refused after a restart without the fault", { after, socket });
  for (const m of recorded) rmSync(join(dir, "state", m));
  s = await start(dir);
  const cleared = (await health(s)).actor;
  const index = await readIndex(s, "cleared-reader-dev");
  await kill(s);
  check(cleared.state === "ready" && index.some((o) => o.path === seedPath), "serves again once an operator clears it, the acknowledged op intact", { cleared, index });
  return { during: { state: during.state, reason: during.reason }, afterRestart: { state: after.state, reason: after.reason, socket }, afterOperatorClear: cleared.state };
}

async function openEio(root: string, shim: string): Promise<Row> {
  const dir = join(root, "open-eio");
  const trigger = join(root, "open-eio-now");
  await seeded(dir, "/seed-open");
  writeFileSync(trigger, "");
  const s = await start(dir, { LD_PRELOAD: shim, SB_FSYNC_FAIL_FILE: trigger, SB_FSYNC_FAIL_MATCH: "/objects/" });
  unlinkSync(trigger);
  const during = await health(s);
  await kill(s);
  check(during.actor.state === "refused" && during.disk.state === "poisoned", "an fsync failure while opening: the site stopped", during);
  return { during: { actor: during.actor.state, disk: during.disk }, ...(await afterDiskFault(dir, null, "/seed-open")) };
}

async function constructorFault(root: string): Promise<Row> {
  const dir = join(root, "constructor-fault");
  await seeded(dir, "/seed-construct");
  const s = await start(dir, { SB_CONSTRUCT_FAIL: "1" });
  const out = await refusedAcrossRestart(dir, s, "/seed-construct");
  const { Database } = await import("bun:sqlite");
  const db = new Database(objectFile(dir), { readonly: true });
  const probe = db.query("SELECT 1 FROM sqlite_master WHERE name = 'construct_probe'").get();
  db.close();
  check(!probe, "the failed constructor's write was rolled back", { probe });
  return { ...out, constructorWriteRolledBack: !probe };
}

async function beginIoerr(root: string): Promise<Row> {
  const dir = join(root, "begin-ioerr");
  const trigger = join(root, "begin-ioerr-now");
  await seeded(dir, "/seed-begin");
  const s = await start(dir, { SB_BEGIN_FAIL_FILE: trigger });
  const a = await Client.open(s.url, "seed-device-aaaa");
  writeFileSync(trigger, "");
  a.op("/during-begin-failure", 2, 2);
  await until(async () => a.closed ?? undefined, "the client's socket closed");
  unlinkSync(trigger);
  check(a.acks().length === 0, "no success while BEGIN fails", a.acks());
  const during = await health(s);
  await kill(s);
  check(during.disk.state === "poisoned", "a failed BEGIN: the site stopped", during);
  return { client: { acknowledgments: 0, closed: a.closed }, during: { actor: during.actor.state, disk: during.disk }, ...(await afterDiskFault(dir, "/during-begin-failure", "/seed-begin")) };
}

async function beginBusy(root: string): Promise<Row> {
  // (a clean lock conflict: another process holds the write lock; the request fails retryably, nothing is refused)
  const dir = join(root, "begin-busy");
  await seeded(dir, "/seed-busy");
  const s = await start(dir);
  const a = await Client.open(s.url, "seed-device-aaaa");
  const locker = spawn("python3", ["-c", "import sqlite3,sys,time; c=sqlite3.connect(sys.argv[1], isolation_level=None, timeout=5); c.execute('BEGIN IMMEDIATE'); print('locked', flush=True); time.sleep(float(sys.argv[2])); c.execute('COMMIT')", objectFile(dir), "1.5"], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((resolve) => locker.stdout!.once("data", () => resolve()));
  a.op("/during-lock", 2, 2);
  const refusal = await a.wait((m) => m.req === 2);
  const during = (await health(s)).actor;
  await new Promise<void>((resolve) => locker.once("exit", () => resolve()));
  a.op("/during-lock", 2, 3);
  const ack = await a.wait((m) => m.t === "ack" && m.req === 3);
  const after = (await health(s)).actor;
  await kill(s);
  check(refusal.t === "error" && during.state === "ready" && markers(dir).length === 0, "a lock conflict is a retryable error and refuses nothing", { refusal, during });
  check(ack.ops[0].seq !== undefined && after.state === "ready", "the retry succeeds once the lock is gone", { ack, after });
  return { whileLocked: { answer: { t: refusal.t, code: refusal.code }, state: during.state }, retry: { seq: ack.ops[0].seq, state: after.state } };
}

async function main(): Promise<void> {
  if (process.argv[2] === "--serve") return serve(process.argv[3]);
  const root = process.argv[2] ?? "/tmp/sagebrush-portable-durability";
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const shim = join(root, "fsync-fail.so");
  const cc = spawnSync("cc", ["-shared", "-fPIC", "-O2", "-o", shim, join(dirname(import.meta.path), "fsync-fail.c"), "-ldl"], { encoding: "utf8" });
  if (cc.status !== 0) throw new Error("building the fsync shim failed: " + cc.stderr);
  const only = process.argv[3]?.split(",");
  const want = (k: string) => !only || only.includes(k);
  const result: Row = { bun: Bun.version };
  if (want("held")) result.heldCrash = await heldCrash(root);
  if (want("released")) result.releasedThenKilled = await releasedThenKilled(root);
  if (want("burst")) result.groupCommitBurst = await burst(root);
  if (want("phases")) {
    result.faultPhases = [];
    for (const p of ["before-begin", "after-mutation", "after-commit", "after-reply"] as FaultPhase[]) result.faultPhases.push(await faultPhase(root, p));
  }
  if (want("fsync")) result.fsyncFailure = await fsyncFailure(root, shim);
  if (want("open")) result.openEio = await openEio(root, shim);
  if (want("construct")) result.constructorFault = await constructorFault(root);
  if (want("begin")) result.beginIoerr = await beginIoerr(root);
  if (want("busy")) result.beginBusy = await beginBusy(root);
  result.ok = true;
  console.log(JSON.stringify(result, null, 2));
}

await main();
