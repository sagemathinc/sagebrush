// ci: web-sync.13 order=10
// Chunked files on the sync server (design/tiered-files.md §4.1, §4.3, §7 PR 2): manifests registered, verified by
// the server against the whole-file hash a few chunks per call, and only then usable by an op; behind the
// SYNC_TIERED switch, DEV only.  In Miniflare with real Durable Objects (SQLite) and R2.  Last, a randomized state
// machine (§3.4's test, the coordinator item 7, for the server's half): seeded random interleavings of uploads,
// registrations (right and wrong), verify steps (some held mid-stream), rekeys, ops and retirements, with the
// invariants checked after every step.
//
//   node web/cloud/sync/test-tiered.mjs [--seeds N] [--steps N] [--seed S]
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { buildEntry } from "./test-harness.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { migrations as shareMigrations } from "../share/migrations.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// (the TypeScript units, bundled by bun as the Worker is, and imported from that bundle)
const units = execFileSync("bun", ["build", join(here, "test-tiered-units.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" });
const { Sha256, checkManifest, canonical, tieredOn, TIERED } = await import("data:text/javascript;base64," + Buffer.from(units).toString("base64"));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
// Repeat the same byte strings, split points and saved states on every run.
let seed = 0x71e2ed;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
function randomBytes(n) {
  return createHash("shake256", { outputLength: n }).update(String(random())).digest();
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
// (a failing case ends the run, never hangs it, a review's #880 r6 note: each section is bounded, any exception is a
// FAIL, and every test gate is cleared after it, so a gate left set can't hold the next one)
const GATES = ["verify-read-stall", "verify-get-stall", "verify-get-fail", "verify-read-fail"];
async function section(name, fn, ms = 60_000) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`didn't finish within ${ms / 1000} s`)), ms)))]);
  } catch (e) {
    ok(false, `${name}: ${e?.message ?? e}`);
  } finally {
    clearTimeout(timer);
    for (const wait of waits) wait.open();
    for (const g of GATES) await gate(g, false).catch(() => {});
  }
}
const MiB = 1 << 20;
const arg = (name, d) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? Number(process.argv[i + 1]) : d;
};

// ---- units: the resumable SHA-256, the manifest's checks, the switch
{
  let bad = 0;
  for (let t = 0; t < 200; t++) {
    const len = t < 130 ? t : Math.floor(random() * 200_000);
    const data = randomBytes(len);
    let h = new Sha256();
    for (let i = 0; i < len; ) {
      const k = Math.min(len - i, 1 + Math.floor(random() * 3000));
      h.update(data.subarray(i, i + k));
      i += k;
      if (random() < 0.3) h = Sha256.from(JSON.parse(JSON.stringify(h.save())));
    }
    if (h.hexDigest() !== sha(data) || h.length !== len) bad++;
  }
  ok(bad === 0, "the resumable SHA-256 matches node's on 200 inputs, saved and restored at random points: " + bad + " bad");
  let threw = 0;
  for (const s of [{ h: "x", n: 0, rest: "" }, { h: "0".repeat(64), n: 3, rest: "" }, { h: "0".repeat(64), n: 1, rest: "00".repeat(64) }]) {
    try {
      Sha256.from(s);
    } catch {
      threw++;
    }
  }
  ok(threw === 3, "a malformed saved state is refused");
  const c = (n) => ["a".repeat(64), n];
  const good = { v: 1, cdc: "fastcdc-gear-v1/1M/4M/8M", sha256: "b".repeat(64), size: 9 * MiB, chunks: [c(8 * MiB), c(MiB)] };
  const code = (m, max = 200 * MiB) => {
    try {
      checkManifest(m, max);
      return "ok";
    } catch (e) {
      return e.code;
    }
  };
  ok(code(good) === "ok", "a good manifest passes");
  ok(code({ ...good, cdc: "other" }) === "invalid", "an unknown chunker is refused");
  ok(code({ ...good, size: 8 * MiB, chunks: [c(7 * MiB), c(MiB)] }) === "invalid", "a file no larger than the largest chunk isn't chunked");
  ok(code({ ...good, chunks: [c(8 * MiB), c(MiB - 1)] }) === "invalid", "sizes that don't add up are refused");
  ok(code({ ...good, size: 9 * MiB, chunks: [c(MiB - 1), c(8 * MiB + 1)] }) === "invalid", "a chunk outside the bounds (not last) is refused");
  ok(code({ ...good, size: 8 * MiB + 1 + 0, chunks: [c(8 * MiB), c(1)] }) === "ok", "the last chunk may be shorter than the minimum");
  // (a review's #880 M3, M4, M6: each bound at the limit and one past it)
  ok(code({ ...good, size: 10 * MiB, chunks: [c(8 * MiB), c(MiB), c(MiB)] }) === "ok" && code({ ...good, size: 10 * MiB - 1, chunks: [c(8 * MiB), c(MiB - 1), c(MiB)] }) === "invalid", "M3: a middle chunk of exactly the minimum passes, one byte under is refused");
  ok(code({ ...good, size: 9 * MiB, chunks: [c(8 * MiB), c(MiB)] }) === "ok" && code({ ...good, size: 9 * MiB + 1, chunks: [c(8 * MiB + 1), c(MiB)] }) === "invalid" && code({ ...good, size: 9 * MiB + 1, chunks: [c(MiB), c(8 * MiB + 1)] }) === "invalid", "M4: a chunk of exactly the maximum passes, one byte over is refused, first or last");
  {
    const len = Buffer.byteLength(canonical(good));
    const keep = TIERED.manifestBytes;
    TIERED.manifestBytes = len;
    const atLimit = code(good);
    TIERED.manifestBytes = len - 1;
    let over;
    try {
      checkManifest(good, 200 * MiB);
    } catch (e) {
      over = e.detail?.limit;
    }
    TIERED.manifestBytes = keep;
    ok(atLimit === "ok" && over === "manifest_bytes", "M6: a manifest of exactly the byte limit passes, one byte over is refused (the limit lowered to its size)");
  }
  ok(code({ ...good, extra: 1 }) === "invalid", "an unknown field is refused");
  ok(code(good, 9 * MiB - 1) === "limit", "a file over max_file_bytes is refused (limit), at one over");
  ok(code(good, 9 * MiB) === "ok", "and at the limit it passes");
  const many = (n) => ({ ...good, size: n * MiB, chunks: Array.from({ length: n }, () => c(MiB)) });
  const lim = (m) => {
    try {
      checkManifest(m, 300 * MiB);
    } catch (e) {
      return e.detail?.limit;
    }
  };
  ok(code(many(200)) === "ok" && lim(many(257)) === "chunks" && lim(many(201)) === "max_file_bytes", "200 chunks of 1 MiB pass (the 200 MiB file limit); 257 are refused by the chunk count, 201 by the file limit");
  ok(canonical(checkManifest({ chunks: good.chunks, size: good.size, sha256: good.sha256, cdc: good.cdc, v: 1 }, 200 * MiB)) === canonical(good), "the canonical JSON doesn't depend on field order");
  // (a chunked file over the one-file limit names the membership only when the membership's value binds, not the route's)
  const detail = (m, max, member) => { try { checkManifest(m, max, member); return null; } catch (e) { return e.detail; } };
  const byMember = detail(many(201), 100 * MiB, { tier: "Basic", upgrade_tier: "Standard", upgrade_max: 300 * MiB }), byRoute = detail(many(201), 300 * MiB, { tier: "Basic" }), byEqual = detail(many(201), 200 * MiB, { tier: "Basic", upgrade_tier: "Standard", upgrade_max: 300 * MiB });
  ok(byMember?.max === 100 * MiB && byMember.tier === "Basic" && byMember.upgrade_tier === "Standard" && byRoute?.max === 200 * MiB && !("tier" in byRoute), "a chunked file's refusal names the membership when its limit binds, and not when the 200 MiB route limit does: " + JSON.stringify({ byMember, byRoute }));
  ok(byEqual?.max === 200 * MiB && !("tier" in byEqual) && !("upgrade_tier" in byEqual) && !("upgrade_max" in byEqual), "…nor when its limit equals the route's, 200 MiB: " + JSON.stringify(byEqual));
  ok(tieredOn({ SYNC_TIERED: "1", SHARE_DEV: "1" }) && !tieredOn({ SYNC_TIERED: "1" }) && !tieredOn({ SHARE_DEV: "1" }) && !tieredOn({ SYNC_TIERED: "0", SHARE_DEV: "1" }), "the switch is on only with SYNC_TIERED 1 on DEV (SHARE_DEV 1)");
}

