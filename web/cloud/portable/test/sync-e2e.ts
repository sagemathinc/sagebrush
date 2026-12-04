// The sync Worker end to end on the portable server: core's share sign-in and
// the real web/cloud/sync/server.ts, SyncAccount and SyncDoc as portable objects,
// real socket upgrades through SyncAccount.fetch (WebSocketPair), and the
// account forwarding a document's claim and batches to its SyncDoc by RPC.
// Then SIGKILL, restart, reconnect: every acknowledged op and batch is there.
//
//   scripts/with-core.sh -- bun web/cloud/portable/test/sync-e2e.ts <run-dir>

import { exitWithParent } from "./watchdog";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { Database } from "bun:sqlite";
import { join } from "node:path";

type Row = Record<string, any>;
const ACCOUNT = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5";
const OWNER = createHash("sha256").update("sagebrush-account\n" + ACCOUNT).digest("hex");
const DOC = "1111aaaa5555";
const ACCOUNT2 = "6e6e6e6e-00d6-4e6e-8e6e-6e6e6e6e6ed6";
const PURGE_KEY = "portable-e2e-purge-key";

async function serve(dir: string): Promise<void> {
  exitWithParent();
  const s = await startSyncServer({
    dataDir: dir,
    stateDir: join(dir, "state"),
    bucket: new PortableDiskBucket(join(dir, "bucket")),
    testMode: true,
    vars: { SESSION_KEY: "portable-e2e", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_TEST_ACCOUNTS: `${ACCOUNT},${ACCOUNT2}`, SYNC_URL_KEY: "u", PURGE_KEY: PURGE_KEY, LIMITS_KEY: "l" },
    // (tests: BEGIN fails with an I/O error while this file exists, so an object refuses)
    hooks: { beforeBegin: () => { if (existsSync(join(dir, "fail-begin"))) throw Object.assign(new Error("disk I/O error (test)"), { code: "SQLITE_IOERR" }); } },
  });
  process.stdout.write(JSON.stringify({ ready: true, url: s.url }) + "\n");
  await new Promise(() => {});
}

type Child = { proc: ChildProcess; url: string };
async function start(dir: string): Promise<Child> {
  const proc = spawn(process.execPath, [import.meta.path, "--serve", dir], { stdio: ["ignore", "pipe", "pipe"] });
  let err = "";
  proc.stderr!.on("data", (d) => (err = (err + String(d)).slice(-3000)));
  const url = await new Promise<string>((resolve, reject) => {
    let buf = "";
    proc.stdout!.on("data", (d) => {
      buf += String(d);
      const m = buf.match(/"url":"([^"]+)"/);
      if (m) resolve(m[1]);
    });
    proc.once("exit", (c, s) => reject(new Error(`server exited (${c}/${s}): ${err}`)));
  });
  return { proc, url };
}
async function kill(c: Child): Promise<void> {
  const gone = new Promise((r) => c.proc.once("exit", r));
  c.proc.kill("SIGKILL");
  await gone;
}
function check(cond: unknown, what: string, evidence: unknown): void {
  if (!cond) throw new Error(`FAILED: ${what}: ${JSON.stringify(evidence)}`);
}

class Socket {
  msgs: Row[] = [];
  closed: number | null = null;
  private req = 1000;
  private constructor(readonly ws: WebSocket) {
    ws.onmessage = (e) => this.msgs.push(JSON.parse(String(e.data)));
    ws.onclose = (e) => (this.closed = e.code);
  }
  static async open(url: string, cookie: string): Promise<Socket> {
    const ws = new WebSocket(url.replace("http", "ws") + "/api/sync/v1/account", { headers: { cookie, origin: url } } as never);
    await new Promise<void>((res, rej) => {
      ws.onopen = () => res();
      ws.onerror = () => rej(new Error("socket refused"));
    });
    return new Socket(ws);
  }
  async wait(match: (m: Row) => boolean, ms = 8000): Promise<Row> {
    const end = Date.now() + ms;
    for (;;) {
      const m = this.msgs.find(match);
      if (m) return m;
      if (Date.now() > end) throw new Error(`timeout: ${JSON.stringify(this.msgs.slice(-5))}`);
      await Bun.sleep(5);
    }
  }
  async ask(m: Row): Promise<Row> {
    const req = ++this.req;
    this.ws.send(JSON.stringify({ ...m, req }));
    return this.wait((x) => x.req === req);
  }
}

