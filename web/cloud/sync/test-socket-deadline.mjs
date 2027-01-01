// ci: web-sync.10 order=60
// A sync socket's session end (web/cloud/sync/session-end.ts), in Miniflare with real Durable Objects, D1 and a deployment
// whose sign-in is its own (AUTH_PROVIDER "local", its sessions written straight into D1 here): at or past a socket's
// stored end nothing is sent to it, not even a notice another device caused, and it is closed to connect again; a
// message it sends then is decided by D1 (gone: revoked; moved by activity elsewhere: carried on); with the alarm held
// off, the send and receive checks still stand; with it, a silent socket is closed at its end, and one socket's later
// end never postpones another's.  Also the local plan (SYNC_PLAN) and SYNC_ADMIT "all".
//
//   node web/cloud/sync/test-socket-deadline.mjs
import { createHash, randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { buildEntry, makeSocket, migrate } from "./test-harness.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const SITE = "https://sagebrush.test";

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowS = () => Math.floor(Date.now() / 1000);
const sha = (s) => createHash("sha256").update(s).digest("hex");

// Only this Miniflare entry adds these probes to the bundled Worker.
const script = buildEntry("test-entry.ts") + `
export class DeadlineAccount extends SyncAccount {
  testRevocations(sessions) {
    return sessions.map((session) => ({
      recorded: this.ctx.storage.sql.exec("SELECT 1 FROM revoked_sessions WHERE session_hash = ? AND expires > ?", session, Date.now()).toArray().length === 1,
      open: this.ctx.getWebSockets("s:" + session).filter((ws) => ws.readyState < 2).length,
    }));
  }
}

// Tell the test when the request actually reaches a held gate, before it starts polling.
const runGate = gate;
gate = async (env, name) => {
  if (gateOn(env, name)) await env.AT_GATE.fetch(env.SYNC_SITE_ORIGIN + "/" + name);
  return runGate(env, name);
};

// A reply on another socket orders sends, but can beat a timer scheduled by the closing turn.
// Keep that turn open through its timers, including a callback that schedules another one.
import { AsyncLocalStorage } from "node:async_hooks";
const turn = new AsyncLocalStorage();
function setTimeout(fn, ms, ...args) {
  const timers = turn.getStore();
  if (!timers) return globalThis.setTimeout(fn, ms, ...args);
  const { promise, resolve } = Promise.withResolvers();
  timers.push(promise);
  return globalThis.setTimeout(() => resolve(fn(...args)), ms);
}
export class DeadlineDoc extends SyncDoc {
  testExpire(session, end) {
    const [ws] = this.ctx.getWebSockets("s:" + session);
    ws.serializeAttachment({ ...ws.deserializeAttachment(), session_expires: end });
    this.expired = session;
  }
  async webSocketMessage(ws, raw) {
    if (ws.deserializeAttachment().session !== this.expired) return super.webSocketMessage(ws, raw);
    const timers = [];
    await this.ctx.blockConcurrencyWhile(async () => {
      await turn.run(timers, () => super.webSocketMessage(ws, raw));
      for (const timer of timers) await timer;
    });
  }
}
`;
const PLAN = JSON.stringify({ storage_bytes: 1 << 24, max_file_bytes: 50_000, sync: { enabled: true, version_bytes: 1000, read_bytes_per_day: 1 << 24 } });
const bindings = (extra) => ({ AUTH_PROVIDER: "local", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 1 << 24, max_file_bytes: 50_000 }), SYNC_PLAN: PLAN, SYNC_ADMIT: "all", SYNC_SITE_ORIGIN: SITE, SYNC_TEST_PIN_MS: "1000", ...extra });
const worker = (extra, atGate) => new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "sync", modules: true, script, serviceBindings: { AT_GATE: atGate }, compatibilityFlags: ["nodejs_als"], compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], bindings: bindings(extra), routes: ["sagebrush.test/*"], durableObjects: { SYNC_ACCOUNT: { className: "DeadlineAccount", useSQLite: true }, SYNC_DOC: { className: "DeadlineDoc", useSQLite: true } }, ratelimits: { SYNC_PREAUTH: { namespace_id: "1", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91", simple: { limit: 1000000, period: 60 } }, SYNC_FILES_LIMIT: { namespace_id: "2", simple: { limit: 100000, period: 60 } } } }] }));

/** Each session's end as it was made (ms), by its cookie; and, while `inTime` opens, the ends of the sessions made and
 * what was refused or closed before its session's end. */
const endOf = new Map();
let opening = null;
function madeSession(cookie, end) {
  endOf.set(cookie, end * 1000);
  opening?.ends.push(end * 1000);
  return cookie;
}

/** A 'local' session row ending `ends` seconds from now: an idle limit of max(600, ends + 60) s, its last use that long
 * before the end (in the past, as a real row's is); for a short one the absolute end is the end too, so no touch (the
 * upgrade itself is activity) moves it. */
async function session(db, account, ends) {
  const token = randomBytes(32).toString("base64url");
  const t = nowS();
  await db.prepare("INSERT OR IGNORE INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, 'X', ?3, ?3)").bind(account, `${account}@example.com`, t).run();
  const idle = Math.max(600, ends + 60);
  await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, idle_s, last_used) VALUES (?1, ?2, ?3, ?4, 'local', ?5, ?6, ?7)")
    .bind(sha(token), account, t, t + ends, ends < 600 ? t + ends : t + 86400, idle, t + ends - idle).run();
  return madeSession(`__Host-sb_session=${token}`, t + ends);
}

async function setup(extra) {
  const reached = new Map();
  const mf = worker(extra, (req) => {
    reached.get(new URL(req.url).pathname.slice(1))?.resolve();
    return new Response(null);
  });
  const db = await mf.getD1Database("SHARE_DB");
  await migrate(db);
  const fetchAt = (origin, path, init = {}) => dispatch(mf, origin + path, { redirect: "manual", ...init });
  const open = makeSocket(fetchAt, SITE, (id) => id.slice(id.indexOf("_") + 1));
  const socket = async (cookie, ...at) => {
    const s = await open(cookie, ...at), during = opening;
    const early = (what) => {
      const left = (endOf.get(cookie) ?? Infinity) - Date.now();
      if (left > 0) during?.early.push(`a socket ${what} ${left === Infinity ? "whose session has no known end" : `${left} ms before its session's end`}`);
    };
    if (s.status !== 101) early(`refused (${s.status})`);
    else if (s.closed !== null) early(`closed (${s.closed})`);
    else s.ws.addEventListener("close", (e) => early(`closed (${e.code})`));
    return s;
  };
  const post = (cookie, path, body) => fetchAt(SITE, path, { method: "POST", headers: { cookie, origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const hello = async (s, device) => {
    if (s.status !== 101) throw new Error(`${device}: its socket was refused (${s.status})`);
    s.send({ t: "hello", v: 3, device, name: "test", index_after: 0 });
    // (a close ends the wait at once: no answer comes after it)
    const closed = s.whenClosed(6000).then((code) => (code === null ? null : Promise.reject(new Error(`${device}: its socket was closed during its hello (${code})`))));
    const answers = (async () => {
      const w = await s.next((m) => m.t === "welcome" || m.t === "error");
      await s.next((m) => m.t === "index");
      return w;
    })();
    return Promise.race([answers, closed.then(() => answers)]);
  };
  const gs = async (name, on) => {
    if (on) reached.set(name, Promise.withResolvers());
    await fetchAt(SITE, `/__test/gate?name=${name}&on=${on ? 1 : 0}`, { method: "POST" });
  };
  const atGate = (name, pending) => Promise.race([reached.get(name).promise, pending.then(() => { throw new Error("sign-out missed " + name); })]);
  return { mf, db, fetchAt, socket, post, hello, gs, atGate };
}
/** What `open` makes: sessions about to end, and their sockets. A machine that stalls past an end finds its socket
 * refused or closed, which says nothing about the server: `open` is then run again, its sessions new. Never so for what
 * was seen before that session's own end, on this clock (the server acted earlier still): that is thrown, however late
 * `open` itself comes back. */
async function inTime(open) {
  for (let i = 1; ; i++) {
    const seen = (opening = { ends: [], early: [] });
    let made, error = null;
    try {
      made = await open();
    } catch (e) {
      error = e;
    }
    opening = null;
    const late = Date.now() >= Math.min(...seen.ends);
    if (seen.early.length) throw new Error(seen.early.join("; "), { cause: error });
    if (!late && error) throw error;
    if (!late) return made;
    if (i === 5) throw new Error("opened too late 5 times: a session had ended before its sockets were ready", { cause: error });
    console.log(`(opened again: a session ended before its sockets were ready${error ? `: ${error.message}` : ""})`);
  }
}
const sessionHash = (cookie) => sha(cookie.split("=")[1]);
/** One snapshot at the response, before waiting for any client. Check the record and the sockets separately:
 * sending the revocation frame doesn't mean the object has closed the socket. */
async function revokedAtResponse(acct, row, ...cookies) {
  const states = await acct.testRevocations(cookies.map(sessionHash));
  for (const i of cookies.keys()) {
    const state = states[i];
    ok(state.recorded, `${row} session ${i + 1}: revocation recorded at response`);
    ok(state.open === 0, `${row} session ${i + 1}: no open account sockets at response (got ${state.open})`);
  }
}
const atOnce = (...sockets) => Promise.all(sockets.map((s) => s.whenClosed()));
const op = (dseq, path) => ({ dseq, t: 5000 + dseq, by: "person", kind: "folder", op: "mkdir", path });
const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const pid = (t, client) => t.toString(36).padStart(11, "0") + "_" + client;
function batch(doc, epoch, patches, extra = {}) {
  const bodies = patches.map((p) => new TextEncoder().encode(p[3]));
  return { t: "batch", doc, epoch, patches: patches.map((p, i) => ({ cseq: p[0], id: p[1], parents: p[2], size: bodies[i].length })), body: Buffer.concat(bodies.map((b) => Buffer.from(b))).toString("base64"), ...extra };
}

// ---- the alarm held off: the send and receive checks are the boundary
{
  const { mf, db, socket, post, hello, fetchAt } = await setup({ SYNC_TEST_NO_SWEEP: "1" });
  const X = crypto.randomUUID();
  const long = await session(db, X, 3600);
  const r = await post(long, "/api/sync/v1/enable", {});
  ok(r.status === 200, `local mode, SYNC_ADMIT all, SYNC_PLAN: sync turns on (${r.status})`);
  const st = await (await fetchAt(SITE, "/api/sync/v1/status", { headers: { cookie: long, origin: SITE } })).json();
  ok(st.limit_bytes === 1 << 24 || st.available === true, `the local plan is the account's (${JSON.stringify(st).slice(0, 160)})`);

  const { short, a, b } = await inTime(async () => {
    const short = await session(db, X, 3);
    const a = await socket(short), b = await socket(long);
    return { short, a, b };
  });
  ok(a.status === 101 && b.status === 101, "both sockets open");
  ok((await hello(a, "device-dl-aaaa"))?.t === "welcome" && (await hello(b, "device-dl-bbbb"))?.t === "welcome", "both say hello");
  // (inside a's end: a is told of b's commit)
  await sleep(320);
  await b.ask({ t: "ops", ops: [op(1, "/before")] });
  await sleep(200);
  ok(a.queue.some((m) => m.t === "index_changed"), "before its end, a socket is told of another device's commit");
  a.queue.splice(0);
  // (past a's end, no alarm: b's commit causes a notice to a, which is not sent, and a is closed to connect again)
  await sleep(1200);
  {
    // (meanwhile a is past its end, still open and unswept (the sweep held off): the account's alarm never fires in a
    // loop for it, at most about once a second)
    const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT");
    const acct = ns.get(ns.idFromName("acct:" + hashOf(X)));
    const n0 = (await acct.inspect({}))?.alarms;
    await sleep(2000);
    const n1 = (await acct.inspect({}))?.alarms;
    ok(typeof n0 === "number" && n1 - n0 <= 4, `with an expired account socket unswept, the account's alarm runs at most about once a second (${n1 - n0} in 2 s)`);
  }
  await sleep(320);
  await b.ask({ t: "ops", ops: [op(2, "/after")] });
  // (the close is awaited, not slept for: a slow box closes later, never differently)
  await a.whenClosed();
  ok(!a.queue.some((m) => m.t === "index_changed"), "past its end (alarm held off), the notice another device caused is not sent");
  ok(a.closed === 4411, `and the socket is closed to connect again, 4411 (got ${a.closed})`);

  // (a message sent past its end, the session gone from D1: refused as revoked)
  const { short2, c } = await inTime(async () => {
    const short2 = await session(db, X, 2);
    const c = await socket(short2);
    await hello(c, "device-dl-cccc");
    return { short2, c };
  });
  await sleep(2600);
  c.send({ t: "pull_index", req: 1, after: 0 });
  await c.whenClosed();
  ok(!c.queue.some((m) => m.t === "index" && m.req === 1), "a request sent past its end is not answered");
  ok(c.closed === 4401, `and the socket is closed as revoked, 4401 (got ${c.closed})`);
  ok(!c.queue.some((m) => m.t === "revoked"), "past its end, even the revocation is not sent: closed with no frame");

  // (a message sent past the socket's stored end, the session moved meanwhile by a request elsewhere: carried on)
  const { moving, d } = await inTime(async () => {
    const moving = await session(db, X, 3);
    const d = await socket(moving);
    await hello(d, "device-dl-dddd");
    return { moving, d };
  });
  // (activity elsewhere moves the session's end, as another socket's or request's touch would: here written into D1)
  const h = sha(moving.split("=")[1]);
  await db.prepare("UPDATE sessions SET abs_expires = ?2 + 86400, last_used = ?2, expires = ?2 + idle_s WHERE token_hash = ?1").bind(h, nowS()).run();
  const moved = await db.prepare("SELECT expires FROM sessions WHERE token_hash = ?1").bind(h).first();
  ok(moved.expires > nowS() + 500, `the session's end moved (${moved.expires - nowS()} s left)`);
  await sleep(3400);
  const ans = await d.ask({ t: "pull_index", after: 0 });
  ok(ans?.t === "index", `past the socket's old end, its message finds the moved end in D1 and is answered (${JSON.stringify(ans)?.slice(0, 80)})`);
  ok(d.closed === null, "and the socket stays open");
  await mf.dispose();
}

// ---- document sockets, the alarm held off: another device's presence is not relayed past a socket's end, and a
// message sent past it is decided by D1
{
  const { mf, db, socket, post, hello } = await setup({ SYNC_TEST_NO_SWEEP: "1" });
  const W = crypto.randomUUID();
  const long = await session(db, W, 3600);
  await post(long, "/api/sync/v1/enable", {});
  const a = await socket(long);
  await hello(a, "device-dd-aaaa");
  const doc = "5555aaaa6666";
  const made = await a.ask(batch(doc, 1, [[1, pid(1, "clientDL01"), [], "seed"]], { kind: "board" }));
  ok(made?.batch?.seq === 1, `(a document to attach to: ${JSON.stringify(made)?.slice(0, 120)})`);
  const docPath = (t) => `/api/sync/v1/doc/${hashOf(W)}/${doc}?ticket=${t}`;
  const { short, as, dS } = await inTime(async () => {
    const short = await session(db, W, 4);
    const as = await socket(short);
    await hello(as, "device-dd-ssss");
    const dS = await socket(short, SITE, docPath((await as.ask({ t: "ticket", doc })).ticket));
    return { short, as, dS };
  });
  const dL = await socket(long, SITE, docPath((await a.ask({ t: "ticket", doc })).ticket));
  ok(dS.status === 101 && dL.status === 101, "both document sockets open");
  dL.send({ t: "presence", state: { cursor: [1, 1] } });
  ok((await dS.next((m) => m.t === "presence"))?.state?.cursor?.[1] === 1, "before its end, a document socket hears another device's presence");
  await sleep(1300);
  // (an expired socket still open and unswept (the alarm's sweep held off, nothing sent to it yet) never makes the alarm fire in a loop: at most once a
  // second)
  const ns = await mf.getDurableObjectNamespace("SYNC_DOC");
  const d = ns.get(ns.idFromName(`doc:${hashOf(W)}:${doc}`));
  {
    const n0 = await d.testAlarmRuns();
    await sleep(3000);
    const n1 = await d.testAlarmRuns();
    ok(n1 - n0 <= 5, `with an expired socket unswept, the document's alarm runs at most about once a second (${n1 - n0} in 3 s)`);
  }
  dS.queue.splice(0);
  dL.send({ t: "presence", state: { cursor: [2, 2] } });
  const roundTrip = async () => {
    const reply = await dL.ask({ t: "doc_claim", doc, epoch: 1, client: "clientDL02" });
    ok(reply?.t === "ack", "the live document socket's claim is answered");
  };
  await roundTrip();
  ok(!dS.queue.some((m) => m.t === "presence"), "past its end (alarm held off), another device's presence is not relayed to it");
  // (the server closes it then, 4411; Miniflare doesn't deliver a close started inside another socket's handler to this
  // test's client, so what is checked is what matters: nothing more reaches it, and its next message is not answered)
  const late = await dS.ask({ t: "pull", owner: hashOf(W), doc, epoch: 1, after: 0 }, { ms: 4000 }).catch(() => null);
  const ended = (await d.testSockets()).find((x) => x.session === sessionHash(short));
  ok(!ended || ended.readyState >= 2, "the expired document socket is gone or closing after the late pull");
  ok((!late || late.t === "error") && !dS.queue.some((m) => m.t === "batches" || m.t === "presence"), `and it gets nothing more: its next request isn't answered with data (${JSON.stringify(late)?.slice(0, 80)}; closed ${dS.closed})`);
  // (a message sent past the end, the session gone from D1: refused as revoked)
  const short2 = await session(db, W, 3600);
  const as2 = await socket(short2);
  await hello(as2, "device-dd-tttt");
  const dT = await socket(short2, SITE, docPath((await as2.ask({ t: "ticket", doc })).ticket));
  // D1 alone doesn't move the attachment, and the write clock doesn't govern incoming presence.
  const end = nowS() - 1;
  await db.prepare("UPDATE sessions SET expires = ?2, abs_expires = ?2, last_used = ?2 - idle_s WHERE token_hash = ?1").bind(sessionHash(short2), end).run();
  await d.testExpire(sessionHash(short2), end * 1000);
  dT.send({ t: "presence", state: { cursor: [3, 3] } });
  await dT.whenClosed();
  ok(dT.closed === 4401, `a document socket's message past its end, the session gone: closed as revoked, 4401 (got ${dT.closed})`);
  ok(!dT.queue.some((m) => m.t === "revoked"), "past its end, the document socket gets no revoked frame either");
  await roundTrip();
  ok(!dL.queue.some((m) => m.t === "presence" && m.state?.cursor?.[0] === 3), "and its presence is not relayed");
  await mf.dispose();
}

// ---- a document socket past its stored end, its session moved on by activity elsewhere (no sweep, and a lease that
// outlasts the wait, so the message's own recheck is what reads the moved end): the write it sends then commits, since
// the forward carries the end the recheck read, not the socket's old one
{
  const { mf, db, socket, post, hello } = await setup({ SYNC_TEST_NO_SWEEP: "1", SYNC_TEST_LEASE_MS: "20000" });
  const W = crypto.randomUUID();
  const long = await session(db, W, 3600);
  await post(long, "/api/sync/v1/enable", {});
  const a = await socket(long);
  await hello(a, "device-mw-aaaa");
  const doc = "5555aaaa7777";
  const made = await a.ask(batch(doc, 1, [[1, pid(1, "clientMW01"), [], "seed"]], { kind: "board" }));
  ok(made?.batch?.seq === 1, `(a document to attach to: ${JSON.stringify(made)?.slice(0, 120)})`);
  const docPath = (t) => `/api/sync/v1/doc/${hashOf(W)}/${doc}?ticket=${t}`;
  // (a document socket past its stored end, its session moved on by activity elsewhere: the write it sends then is
  // decided on the moved end, which the recheck reads, and the forward carries that end, not the socket's old one)
  const { dw, dueW, aw, dW } = await inTime(async () => {
    const { cookie: dw, dueATouch: dueW } = await nearEnd(db, W, 2);
    const aw = await socket(dw);
    await hello(aw, "device-mw-wwww");
    const dW = await socket(dw, SITE, docPath((await aw.ask({ t: "ticket", doc })).ticket));
    return { dw, dueW, aw, dW };
  });
  // (its client claimed before the end, so the write is the first message the socket sends after it)
  const wc = await dW.ask({ t: "doc_claim", doc, epoch: 1, client: "clientMW0W" });
  await dueW();
  await sleep(2600);
  // (the socket's stored end has come, unswept, while D1 has it 200 s on)
  const dobjW = (await mf.getDurableObjectNamespace("SYNC_DOC")).get((await mf.getDurableObjectNamespace("SYNC_DOC")).idFromName(`doc:${hashOf(W)}:${doc}`));
  const endW = (await dobjW.testSockets()).find((x) => x.session === sha(dw.split("=")[1]))?.end ?? 0;
  ok(endW > 0 && endW <= Date.now(), `(the document socket's stored end has passed: ${endW - Date.now()} ms)`);
  // (noClaim: the harness would otherwise claim again first, and that claim, not the write, would be the first message)
  const wb = await dW.ask({ ...batch(doc, 1, [[1, pid(1, "clientMW0W"), [], "after the old end"]]), fgen: { clientMW0W: 0 }, noClaim: true });
  ok(wc?.t === "ack" && wb?.t === "ack" && wb.batch?.new === 1, "a document socket past its stored end, its session moved on elsewhere: its write commits on the moved end: " + JSON.stringify({ wc, wb, closed: dW.closed }).slice(0, 300));
  await mf.dispose();
}

// ---- the alarm: a silent socket closes at its end; another's later end doesn't postpone it, and a moved end is kept
{
  const { mf, db, socket, post, hello, fetchAt } = await setup({});
  const Y = crypto.randomUUID();
  const long = await session(db, Y, 3600);
  await post(long, "/api/sync/v1/enable", {});
  const { sA, sB, a, b } = await inTime(async () => {
    const sA = await session(db, Y, 3), sB = await session(db, Y, 6);
    const a = await socket(sA), b = await socket(sB);
    await hello(a, "device-al-aaaa");
    await hello(b, "device-al-bbbb");
    return { sA, sB, a, b };
  });
  // (b's end moved by activity elsewhere while both are silent: the alarm at b's old end finds it in D1 and keeps it)
  await db.prepare("UPDATE sessions SET abs_expires = ?2 + 86400, last_used = ?2, expires = ?2 + idle_s WHERE token_hash = ?1").bind(sha(sB.split("=")[1]), nowS()).run();
  await sleep(4200);
  ok(a.closed === 4401, `a silent socket is closed at its end by the alarm, as revoked (got ${a.closed})`);
  const aRow = await db.prepare("SELECT last_used FROM sessions WHERE token_hash = ?1").bind(sha(sA.split("=")[1])).first();
  ok(aRow && aRow.last_used <= nowS() - 3, "and its session's last use wasn't moved by the alarm");
  ok(!a.queue.some((m) => m.t === "revoked"), "the alarm closes it with no frame (past its end)");
  ok(b.closed === null, "the other socket, its end later, is still open then");
  await sleep(3000);
  ok(b.closed === null, `past b's old end: its end was moved by activity elsewhere, so the alarm keeps it (got ${b.closed})`);
  await mf.dispose();
}

// ---- decided on the clock after every await: a read, a touch or a lease held across the end has no effect
// (rechecks every 500 ms here, so one runs before the end; the held answer comes back after it)
async function heldAccount(extra, what, wantClose) {
  const { mf, db, socket, post, hello } = await setup({ SYNC_TEST_NO_SWEEP: "1", SYNC_TEST_RECHECK_MS: "500", ...extra });
  const X = crypto.randomUUID();
  const long = await session(db, X, 3600);
  await post(long, "/api/sync/v1/enable", {});
  const { short, a } = await inTime(async () => {
    const short = await session(db, X, 3);
    const a = await socket(short);
    await hello(a, "device-hd-aaaa");
    return { short, a };
  });
  await sleep(600);
  a.send({ t: "ops", req: 9, ops: [op(1, "/held")] });
  // (the close is awaited, not slept for: a slow box closes later, never differently)
  await a.whenClosed();
  ok(!a.queue.some((m) => m.req === 9 && m.t === "ack"), `${what}: the account socket's message is not answered`);
  ok(a.closed === wantClose, `${what}: the socket is closed ${wantClose} (got ${a.closed})`);
  // (and it had no effect: the folder isn't in the account's index, read by a fresh socket with nothing held)
  await mf.dispose();
}
await heldAccount({ SYNC_TEST_SESSION_HOLD_MS: "2600" }, "a read (and touch) held 2.6 s across the end", 4411);
await heldAccount({ SYNC_TEST_SESSION_HOLD_MS: "2600", SYNC_TEST_SESSION_FAIL: "1" }, "a failing read held across the end", 4411);
{
  // (the side effect itself, checked where it can be: a held read across the end, then the index read with nothing held)
  const { mf, db, socket, post, hello } = await setup({ SYNC_TEST_NO_SWEEP: "1", SYNC_TEST_RECHECK_MS: "500", SYNC_TEST_SESSION_HOLD_MS: "2600" });
  const X = crypto.randomUUID();
  const long = await session(db, X, 3600);
  await post(long, "/api/sync/v1/enable", {});
  const { short, a } = await inTime(async () => {
    const short = await session(db, X, 3);
    const a = await socket(short);
    await hello(a, "device-se-aaaa");
    return { short, a };
  });
  await sleep(600);
  a.send({ t: "ops", req: 9, ops: [op(1, "/held-effect")] });
  await sleep(4500);
  const b = await socket(long);
  const w = await hello(b, "device-se-bbbb");
  const ix = b.queue.find((m) => m.t === "index") ?? (await b.ask({ t: "pull_index", after: 0 }, { ms: 8000 }));
  const paths = JSON.stringify(ix ?? b.queue);
  ok(w?.t === "welcome" && !paths.includes("/held-effect"), `the held message's op was never applied (index ${paths.slice(0, 120)})`);
  await mf.dispose();
}
async function heldDoc(extra, what) {
  const { mf, db, socket, post, hello } = await setup({ SYNC_TEST_NO_SWEEP: "1", SYNC_TEST_LEASE_MS: "60000", ...extra });
  const W = crypto.randomUUID();
  const long = await session(db, W, 3600);
  await post(long, "/api/sync/v1/enable", {});
  const a = await socket(long);
  await hello(a, "device-hl-aaaa");
  const doc = "7777aaaa8888";
  await a.ask(batch(doc, 1, [[1, pid(1, "clientHL01"), [], "seed"]], { kind: "board" }));
  const docPath = (t) => `/api/sync/v1/doc/${hashOf(W)}/${doc}?ticket=${t}`;
  const dL = await socket(long, SITE, docPath((await a.ask({ t: "ticket", doc })).ticket));
  const { short, as, dS } = await inTime(async () => {
    const short = await session(db, W, 3);
    const as = await socket(short);
    await hello(as, "device-hl-ssss");
    const dS = await socket(short, SITE, docPath((await as.ask({ t: "ticket", doc })).ticket));
    return { short, as, dS };
  });
  // (the recheck interval set only now, by the next message's clock: dS's attachment was checked at its upgrade)
  await sleep(900);
  dL.queue.splice(0);
  dS.send({ t: "presence", state: { cursor: [9, 9] } });
  await sleep(5000);
  ok(!dL.queue.some((m) => m.t === "presence" && m.state?.cursor?.[0] === 9), `${what}: the document socket's presence is not relayed`);
  // (closed to connect again, or as revoked when the lease's own check found the session gone; either way, no frame)
  ok((dS.closed === 4411 || dS.closed === 4401 || dS.closed === null) && !dS.queue.some((m) => m.t === "revoked" || m.t === "presence"), `${what}: closed with no frame (closed ${dS.closed})`);
  await mf.dispose();
}
await heldDoc({ SYNC_TEST_RECHECK_MS: "500", SYNC_TEST_SESSION_HOLD_MS: "2600" }, "a document socket's read held across the end");
await heldDoc({ SYNC_TEST_RECHECK_MS: "500", SYNC_TEST_LEASE_HOLD_MS: "2600" }, "a document socket's lease renewal held across the end");

// ---- the idle touch through a socket: a holder's message renews the session (D1 advances, the socket carries on past
// the old end); a silent socket is never renewed (the alarm reads, never touches: D1 doesn't advance, it closes)
/** A session's idle end made `endsIn` seconds from now, as if its holder had last been active idle_s - endsIn ago
 * (its absolute end left far: only the idle end is near) */
async function aged(db, cookie, endsIn) {
  const h = sha(cookie.split("=")[1]), t = nowS();
  await db.prepare("UPDATE sessions SET last_used = ?2 + ?3 - idle_s, expires = ?2 + ?3 WHERE token_hash = ?1").bind(h, t, endsIn).run();
  return () => db.prepare("SELECT expires, last_used FROM sessions WHERE token_hash = ?1").bind(h).first();
}
/** A session whose holder was active just now but whose stored end is `ends` s away (its absolute end far): the upgrade
 * doesn't renew it (a recent touch isn't repeated), so a socket opened on it carries that end */
async function nearEnd(db, account, ends) {
  const token = randomBytes(32).toString("base64url");
  const t = nowS();
  await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, idle_s, last_used) VALUES (?1, ?2, ?3, ?4, 'local', ?5, 600, ?3)")
    .bind(sha(token), account, t, t + ends, t + 86400).run();
  const cookie = madeSession(`__Host-sb_session=${token}`, t + ends);
  return {
    cookie,
    row: () => db.prepare("SELECT expires, last_used FROM sessions WHERE token_hash = ?1").bind(sha(token)).first(),
    // (after its socket opened: activity elsewhere moved its end to 200 s away, its last use 400 s ago, so any touch
    // would renew it to 600 s; the socket still carries the old, near end, so the alarm reads it at that end)
    dueATouch: () => db.prepare("UPDATE sessions SET last_used = ?2 - 400, expires = ?2 + 200 WHERE token_hash = ?1").bind(sha(token), nowS()).run(),
  };
}
{
  // (a lease that outlasts the waits: the tests' own 1 s one can end before a slow machine sends the message that
  // renews it, and the socket is then closed for its lease, 4401, not for its session's end)
  const { mf, db, socket, post, hello } = await setup({ SYNC_TEST_RECHECK_MS: "500", SYNC_TEST_LEASE_MS: "60000" });
  const X = crypto.randomUUID();
  const long = await session(db, X, 3600);
  await post(long, "/api/sync/v1/enable", {});
  const s = await session(db, X, 3600);
  const a = await socket(s);
  await hello(a, "device-it-aaaa");
  const row = await aged(db, s, 3);
  const before = await row();
  await sleep(700);
  const r1 = await a.ask({ t: "pull_index", after: 0 });
  const after = await row();
  ok(r1?.t === "index" && after.last_used > before.last_used && after.expires >= nowS() + 590, `a holder's message renews the session through its socket (end ${before.expires - nowS()} s -> ${after.expires - nowS()} s)`);
  await sleep(3200);
  const r2 = await a.ask({ t: "pull_index", after: 0 });
  ok(r2?.t === "index" && a.closed === null, "past the old idle end, the renewed socket is still answered and open");
  // (a silent socket: its session aged the same way, nothing sent; the alarm closes it at its end and never renews it)
  const { q, rowB, dueB, b } = await inTime(async () => {
    const { cookie: q, row: rowB, dueATouch: dueB } = await nearEnd(db, X, 3);
    const b = await socket(q);
    await hello(b, "device-it-bbbb");
    return { q, rowB, dueB, b };
  });
  await dueB();
  const b0 = await rowB();
  await sleep(4500);
  const b1 = await rowB();
  ok(b.closed === null && b1.last_used === b0.last_used && b1.expires === b0.expires, `a silent socket: the alarm at its old end reads the moved end and keeps it, but renews nothing (D1 unchanged; closed ${b.closed})`);
  // (a document socket: a silent one closed at its end, unrenewed; one whose holder sends is renewed and carries on)
  const doc = "9999aaaa0000";
  const own = await socket(long);
  await hello(own, "device-it-oooo");
  await own.ask(batch(doc, 1, [[1, pid(1, "clientIT01"), [], "seed"]], { kind: "board" }));
  const docPath = (t) => `/api/sync/v1/doc/${hashOf(X)}/${doc}?ticket=${t}`;
  const { ds, dq, rowQ, dueQ, as, aq, dS, dQ } = await inTime(async () => {
    const ds = await session(db, X, 3600);
    const { cookie: dq, row: rowQ, dueATouch: dueQ } = await nearEnd(db, X, 3);
    const as = await socket(ds), aq = await socket(dq);
    await hello(as, "device-it-dsss");
    await hello(aq, "device-it-dqqq");
    const dS = await socket(ds, SITE, docPath((await as.ask({ t: "ticket", doc })).ticket));
    const dQ = await socket(dq, SITE, docPath((await aq.ask({ t: "ticket", doc })).ticket));
    return { ds, dq, rowQ, dueQ, as, aq, dS, dQ };
  });
  // (its account socket closed: only the document object's alarm can read, or touch, this session from here on)
  aq.ws.close();
  // (each document socket's attachment end is its ticket's: aged before the tickets is what they carry, so age after,
  // then let the next recheck read it)
  const rowS = await aged(db, ds, 3);
  await dueQ();
  const q0 = await rowQ();
  await sleep(700);
  dS.send({ t: "presence", state: { cursor: [5, 5] } });
  // (its renewal is waited for, not slept for: a slow box renews later, never differently)
  let s1 = await rowS();
  for (let i = 0; i < 100 && s1.expires < nowS() + 590; i++) {
    await sleep(100);
    s1 = await rowS();
  }
  ok(s1.expires >= nowS() + 590, `a document socket's message renews its session (${s1.expires - nowS()} s left)`);
  await sleep(4000);
  const q1 = await rowQ();
  ok(q1.last_used === q0.last_used && q1.expires === q0.expires, "a silent document socket's session is not renewed by the alarm or anything else");
  ok(dQ.closed === null, `the silent document socket, its end moved elsewhere, is kept by the alarm (${dQ.closed})`);
  // (a silent document socket at its absolute end, its account socket closed: the document's own alarm closes it,
  // with no message from anyone)
  const { dz, az, dZ } = await inTime(async () => {
    const dz = await session(db, X, 3);
    const az = await socket(dz);
    await hello(az, "device-it-dzzz");
    const dZ = await socket(dz, SITE, docPath((await az.ask({ t: "ticket", doc })).ticket));
    return { dz, az, dZ };
  });
  az.ws.close();
  await sleep(4500);
  // (the close is checked where the server sees it: Miniflare doesn't always deliver a document socket's server-side
  // close to this test's client)
  const docObj = mf.getDurableObjectNamespace("SYNC_DOC").then((ns) => ns.get(ns.idFromName(`doc:${hashOf(X)}:${doc}`)));
  const socks = await (await docObj).testSockets();
  const z = socks.find((x) => x.session === sha(dz.split("=")[1]));
  ok((!z || z.readyState >= 2) && !dZ.queue.some((m) => m.t === "revoked"), `a silent document socket is closed at its end by the document's own alarm, with no frame (server: ${JSON.stringify(z)}; client ${dZ.closed})`);
  ok(dS.closed === null, `the renewed document socket is still open past the old end (${dS.closed})`);
  await mf.dispose();
}

// ---- a future end is armed exactly, even inside the next second: two silent sockets ending a second apart; once the
// first is swept, the alarm is set for the second's end exactly (not a second after the sweep)
{
  const { mf, db, socket, post, hello } = await setup({});
  const X = crypto.randomUUID();
  const long = await session(db, X, 3600);
  await post(long, "/api/sync/v1/enable", {});
  const { s1, s2, a1, a2 } = await inTime(async () => {
    const s1 = await session(db, X, 2), s2 = await session(db, X, 3);
    const a1 = await socket(s1), a2 = await socket(s2);
    await hello(a1, "device-ex-aaaa");
    await hello(a2, "device-ex-bbbb");
    return { s1, s2, a1, a2 };
  });
  const end2 = (await db.prepare("SELECT expires FROM sessions WHERE token_hash = ?1").bind(sha(s2.split("=")[1])).first()).expires * 1000;
  const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT");
  const acct = ns.get(ns.idFromName("acct:" + hashOf(X)));
  // (after the first end's sweep, before the second's end)
  while (a1.closed === null && Date.now() < end2 - 50) await sleep(20);
  const armed = (await acct.inspect({}))?.alarm;
  ok(a1.closed === 4401 && armed === end2, `account: after the first socket's cleanup, the alarm is the second socket's end exactly (${armed} vs ${end2}, ${end2 - Date.now()} ms ahead)`);
  // (the same for a document's sockets, their account sockets closed)
  const own = await socket(long);
  await hello(own, "device-ex-oooo");
  const doc = "abababab0101";
  await own.ask(batch(doc, 1, [[1, pid(1, "clientEX01"), [], "seed"]], { kind: "board" }));
  const docPath = (t) => `/api/sync/v1/doc/${hashOf(X)}/${doc}?ticket=${t}`;
  const { t1, t2, b1, b2, d1, d2 } = await inTime(async () => {
    const t1 = await session(db, X, 2), t2 = await session(db, X, 3);
    const b1 = await socket(t1), b2 = await socket(t2);
    await hello(b1, "device-ex-dddd");
    await hello(b2, "device-ex-eeee");
    const d1 = await socket(t1, SITE, docPath((await b1.ask({ t: "ticket", doc })).ticket));
    const d2 = await socket(t2, SITE, docPath((await b2.ask({ t: "ticket", doc })).ticket));
    return { t1, t2, b1, b2, d1, d2 };
  });
  b1.ws.close();
  b2.ws.close();
  const dEnd2 = (await db.prepare("SELECT expires FROM sessions WHERE token_hash = ?1").bind(sha(t2.split("=")[1])).first()).expires * 1000;
  const dns = await mf.getDurableObjectNamespace("SYNC_DOC");
  const dobj = dns.get(dns.idFromName(`doc:${hashOf(X)}:${doc}`));
  const dEnd1 = dEnd2 - 1000;
  while (Date.now() < dEnd1 + 300) await sleep(20);
  const darmed = await dobj.testAlarm();
  ok(darmed === dEnd2, `document: after the first socket's cleanup, the alarm is the second socket's end exactly (${darmed} vs ${dEnd2}, ${dEnd2 - Date.now()} ms ahead)`);
  void d1, d2;
  await mf.dispose();
}

// ---- a document socket quiet for longer than its lease, its session live: its next message is refused and it closes to
// connect again (4411), never as revoked; a new ticket's socket is answered.  One whose session was revoked, the fence
// not yet at the document, still closes as revoked at its recheck
{
  const { mf, db, socket, post, hello } = await setup({ SYNC_TEST_LEASE_MS: "1500", SYNC_TEST_RECHECK_MS: "500" });
  const X = crypto.randomUUID();
  const s1 = await session(db, X, 3600), s2 = await session(db, X, 3600);
  await post(s1, "/api/sync/v1/enable", {});
  const a = await socket(s1), b = await socket(s2);
  await hello(a, "device-ll-aaaa");
  await hello(b, "device-ll-bbbb");
  const doc = "5555cccc8888";
  await a.ask(batch(doc, 1, [[1, pid(1, "clientLL01"), [], "seed"]], { kind: "board" }));
  const open = async (x, cookie) => socket(cookie, SITE, `/api/sync/v1/doc/${hashOf(X)}/${doc}?ticket=${(await x.ask({ t: "ticket", doc })).ticket}`);
  // (a claim: what a document socket answers with an ack and no write)
  const claim = { t: "doc_claim", doc, epoch: 1, client: "clientLL0A" };
  const frames = (d) => {
    const got = [];
    d.ws.addEventListener("message", (e) => got.push(JSON.parse(e.data)));
    return got;
  };
  const d1 = await open(a, s1);
  const got1 = frames(d1);
  // (used within its lease, past a recheck: renewed, so it outlives the first one)
  for (let i = 0; i < 4; i++) {
    await sleep(600);
    if ((await d1.ask(claim))?.t !== "ack") break;
  }
  ok(d1.closed === null && got1.filter((m) => m.t === "ack").length === 4, `a document socket in use renews its lease (${d1.closed}; ${got1.map((m) => m.t).join()})`);
  const n1 = got1.length;
  await sleep(2200);
  d1.send({ ...claim, req: 7001 });
  await d1.whenClosed();
  ok(d1.closed === 4411 && !got1.slice(n1).some((m) => m.t === "revoked" || m.req === 7001), `quiet for longer than its lease: its next message closes it to connect again, not as revoked, and isn't answered (${d1.closed}; ${JSON.stringify(got1.slice(n1)).slice(0, 200)})`);
  const d2 = await open(a, s1);
  ok(d2.status === 101 && (await d2.ask(claim))?.t === "ack", `connected again with a new ticket, it is answered (${d2.status})`);

  const d3 = await open(b, s2);
  const got3 = frames(d3);
  const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT");
  await ns.get(ns.idFromName("acct:" + hashOf(X))).revoke({ session: sha(s2.split("=")[1]), expires: Date.now() + 3600_000, testNoFence: true });
  await sleep(2200);
  d3.send({ ...claim, req: 7003 });
  await d3.whenClosed();
  ok(d3.closed === 4401 && got3.some((m) => m.t === "revoked") && !got3.some((m) => m.req === 7003), `a revoked session's document socket, its fence not delivered yet: closed as revoked, however long it was quiet (${d3.closed}; ${JSON.stringify(got3).slice(0, 200)})`);
  await mf.dispose();
}

// ---- the same, the session's end moved elsewhere and picked up by the document's alarm: the alarm renews no lease, so the
// next message, however soon after it, is refused the same way and writes nothing
{
  const { mf, db, socket, post, hello } = await setup({ SYNC_TEST_LEASE_MS: "1500", SYNC_TEST_RECHECK_MS: "1000" });
  const X = crypto.randomUUID();
  const long = await session(db, X, 3600);
  await post(long, "/api/sync/v1/enable", {});
  const a = await socket(long);
  await hello(a, "device-lm-aaaa");
  const doc = "5555cccc9999";
  await a.ask(batch(doc, 1, [[1, pid(1, "clientLM01"), [], "seed"]], { kind: "board" }));
  const { short, b, d } = await inTime(async () => {
    const short = await session(db, X, 4);
    const b = await socket(short);
    await hello(b, "device-lm-bbbb");
    const d = await socket(short, SITE, `/api/sync/v1/doc/${hashOf(X)}/${doc}?ticket=${(await b.ask({ t: "ticket", doc })).ticket}`);
    return { short, b, d };
  });
  const got = [];
  d.ws.addEventListener("message", (e) => got.push(JSON.parse(e.data)));
  ok((await d.ask({ t: "doc_claim", doc, epoch: 1, client: "clientLM02" }))?.t === "ack", "(a document socket of a session about to end, its client claimed)");
  const ns = await mf.getDurableObjectNamespace("SYNC_DOC");
  const stub = ns.get(ns.idFromName(`doc:${hashOf(X)}:${doc}`));
  const end = async () => (await stub.testSockets()).find((s) => s.session === sessionHash(short))?.end;
  const was = await end();
  await db.prepare("UPDATE sessions SET abs_expires = ?2 + 86400, last_used = ?2, expires = ?2 + idle_s WHERE token_hash = ?1").bind(sessionHash(short), nowS()).run();
  let now = was;
  for (let i = 0; i < 200 && now === was; i++) {
    await sleep(50);
    now = await end();
  }
  ok(now > was, `the document's alarm picked up the moved end (${now - was} ms later)`);
  const n = got.length;
  d.send({ ...batch(doc, 1, [[1, pid(2, "clientLM02"), [pid(1, "clientLM01")], "late"]]), fgen: { clientLM02: 0 }, req: 7005 });
  await d.whenClosed();
  ok(d.closed === 4411 && !got.slice(n).some((m) => m.t === "revoked" || m.req === 7005), `a write right after it, the lease run out: closed to connect again, not as revoked, and not answered (${d.closed}; ${JSON.stringify(got.slice(n)).slice(0, 200)})`);
  const next = await a.ask(batch(doc, 1, [[2, pid(3, "clientLM01"), [pid(1, "clientLM01")], "next"]]));
  ok(next?.batch?.seq === 2, `and nothing was written: the document's next batch is its second (${JSON.stringify(next)?.slice(0, 160)})`);
  await mf.dispose();
}

// ---- the local plan, fail closed
for (const [what, plan] of [["not JSON", "{not json"], ["a file allowance above the storage allowance", JSON.stringify({ storage_bytes: 10, max_file_bytes: 20, sync: { enabled: true, version_bytes: 1000, read_bytes_per_day: 1000 } })]]) {
  const { mf, db, post } = await setup({ SYNC_PLAN: plan });
  const s2 = await session(db, crypto.randomUUID(), 3600);
  ok((await post(s2, "/api/sync/v1/enable", {})).status !== 200, `SYNC_PLAN ${what}: no sync`);
  await mf.dispose();
}
// (a per-account override can't hold that pair: account_limits refuses it, core's CHECK)
{
  const { mf, db } = await setup({});
  let refused = false;
  try {
    await db.prepare("INSERT INTO account_limits (account_id, storage_bytes, max_file_bytes) VALUES (?1, 10, 20)").bind(crypto.randomUUID()).run();
  } catch {
    refused = true;
  }
  ok(refused, "an account_limits row with a file allowance above its storage is refused by the table");
  await mf.dispose();
}
{
  const { mf, db, post } = await setup({ SYNC_PLAN: "{not json" });
  const Z = crypto.randomUUID();
  const s = await session(db, Z, 3600);
  const r = await post(s, "/api/sync/v1/enable", {});
  ok(r.status !== 200, `an invalid SYNC_PLAN grants no sync (${r.status})`);
  await mf.dispose();
}

// ---- "Sign out everywhere" (WorkOS mode): every session of the account ends its sync sockets at once, not at their
// next D1 check; another account's are untouched; if a revocation can't be recorded, nothing is signed out
{
  /** A 'workos' row, validated now, as a sign-in leaves it (no provider session id: nothing to queue to WorkOS) */
  const wsession = async (db, account) => {
    const token = randomBytes(32).toString("base64url");
    const t = nowS();
    await db.prepare("INSERT OR IGNORE INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, 'X', ?3, ?3)").bind(account, `${account}@example.com`, t).run();
    await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?3)").bind(sha(token), account, t, t + 3600, t + 30 * 86400).run();
    return `__Host-sb_session=${token}`;
  };
  const { mf, db, socket, post, hello, fetchAt, gs, atGate } = await setup({ AUTH_PROVIDER: "workos", SHARE_DEV: "1" });
  const X = crypto.randomUUID(), Y = crypto.randomUUID();
  const x1 = await wsession(db, X), x2 = await wsession(db, X), y1 = await wsession(db, Y);
  const ex = await post(x1, "/api/sync/v1/enable", {}), ey = await post(y1, "/api/sync/v1/enable", {});
  ok(ex.status === 200 && ey.status === 200, `WorkOS mode: sync turns on for both accounts (${ex.status} ${(await ex.text()).slice(0, 200)}; ${ey.status})`);
  const a = await socket(x1), b = await socket(x2), c = await socket(y1);
  ok((await hello(a, "device-lo-aaaa"))?.t === "welcome" && (await hello(b, "device-lo-bbbb"))?.t === "welcome" && (await hello(c, "device-lo-cccc"))?.t === "welcome", "three account sockets open: two sessions of one account, one of another");
  // (a document socket of the other session, opened with its ticket)
  const doc = "5555bbbb6666";
  const made = await a.ask(batch(doc, 1, [[1, pid(1, "clientLO01"), [], "seed"]], { kind: "board" }));
  ok(made?.batch?.seq === 1, `(a document to attach to: ${JSON.stringify(made)?.slice(0, 120)})`);
  const dB = await socket(x2, SITE, `/api/sync/v1/doc/${hashOf(X)}/${doc}?ticket=${(await b.ask({ t: "ticket", doc })).ticket}`);
  ok(dB.status === 101, "the other session's document socket opens");

  // (a revocation that can't be recorded: the sign-out fails and every session stays)
  const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT");
  const acct = ns.get(ns.idFromName("acct:" + hashOf(X)));
  await acct.setFailRevoke({ on: true });
  const busy = await post(x1, "/auth/logout-everywhere", {});
  const kept = (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(X).first()).n;
  ok(busy.status === 503 && kept === 2, `a revocation that can't be recorded: 503, and both sessions stay (${busy.status}, ${kept})`);
  await acct.setFailRevoke({ on: false });

  // (from another site: nothing revoked)
  await fetchAt(SITE, "/auth/logout-everywhere", { method: "POST", headers: { cookie: x1, origin: "https://elsewhere.test", "content-type": "application/json" }, body: "{}" });
  const untouched = await acct.testRevocations([sessionHash(x1), sessionHash(x2)]);
  ok(untouched.every((s) => !s.recorded && s.open === 1) && a.closed === null && b.closed === null, "a cross-site sign-out everywhere revokes nothing");

  // (the retry, with a sign-in landing while its first round of revocations is awaited: held after that round, a new
  // session of the account is made and its socket opened; then the round goes on)
  await gs("logout-everywhere-round", true);
  const pending = post(x1, "/auth/logout-everywhere", {});
  await atGate("logout-everywhere-round", pending);
  const x3 = await wsession(db, X);
  const n = await socket(x3);
  ok((await hello(n, "device-lo-nnnn"))?.t === "welcome", "a session signed in during the sign-out opens its socket");
  await gs("logout-everywhere-round", false);
  const r = await pending;
  await revokedAtResponse(acct, "sign-out everywhere", x1, x2, x3);
  const left = (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(X).first()).n;
  ok(r.status === 200 && left === 0, `retried after the 503, signing out everywhere completes: both of the account's sessions end in D1 (${r.status}, ${left} left)`);
  await atOnce(a, b, n);
  ok(a.closed === 4401 && b.closed === 4401, `both of its sockets are closed as revoked at once, the asking session's and the other one's (${a.closed}, ${b.closed})`);
  ok(n.closed === 4401, `the session signed in during the sign-out is revoked too: its socket is closed at once (${n.closed})`);
  {
    // (the document socket: fenced, nothing more reaches it and its next request isn't answered with data, as a
    // revoked session's; Miniflare may not deliver the server's close to this client)
    const late = await dB.ask({ t: "pull", owner: hashOf(X), doc, epoch: 1, after: 0 }, { ms: 3000 }).catch(() => null);
    ok(!late || late.t === "error", `the other session's document socket is fenced: no data for its next request (${JSON.stringify(late)?.slice(0, 80)}; closed ${dB.closed})`);
  }
  ok(c.closed === null && (await c.ask({ t: "pull_index", after: 0 }))?.t === "index", "another account's socket stays open and is answered");
  // (and the other session can't open a new socket)
  const again = await socket(x2);
  ok(again.status !== 101, `the other session opens no new socket (${again.status})`);
  await mf.dispose();
}
{
  // (not WorkOS mode: sharing has no sign-out everywhere, and sync revokes nothing for it)
  const { mf, db, socket, post, hello } = await setup({});
  const X = crypto.randomUUID();
  const s = await session(db, X, 3600);
  await post(s, "/api/sync/v1/enable", {});
  const a = await socket(s);
  await hello(a, "device-lo-dddd");
  await post(s, "/auth/logout-everywhere", {});
  await sleep(400);
  ok(a.closed === null && (await a.ask({ t: "pull_index", after: 0 }))?.t === "index", "outside WorkOS mode, a sign-out-everywhere request revokes no socket");
  await mf.dispose();
}

// ---- after sharing's delete: a session signed in between sign-out everywhere's last round and the delete is revoked
// too, at once; if that revocation fails, the sign-out still answers 200 and the session ends at its next D1 recheck
// (the bound, RECHECK_MS); a disable revokes every session first, and is refused with nothing changed if it can't
{
  // (the bound this relies on: core's RECHECK_MS, 10 minutes. Lengthening it must revisit the post-delete revokes in
  // web/cloud/sync/server.ts, so this row fails if it changes)
  const proto = (await import("node:fs")).readFileSync(join(here, "../../sync-protocol/protocol.ts"), "utf8");
  ok(/export const RECHECK_MS = 10 \* 60_000;/.test(proto), "the D1 recheck interval a post-delete revoke failure falls back on is still 10 minutes (RECHECK_MS)");
  const wsession = async (db, account) => {
    const token = randomBytes(32).toString("base64url");
    const t = nowS();
    await db.prepare("INSERT OR IGNORE INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, 'X', ?3, ?3)").bind(account, `${account}@example.com`, t).run();
    await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?3)").bind(sha(token), account, t, t + 3600, t + 30 * 86400).run();
    return `__Host-sb_session=${token}`;
  };
  const RECHECK = 1500;
  const { mf, db, socket, post, hello, fetchAt, gs, atGate } = await setup({ AUTH_PROVIDER: "workos", SHARE_DEV: "1", SYNC_TEST_RECHECK_MS: String(RECHECK) });
  const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT");
  // (sign-out everywhere held after its last round; a session signed in then, with its socket open; then the delete)
  const signedInDuring = async (X, x1, beforeRelease) => {
    await gs("logout-everywhere-final", true);
    const pending = post(x1, "/auth/logout-everywhere", {});
    await atGate("logout-everywhere-final", pending);
    const late = await wsession(db, X);
    const n = await socket(late);
    const w = await hello(n, "device-sl-" + X.slice(0, 4));
    await beforeRelease?.();
    await gs("logout-everywhere-final", false);
    return { r: await pending, n, late, w };
  };

  // S1: the late session's socket is closed at the response, without a recheck
  {
    const X = crypto.randomUUID();
    const x1 = await wsession(db, X);
    ok((await post(x1, "/api/sync/v1/enable", {})).status === 200, "(S1 sync on)");
    const acct = ns.get(ns.idFromName("acct:" + hashOf(X)));
    const { r, n, w, late } = await signedInDuring(X, x1);
    await revokedAtResponse(acct, "S1", x1, late);
    await atOnce(n);
    ok(w?.t === "welcome" && r.status === 200 && n.closed === 4401, `S1 a session signed in between the last round and sharing's delete is revoked after the delete: its socket closed at once (${r.status}, ${n.closed})`);
  }

  // S2 (best effort): that revocation fails; the sign-out still answers 200; the socket ends at its next recheck; the
  // session opens no new socket, and its write after the delete is refused once rechecked
  {
    const X = crypto.randomUUID();
    const x1 = await wsession(db, X);
    ok((await post(x1, "/api/sync/v1/enable", {})).status === 200, "(S2 sync on)");
    const acct = ns.get(ns.idFromName("acct:" + hashOf(X)));
    const { r, n, late } = await signedInDuring(X, x1, () => acct.setFailRevoke({ on: true }));
    await sleep(300);
    const left = (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(X).first()).n;
    ok(r.status === 200 && left === 0 && n.closed === null, `S2 a failed post-delete revocation: the sign-out answers 200, every session is gone from D1, the late socket still open (${r.status}, ${left}, ${n.closed})`);
    const again = await socket(late);
    ok(again.status !== 101, `S2 the late session opens no new socket (${again.status})`);
    await sleep(RECHECK + 300);
    const wr = await n.ask({ t: "ops", ops: [op(1, "/after-delete")] }, { ms: 3000 }).catch(() => null);
    await n.whenClosed();
    ok((!wr || wr.t === "error") && n.closed === 4401, `S2 its write after the delete, once the recheck is due, is refused and the socket closed as revoked (${JSON.stringify(wr)?.slice(0, 80)}; ${n.closed})`);
    await acct.setFailRevoke({ on: false });
    const other = await wsession(db, X);
    const idx = await (await fetchAt(SITE, "/api/sync/v1/status", { headers: { cookie: other, origin: SITE } })).json().catch(() => null);
    ok(!JSON.stringify(idx ?? {}).includes("/after-delete"), "S2 (and nothing of that write is in the account)");
  }

  // S3: a session signed in while a round's revocations are awaited is revoked by the next round, before the delete,
  // where a failure is the sign-out's (503) and not best effort: with every post-delete revoke failing, its socket is
  // still closed at once
  {
    const X = crypto.randomUUID();
    const x1 = await wsession(db, X);
    ok((await post(x1, "/api/sync/v1/enable", {})).status === 200, "(S3 sync on)");
    const acct = ns.get(ns.idFromName("acct:" + hashOf(X)));
    await gs("logout-everywhere-round", true);
    await gs("logout-everywhere-final", true);
    const pending = post(x1, "/auth/logout-everywhere", {});
    await atGate("logout-everywhere-round", pending);
    const mid = await wsession(db, X);
    const m = await socket(mid);
    await hello(m, "device-s3-mmmm");
    await gs("logout-everywhere-round", false);
    await atGate("logout-everywhere-final", pending);
    await acct.setFailRevoke({ on: true });
    await gs("logout-everywhere-final", false);
    const r = await pending;
    await revokedAtResponse(acct, "S3", x1, mid);
    await atOnce(m);
    ok(r.status === 200 && m.closed === 4401, `S3 a session signed in during a round is revoked by the next round, before the delete: closed at once though every post-delete revoke fails (${r.status}, ${m.closed})`);
    await acct.setFailRevoke({ on: false });
  }

  // O1: the others signed out: the asking session's socket stays open and is answered, the others' are closed at once, one
  // signed in during a round and one signed in after the last round among them
  {
    const X = crypto.randomUUID();
    const x1 = await wsession(db, X), x2 = await wsession(db, X);
    await db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_factor = 'magic' WHERE token_hash = ?1").bind(sessionHash(x1), Date.now()).run();
    ok((await post(x1, "/api/sync/v1/enable", {})).status === 200, "(O1 sync on)");
    const acct = ns.get(ns.idFromName("acct:" + hashOf(X)));
    const a = await socket(x1), b = await socket(x2);
    await hello(a, "device-o1-aaaa");
    await hello(b, "device-o1-bbbb");
    await gs("logout-everywhere-round", true);
    await gs("logout-everywhere-final", true);
    const pending = post(x1, "/auth/logout-others", {});
    await atGate("logout-everywhere-round", pending);
    const mid = await wsession(db, X), m = await socket(mid);
    await hello(m, "device-o1-mmmm");
    await gs("logout-everywhere-round", false);
    await atGate("logout-everywhere-final", pending);
    const late = await wsession(db, X), n = await socket(late);
    await hello(n, "device-o1-nnnn");
    await gs("logout-everywhere-final", false);
    const r = await pending, said = await r.json();
    await revokedAtResponse(acct, "O1", x2, mid, late);
    await atOnce(b, m, n);
    const [own] = await acct.testRevocations([sessionHash(x1)]);
    const rows = (await db.prepare("SELECT token_hash FROM sessions WHERE account_id = ?1").bind(X).all()).results;
    ok(r.status === 200 && said.ended === "others" && said.sessions === 3 && rows.length === 1 && rows[0].token_hash === sessionHash(x1), `O1 the others signed out, with two signed in meanwhile: three ended, the asking one left (${r.status}, ${JSON.stringify(said)}, ${rows.length})`);
    ok(b.closed === 4401 && m.closed === 4401 && n.closed === 4401, `O1 their sockets are closed at once (${b.closed}, ${m.closed}, ${n.closed})`);
    await sleep(RECHECK + 300);
    ok(!own.recorded && a.closed === null && (await a.ask({ t: "pull_index", after: 0 }))?.t === "index", `O1 the asking session's socket stays open and is answered, past its next check too (${JSON.stringify(own)}, ${a.closed})`);
  }

  // O2: the asking session ended by somebody else meanwhile: the others aren't ended, and it isn't said
  {
    const X = crypto.randomUUID();
    const x1 = await wsession(db, X), x2 = await wsession(db, X);
    await db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_factor = 'magic' WHERE token_hash = ?1").bind(sessionHash(x1), Date.now()).run();
    ok((await post(x1, "/api/sync/v1/enable", {})).status === 200, "(O2 sync on)");
    await gs("logout-everywhere-final", true);
    const pending = post(x1, "/auth/logout-others", {});
    await atGate("logout-everywhere-final", pending);
    await db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(sessionHash(x1)).run();
    await gs("logout-everywhere-final", false);
    const r = await pending, said = await r.json();
    const rows = (await db.prepare("SELECT token_hash FROM sessions WHERE account_id = ?1").bind(X).all()).results;
    ok(r.status === 401 && !said.ok && said.ended === undefined && rows.length === 1 && rows[0].token_hash === sessionHash(x2), `O2 the asking session gone meanwhile: 401, and the other isn't ended (${r.status}, ${JSON.stringify(said)}, ${rows.length})`);
  }

  // D1: a disable revokes every session's socket at once, then disables; D2: with sync unreachable, the disable still
  // happens (D1's disable is the stop), and the sockets end at their next recheck
  {
    const X = crypto.randomUUID();
    const x1 = await wsession(db, X), x2 = await wsession(db, X);
    ok((await post(x1, "/api/sync/v1/enable", {})).status === 200, "(D1 sync on)");
    const a = await socket(x1), b = await socket(x2);
    await hello(a, "device-di-aaaa");
    await hello(b, "device-di-bbbb");
    const acct = ns.get(ns.idFromName("acct:" + hashOf(X)));
    const yes = await fetchAt(SITE, `/__test/disable?account=${X}`, { method: "POST" });
    await revokedAtResponse(acct, "D1", x1, x2);
    await atOnce(a, b);
    const st = await db.prepare("SELECT disabled, (SELECT COUNT(*) FROM sessions WHERE account_id = ?1) AS n FROM accounts WHERE account_id = ?1").bind(X).first();
    ok(yes.status === 200 && st.disabled !== null && st.n === 0 && a.closed === 4401 && b.closed === 4401, `D1 a disable revokes every session's socket at once, then disables the account (${yes.status}, ${a.closed}, ${b.closed}, ${JSON.stringify(st)})`);
  }
  {
    const X = crypto.randomUUID();
    const x1 = await wsession(db, X);
    ok((await post(x1, "/api/sync/v1/enable", {})).status === 200, "(D2 sync on)");
    const a = await socket(x1);
    await hello(a, "device-dj-aaaa");
    const acct = ns.get(ns.idFromName("acct:" + hashOf(X)));
    await acct.setFailRevoke({ on: true });
    const r = await fetchAt(SITE, `/__test/disable?account=${X}`, { method: "POST" });
    await sleep(300);
    const st = await db.prepare("SELECT disabled, (SELECT COUNT(*) FROM sessions WHERE account_id = ?1) AS n FROM accounts WHERE account_id = ?1").bind(X).first();
    ok(r.status === 200 && st.disabled !== null && st.n === 0 && a.closed === null, `D2 with sync unreachable, a disable still happens: disabled, its session gone, the socket open until its recheck (${r.status}, ${JSON.stringify(st)}, ${a.closed})`);
    await sleep(RECHECK + 300);
    const wr = await a.ask({ t: "ops", ops: [op(1, "/after-disable")] }, { ms: 3000 }).catch(() => null);
    await sleep(300);
    ok((!wr || wr.t === "error") && a.closed === 4401, `D2 its write after the disable, once the recheck is due, is refused and the socket closed as revoked (${JSON.stringify(wr)?.slice(0, 80)}; ${a.closed})`);
    await acct.setFailRevoke({ on: false });
  }
  await mf.dispose();
}

// ---- classes (sagebrush#4692): with production's interim plan (WorkOS sign-in, no CoCalc, no SHARE_DEV) and SYNC_ADMIT
// "all", a student who loses their last class goes read-only even when its plan wasn't confirmed for longer than the TTL
// (2 s in test mode); relisted, the deadline's alarm renews it instead of purging it, however idle it was
{
  const wsession = async (db, account) => {
    const token = randomBytes(32).toString("base64url");
    const t = nowS();
    await db.prepare("INSERT OR IGNORE INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, 'X', ?3, ?3)").bind(account, `${account}@example.com`, t).run();
    await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?3)").bind(sha(token), account, t, t + 3600, t + 30 * 86400).run();
    return `__Host-sb_session=${token}`;
  };
  const { mf, db, socket, post, hello, fetchAt } = await setup({ AUTH_PROVIDER: "workos", SYNC_LAPSED_DELETES: "1" });
  const K = crypto.randomUUID(), CLS = "k".repeat(26), t = nowS();
  const k1 = await wsession(db, K);
  await db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email, email_at, email_obs) VALUES ('ident-k', 'https://auth.example.test', 'user_k', ?1, ?2, 'kid@uni.test', ?2, 1)").bind(K, t).run();
  await db.prepare("INSERT INTO accounts (account_id, created) VALUES ('holder-k', ?1) ON CONFLICT DO NOTHING").bind(t).run();
  await db.prepare("INSERT INTO grants (id, account_id, seats, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES (?1, 'holder-k', 5, ?2, ?3, 'admin', ?1, ?2, 'admin')").bind(CLS, t - 600, t + 86400).run();
  await db.prepare("INSERT INTO grant_classes (grant_id, term_ends_at, storage_bytes, created_at) VALUES (?1, ?2, ?3, ?2)").bind(CLS, t, 1 << 24).run();
  await db.prepare("INSERT INTO grant_emails (grant_id, email, added_at, added_by, added_edit) VALUES (?1, 'kid@uni.test', ?2, 'admin', 'seed')").bind(CLS, t).run();
  const status = async () => (await (await fetchAt(SITE, "/api/sync/v1/status", { headers: { cookie: k1, origin: SITE } })).json());
  const en = await post(k1, "/api/sync/v1/enable", {});
  ok(en.status === 200 && (await status()).state === "active", `classes: a listed student turns sync on (${en.status})`);
  // (a socket open while listed; the class revoked, then nothing asked for longer than the TTL: the first request after
  // it is a write on that socket, as in Codex's case.  It must not be taken, and the account is read-only after)
  const s1 = await socket(k1);
  await hello(s1, "device-kd-aaaa");
  await db.prepare("UPDATE grants SET revoked_at = ?2, revoked_by = 'admin' WHERE id = ?1").bind(CLS, nowS()).run();
  await sleep(2600);
  const w = await s1.ask({ t: "ops", ops: [op(1, "/after-lapse")] });
  const st = await status();
  ok(!JSON.stringify(w).includes('"seq":') && st.state === "readonly", `classes: losing the last class, with the plan unconfirmed past its TTL, the next write on an open socket isn't taken and the account is read-only (${JSON.stringify(w)?.slice(0, 140)}; ${st.state})`);
  const w2 = await s1.ask({ t: "ops", ops: [op(2, "/after-lapse-2")] });
  ok(JSON.stringify(w2).includes("readonly"), `classes: a later write is refused as read-only (${JSON.stringify(w2)?.slice(0, 140)})`);
  s1.close?.();
  // (read-only, then nothing confirmed for longer than the TTL: a reader that consults no source still finds the lapsed
  // plan (its storage, so downloads keep their budget), never no plan)
  {
    const ns0 = await mf.getDurableObjectNamespace("SYNC_ACCOUNT");
    await sleep(2600);
    const l = await ns0.get(ns0.idFromName("acct:" + hashOf(K))).testLimitsNow();
    ok(l && l.sync?.enabled === false && l.storage_bytes === 256 * 1024 * 1024, `classes: a lapsed plan past its TTL is kept (read-only, its storage), never dropped (${JSON.stringify(l)?.slice(0, 140)})`);
  }
  // (relisted with no request at all; at the deadline the alarm's retention step asks the lists and renews, never purges)
  await db.prepare("UPDATE grants SET revoked_at = NULL, revoked_by = NULL WHERE id = ?1").bind(CLS).run();
  const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT");
  const acct = ns.get(ns.idFromName("acct:" + hashOf(K)));
  const at = await acct.retentionPurgeAt();
  const r = await acct.retainAt({ at: at + 1 });
  const after = await status();
  ok(r === "renewed" && after.state === "active", `classes: relisted before the alarm, the deadline renews it, never purges (${r}, ${after.state})`);
  // (the control: still delisted at the deadline, the purge runs)
  await db.prepare("UPDATE grants SET revoked_at = ?2, revoked_by = 'admin' WHERE id = ?1").bind(CLS, nowS()).run();
  await sleep(2600);
  ok((await status()).state === "readonly", "classes: delisted again, read-only again");
  const at2 = await acct.retentionPurgeAt();
  ok((await acct.retainAt({ at: at2 + 1 })) === "purge", "classes: still delisted at the deadline: the purge runs");
  await mf.dispose();
}

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