// ---- the Worker
const A = "a1a1a1a1-0001-4a1a-8a1a-a1a1a1a1a101"; // the deterministic cases
const B = "a1a1a1a1-0002-4a1a-8a1a-a1a1a1a1a102"; // a small verification budget
const R = "a1a1a1a1-0003-4a1a-8a1a-a1a1a1a1a103"; // the randomized state machine
const E = "a1a1a1a1-0005-4a1a-8a1a-a1a1a1a1a105"; // a plan with a malformed verify_bytes_per_day
const Z = "a1a1a1a1-0006-4a1a-8a1a-a1a1a1a1a106"; // a plan with verify_bytes_per_day 0
const F2 = "a1a1a1a1-0007-4a1a-8a1a-a1a1a1a1a107"; // 128 MiB of verification a day (the debit floor)
const C = "a1a1a1a1-0004-4a1a-8a1a-a1a1a1a1a104"; // storage exactly full after one registration (a reviewer's #880 finding)
const SITE = "https://sagebrush.test";
// Only the verification calls use virtual time. Leave the real storage alarm and
// all other requests on the runtime clock. A service binding lets Node release
// a particular request without resolving promises across Worker requests.
// Verified holds are stored as absolute times for the real alarm.
let now = Date.now();
const script = buildEntry() + `
import { AsyncLocalStorage } from "node:async_hooks";
const verification = new AsyncLocalStorage();
const wallTime = Date.now;
const eventTime = async (env, name) => (await env.EVENT.fetch("https://test/" + name)).json();
Date.now = () => verification.getStore()?.now ?? wallTime();
export class TieredAccount extends SyncAccount {
  // (the deployment's window for one upload: no row here lets an upload expire, and the test entry's 3 s refuses a slow
  // one on a busy machine)
  uploadReserveMs() { return 3600_000; }
  async verifyBegin(a) {
    const now = await eventTime(this.env, "time");
    return verification.run({ now }, () => super.verifyBegin(a));
  }
  async verifyEnd(a) {
    const now = await eventTime(this.env, "time");
    return verification.run({ now }, () => super.verifyEnd(a));
  }
  watchRetirement(sha256) { this.watched = sha256; }
  async alarm() {
    const sha256 = this.watched;
    if (!sha256) return super.alarm();
    await this.env.EVENT.fetch("https://test/alarm");
    await super.alarm();
    if (!(await this.testFiles({ sha256 })).row) {
      this.watched = null;
      await this.env.EVENT.fetch("https://test/retired");
    }
  }
}

const step = verifyStep;
verifyStep = (...args) => verification.run({}, () => step(...args));
const runGate = gate;
gate = async (env, name) => {
  if (name !== "verify-stream") return runGate(env, name);
  const clock = verification.getStore();
  clock.now = await eventTime(env, "stream");
  clock.streaming = true;
};
const getChunk = stalledGet;
stalledGet = async (env, got) => {
  if (!gateOn(env, "verify-get-stall")) return getChunk(env, got);
  verification.getStore().now = await eventTime(env, "get");
  return got;
};

// Arm the verification timer on the virtual clock. Run it with the stalled
// read pending, in the request that owns the reader.
function setTimeout(fn, ms, ...args) {
  const clock = verification.getStore();
  if (!clock?.streaming || clock.timer) return globalThis.setTimeout(fn, ms, ...args);
  clock.timer = () => { clock.now += ms; fn(...args); };
  clock.delay = ms;
}
const stalledBody = stalling;
stalling = (body) => {
  const clock = verification.getStore();
  if (clock.delay !== 400) throw new Error("unexpected read deadline: " + clock.delay);
  queueMicrotask(clock.timer);
  return stalledBody(body);
};
`;
// Each hold stops one arrival. A second arrival at the same point is counted
// and can finish independently, including a competing verification.
const waits = new Set();
function hold(name) {
  const reached = Promise.withResolvers(), release = Promise.withResolvers();
  const wait = {
    name, count: 0, reached: reached.promise, arrive: reached.resolve, released: release.promise,
    open() {
      waits.delete(wait);
      release.resolve();
    },
  };
  waits.add(wait);
  return wait;
}
async function event(req) {
  const name = new URL(req.url).pathname.slice(1);
  for (const wait of waits) {
    if (name !== wait.name) continue;
    wait.count++;
    if (wait.count > 1) continue;
    wait.arrive();
    await wait.released;
    break;
  }
  return Response.json(now);
}
const base = { modules: true, script, compatibilityFlags: ["nodejs_als"], serviceBindings: { EVENT: event }, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"] };
const shareBindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" };
const limits = (verify) => ({ storage_bytes: 1 << 30, max_file_bytes: 200 * MiB, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30, ...(verify !== undefined ? { verify_bytes_per_day: verify } : {}) } });
// (C's storage: its two chunks and one manifest, exactly)
const capA = Buffer.alloc(8 * MiB, 1), capB = Buffer.alloc(2 * MiB, 2);
const capManifestBytes = (m) => Buffer.byteLength(canonical(m));
// (each account's plan, from the test entry's plan seam: the test_plans table, written below and by setPlan; an account
// with no row has no plan)
const plans = new Map([[A, limits()], [B, limits(10 * MiB)], [R, limits()], [E, limits(-1)], [Z, limits(0)]]);
const objects = { SYNC_ACCOUNT: { className: "TieredAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } };
const ratelimits = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [
    { ...base, name: "on", bindings: { ...shareBindings, SYNC_ACCOUNTS: `${A},${B},${R},${C},${E},${Z},${F2}`, SYNC_TIERED: "1", SYNC_TEST_PIN_MS: "1000" }, durableObjects: objects, routes: ["sagebrush.test/*"], ratelimits: ratelimits("2001") },
    { ...base, name: "off", bindings: { ...shareBindings, SYNC_ACCOUNTS: A, SYNC_TEST_PIN_MS: "1000" }, durableObjects: objects, routes: ["off.test/*"], ratelimits: ratelimits("2002") },
  ],
}));
{
  const db = await mf.getD1Database("SHARE_DB", "on");
  for (const { path: m } of shareMigrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
}
const setPlan = async (a, l) => (await mf.getD1Database("SHARE_DB", "on")).prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2) ON CONFLICT(account_id) DO UPDATE SET plan = ?2").bind(a, JSON.stringify(l)).run();
for (const [a, l] of plans) await setPlan(a, l);
const at = (origin, path, init = {}) => dispatch(mf, origin + path, { redirect: "manual", ...init });
async function signIn(id, origin = SITE) {
  const r = await at(origin, "/auth/dev", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: id }) });
  return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
}
const post = (s, path, body, origin = SITE) => at(origin, path, { method: "POST", headers: { cookie: s, origin, "content-type": "application/json" }, body: JSON.stringify(body) });
// (a refused upload stops its section here, not at a later register that misses the chunk)
const put = async (s, bytes) => {
  const r = await at(SITE, `/api/sync/v1/blob/${sha(bytes)}`, { method: "PUT", headers: { cookie: s, origin: SITE, "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(bytes) }, body: bytes });
  if (r.status !== 200 && r.status !== 201) throw new Error("an upload was refused: " + r.status + " " + await r.text());
  return r;
};
const get = (s, path, origin = SITE) => at(origin, path, { headers: { cookie: s, origin } });
const gate = (name, on) => at(SITE, `/__test/gate?name=${name}&on=${on ? 1 : 0}`);
const register = (s, m) => post(s, "/api/sync/v1/manifest", { manifest: m });
const verify = (s, h) => post(s, `/api/sync/v1/manifest/${h}/verify`, {});
// A missing or already verified row answers without streaming.
async function holdStream(s, h, optional = false) {
  const gate = hold("stream");
  const response = verify(s, h);
  const reached = await Promise.race([gate.reached.then(() => true), response.then(() => false)]);
  if (!reached) {
    const { status } = await response;
    if (!optional || (status !== 404 && status !== 200)) throw new Error("verify answered before streaming: " + status);
  }
  return { response, open: gate.open };
}
const check = async (s, hashes) => (await post(s, "/api/sync/v1/blobs/check", { blobs: hashes.map((h) => (typeof h === "string" ? { address: h, ct_sha256: h, size: 1 } : h)) })).json();
async function account(id) {
  const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "on");
  const hash = createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
  return ns.get(ns.idFromName("acct:" + hash));
}
/** Verify until it answers something other than `verifying`; the answers, in order. */
async function verifyAll(s, h, max = 300) {
  const out = [];
  for (let i = 0; i < max; i++) {
    const r = await verify(s, h);
    const b = await r.json();
    out.push({ status: r.status, ...b });
    if (b.state !== "verifying") break;
  }
  return out;
}
/** A socket whose `ops` asks answer. */
async function opsSocket(s, device) {
  const r = await at(SITE, "/api/sync/v1/account", { headers: { cookie: s, origin: SITE, upgrade: "websocket" } });
  const ws = r.webSocket;
  ws.accept();
  const queue = [], waiting = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    const w = waiting.findIndex((x) => x.match(m));
    if (w >= 0) waiting.splice(w, 1)[0].resolve(m);
    else queue.push(m);
  });
  const next = (match) => {
    const i = queue.findIndex(match);
    if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
    return new Promise((resolve) => {
      const w = { match, resolve };
      waiting.push(w);
      setTimeout(() => {
        const j = waiting.indexOf(w);
        if (j >= 0) waiting.splice(j, 1), resolve(null);
      }, 5000);
    });
  };
  ws.send(JSON.stringify({ t: "hello", v: 3, device, name: "test", index_after: 0 }));
  await next((m) => m.t === "welcome");
  await next((m) => m.t === "index");
  let req = 0, dseq = 0;
  return {
    /** A create of a data file with this hash: its seq, or its refusal code. */
    async create(h, size) {
      const r = ++req;
      dseq++;
      ws.send(JSON.stringify({ t: "ops", req: r, ops: [{ dseq, t: dseq, by: "person", op: "create", path: `/f${dseq}.bin`, kind: "file", fid: dseq.toString(16).padStart(16, "0"), sha256: h, size }] }));
      const a = await next((m) => m.req === r);
      return a?.ops?.[0] ?? a;
    },
    close: () => ws.close(),
  };
}