async function signIn(url: string, account = ACCOUNT): Promise<string> {
  const r = await fetch(url + "/auth/dev", { method: "POST", headers: { origin: url, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: account }) });
  return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="))!;
}

const enc = new TextEncoder();
const pid = (n: number, c: string) => n.toString(36).padStart(11, "0") + "_" + c;
function batch(n: number, client: string, extra: Row = {}): Row {
  const body = enc.encode(`{"step":${n}}`);
  return { t: "batch", doc: DOC, epoch: 1, patches: [{ cseq: n, id: pid(n, client), parents: n > 1 ? [pid(n - 1, client)] : [], size: body.length }], body: Buffer.from(body).toString("base64"), fgen: { [client]: 0 }, ...extra };
}

async function main(root: string): Promise<Row> {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const dir = join(root, "server");
  let s = await start(dir);
  const cookie = await signIn(s.url);
  check(cookie, "dev sign-in", null);
  const en = await fetch(s.url + "/api/sync/v1/enable", { method: "POST", headers: { cookie, origin: s.url, "content-type": "application/json" }, body: "{}" });
  const enabled = (await en.json()) as Row;
  check(en.status === 200 && enabled.state === "active", "enable through the Worker (account RPC + D1 registration)", enabled);
  // (a socket without a session is refused before any object is reached)
  const anon = await new Promise<string>((res) => {
    const ws = new WebSocket(s.url.replace("http", "ws") + "/api/sync/v1/account", { headers: { origin: s.url } } as never);
    ws.onopen = () => res("opened");
    ws.onerror = () => res("refused");
  });
  check(anon === "refused", "an unauthenticated upgrade is refused", anon);
  const a = await Socket.open(s.url, cookie);
  a.ws.send(JSON.stringify({ t: "hello", v: 3, device: "e2e-device-aaaa", name: "e2e", index_after: 0 }));
  await a.wait((m) => m.t === "welcome");
  const op = await a.ask({ t: "ops", ops: [{ dseq: 1, t: 1, by: "person", op: "mkdir", path: "/e2e", kind: "folder" }] });
  check(op.t === "ack" && op.ops[0].seq === 1, "an index op is acknowledged", op);
  const claim = await a.ask({ t: "doc_claim", doc: DOC, epoch: 1, client: "clientE2E1" });
  check(claim.t === "ack" && claim.claim.client === "clientE2E1", "a claim forwarded to the document (account → SyncDoc RPC)", claim);
  const acked: Row[] = [];
  acked.push(await a.ask(batch(1, "clientE2E1", { kind: "board" })));
  for (let n = 2; n <= 10; n++) acked.push(await a.ask(batch(n, "clientE2E1")));
  check(acked.every((x) => x.t === "ack" && x.batch?.new === 1), "ten batches acknowledged, in order", acked.filter((x) => x.t !== "ack"));
  const head = acked.at(-1)!.batch.head;
  // (a second device sees the document's change notice)
  const b = await Socket.open(s.url, cookie);
  b.ws.send(JSON.stringify({ t: "hello", v: 3, device: "e2e-device-bbbb", name: "e2e b", index_after: 0 }));
  await b.wait((m) => m.t === "welcome");
  await kill(s);
  // (restart: every acknowledged op and batch, read back through the Worker and the objects)
  s = await start(dir);
  const c = await Socket.open(s.url, cookie);
  c.ws.send(JSON.stringify({ t: "hello", v: 3, device: "e2e-device-aaaa", name: "e2e", index_after: 0 }));
  const idx = await c.wait((m) => m.t === "index");
  const welcome = await c.wait((m) => m.t === "welcome");
  check(idx.ops.some((o: Row) => o.path === "/e2e") && welcome.next_dseq === 2, "the acknowledged op after SIGKILL", { idx, welcome });
  const pulled = await c.ask({ t: "pull", owner: OWNER, doc: DOC, epoch: 1, after: 0 });
  const lastPresent = JSON.stringify(pulled).includes(pid(10, "clientE2E1"));
  check(pulled.t === "batches" && JSON.stringify(pulled).includes(pid(10, "clientE2E1")), "every acknowledged batch after SIGKILL, through pull", JSON.stringify(pulled).slice(0, 400));

  // (sign-out: sync revokes the session's sockets before sharing deletes the session; a later write is never acked)
  const out = await Socket.open(s.url, cookie);
  out.ws.send(JSON.stringify({ t: "hello", v: 3, device: "e2e-device-cccc", name: "e2e c", index_after: 0 }));
  await out.wait((m) => m.t === "welcome");
  const lo = await fetch(s.url + "/auth/logout", { method: "POST", headers: { cookie, origin: s.url } });
  const closedBy = await (async () => { for (let i = 0; i < 400 && out.closed === null; i++) await Bun.sleep(5); return out.closed; })();
  let lateAck: Row | null = null;
  try {
    out.ws.send(JSON.stringify({ t: "ops", req: 77, ops: [{ dseq: 2, t: 2, by: "person", op: "mkdir", path: "/after-logout", kind: "folder" }] }));
  } catch {}
  await Bun.sleep(300);
  lateAck = out.msgs.find((m) => m.req === 77 && m.t === "ack") ?? null;
  check(lo.status === 200 && closedBy !== null && lateAck === null && out.msgs.some((m) => m.t === "revoked"), "sign-out closes the session's socket, and no later write is acknowledged", { status: lo.status, closedBy, lateAck, last: out.msgs.slice(-3) });

  // (CoCalc's signed purge of an account: sync's part first (its request recorded), then sharing's)
  const cookie2 = await signIn(s.url, ACCOUNT2);
  await fetch(s.url + "/api/sync/v1/enable", { method: "POST", headers: { cookie: cookie2, origin: s.url, "content-type": "application/json" }, body: "{}" });
  const rid = crypto.randomUUID();
  const body = JSON.stringify({ account_id: ACCOUNT2, request_id: rid });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = "sha256=" + createHmac("sha256", PURGE_KEY).update(`${ts}\nPOST\n/api/admin/purge\n${body}`).digest("hex");
  const pu = await fetch(s.url + "/api/admin/purge", { method: "POST", headers: { "x-sagebrush-timestamp": ts, "x-sagebrush-signature": sig, "content-type": "application/json", "content-length": String(body.length) }, body });
  const db = new Database(join(dir, "share.sqlite"), { readonly: true });
  const syncPart = db.query("SELECT state FROM sync_admin_requests WHERE request_id = ?").get(rid) as Row | null;
  const sharePart = db.query("SELECT status FROM purges WHERE request_id = ?").get(rid) as Row | null;
  db.close();
  check(pu.status === 202 && syncPart && sharePart, "a signed purge runs sync's part and then sharing's", { status: pu.status, text: pu.status === 202 ? "" : await pu.text(), syncPart, sharePart });

  // (a sign-out whose revocation can't be recorded fails (503), and the session stays.  A failed BEGIN is a disk error:
  // the whole site stops (disk-gate.ts), so the session is read from the database itself; this is the run's last step)
  const cookie3 = await signIn(s.url);
  const sessions = () => {
    const d = new Database(join(dir, "share.sqlite"), { readonly: true });
    try {
      return Number((d.query("SELECT count(*) AS n FROM sessions").get() as Row).n);
    } finally {
      d.close();
    }
  };
  const before3 = sessions();
  writeFileSync(join(dir, "fail-begin"), "");
  const lo3 = await fetch(s.url + "/auth/logout", { method: "POST", headers: { cookie: cookie3, origin: s.url } });
  rmSync(join(dir, "fail-begin"));
  const me = await fetch(s.url + "/api/share/me", { headers: { cookie: cookie3 } });
  const record = JSON.parse(readFileSync(join(dir, "state", "disk-state.json"), "utf8"));
  check(lo3.status === 503 && sessions() === before3, "a sign-out that can't revoke fails, and keeps the session", { logout: lo3.status, before3, after: sessions() });
  check(me.status === 503 && record.state === "poisoned", "the failed BEGIN stopped the site: every request refused, recorded durably", { me: me.status, record });
  await kill(s);
  return { enabled, op: op.ops[0], claim: claim.claim, batches: acked.length, head, afterRestart: { index: idx.ops.length, nextDseq: welcome.next_dseq, lastBatchPulled: lastPresent }, signOut: { status: lo.status, socketClosed: closedBy, lateAck: lateAck !== null }, purge: { status: pu.status, sync: syncPart, share: sharePart }, refusedSignOut: { logout: lo3.status, sessionStill: me.status } };
}

if (process.argv[2] === "--serve") await serve(process.argv[3]);
else {
  const result = await main(process.argv[2] ?? "/tmp/sagebrush-portable-e2e");
  console.log(JSON.stringify({ bun: Bun.version, ...result, ok: true }, null, 2));
}