/** A file of `chunks` (Buffers), its manifest, and its true hash. */
function fileOf(chunks) {
  const all = Buffer.concat(chunks);
  return { bytes: all, sha256: sha(all), manifest: { v: 1, cdc: "fastcdc-gear-v1/1M/4M/8M", sha256: sha(all), size: all.length, chunks: chunks.map((c) => [sha(c), c.length]) } };
}

// ---- the switch: off, every new route is a 404 and blobs/check answers as before
await section("the switch off", async () => {
  const s = await signIn(A, "https://off.test");
  ok((await post(s, "/api/sync/v1/enable", {}, "https://off.test")).status === 200, "(off) sync on");
  const r = await post(s, "/api/sync/v1/manifest", { manifest: {} }, "https://off.test");
  ok(r.status === 404, "with SYNC_TIERED unbound, POST /manifest is a 404");
  ok((await get(s, "/api/sync/v1/manifest/" + "a".repeat(64), "https://off.test")).status === 404, "and GET /manifest/<sha> too");
  ok((await post(s, `/api/sync/v1/manifest/${"a".repeat(64)}/verify`, {}, "https://off.test")).status === 404, "and verify too");
  const c = await (await post(s, "/api/sync/v1/blobs/check", { blobs: [{ address: "a".repeat(64), ct_sha256: "a".repeat(64), size: 1 }] }, "https://off.test")).json();
  ok(JSON.stringify(c) === JSON.stringify({ missing: ["a".repeat(64)] }), "and blobs/check's answer is unchanged: " + JSON.stringify(c));
});

// ---- the deterministic cases
const sa = await signIn(A);
ok((await post(sa, "/api/sync/v1/enable", {})).status === 200, "sync on");
const acct = await account(A);
const c1 = randomBytes(8 * MiB), c2 = randomBytes(3 * MiB), c3 = randomBytes(2 * MiB);
for (const c of [c1, c2, c3]) ok((await put(sa, c)).status === 201, "a chunk uploads as a blob (" + c.length + " bytes)");
await section("register and verify a file", async () => {
  const f = fileOf([c1, c2]);
  // registration
  let r = await register(sa, { ...f.manifest, chunks: [[sha(c1), c1.length], [(sha(c3)[0] === "0" ? "1" : "0") + sha(c3).slice(1), 3 * MiB]] });
  let b = await r.json();
  ok(r.status === 404 && b.error === "missing" && b.missing?.length === 1, "a manifest naming a chunk not held: missing, naming it: " + JSON.stringify(b));
  r = await register(sa, { ...f.manifest, chunks: [[sha(c1), c1.length], [sha(c3), 3 * MiB]] });
  b = await r.json();
  ok(r.status === 400 && b.error === "invalid" && b.sizes?.[0] === sha(c3), "a listed size that isn't the held chunk's: invalid, naming it");
  r = await register(sa, f.manifest);
  b = await r.json();
  ok(r.status === 200 && b.state === "verifying" && b.position === 0 && b.chunks === 2, "a good manifest registers: verifying at 0");
  let t = await acct.testFiles({ sha256: f.sha256 });
  ok(t.refs[sha(c1)] === 1 && t.refs[sha(c2)] === 1 && t.refs[sha(c3)] === 0, "each distinct chunk gets one reference, owned by the row");
  const reg0 = t.row.reg;
  r = await register(sa, f.manifest);
  t = await acct.testFiles({ sha256: f.sha256 });
  ok(r.status === 200 && t.refs[sha(c1)] === 1 && t.row.reg === reg0, "the same manifest again (a lost answer) takes no second reference and keeps the registration");
  r = await register(sa, { ...f.manifest, cdc: "fastcdc-gear-v1/1M/4M/8M", chunks: [[sha(c1), c1.length], [sha(c2), c2.length]].reverse() });
  ok(r.status === 400 || r.status === 409, "another manifest for the same hash is refused while a row exists");
  r = await register(sa, { ...fileOf([c2, c1]).manifest, sha256: f.sha256 });
  ok(r.status === 409 && (await r.json()).error === "conflict", "a competing manifest (other order, same claimed hash): conflict");
  // blobs/check, and an op, while verifying
  let c = await check(sa, [f.sha256]);
  ok(c.missing?.[0] === f.sha256 && c.verifying?.[0] === f.sha256, "blobs/check: the whole file is missing and verifying");
  ok((await get(sa, "/api/sync/v1/manifest/" + f.sha256)).status === 404, "GET /manifest while verifying: 404");
  const ws = await opsSocket(sa, "device-tier-0001");
  let op = await ws.create(f.sha256, f.bytes.length);
  ok(op.code === "missing", "an op naming a file still verifying is refused (missing): " + JSON.stringify(op));
  // verify, with a held stream and a racing call
  const held = await holdStream(sa, f.sha256);
  const racer = await verify(sa, f.sha256);
  ok(racer.status === 429 && (await racer.json()).limit === "verify_at_once", "a second verify call while one runs: rate (one at a time per account)");
  held.open();
  const hr = await held.response;
  b = await hr.json();
  ok(hr.status === 200 && b.state === "verified" && b.position === 2, "the verification streams both chunks and verifies: " + JSON.stringify(b));
  // (e2e PR 3a: a verified file is held as its address, ct = address and its size; only exactly that is present)
  const exact = { address: f.sha256, ct_sha256: f.sha256, size: f.bytes.length }, heldF = exact;
  c = await check(sa, [exact]);
  ok(JSON.stringify(c) === JSON.stringify({ missing: [] }), "blobs/check: a verified file isn't missing (the client skips the upload)");
  c = await check(sa, [{ ...exact, ct_sha256: "e".repeat(64) }, { ...exact, size: exact.size + 1 }]);
  ok(c.missing?.length === 0 && c.conflicts?.length === 2 && c.conflicts.every((h) => JSON.stringify(h) === JSON.stringify(heldF)), "blobs/check: a verified file with another ct, or another size, is a conflict naming what is held: " + JSON.stringify(c));
  const gm = await get(sa, "/api/sync/v1/manifest/" + f.sha256);
  ok(gm.status === 200 && canonical((await gm.json()).manifest) === canonical(f.manifest), "GET /manifest answers the manifest once verified");
  op = await ws.create(f.sha256, f.bytes.length);
  t = await acct.testFiles({ sha256: f.sha256 });
  ok(Number.isInteger(op.seq) && t.row.state === "live" && t.row.refs === 1, "an op naming the verified file is accepted; the row is live, with one reference");
  c = await check(sa, [exact, { ...exact, ct_sha256: "e".repeat(64) }, { ...exact, size: exact.size - 1 }]);
  ok(c.missing?.length === 0 && c.conflicts?.length === 2 && c.conflicts.every((h) => JSON.stringify(h) === JSON.stringify(heldF)), "blobs/check: a live file exactly is present; with another ct, or another size, a conflict: " + JSON.stringify(c));
  ok((await verify(sa, f.sha256).then((r) => r.json())).state === "live", "a verified row isn't verified again");
  ws.close();
});
await section("wrong order and a wrong hash", async () => {
  // wrong order: valid chunks, claimed under the true hash of the other order
  const right = fileOf([c1, c3]);
  const wrongOrder = { ...right.manifest, chunks: [[sha(c3), c3.length], [sha(c1), c1.length]] };
  // (the last chunk may be short, but here the first would be 2 MiB, under nothing: a valid form, a wrong order)
  let r = await register(sa, wrongOrder);
  ok(r.status === 200, "a manifest with the chunks in the wrong order registers (its form is valid)");
  let v = await verifyAll(sa, right.sha256);
  let last = v[v.length - 1];
  let t = await acct.testFiles({ sha256: right.sha256 });
  ok(last.status === 400 && last.reason === "order or hash" && t.row === null && t.refs[sha(c3)] === 0, "wrong order: invalid, and the row retired at once with its references (" + JSON.stringify(last) + ")");
  // a wrong whole-file hash
  const lie = { ...fileOf([c1, c3]).manifest, sha256: "c".repeat(64) };
  ok((await register(sa, lie)).status === 200, "a manifest under a wrong whole-file hash registers");
  v = await verifyAll(sa, lie.sha256);
  last = v[v.length - 1];
  ok(last.status === 400 && last.reason === "order or hash", "and is invalid at the end of its verification");
  const ws = await opsSocket(sa, "device-tier-0002");
  ok((await ws.create(lie.sha256, right.bytes.length)).code === "missing", "an op naming it is refused");
  ws.close();
});
await section("a rekey mid-verification", async () => {
  // a rekey mid-verification: the partial hash is discarded and verification restarts from zero (a reviewer's c085569f note)
  const chunks = Array.from({ length: 10 }, () => randomBytes(MiB + 7));
  for (const c of chunks) await put(sa, c);
  const f = fileOf(chunks);
  ok((await register(sa, f.manifest)).status === 200, "a 10-chunk file registers");
  let r = await (await verify(sa, f.sha256)).json();
  ok(r.state === "verifying" && r.position === 8, "the first call streams 8 chunks (the per-call bound)");
  await acct.testFiles({ rekey: sha(chunks[0]) });
  const t0 = await acct.testFiles({ sha256: f.sha256 });
  const held = await holdStream(sa, f.sha256);
  const t1 = await acct.testFiles({ sha256: f.sha256 });
  ok(t1.row.position === 0 && t1.row.vinc !== t0.row.vinc && t1.row.reg === t0.row.reg, "a rekeyed chunk restarts the verification: position 0, a new incarnation, the same registration");
  held.open();
  r = await (await held.response).json();
  ok(r.state === "verifying" && r.position === 8, "and streams again from the start");
  r = (await verifyAll(sa, f.sha256)).pop();
  ok(r.state === "verified", "then verifies");
  // a held call whose row is restarted under it can't checkpoint
  const g = fileOf([randomBytes(5 * MiB), randomBytes(5 * MiB)]);
  for (const c of [g.bytes.subarray(0, 5 * MiB), g.bytes.subarray(5 * MiB)]) await put(sa, c);
  await register(sa, g.manifest);
  const g0 = await acct.testFiles({ sha256: g.sha256, verifyMs: 60_000 });
  const stale = await holdStream(sa, g.sha256);
  const g1 = await acct.testFiles({ sha256: g.sha256 });
  ok(g1.slot?.sha256 === g.sha256 && g1.slot.attempt !== g0.slot?.attempt && g1.row.vinc === g0.row.vinc, "the stale call is held at the gate, its slot taken and the row's incarnation unchanged");
  ok(g1.slot && g1.slot.until - now > 30_000, "and its lease outlasts the wait for the fresh call (" + (g1.slot && g1.slot.until - now) + " ms left)");
  await acct.testFiles({ rekey: g.manifest.chunks[1][0], endLease: true });
  const fresh = await holdStream(sa, g.sha256);
  const g2 = await acct.testFiles({ sha256: g.sha256 });
  ok(g2.row.vinc !== g1.row.vinc && g2.slot?.sha256 === g.sha256, "the fresh call, past the rekey, restarts the row (a new incarnation) and is held at the gate");
  stale.open();
  fresh.open();
  const [s1, s2] = await Promise.all([stale.response, fresh.response]);
  await acct.testFiles({ verifyMs: 0 });
  const b1 = await s1.json(), b2 = await s2.json();
  ok(s1.status === 409 && b1.error === "conflict", "a stale call (its incarnation replaced meanwhile) changes nothing: conflict");
  ok(b2.state === "verified", "the fresh call verifies");
});
await section("retirement at the end of the hold", async () => {
  // retirement at the end of the hold, and renewal
  const f = fileOf([c2, c1]);
  const before = (await acct.testFiles({})).refs;
  // Keep the registration's real alarm at its entry until the references
  // have been observed, even when it fires before register answers.
  const alarm = hold("alarm"), retired = hold("retired");
  await acct.watchRetirement(f.sha256);
  await acct.testFiles({ holdMs: 400 });
  ok((await register(sa, f.manifest)).status === 200, "a registration with a 400 ms hold");
  await alarm.reached;
  let t = await acct.testFiles({ sha256: f.sha256 });
  ok(t.row?.state === "verifying" && t.refs[sha(c2)] === before[sha(c2)] + 1 && t.refs[sha(c1)] === before[sha(c1)] + 1, "it takes one reference to each chunk: " + JSON.stringify([before[sha(c1)], before[sha(c2)], t.refs[sha(c1)], t.refs[sha(c2)], t.row?.state]));
  alarm.open();
  await retired.reached;
  retired.open();
  t = await acct.testFiles({ sha256: f.sha256 });
  ok(t.row === null, "unused past its hold: retired by the alarm, which the registration armed for its end");
  ok(t.refs[sha(c2)] === before[sha(c2)] && t.refs[sha(c1)] === before[sha(c1)], "its chunk references released, the live file's kept");
  await acct.testFiles({ holdMs: 0 });
  ok((await register(sa, f.manifest)).status === 200, "registering again after retirement makes a fresh row");
  t = await acct.testFiles({ sha256: f.sha256 });
  ok(t.refs[sha(c2)] === before[sha(c2)] + 1 && t.row.state === "verifying", "with fresh references");
});
await section("the verification budget", async () => {
  // the verification budget, debited before streaming
  const sb = await signIn(B);
  await post(sb, "/api/sync/v1/enable", {});
  const parts = [randomBytes(6 * MiB), randomBytes(6 * MiB)];
  for (const c of parts) await put(sb, c);
  const f = fileOf(parts);
  await register(sb, f.manifest);
  const r = await verify(sb, f.sha256);
  const b = await r.json();
  ok(r.status === 429 && b.limit === "verify_bytes_per_day" && b.max === 10 * MiB, "a call whose chunks exceed today's verification budget is refused before streaming: " + JSON.stringify(b));
});

// ---- the verify slot is owned by one attempt (a reviewer's #880 SEC 1)
await section("the verify slot is owned by one attempt", async () => {
  const parts = [randomBytes(5 * MiB), randomBytes(5 * MiB)];
  for (const c of parts) await put(sa, c);
  const f = fileOf(parts);
  await register(sa, f.manifest);
  await acct.testFiles({ verifyMs: 60, slotHoldMs: 1 });
  const b1 = await acct.verifyBegin({ account: A, sha256: f.sha256 });
  now += 62;
  await acct.testFiles({ verifyMs: 0, slotHoldMs: 0 });
  const b2 = await acct.verifyBegin({ account: A, sha256: f.sha256 });
  ok(b1.ok?.attempt && b2.ok?.attempt && b1.ok.attempt !== b2.ok.attempt, "after a slot's end, a new call takes the slot with its own attempt id");
  const e1 = await acct.verifyEnd({ account: A, sha256: f.sha256, reg: b1.ok.reg, vinc: b1.ok.vinc, mdigest: b1.ok.mdigest, attempt: b1.ok.attempt, from: 0, to: 2, keys: b1.ok.chunks.map((c) => c.key), sha_state: { h: "0".repeat(64), n: 0, rest: "" } });
  let t = await acct.testFiles({ sha256: f.sha256 });
  ok(e1.error?.code === "conflict" && t.slot?.attempt === b2.ok.attempt && t.row.position === 0, "the expired call's completion records nothing and doesn't free the newer call's slot");
  const b3 = await acct.verifyBegin({ account: A, sha256: f.sha256 });
  ok(b3.error?.code === "rate" && b3.error.detail?.limit === "verify_at_once", "so a third call still gets rate while the newer call owns the slot (a reviewer's pin)");
  await acct.testFiles({ endLease: true });
  // the Worker stops at its slot's end: a stream held past it is not recorded
  await acct.testFiles({ verifyMs: 600 });
  const prior = (await acct.testFiles({})).slot?.attempt;
  const held = await holdStream(sa, f.sha256);
  const { slot } = await acct.testFiles({});
  ok(slot?.sha256 === f.sha256 && slot.attempt !== prior && slot.until === now + 600, "the held call took its own 600 ms slot");
  now += 601;
  held.open();
  const hr = await held.response;
  t = await acct.testFiles({ sha256: f.sha256, verifyMs: 0 });
  ok(now > slot.until && hr.status === 503 && t.row.position === 0 && t.slot === null, "a call held past its slot's end stops and records nothing (" + hr.status + ")");
  // a read already pending when the deadline comes is cancelled at it, before the slot ends (a reviewer's r2 note)
  const g2 = fileOf([randomBytes(5 * MiB), randomBytes(5 * MiB)]);
  for (const c of [g2.bytes.subarray(0, 5 * MiB), g2.bytes.subarray(5 * MiB)]) await put(sa, c);
  await register(sa, g2.manifest);
  await acct.testFiles({ verifyMs: 600 });
  const before = (await (await at(SITE, "/__test/stall-cancels")).json()).n;
  await gate("verify-read-stall", true);
  const stalled = await verify(sa, g2.sha256);
  const cancels = (await (await at(SITE, "/__test/stall-cancels")).json()).n - before;
  const slotNow = (await acct.testFiles({ sha256: g2.sha256 })).slot;
  await gate("verify-read-stall", false);
  ok(stalled.status === 503 && cancels === 1, `a read stalled across the deadline is cancelled at it (${stalled.status}, ${cancels} cancelled)`);
  ok(slotNow === null, "and, its read cancelled and nothing of it outstanding, it frees its own slot");
  await acct.testFiles({ endLease: true, verifyMs: 0 });
  ok((await verifyAll(sa, g2.sha256)).pop().state === "verified", "then the next call verifies it");
  // an R2 get that can't be aborted: the slot stays owned until it settles, so no other call's R2 work starts meanwhile
  // (a reviewer's and a reviewer's b012addb note; the get's lifetime is bounded by its Worker invocation)
  const g3 = fileOf([randomBytes(5 * MiB), randomBytes(5 * MiB)]);
  for (const c of [g3.bytes.subarray(0, 5 * MiB), g3.bytes.subarray(5 * MiB)]) await put(sa, c);
  await register(sa, g3.manifest);
  await acct.testFiles({ verifyMs: 600, endLease: true });
  await gate("verify-get-stall", true);
  const pending = hold("get");
  let settled = false;
  const stalledGet = verify(sa, g3.sha256).then((r) => ((settled = true), r));
  await Promise.race([pending.reached, stalledGet.then(() => { throw new Error("verify answered before the get"); })]);
  now += 601;
  const stalledSlot = (await acct.testFiles({})).slot;
  ok(stalledSlot?.sha256 === g3.sha256 && stalledSlot.until < now && now < stalledSlot.hold, "the stalled call holds the slot past its deadline");
  const meanwhile = await verify(sa, g3.sha256);
  const mb = await meanwhile.json();
  ok(pending.count === 1, "only the first call started an R2 get: " + pending.count);
  ok(!settled && meanwhile.status === 429 && mb.limit === "verify_at_once", "past its deadline, a call whose R2 get is still outstanding keeps the slot: another call gets rate, and starts no R2 work (" + meanwhile.status + ")");
  pending.open();
  await gate("verify-get-stall", false);
  const sr = await stalledGet;
  const t3 = await acct.testFiles({ sha256: g3.sha256, verifyMs: 0 });
  ok(sr.status === 503 && t3.slot === null && t3.row.position === 0, "once the get settles, the late call answers 503, records nothing, and frees its slot");
  ok((await verifyAll(sa, g3.sha256)).pop().state === "verified", "then the next call verifies it");
  // a get that fails leaves nothing outstanding: the call frees its own slot at once (a reviewer's r4 note)
  const g4 = fileOf([randomBytes(5 * MiB), randomBytes(5 * MiB)]);
  for (const c of [g4.bytes.subarray(0, 5 * MiB), g4.bytes.subarray(5 * MiB)]) await put(sa, c);
  await register(sa, g4.manifest);
  await gate("verify-get-fail", true);
  const failedGet = await verify(sa, g4.sha256);
  await gate("verify-get-fail", false);
  const t4 = await acct.testFiles({ sha256: g4.sha256 });
  ok(failedGet.status === 503 && t4.slot === null && t4.row.position === 0, "a failed get answers 503, records nothing and frees its slot (" + failedGet.status + ")");
  ok((await verifyAll(sa, f.sha256)).pop().state === "verified", "and the next call verifies");
});

// ---- a review's #880 r6 gaps: what a stale or late verifyEnd records (nothing), whose slot a release frees, retirement,
// and the stream's work.  Each through the account object directly, or the route, on a fresh 2-chunk file.
await section("verifyEnd records nothing unless it is the live, current step", async () => {
  const shaStateOf = (bufs) => {
    const h = new Sha256();
    for (const b of bufs) h.update(b);
    return h.save();
  };
  const fresh = async () => {
    const parts = [randomBytes(5 * MiB), randomBytes(5 * MiB)];
    for (const c of parts) await put(sa, c);
    const f = fileOf(parts);
    await register(sa, f.manifest);
    return { f, parts };
  };
  const endArgs = (b, f, parts, over = {}) => ({ account: A, sha256: f.sha256, reg: b.reg, vinc: b.vinc, mdigest: b.mdigest, attempt: b.attempt, from: b.position, to: b.to, keys: b.chunks.map((c) => c.key), sha_state: shaStateOf(parts), ...over });
  const { f, parts } = await fresh();
  const unchanged = async (what) => {
    const t = await acct.testFiles({ sha256: f.sha256 });
    ok(t.row?.state === "verifying" && t.row.position === 0 && t.slot === null, what + ": nothing recorded, and the slot freed (" + JSON.stringify(t.row && { state: t.row.state, position: t.row.position }) + ")");
  };
  // L2: past its slot's end, a completion records nothing
  await acct.testFiles({ verifyMs: 80, slotHoldMs: 5000 });
  let b = (await acct.verifyBegin({ account: A, sha256: f.sha256 })).ok;
  now += 81;
  let e = await acct.verifyEnd(endArgs(b, f, parts));
  await acct.testFiles({ verifyMs: 0, slotHoldMs: 0 });
  ok(e.error?.code === "conflict", "L2: a completion past its slot's end is refused (conflict)");
  await unchanged("L2");
  // A10: another incarnation
  b = (await acct.verifyBegin({ account: A, sha256: f.sha256 })).ok;
  e = await acct.verifyEnd(endArgs(b, f, parts, { vinc: "0".repeat(32) }));
  ok(e.error?.code === "conflict", "A10: a completion for another incarnation is refused");
  await unchanged("A10");
  // A11: another position (the rest of the file from position 1, with the whole file's hash state)
  b = (await acct.verifyBegin({ account: A, sha256: f.sha256 })).ok;
  e = await acct.verifyEnd(endArgs(b, f, parts, { from: 1, to: 2, keys: [b.chunks[1].key] }));
  ok(e.error?.code === "conflict", "A11: a completion from another position is refused");
  await unchanged("A11");
  // A12: a chunk's holding moved to another key between the halves
  b = (await acct.verifyBegin({ account: A, sha256: f.sha256 })).ok;
  await acct.testFiles({ rekey: sha(parts[1]) });
  e = await acct.verifyEnd(endArgs(b, f, parts));
  ok(e.error?.code === "conflict", "A12: a completion whose chunk was rekeyed meanwhile is refused");
  await unchanged("A12");
  // the control: the same arguments, live and current, verify the file
  b = (await acct.verifyBegin({ account: A, sha256: f.sha256 })).ok;
  e = await acct.verifyEnd(endArgs(b, f, parts));
  ok(e.ok?.state === "verified", "and the control: the same completion, live and current, verifies (" + JSON.stringify(e) + ")");

  // R5: an expired call's release leaves the newer call's slot owned
  const g = await fresh();
  await acct.testFiles({ verifyMs: 60, slotHoldMs: 1 });
  const b1 = (await acct.verifyBegin({ account: A, sha256: g.f.sha256 })).ok;
  now += 62;
  await acct.testFiles({ verifyMs: 0, slotHoldMs: 0 });
  const b2 = (await acct.verifyBegin({ account: A, sha256: g.f.sha256 })).ok;
  await acct.verifyRelease({ sha256: g.f.sha256, attempt: b1.attempt });
  let t = await acct.testFiles({ sha256: g.f.sha256 });
  ok(t.slot?.attempt === b2.attempt, "R5: an expired call's release leaves the newer call's slot owned");
  await acct.verifyRelease({ sha256: g.f.sha256, attempt: b2.attempt });
  t = await acct.testFiles({ sha256: g.f.sha256 });
  ok(t.slot === null, "and the owner's own release frees it");

  // R13: retry_after is the running call's deadline, and past it a second, never past the hold
  await acct.testFiles({ verifyMs: 300, slotHoldMs: 5000 });
  const b3 = (await acct.verifyBegin({ account: A, sha256: g.f.sha256 })).ok;
  let r = await acct.verifyBegin({ account: A, sha256: g.f.sha256 });
  const early = r.error?.detail?.retry_after;
  ok(r.error?.detail?.limit === "verify_at_once" && early === 300, "R13: before the running call's deadline, retry_after is that deadline (" + early + " ms)");
  now += 301;
  r = await acct.verifyBegin({ account: A, sha256: g.f.sha256 });
  const late = r.error?.detail?.retry_after;
  const remaining = b3.until + 5000 - now;
  ok(r.error?.detail?.limit === "verify_at_once" && late === 1000 && late <= remaining, "R13: past it, while the slot is held, retry_after is a second, within the hold (" + late + " ms)");
  await acct.testFiles({ verifyMs: 0, slotHoldMs: 0, endLease: true });
});

await section("a verify call frees its own slot whenever it records nothing", async () => {
  const bucket = await mf.getR2Bucket("SHARE_BUCKET", "on");
  const fresh = async () => {
    const parts = [randomBytes(5 * MiB), randomBytes(5 * MiB)];
    for (const c of parts) await put(sa, c);
    const f = fileOf(parts);
    const rr = await register(sa, f.manifest);
    const row = (await acct.testFiles({ sha256: f.sha256 })).row;
    if (!row) throw new Error(`no row after its registration: ${rr.status} ${await rr.text()}`);
    return { f, parts, keys: JSON.parse(row.keys) };
  };
  // R10: a chunk whose object is gone (the get answers null)
  const g = await fresh();
  await bucket.delete(g.keys[1]);
  let r = await verify(sa, g.f.sha256);
  let next = await verify(sa, g.f.sha256);
  ok(r.status === 503 && next.status !== 429, `R10: a chunk's object gone: 503, and the slot freed, so the next call is admitted (${r.status}, then ${next.status})`);
  // R12: a read that fails mid-body
  const h = await fresh();
  await gate("verify-read-fail", true);
  r = await verify(sa, h.f.sha256);
  await gate("verify-read-fail", false);
  next = await verify(sa, h.f.sha256);
  ok(r.status === 503 && next.status === 200 && (await next.json()).state === "verified", `R12: a read that fails: 503, and the slot freed, so the next call verifies (${r.status}, then ${next.status})`);
  // A13: a chunk shorter than its listed size retires the file
  const s = await fresh();
  await bucket.put(s.keys[1], s.parts[1].subarray(0, s.parts[1].length - 10));
  r = await verify(sa, s.f.sha256);
  let b = await r.json();
  let t = await acct.testFiles({ sha256: s.f.sha256 });
  ok(r.status === 400 && b.reason === "size" && t.row === null, "A13: a chunk shorter than listed: invalid (size), and the row retired (" + JSON.stringify(b) + ")");
  ok(t.refs[sha(s.parts[0])] === 0 && t.refs[sha(s.parts[1])] === 0, "with its references");
  // V1, C4: a chunk longer than listed is read no further than its size and one read past it, then cancelled
  const l = await fresh();
  await bucket.put(l.keys[0], Buffer.concat([l.parts[0], randomBytes(4 * MiB)]));
  const io0 = await (await at(SITE, "/__test/verify-io")).json();
  r = await verify(sa, l.f.sha256);
  b = await r.json();
  const io1 = await (await at(SITE, "/__test/verify-io")).json();
  const read = io1.bytes - io0.bytes;
  ok(r.status === 400 && b.reason === "size", "an overlong chunk: invalid (size)");
  ok(read < l.parts[0].length + 4 * MiB && read <= l.parts[0].length + MiB, `V1: its reads stop just past its size: ${read} bytes of ${l.parts[0].length + 4 * MiB} (size ${l.parts[0].length})`);
  ok(io1.cancels - io0.cancels === 1, `C4: and its body is cancelled (${io1.cancels - io0.cancels})`);
});

await section("retirement: live rows are never retired, and a reference taken meanwhile keeps a row", async () => {
  // A19: a live row with no references, past its hold, survives retirement
  const parts = [randomBytes(5 * MiB), randomBytes(5 * MiB)];
  for (const c of parts) await put(sa, c);
  const f = fileOf(parts);
  // (its hold is ended only once it is live, and only its own: a hold of 1 ms let the object's alarm retire the verified
  // row before the op could make it live, about one run in four)
  await acct.testFiles({ holdMs: 3_600_000 });
  await register(sa, f.manifest);
  ok((await verifyAll(sa, f.sha256)).pop().state === "verified", "(a file verified)");
  const ws = await opsSocket(sa, "device-tier-0004");
  const op = await ws.create(f.sha256, f.bytes.length);
  ws.close();
  ok(Number.isInteger(op?.seq), "(and made live by an op)");
  await acct.testFiles({ setRefs: { sha256: f.sha256, refs: 0 }, endHold: f.sha256 });
  let t = await acct.testFiles({ sha256: f.sha256, retire: true, holdMs: 0 });
  ok(t.row?.state === "live", "A19: a live row with no references, past its hold, isn't retired");
  await acct.testFiles({ setRefs: { sha256: f.sha256, refs: 1 } });
  // A18: an op that takes a reference between retirement's select and its transaction keeps the row
  const p2 = [randomBytes(5 * MiB), randomBytes(5 * MiB)];
  for (const c of p2) await put(sa, c);
  const g = fileOf(p2);
  await register(sa, g.manifest);
  t = await acct.testFiles({ sha256: g.sha256, endHold: g.sha256, between: g.sha256, retire: true });
  ok(t.row !== null && t.row.refs === 1, "A18: a row that gains a reference between retirement's select and its transaction is kept");
  await acct.testFiles({ setRefs: { sha256: g.sha256, refs: 0 } });
});

// ---- each verify call debits at least 64 MiB (the coordinator's final #880 ruling): with 128 MiB a day, two calls of a
// 10 MiB file are admitted and the third is refused, however little they stream
await section("the debit floor", async () => {
  await setPlan(F2, limits(128 * MiB));
  const sf = await signIn(F2);
  ok((await post(sf, "/api/sync/v1/enable", {})).status === 200, "(floor) sync on");
  const af = await account(F2);
  const parts = [randomBytes(5 * MiB), randomBytes(5 * MiB)];
  for (const c of parts) await put(sf, c);
  const f = fileOf(parts);
  await register(sf, f.manifest);
  const c1 = await af.verifyBegin({ account: F2, sha256: f.sha256 });
  await af.testFiles({ endLease: true });
  const c2 = await af.verifyBegin({ account: F2, sha256: f.sha256 });
  await af.testFiles({ endLease: true });
  const c3 = await af.verifyBegin({ account: F2, sha256: f.sha256 });
  ok(c1.ok?.attempt !== undefined && c2.ok?.attempt !== undefined, "two 10 MiB calls are admitted under 128 MiB a day");
  ok(c3.error?.code === "rate" && c3.error.detail?.limit === "verify_bytes_per_day", "the third is refused: each debited 64 MiB, not its 10 MiB");
  await af.testFiles({ endLease: true });
});

// ---- the plan's verify_bytes_per_day: malformed keeps nothing new (no plan, not the fallback); 0 is 0 (a reviewer's #880 SEC 2)
await section("the plan's verify_bytes_per_day", async () => {
  const se = await signIn(E);
  const r = await post(se, "/api/sync/v1/enable", {});
  ok(r.status === 503, "a malformed verify_bytes_per_day makes the plan malformed: treated as no plan, not the 16 GiB fallback (" + r.status + ")");
  const sz = await signIn(Z);
  ok((await post(sz, "/api/sync/v1/enable", {})).status === 200, "(zero) sync on");
  const parts = [randomBytes(5 * MiB), randomBytes(5 * MiB)];
  for (const c of parts) await put(sz, c);
  const f = fileOf(parts);
  await register(sz, f.manifest);
  const v = await verify(sz, f.sha256);
  const b = await v.json();
  ok(v.status === 429 && b.max === 0, "verify_bytes_per_day 0: no verification at all (" + JSON.stringify(b) + ")");
});

// ---- registration at the storage cap (a reviewer's #880 finding): a resent or competing manifest, or one with missing
// chunks, is answered without asking for room; only a new row needs it
await section("registration at the storage cap", async () => {
  const capFile = fileOf([capA, capB]);
  const total = capA.length + capB.length + capManifestBytes(capFile.manifest);
  await setPlan(C, { ...limits(), storage_bytes: total });
  const sc = await signIn(C);
  ok((await post(sc, "/api/sync/v1/enable", {})).status === 200, "(cap) sync on");
  for (const c of [capA, capB]) ok((await put(sc, c)).status === 201, "(cap) a chunk uploads");
  let r = await register(sc, capFile.manifest);
  ok(r.status === 200 && (await r.json()).state === "verifying", "(cap) the manifest registers, filling the storage exactly");
  r = await register(sc, capFile.manifest);
  let b = await r.json();
  ok(r.status === 200 && b.state === "verifying", "(cap) the same manifest again, at the cap: the existing row, not storage_full: " + JSON.stringify(b));
  r = await register(sc, { ...fileOf([capB, capA]).manifest, sha256: capFile.sha256 });
  ok(r.status === 409, "(cap) a competing manifest at the cap: conflict, not storage_full (" + r.status + ")");
  r = await register(sc, { ...capFile.manifest, sha256: "d".repeat(64), chunks: [[sha(capA), capA.length], ["e".repeat(64), capB.length]] });
  b = await r.json();
  ok(r.status === 404 && b.error === "missing", "(cap) a manifest with a missing chunk at the cap: missing, not storage_full (" + r.status + ")");
  r = await register(sc, { ...fileOf([capB, capA]).manifest });
  ok(r.status === 507 || (r.status === 503 && (await r.clone().json()).error === "busy"), "(cap) a new manifest when no room is left: refused for room (" + r.status + ")");
});

// ---- the randomized state machine
await section("the randomized state machine", async () => {
  const sr = await signIn(R);
  await post(sr, "/api/sync/v1/enable", {});
  const ar = await account(R);
  // (a pool of chunks, uploaded once; files are made of them, in random orders)
  const pool = [randomBytes(8 * MiB), randomBytes(4 * MiB), randomBytes(MiB), randomBytes(2 * MiB + 3), randomBytes(MiB + 1)];
  for (const c of pool) await put(sr, c);
  const hashes = pool.map(sha);
  const seeds = arg("--seeds", 12), steps = arg("--steps", 25), only = arg("--seed", -1);
  let viol = 0, ran = 0;
  /** the files made so far, across sequences (rows outlive a sequence): sha -> {manifest, truth: whether its chunks make that hash} */
  const files = new Map();
  const accepted = [];
  const ws = await opsSocket(sr, "device-tier-0003");
  for (let seed = only >= 0 ? only : 1; seed <= (only >= 0 ? only : seeds); seed++) {
    let x = seed * 2654435761 >>> 0;
    const rnd = (n) => ((x = (x * 1664525 + 1013904223) >>> 0) % n);
    const fail = (what) => {
      viol++;
      console.log(`FAIL seed ${seed}: ${what}`);
    };
    for (let step = 0; step < steps; step++) {
      ran++;
      const kind = rnd(7);
      if (process.env.TIERED_DEBUG) console.log(`seed ${seed} step ${step} kind ${kind}`);
      const known = [...files.keys()];
      const pick = () => known[rnd(known.length)];
      if (kind === 0 || known.length === 0) {
        // a manifest: 2-3 chunks from the pool, the first two at least 1 MiB; true, or a lie about the order or hash
        const n = 2 + rnd(2);
        const parts = Array.from({ length: n }, () => pool[rnd(pool.length)]);
        const f = fileOf(parts);
        if (f.bytes.length <= 8 * MiB) continue;
        const lie = rnd(4);
        let m = f.manifest, truth = true;
        if (lie === 0) (m = { ...m, sha256: sha(randomBytes(8)) }), (truth = false);
        if (lie === 1 && n === 3 && parts[0] !== parts[1]) (m = { ...m, chunks: [m.chunks[1], m.chunks[0], m.chunks[2]] }), (truth = sha(Buffer.concat([parts[1], parts[0], parts[2]])) === m.sha256);
        const expire = rnd(3) === 0;
        const r = await register(sr, m);
        // (a 200 means the row's manifest is this one: new, or the same one again)
        if (r.status === 200) {
          files.set(m.sha256, { m, truth });
          if (expire) await ar.testFiles({ endHold: m.sha256, retire: true });
        }
      } else if (kind <= 2) {
        await verify(sr, pick());
      } else if (kind === 3) {
        // a verify call held mid-stream while its row is retired and registered again
        const h = pick();
        const { row } = await ar.testFiles({ sha256: h });
        const held = await holdStream(sr, h, row?.state !== "verifying");
        await ar.testFiles({ endHold: h, retire: true, endLease: true });
        if (rnd(2)) await register(sr, files.get(h).m);
        held.open();
        await held.response;
      } else if (kind === 4) {
        await ar.testFiles({ rekey: sha(pool[rnd(pool.length)]) });
      } else if (kind === 5) {
        const h = pick();
        const o = await ws.create(h, files.get(h).m.size);
        if (Number.isInteger(o?.seq)) accepted.push(h);
      } else {
        await ar.testFiles({ retire: true });
      }
      // the invariants, after every step
      const rows = new Map();
      let refs = {};
      for (const h of files.keys()) {
        const t = await ar.testFiles({ sha256: h });
        refs = t.refs;
        if (t.row) rows.set(h, t.row);
      }
      for (const [h, row] of rows) {
        const f = files.get(h);
        if ((row.state === "verified" || row.state === "live") && !f.truth) fail(`a row verified for chunks that don't make its hash (${row.state})`);
        if (row.refs > 0 && row.state !== "live") fail("a referenced row that isn't live");
      }
      for (const h of accepted) {
        if (!files.get(h).truth) fail("an op accepted for a file whose chunks don't make it");
        if (!rows.has(h) || rows.get(h).state !== "live") fail("an accepted op's file isn't a live row");
      }
      // each chunk's references: one per row (in any state) that lists it, counted once per row
      const want = {};
      for (const h of hashes) want[h] = 0;
      for (const [h] of rows) for (const c of new Set(files.get(h).m.chunks.map((x) => x[0]))) want[c]++;
      for (const c of Object.keys(want)) if ((refs[c] ?? 0) !== want[c]) fail(`chunk ${c.slice(0, 8)}: refs ${refs[c]}, rows hold ${want[c]}`);
      if (viol) break;
    }
    if (viol) {
      console.log(`(replay with: node web/cloud/sync/test-tiered.mjs --seed ${seed})`);
      break;
    }
  }
  ws.close();
  ok(viol === 0, `the randomized state machine: ${ran} steps, every invariant held after every step`);
}, 240_000);

await mf.dispose();
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
