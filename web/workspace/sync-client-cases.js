// The cases of sync client step 3 (design/sync-client.md §3, C1, L2, L3, L4): the sender against a sync server,
// through a test's front (/__ctl), which can drop acks, fake the server's errors, close sockets and hold uploads.  Two
// runners, with the same front: core's web/workspace/test-sync-client-ref.mjs, against core's reference server
// (web/sync-protocol/reference-server.ts), and the cloud repository's web/sync/test-workspace-sync-client.mjs, against
// the cloud's server in Miniflare.
import * as W from "./ws.js";
// (the owner's client in these cases has the case's own keys (autoFor), not a page's, which come from the account's key
// chain: test-sync-owner-e2e.mjs)
W.SYNC_E2E_HOOK.client = (w, opts) => {
  const e2e = opts.e2e ?? (AUTO ? autoFor(w) : undefined);
  if (!e2e) inTheClear.add(caseNow);
  return new W.SyncClient(w, { onIndex: W.confirmedIndex(w), ...opts, e2e });
};

const results = [];
const check = (ok, what) => results.push([!!ok, what]);
const J = (x) => JSON.stringify(x);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, acct = 0;
const names = () => { n++; return { name: `ws-sc-${n}-${Math.random().toString(36).slice(2, 8)}`, mainName: `main-sc-${n}` }; };
const fresh = async (nm = names()) => { if (D) return freshD(nm); localStorage.clear(); const w = await W.Workspace.open(nm); used.push(w); return w; };
const used = [];
const ctl = async (cmd, extra = {}) => (D ? ctlD(cmd, extra) : (await fetch("/__ctl", { method: "POST", body: J({ cmd, ...extra }) })).json());
const post = (path, body) => (D ? postD(path, body) : fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: J(body ?? {}) }));

// ---- 3b's diagnostic mode (plan csp3b-accountswitch-diag r2-r8).  Only when the page has window.__budgets AND the
// front answers its proof route's quiet with the registry's shape; otherwise (the cloud's runner: no budgets, a front
// with no /__proof route) every helper here behaves exactly as before, and run() is the old loop.  In diagnostic mode:
// every awaited helper is a labelled, bounded step; a case's clients, workspaces and timed-out work are registered; after
// each case a bounded cleanup proves the page and the front quiet before the next one, else the run fail-stops.

/** the diagnostic run's state; null in legacy mode (and outside a run) */
let D = null;
const now = () => performance.now();
class StepTimeout extends Error {
  constructor(step, ms) { super(`step timed out: ${step} (${Math.round(ms)} ms)`); this.name = "StepTimeout"; this.step = step; }
}
/** A label for a predicate's until() steps (legacy until ignores it) */
const named = (label, f) => Object.assign(f, { label });
/** One awaited step, labelled and bounded: the label and the deadline are set before `thunk(ms)` runs; a synchronous
 * throw is a rejection; a rejection passes through unchanged; past the bound, StepTimeout, and the losing promise stays
 * in the pending set until it settles (a late settlement is recorded).  The bound: min(ms, STEP_MS), cut by the
 * cleanup's deadline in cleanup, else by the case's only when enforceCase. */
function step(label, thunk, ms) {
  const d = D, b = d.budgets;
  let lim = Math.min(ms ?? b.STEP_MS, b.STEP_MS);
  if (d.cleanupDeadline !== null) lim = Math.min(lim, d.cleanupDeadline - now());
  else if (b.enforceCase && d.caseDeadline !== null) lim = Math.min(lim, d.caseDeadline - now());
  const rec = { label, startMs: Math.round(now()) };
  d.steps.push(rec);
  const done = () => { const i = d.steps.indexOf(rec); if (i >= 0) d.steps.splice(i, 1); };
  if (lim <= 0) { done(); return Promise.reject(new StepTimeout(label, 0)); }
  let p;
  try { p = Promise.resolve(thunk(lim)); } catch (e) { p = Promise.reject(e); }
  let timer;
  const expired = new Promise((_, no) => { timer = setTimeout(() => {
    const pend = { label, since: now() };
    d.pending.add(pend);
    p.then(() => {}, () => {}).then(() => { d.pending.delete(pend); d.late.push(`late: ${label} settled after ${((now() - pend.since) / 1000).toFixed(1)} s past its bound`); });
    no(new StepTimeout(label, lim));
  }, lim); });
  return Promise.race([p, expired]).finally(() => { clearTimeout(timer); done(); });
}
/** A step at a case's own call site (accountSwitch's A-rows); legacy: the thunk, as written */
const S = (label, thunk, ms) => (D ? step(label, thunk, ms) : thunk());
const ctlD = (cmd, extra = {}, ms) => step(`ctl ${cmd}`, (lim) => fetch("/__ctl", { method: "POST", body: J({ cmd, ...extra }), signal: AbortSignal.timeout(lim + 100) }).then((r) => r.json()), ms);
const postD = (path, body) => step(`post ${path}`, (lim) => fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: J(body ?? {}), signal: AbortSignal.timeout(lim + 100) }));
/** fresh() in diagnostic mode: the workspace is registered (in `used`, closed when the run ends however it ends) inside
 * the open's own fulfilment, so an open that ends after its step timed out is still kept, and said (late) */
const freshD = (nm) => {
  localStorage.clear();
  const d = D;
  let timedOut = false;
  const delay = d.openDelayMs;
  const opened = (delay ? sleep(delay) : Promise.resolve()).then(() => W.Workspace.open(nm)).then((w) => {
    used.push(w);
    d.names.set(w, nm.name);
    if (timedOut) d.lateOpened.push(nm.name);
    // (an open that ends after the run's own end, a fail-stop's: closed at once, never left open)
    if (d.over) try { w.close(); } catch {}
    return w;
  });
  return step("fresh: Workspace.open", () => opened).catch((e) => { if (e instanceof StepTimeout) timedOut = true; throw e; });
};
/** A proof command (GET /__proof/<cmd>), bounded */
const proofD = (cmd, n, phase) => step(`proof ${cmd}`, (lim) => fetch(`/__proof/${cmd}${n === undefined ? "" : `?n=${n}${phase ? `&phase=${phase}` : ""}`}`, { signal: AbortSignal.timeout(lim + 100) }).then((r) => r.json()));
/** until() in diagnostic mode (r3 §3.2): the window is checked between calls and its expiry is false, as before; each
 * call is one step, whose StepTimeout (a call that hangs past its own bound) is the only one; a predicate that throws
 * is false, as before */
async function untilD(f, ms) {
  const label = `until: ${f.label ?? (f.name || "predicate")}`;
  const w0 = now();
  for (;;) {
    if (now() - w0 >= ms) return false;
    let r = false;
    try { r = await step(label, () => f()); } catch (e) { if (e instanceof StepTimeout) throw e; }
    if (r) return true;
    await sleep(20);
  }
}
async function stopD(c) {
  await step("stop: c.stop()", () => c.stop());
  await step("stop: c.run", () => c.run);
}
const wellFormedBudgets = (b) => !!b && typeof b === "object" && [b.STEP_MS, b.CLEANUP_MS, b.CASE_FLOOR_MS].every((x) => Number.isFinite(x) && x > 0) && typeof b.CASE_MS === "object" && b.CASE_MS !== null && typeof b.enforceCase === "boolean";
const quietShape = (q) => !!q && Array.isArray(q.inflight) && Array.isArray(q.pendingLate) && Array.isArray(q.late) && [q.closers, q.held, q.closeFailures, q.untrackedReads, q.ups].every(Number.isInteger) && typeof q.epoch === "string";
/** Diagnostic, or why not: the budgets are read FIRST, and only with them is the front asked (one quiet, 5 s) */
async function diagnosticMode() {
  const b = window.__budgets;
  if (b === undefined) return { on: false, why: "no window.__budgets" };
  if (!wellFormedBudgets(b)) return { on: false, why: "window.__budgets malformed" };
  let q;
  try { q = await (await fetch("/__proof/quiet", { signal: AbortSignal.timeout(5000) })).json(); } catch (e) { return { on: false, why: `quiet: ${e?.name ?? e}` }; }
  if (!quietShape(q)) return { on: false, why: `quiet answered ${J(q).slice(0, 200)}` };
  return { on: true, budgets: b };
}
/** A new account, signed in, sync on: its own log. */
async function account(given) {
  const id = given ?? window.ACCOUNTS[acct++];
  if (!given && (id === window.FULL || id === window.SMALL)) throw new Error("out of test accounts");
  const s = await post("/auth/dev", { token: "dev-token", account_id: id });
  if (!s.ok) throw new Error("sign-in: " + s.status);
  const e = await post("/api/sync/v1/enable", {});
  if (!e.ok) throw new Error("enable: " + e.status + " " + (await e.text()));
  await ctl("reset");
  AUTO = given === null ? null : (AUTOS.get(id) ?? null);
  if (given !== null && !AUTO) await autoKeys(id);
  return id;
}
let AUTO = null;
const AUTOS = new Map();
/** (what is synced in the clear on purpose, before the account has its keys: `account(null)`, and its clients' options) */
const PLAIN = { e2e: undefined };
/** The cases that made a client in the clear, and the one running (inCase). */
const inTheClear = new Set();
let caseNow = null;
/** The cases with a client in the clear on purpose, by the reason: any other that makes one fails. */
const CLEAR_CASES = Object.fromEntries(Object.entries({
  "files synced in the clear before the account had its keys, and what becomes of them after": `
    keysOverPlain keysOverPlainTwo keysOverPlainCut keysOverPlainTrash keysOverPlainTrashOff
    keysOverPlainTrashPass keysOverPlainTrashClose keysOverPlainTrashValidate keysOverPlainTrashSweep
    keysOverPlainTrashPlace keysOverPlainRefused keysOverPlainLarge keysOverPlain413 keysOverPlainUnsent
    keysOverPlainEmpty keysOverPlainTabs keysOverPlainNoCopy keysOverPlainOlder keysOverPlainPutBack
    keysOverPlainWaiting awayFirst awaySecond closedBefore closedAfter closedMiddle closedLast closedAgain
    sealedRebuildPlainBefore`,
  "a client that sends in the clear to an account with keys: what the server says to it": `
    sealedAccountRefusal sealedDocsRefused`,
  "a client without the sealing module, which can't read a sealed change: it stops and says so": `
    sealedForeign sealedEchoNoKit`,
}).flatMap(([why, names]) => names.trim().split(/\s+/).map((n) => [n, why])));
async function inCase(name, f) {
  caseNow = name;
  try {
    await f();
  } finally {
    if (inTheClear.has(name) !== Object.hasOwn(CLEAR_CASES, name)) check(false, `${name}: ${inTheClear.has(name) ? "a client in the clear, and it isn't one of CLEAR_CASES" : "one of CLEAR_CASES, with no client in the clear"}`);
  }
}
async function autoKeys(id) {
  AUTO = null;
  const f = await sealedFixture(id, true), pool = [];
  for (let i = 0; i < 5; i++) pool.push(await f.device());
  pool.push(f.provider);
  for (const p of pool) await p.chain(true);
  AUTOS.set(id, (AUTO = { id, f, pool, of: new Map() }));
}
const autoFor = (w) => {
  const k = w.device ?? w;
  if (!AUTO.of.has(k)) { const p = AUTO.pool.pop(); if (!p) throw new Error("out of auto devices"); AUTO.of.set(k, p); }
  return { keys: AUTO.of.get(k), kit: kitOfAuto(AUTO.f.kit) };
};
/** The sealing kit, which notes which file (its SHA-256) is at each address it makes: a request names only the address. */
const FILE_AT = new Map();
const kitOfAuto = (kit) => ({ ...kit, sealFile: async (keys, sha, bytes) => { const f = await kit.sealFile(keys, sha, bytes); FILE_AT.set(f.address, [...sha].map((b) => b.toString(16).padStart(2, "0")).join("")); return f; } });
/** The file a request for a blob is about: by its address, or its SHA-256 where it is named by that. */
const fileOf = (at) => FILE_AT.get(at) ?? at;
/** The keys of whichever account is signed in, for a client that goes on from one account to the next as no page's does. */
const keysOfSession = (w) => {
  const now = () => autoFor(w).keys;
  return { kit: autoFor(w).kit, keys: { get account() { return now().account; }, get device() { return now().device; }, chain: (r) => now().chain(r), epochKeys: (n) => now().epochKeys(n) } };
};
/** The ops of the front's log as they were sent, each opened as a device of the account does (`w`'s own ops). */
async function sentOps(log, w) {
  const keys = await AUTO.f.provider.epochKeys(1), bin = (x) => Uint8Array.from(atob(x.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return Promise.all(opsMessages(log).filter((m) => m.t === "sops").flatMap((m) => m.json).map((j) => {
    const o = JSON.parse(j);
    return AUTO.f.kit.openIndexOp(keys, { device: w.device, dseq: o.dseq }, bin(o.env), { prev: o.after === "" ? null : bin(o.after), adds: o.adds, releases: o.releases });
  }));
}
/** How many ops the server refused for bytes it doesn't have, as its answers said. */
const saidMissing = (log) => new Set(log.got.filter((g) => g.t === "ack" && Array.isArray(g.ops)).flatMap((g) => g.ops).filter((o) => o.code === "missing").map((o) => o.dseq)).size;
/** Nothing readable in what went out: no request or message names one of `names` (paths, or files by their SHA-256), and
 * every blob is at a keyed address. */
const saysNothing = (log, names) => {
  const out = J(log.http.map((h) => h.path)) + J(log.sent) + J(log.ops), said = names.filter((x) => out.includes(x));
  const blobs = log.http.filter((h) => /\/blob\//.test(h.path)).map((h) => h.path.split("/").at(-1));
  return { ok: !said.length && blobs.every((a) => /^a1:[0-9a-f]{64}$/.test(a)) && log.sent.every((m) => m.t !== "ops") && log.http.every((h) => h.check === undefined), said, blobs };
};
async function until(f, ms = 10_000) {
  if (D) return untilD(f, ms);
  const t = Date.now();
  for (;;) {
    try { if (await f()) return true; } catch {}
    if (Date.now() - t > ms) return false;
    await sleep(20);
  }
}
const all = (db, store) => new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const keys = (db, store) => new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const metaGet = (db, k) => new Promise((ok, no) => { const r = db.transaction("meta").objectStore("meta").get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const outbox = async (w) => (await all(w.ws, "outbox")).length;
const opsMessages = (log) => log.sent.filter((m) => m.t === "ops" || m.t === "sops");
const sendable = (ops) => ops.filter((o) => "after" in o && o.after !== undefined && o.op !== "dropVersions" && o.origin !== "server");
const wire = (o) => (o.op === "emptyTrash" || o.op === "discard" ? "forget" : o.op);
const nsOf = (c) => c.debug().ns ?? c.status.ns;
const bytes = (n, seed) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 255; return b; };

/** Everything logged here decided: scanned to the latest op, no record left, the sender idle and saying so. */
async function settled(w, c) {
  const ns = nsOf(c);
  if (!ns || c.status.state !== "synced") return false;
  // (the watermark read first: the scan writes it with its records, so an outbox read after it that is empty means
  // decided, never "not scanned yet" (two reads in two transactions: the other order raced a scan between them))
  const scanned = await metaGet(w.ws, `sync:${ns}:scanned`);
  if (!(scanned >= (await w.lastSeq()))) return false;
  // (its own namespace's: a generation deleted since can leave a record it made and never sent, which says nothing here)
  return !(await all(w.ws, "outbox")).some((r) => r.ns === ns) && c.debug().inflight === 0;
}

/** The op that made `path` is still to go: an undecided record, or past the scan's watermark. */
async function unlost(w, ns, path, what) {
  const op = (await all(w.ws, "ops")).find((o) => o.path === path);
  const rec = (await all(w.ws, "outbox")).find((r) => r.op.path === path);
  const scanned = await metaGet(w.ws, `sync:${ns}:scanned`);
  check(op && (rec ? rec.accepted === undefined : op.seq > scanned), `${what}: the op for ${path} kept, to be sent (a record: ${!!rec}; watermark ${scanned}, op ${op?.seq})`);
}

/** A clock that moves only when told (no jitter: random() is 0.5). */
function fakeClock(t0 = 1_900_000_000_000) {
  let t = t0, id = 0;
  const q = [];
  function fireNext(end) {
    q.sort((a, b) => a.at - b.at || a.id - b.id);
    const e = q[0];
    if (!e || e.at > end) return false;
    q.shift();
    t = e.at;
    e.f();
    return true;
  }
  return {
    now: () => t,
    after(ms, f) {
      const e = { at: t + ms, f, id: ++id };
      q.push(e);
      return () => { const i = q.indexOf(e); if (i >= 0) q.splice(i, 1); };
    },
    random: () => 0.5,
    nextAt: () => (q.length ? Math.min(...q.map((e) => e.at)) : null),
    fireNext,
    async advance(ms) {
      const end = t + ms;
      while (fireNext(end)) await Promise.resolve();
      t = end;
    },
  };
}

// A request in the front's log needn't have been answered yet. Wait for the client
// to have handled the answer before advancing its clock (or stopping for reload).
async function armed(c, kind) {
  if (!(await until(() => c.wakes.has(kind)))) throw new Error("no wake for " + kind);
}

// Give a halted (or just resumed) sender another turn before checking for
// duplicate work. Finish the current message first, then drain the kick.
async function senderTurn(c) {
  await c.conn.chain;
  c.kick();
  if (!(await until(() => !c.running))) throw new Error("sender did not drain");
}

function client(w, opts = {}) {
  if (AUTO && !("e2e" in opts)) opts = { ...opts, e2e: autoFor(w) };
  if (!opts.e2e) inTheClear.add(caseNow);
  const c = new W.SyncClient(w, { origin: location.origin, ...opts });
  c.run = c.start();
  if (D) D.clients.push(c);
  return c;
}
async function stop(c) {
  if (D) return stopD(c);
  await c.stop();
  await c.run;
}

/** D2 and D3: in step 3 nothing keeps a cursor, nothing is in the confirmed index, nothing from the server is applied. */
async function nothingApplied(w, what) {
  const meta = await keys(w.ws, "meta");
  const cursors = meta.filter((k) => typeof k === "string" && /^sync:.*:cursor$/.test(k));
  const idx = (await all(w.ws, "syncIndex")).length;
  const server = (await all(w.ws, "ops")).filter((o) => o.origin === "server" || o.device !== w.device).length;
  check(cursors.length === 0 && idx === 0 && server === 0, `${what}: no cursor kept (${J(cursors)}), nothing in the confirmed index (${idx}), no op of the server's applied (${server})`);
}

/** The server's log `rows` as a device of the account reads them: each sealed op verified and opened, with its place. */
async function opened(rows, gen) {
  if (!AUTO || !rows.some((o) => o.env !== undefined)) return rows;
  if (AUTO.read?.gen !== gen) AUTO.read = { gen, state: AUTO.f.kit.PULL_START, ops: new Map() };
  const at = AUTO.read;
  // (one reader at a time: the state goes on from op to op)
  await (at.busy = (at.busy ?? Promise.resolve()).catch(() => {}).then(async () => {
    for (const row of rows) {
      if (at.ops.has(row.seq)) continue;
      const v = await AUTO.f.kit.verifyRow(AUTO.f.provider, gen, row, at.state);
      at.state = v.state;
      const { address: _a, addressEpoch: _e, ...op } = v.op;
      at.ops.set(row.seq, { ...op, seq: row.seq, device: row.device, dseq: row.dseq });
    }
  }));
  return rows.map((row) => at.ops.get(row.seq));
}
/** Ops of another device of the account, sent as it sends them: the server's whole answer (ctl probe). */
async function otherSends(ops) {
  if (!AUTO) return ctl("probe", { ops });
  const { f } = AUTO, device = "0f0f0f0f0f0f0f0f", gen = (await ctl("probe")).welcome.generation;
  if (AUTO.other?.gen !== gen) AUTO.other = { gen, prev: null };
  const sealed = await f.kit.sealOps(AUTO.other.keys ??= f.provider, gen, device, ops, AUTO.other.prev);
  const r = await ctl("probe", { sops: sealed.map(f.kit.sopsItem) });
  for (const x of sealed) if (r.ack?.ops?.some((o) => o.dseq === x.dseq && o.seq !== undefined)) AUTO.other.prev = x.envHash;
  return r;
}
/** The server's log as another device reads it, and this device's ops in it. */
async function serverOps(w) {
  const p = await S("serverOps: ctl probe", () => ctl("probe")), all = await opened(p.index, p.welcome?.generation);
  // (`rows`: the same, as the server serves them)
  return { all, mine: all.filter((o) => o.device === w.device), rows: p.index };
}

/** Every op this device logged since `from` is in the server's log once, in order, or was refused (listed). */
async function everyOnce(w, from, refusedCount, what, c) {
  const listed = c ? ((await metaGet(w.ws, `sync:${nsOf(c)}:refused`)) ?? []) : [];
  const local = sendable((await w.ops()).filter((o) => o.seq > from));
  const { mine } = await serverOps(w);
  const dseqs = mine.map((o) => o.dseq);
  const once = new Set(dseqs).size === dseqs.length && dseqs.every((d, i) => i === 0 || d > dseqs[i - 1]);
  const paths = local.filter((o, i) => i < local.length).map((o) => wire(o) + " " + o.path);
  const got = mine.map((o) => o.op + " " + o.path);
  const covered = got.every((g) => paths.includes(g));
  check(once && covered && mine.length + refusedCount === local.length, `${what}: every local op in the server's log once, in dseq order, or refused (${mine.length} + ${refusedCount} of ${local.length}): ${J(got).slice(0, 300)}; refused here: ${J(listed).slice(0, 300)}`);
}

// ---- the cases

async function basics() {
  await account();
  const w = await fresh();
  const pages = [];
  const c = client(w, { name: "test", onIndex: async (p) => { pages.push(p.ops.map((o) => o.seq)); } });
  check(await until(() => c.status.state === "synced"), "basics: connected and synced with nothing waiting " + J(c.status));
  const from = await w.lastSeq();
  await w.mkdir("/d");
  await w.create("/d/a.txt", { content: "hello" });
  await w.create("/b.txt", { content: "hello" });
  await w.create("/d/c.txt", { content: "world" });
  await w.rename("/d/a.txt", "/d/a2.txt");
  await w.write("/b.txt", "hello again");
  const t = await w.remove("/d/c.txt");
  await w.restore(t.path);
  check(await until(() => settled(w, c)), "basics: every record sent, accepted, its echo seen, and removed " + J(c.status));
  await everyOnce(w, from, 0, "basics", c);
  const log = await ctl("log");
  const puts = log.http.filter((h) => h.method === "PUT");
  check(puts.length === 3 && puts.every((p) => p.status === 201 || p.status === 200), "basics: each new file's bytes PUT once, the same bytes (two files) once: " + J(puts.map((p) => [p.path.slice(-8), p.status])));
  // (an encrypted client asks blobs/check nothing: a file's bytes are named by their keyed address only, at their PUT)
  const said = saysNothing(log, ['"/d"', "a.txt", "b.txt", "c.txt", "a2.txt", (await w.stat("/d/a2.txt")).sha256, (await w.stat("/b.txt")).sha256, (await w.stat("/d/c.txt")).sha256]);
  check(said.ok, "basics: no path and no file's SHA-256 in any request or message, each blob at its keyed address: " + J(said));
  const ops = opsMessages(log);
  const sentDseqs = ops.flatMap((m) => m.dseqs);
  check(ops.every((m) => m.dseqs.length <= 500) && new Set(sentDseqs).size === sentDseqs.length, "basics: each op sent once (no loss, no resend without a cause), at most 500 a message: " + J(ops.map((m) => m.dseqs)));
  const firstPut = log.http.findIndex((h) => h.method === "PUT");
  check(firstPut >= 0, "basics: the upload came first (an op naming bytes the server lacks would be refused)");
  check(log.sent[0]?.t === "hello" && log.sent[0].index_after === 0, "basics: hello reads the log from its start (no cursor kept): " + J(log.sent[0]));
  // (another device's op: read (the cursor moves, in memory), given to onIndex, never applied here)
  const remote = await otherSends([{ dseq: 1, t: Date.now(), by: "person", op: "mkdir", path: "/remote", kind: "folder", fid: "00000000000000aa" }]);
  const rseq = remote.ack?.ops?.[0]?.seq;
  check(Number.isSafeInteger(rseq), "basics: another device's op accepted " + J(remote.ack));
  await w.mkdir("/x2");
  check(await until(() => c.debug().cursor >= rseq && c.status.state === "synced"), "basics: the client read past another device's op (after its next ack, a pull): cursor " + c.debug().cursor + " ≥ " + rseq);
  check(!(await w.stat("/remote")), "basics: …and didn't apply it (step 3 applies nothing from the server)");
  const flat = pages.flat();
  check(flat.includes(rseq) && flat.every((s, i) => i === 0 || s > flat[i - 1]), "basics: onIndex given every page, in seq order, the other device's op among them: " + J(pages).slice(0, 200));
  await nothingApplied(w, "basics");
  // (a reload: the log read again from its start, as nothing kept a cursor)
  await stop(c);
  await ctl("log", { reset: true });
  const c2 = client(w);
  check(await until(() => c2.status.state === "synced"), "basics: a second client (a reload) syncs");
  const l2 = await ctl("log");
  check(l2.sent[0]?.t === "hello" && l2.sent[0].index_after === 0 && opsMessages(l2).length === 0, "basics: after a reload, hello from 0 again, and nothing resent (every record was decided): " + J(l2.sent.slice(0, 3)));
  await nothingApplied(w, "basics, after a reload");
  await stop(c2);
}

async function lostAckReconnect() {
  await account();
  const w = await fresh();
  const c = client(w);
  check(await until(() => c.status.state === "synced"), "lost ack: synced");
  const from = await w.lastSeq();
  // (and the next connection's first index, so the record is resent rather than confirmed by its echo first)
  await ctl("set", { set: { dropAcks: 1, closeAfterDrop: true, dropIndex: 1 } });
  await w.create("/l.txt", { content: "lost" });
  check(await until(() => settled(w, c), 15_000), "lost ack, then the socket closed: the record decided after the reconnect " + J(c.status));
  const log = await ctl("log");
  const sends = opsMessages(log);
  const dropped = log.got.filter((g) => g.dropped && g.t === "ack");
  const same = sends.length === 2 && J(sends[0].json) === J(sends[1].json);
  check(dropped.length === 1 && same && c.stats.connects === 2, "lost ack: the same dseq resent unchanged on the new connection, the server's stored decision taken: " + J(sends.map((s) => s.dseqs)));
  await everyOnce(w, from, 0, "lost ack");
  await nothingApplied(w, "lost ack");
  await stop(c);
}

async function lostAckReload() {
  await account();
  const w = await fresh();
  const c = client(w);
  check(await until(() => c.status.state === "synced"), "lost ack, reload: synced");
  const from = await w.lastSeq();
  await ctl("set", { set: { dropAcks: 1, dropIndex: 1 } });
  await w.create("/r.txt", { content: "reload" });
  check(await until(async () => (await ctl("log")).got.some((g) => g.dropped)), "lost ack, reload: the ack dropped");
  await stop(c);
  const kept = await all(w.ws, "outbox");
  check(kept.length === 1 && kept[0].accepted === undefined, "lost ack, reload: the record kept, undecided, across the stop: " + J(kept.map((r) => [r.dseq, r.accepted])));
  const c2 = client(w);
  check(await until(() => settled(w, c2)), "lost ack, reload: decided by the next page's client " + J(c2.status));
  const sends = opsMessages(await ctl("log"));
  check(sends.length === 2 && J(sends[0].json) === J(sends[1].json) && sends[0].dseqs[0] === kept[0].dseq, "lost ack, reload: the same dseq, the same payload: " + J(sends.map((s) => s.dseqs)));
  await everyOnce(w, from, 0, "lost ack, reload");
  await nothingApplied(w, "lost ack, reload");
  await stop(c2);
}

async function refusal() {
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "refusal: synced");
  const from = await w.lastSeq();
  await stop(c0);
  // (a file whose bytes this device no longer has: its record is sent all the same (C1), the server refuses it
  // `missing`, a per-op decision; the op after it is decided as usual)
  const f = await w.create("/f.txt", { content: "bytes gone" });
  await w.mkdir("/after");
  await new Promise((ok, no) => { const tx = w.ws.transaction("fileBytes", "readwrite"); tx.objectStore("fileBytes").delete(f.fid); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  const c = client(w);
  check(await until(() => settled(w, c)), "refusal: every record decided " + J(c.status));
  const ns = nsOf(c);
  const refused = (await metaGet(w.ws, `sync:${ns}:refused`)) ?? [];
  const rb = await metaGet(w.ws, `sync:${ns}:rebuild`);
  const log = await ctl("log"), puts = log.http.filter((h) => h.method === "PUT");
  check(puts.length === 0 && saidMissing(log) === 1 && refused.length === 1 && refused[0].code === "not_sent" && refused[0].path === "/f.txt" && refused[0].n === 1, "refusal: no bytes to upload, the op sent anyway, refused `missing`, listed as not sent with its path, numbered 1: " + J([saidMissing(log), refused]));
  check(rb?.why === "refused", "refusal: the rebuild asked for (done in step 4): " + J(rb));
  const { mine } = await serverOps(w);
  check(mine.some((o) => o.op === "mkdir" && o.path === "/after"), "refusal: the op after the refused one accepted");
  await everyOnce(w, from, 1, "refusal", c);
  await nothingApplied(w, "refusal");
  await stop(c);
}

async function rateProlonged() {
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "rate: synced");
  const from = await w.lastSeq();
  await stop(c0);
  for (const p of ["/r1", "/r2", "/r3"]) await w.mkdir(p);
  await ctl("log", { reset: true });
  await ctl("set", { set: { fakeOps: [1, 2, 3].map(() => ({ code: "rate", detail: { message: "too many ops", retry_after: 30_000 } })) } });
  const clock = fakeClock();
  const c = client(w, { clock });
  check(await until(async () => opsMessages(await ctl("log")).length === 1), "rate: the first message sent, and refused whole (rate)");
  await armed(c, "ops");
  const ns = nsOf(c);
  const timer = await metaGet(w.ws, `sync:${ns}:retry:ops`);
  check((await outbox(w)) === 3 && timer?.at === clock.now() + 30_000, "rate: no record removed; the ops timer set to retry_after and kept in meta: " + J(timer));
  await clock.advance(29_000);
  // (the sender's turn drained before the negative check: an early resend would have reached the front's log by now)
  await senderTurn(c);
  check(opsMessages(await ctl("log")).length === 1, "rate: nothing resent before its timer");
  await clock.advance(1_000);
  check(await until(async () => opsMessages(await ctl("log")).length === 2), "rate: resent at its timer (refused again)");
  await armed(c, "ops");
  await clock.advance(30_000);
  check(await until(async () => opsMessages(await ctl("log")).length === 3), "rate: resent at its next timer (refused again)");
  await armed(c, "ops");
  await clock.advance(30_000);
  check(await until(() => settled(w, c)), "rate: then accepted: every record decided " + J(c.status));
  const sends = opsMessages(await ctl("log"));
  check(sends.length === 4 && sends.every((s) => J(s.json) === J(sends[0].json)), "rate: 4 messages in 90 s, each the same 3 records unchanged: " + J(sends.map((s) => s.dseqs)));
  check((await metaGet(w.ws, `sync:${ns}:retry:ops`)) === undefined, "rate: the timer cleared once a message went through");
  await everyOnce(w, from, 0, "rate");
  await nothingApplied(w, "rate");
  await stop(c);
}

async function reloadHonorsTimer() {
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "timer across a reload: synced");
  const from = await w.lastSeq();
  await stop(c0);
  await w.mkdir("/t1");
  await ctl("log", { reset: true });
  await ctl("set", { set: { fakeOps: [{ code: "rate", detail: { retry_after: 60_000 } }] } });
  const clock = fakeClock();
  const c1 = client(w, { clock });
  check(await until(async () => opsMessages(await ctl("log")).length === 1), "timer across a reload: refused (rate, 60 s)");
  await armed(c1, "ops");
  await stop(c1);
  const persisted = await metaGet(w.ws, `sync:${nsOf(c1)}:retry:ops`);
  check(persisted?.at === clock.now() + 60_000, "timer across a reload: the timer persisted: " + J(persisted) + " now " + clock.now());
  const clock2 = fakeClock(clock.now() + 5_000);
  const c2 = client(w, { clock: clock2 });
  check(await until(() => c2.debug().writable === true), "timer across a reload: the next page's client connected");
  await armed(c2, "ops");
  const lt = await ctl("log");
  check(opsMessages(lt).length === 1, "timer across a reload: nothing sent before the persisted timer ends: " + J(lt.sent.map((m) => m.t)) + " " + J(c2.debug()));
  await clock2.advance(55_000);
  check(await until(async () => (await outbox(w)) === 0), "timer across a reload: sent, and decided, when it ends");
  await everyOnce(w, from, 0, "timer across a reload");
  await stop(c2);
}

// An account whose index log is sealed refuses a plaintext client's ops for the whole message (conflict,
// sealed_account): the client stops sending and says so, its records kept, rather than trying again. (Its clients are in the clear on purpose: PLAIN.)
async function sealedAccountRefusal() {
  await account();
  const w = await fresh();
  const c0 = client(w, PLAIN);
  check(await until(() => c0.status.state === "synced"), "sealed account: synced");
  await stop(c0);
  await w.mkdir("/sa1");
  await ctl("log", { reset: true });
  const c = client(w, PLAIN);
  check(await until(() => c.debug().halted === "sealed-account"), "sealed account: the plaintext client's sending halted: " + J(c.debug()));
  check(await until(() => c.status.state === "paused" && /end-to-end encrypted/.test(c.status.reason ?? "")), "sealed account: the foot says why: " + J(c.status));
  await w.mkdir("/sa2");
  await senderTurn(c);
  // (the halted connection scans nothing further either: the later change stays in the local log, unsent)
  check(opsMessages(await ctl("log")).length === 1 && (await serverOps(w)).all.length === 0 && (await outbox(w)) >= 1, "sealed account: nothing more sent, nothing in the log, the refused record kept: " + J({ sent: opsMessages(await ctl("log")).length, outbox: await outbox(w) }));
  await stop(c);
}
async function invalidRebuild() {
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "invalid rebuild: synced");
  await stop(c0);
  await w.mkdir("/i1");
  await ctl("log", { reset: true });
  await ctl("set", { set: { fakeOps: [{ code: "invalid", detail: { message: "too many refused ops: rebuild from the server's log" } }] } });
  const c = client(w);
  check(await until(() => c.debug().halted === "invalid"), "invalid rebuild: sending halted " + J(c.debug()));
  // (the halt is in memory first, so nothing more is sent while its durable flag is written: wait for the flag)
  await until(async () => (await metaGet(w.ws, `sync:${nsOf(c)}:rebuild`))?.why === "invalid");
  const rb = await metaGet(w.ws, `sync:${nsOf(c)}:rebuild`);
  check(rb?.why === "invalid" && (await outbox(w)) === 1, "invalid rebuild: the rebuild asked for, the undecided record kept: " + J(rb));
  await w.mkdir("/i2");
  await senderTurn(c);
  check(opsMessages(await ctl("log")).length === 1 && c.status.state === "paused", "invalid rebuild: nothing more sent until the rebuild (step 4); the foot says paused: " + J(c.status));
  await stop(c);
  // (a reload: still halted, from the durable flag)
  await ctl("log", { reset: true });
  const c2 = client(w);
  check(await until(() => c2.debug().halted === "invalid"), "invalid rebuild: still halted after a reload");
  await senderTurn(c2);
  check(opsMessages(await ctl("log")).length === 0 && (await outbox(w)) === 1, "invalid rebuild: …nothing sent, the record kept");
  await unlost(w, nsOf(c2), "/i2", "invalid rebuild");
  await nothingApplied(w, "invalid rebuild");
  await stop(c2);
}

async function busyOrder() {
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "busy and order: synced");
  const from = await w.lastSeq();
  await stop(c0);
  await w.mkdir("/b1");
  await w.mkdir("/b2");
  // (the records' dseqs: the scan makes them on the next connection)
  await ctl("log", { reset: true });
  await ctl("set", { set: { fakeOps: [{ code: "busy", detail: { retry_after: 300 } }, { code: "order", detail: { next_dseq: 1 } }] } });
  const c = client(w);
  check(await until(() => settled(w, c)), "busy and order: decided after both " + J(c.status));
  const sends = opsMessages(await ctl("log"));
  check(sends.length === 3 && sends.every((s) => J(s.json) === J(sends[0].json)), "busy and order: resent unchanged, from the lowest undecided, each time: " + J(sends.map((s) => s.dseqs)));
  await everyOnce(w, from, 0, "busy and order");
  await stop(c);
}

// (a network for the client (P0 #3): online or not, and its return told to whoever listens)
function fakeNet(on) {
  const fs = new Set();
  return { on, online() { return this.on; }, onBack(f) { fs.add(f); return () => fs.delete(f); }, back() { for (const f of [...fs]) f(); }, listeners: () => fs.size };
}

async function storm() {
  await account();
  const w = await fresh();
  await ctl("set", { set: { closeOnOpen: 6 } });
  const clock = fakeClock();
  // (the browser offline: the backoff's whole range, uncapped (P0 #3 caps it while online: netWake))
  const c = client(w, { clock, net: fakeNet(false) });
  const times = [];
  for (let k = 0; k < 7; k++) {
    if (!(await until(() => c.stats.connects === k + 1))) break;
    times.push(clock.now());
    if (k < 6) {
      await until(() => c.status.state === "offline" && clock.nextAt() !== null);
      await clock.advance(clock.nextAt() - clock.now());
    }
  }
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  check(J(gaps) === J([1000, 2000, 4000, 8000, 16000, 32000]), "reconnect storm: each reconnect after its timer, 1 s doubling (no jitter at random() = 0.5): " + J(gaps));
  check(await until(() => c.status.state === "synced"), "reconnect storm: then connected " + J(c.status));
  check((await metaGet(w.ws, `sync:${nsOf(c)}:retry:connect`)) === undefined, "reconnect storm: the timer cleared by a welcome");
  // (the timer persisted while it ran: a reload would have honored it)
  await stop(c);
}

async function netWake() {
  // (P0 #3, William's ~1 minute: the connection's own backoff, which grows to 60 s while the network is gone, ends when
  // the network comes back (or the page is shown again); while the browser says it is online the backoff stops at 15
  // s; a wait the server asked for (retry_after) is kept)
  await account();
  const w = await fresh();
  await ctl("set", { set: { closeOnOpen: 4 } });
  const clock = fakeClock(), net = fakeNet(false);
  const c = client(w, { clock, net });
  for (let k = 0; k < 4; k++) {
    await until(() => c.stats.connects === k + 1);
    await until(() => c.status.state === "offline" && clock.nextAt() !== null);
    if (k < 3) await clock.advance(clock.nextAt() - clock.now());
  }
  const t0 = clock.now(), ns = nsOf(c), pending = await metaGet(w.ws, `sync:${ns}:retry:connect`);
  net.on = true;
  net.back();
  const woke = await until(() => c.stats.connects === 5, 3000);
  check(woke && clock.now() === t0 && pending?.n === 4 && pending.at - t0 >= 7000 && !pending.server, "net wake: offline, four drops (8 s to wait): the network back, a connection at once, no time passed: " + J({ woke, connects: c.stats.connects, pending, waited: clock.now() - t0 }));
  // (the step kept across a wake (sync-docs' RW-1): its timer due now, not dropped, so a failed try would go on
  // doubling; a welcome clears it)
  const due = await metaGet(w.ws, `sync:${ns}:retry:connect`);
  check(due === undefined || (due.n === 4 && due.at === t0), "net wake: the wake keeps the step (n 4), due now, until a welcome clears it: " + J(due));
  check(await until(() => c.status.state === "synced") && (await until(async () => (await metaGet(w.ws, `sync:${ns}:retry:connect`)) === undefined)), "net wake: …then synced, its timer gone from meta");
  await stop(c);
  check(net.listeners() === 0, "net wake: stop() removes the network listener");
  // (a server down, the page shown again and again: each wake ends the wait, and each failure goes on doubling from
  // the step it was at, never from 1 s (sync-docs' RW-1))
  await ctl("set", { set: { closeOnOpen: 5 } });
  // (each part its own workspace: a client stopped mid-backoff leaves its timer in meta, which the next would honor)
  const wR = await fresh();
  const clockR = fakeClock(), netR = fakeNet(false), cR = client(wR, { clock: clockR, net: netR }), gapsR = [];
  await until(() => cR.stats.connects === 1);
  for (let k = 0; k < 4; k++) {
    await until(() => cR.status.state === "offline" && clockR.nextAt() !== null);
    const at = cR.stats.connects, t1 = clockR.now();
    if (k === 3) netR.on = true;
    if (k === 1 || k === 2) netR.back();
    else await clockR.advance(clockR.nextAt() - clockR.now());
    await until(() => cR.stats.connects === at + 1, 3000);
    gapsR.push(clockR.now() - t1);
  }
  await until(() => cR.status.state === "offline" && clockR.nextAt() !== null);
  const stepR = await metaGet(wR.ws, `sync:${nsOf(cR)}:retry:connect`);
  check(J(gapsR) === J([1000, 0, 0, 8000]) && stepR?.n === 5, "net wake: two wakes while the server keeps closing: the waits end at once, the step goes on (the 4th gap 8 s, then n 5), never back to 1 s: " + J({ gapsR, stepR }));
  check(stepR?.at === clockR.now() + 15_000, "net wake: online again, the fifth drop waits 15 s: " + J(stepR));
  await stop(cR);
  // (a wait the server asked for: kept when the network comes back, ended by its own time)
  await ctl("set", { set: { closeOnOpen: 0 } });
  await ctl("set", { set: { fakeHttp: [{ method: "GET", path: "/api/sync/v1/status", status: 503, body: { error: "busy", retry_after: 30_000 }, times: 1 }] } });
  const w3 = await fresh();
  const clock3 = fakeClock(), net3 = fakeNet(true), c3 = client(w3, { clock: clock3, net: net3 });
  await until(() => c3.status.state === "offline" && clock3.nextAt() !== null);
  const before = c3.stats.connects;
  net3.back();
  const kept = clock3.nextAt() === clock3.now() + 30_000 && c3.stats.connects === before && c3.status.state === "offline";
  await clock3.advance(30_000);
  check(kept && (await until(() => c3.status.state === "synced")), "net wake: the server's retry_after (30 s) kept when the network comes back, then connected at its time: " + J({ kept, before, status: c3.status }));
  await stop(c3);
}

async function twoTabs() {
  await account();
  const nm = names();
  const w1 = await fresh(nm), w2 = await fresh(nm);
  const c1 = client(w1);
  check(await until(() => c1.status.state === "synced"), "two tabs: the first syncs");
  const from = await w1.lastSeq();
  const c2 = client(w2);
  await until(() => c2.status.state === "waiting");
  const l = await ctl("log");
  check(c2.status.state === "waiting" && l.sockets === 1, "two tabs: the second waits for the lock; one socket: " + J({ s: c2.status.state, open: l.open, sockets: l.sockets }));
  await w2.mkdir("/from-tab-2");
  check(await until(() => settled(w1, c1)), "two tabs: a change in the waiting tab sent by the one holding the lock");
  await stop(c1);
  check(await until(() => c2.status.state === "synced"), "two tabs: the lock passed on; the second connects " + J(c2.status));
  await w2.mkdir("/after-handover");
  check(await until(() => settled(w2, c2)), "two tabs: …and sends, from the durable state");
  await everyOnce(w2, from, 0, "two tabs");
  await nothingApplied(w2, "two tabs");
  await stop(c2);
}

async function generation() {
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "generation: synced");
  const from = await w.lastSeq();
  const g = Number(nsOf(c0).split(":")[1]);
  await stop(c0);
  await w.mkdir("/g1");
  await ctl("log", { reset: true });
  await ctl("set", { set: { rewriteWelcome: { generation: g + 1 } } });
  const c = client(w);
  check(await until(() => settled(w, c)), "generation: decided " + J(c.status));
  const l = await ctl("log");
  const order = l.sent.map((m) => m.t);
  check(c.stats.connects === 2 && order[0] === "hello" && order[1] === "hello" && opsMessages(l).length === 1, "generation: a welcome for another generation than the status's: closed, nothing sent on it, the namespace read again: " + J(order));
  await everyOnce(w, from, 0, "generation");
  await stop(c);
}

async function aheadOfServer() {
  // (the server went back to older data: its log ends before what this device has read.  Never "synced" again here: also
  // once that log is longer, when it has given the same seqs to other ops)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  await w.mkdir("/a1");
  check(await until(async () => (await settled(w, c0)) && c0.debug().cursor > 0), "ahead: synced, the log read " + J(c0.debug().cursor));
  const read = c0.debug().cursor;
  await stop(c0);
  // (as far as the device has read: nothing wrong)
  const c1 = viewClient(w);
  check(await until(() => c1.status.state === "synced"), "ahead: the log's end where this device is: synced");
  await stop(c1);
  // (a welcome on its way while another tab takes over and reads further: the place stored since then isn't compared.  The
  // case's own hold: the place raised in the database once the hello is out)
  const c2 = viewClient(w), welcome = c2.welcome.bind(c2);
  let raised = 0;
  c2.welcome = async (conn, m) => {
    await rawPut(w.ws, "meta", (raised = m.index_head + 1), `sync:${nsOf(c2)}:cursor`);
    await welcome(conn, m);
    await rawPut(w.ws, "meta", read, `sync:${nsOf(c2)}:cursor`);
  };
  check(await until(() => c2.status.state === "synced") && raised === read + 1 && c2.debug().halted === undefined, "ahead: a place another tab stored after the hello: not stopped: " + J([raised, c2.status]));
  check((await metaGet(w.ws, `sync:${nsOf(c2)}:ahead`)) === undefined, "ahead: …and nothing kept");
  await stop(c2);
  await w.mkdir("/a2");
  await ctl("log", { reset: true });
  await ctl("set", { set: { rewriteWelcome: { index_head: read - 1 } } });
  const ns = nsOf(c2), older = (st) => st.state === "paused" && /older data/.test(st.reason ?? "");
  const keep = W.CLIENT.aheadMs;
  W.CLIENT.aheadMs = 100;
  try {
    // (then with a longer log again; then read-only, whose own words never hide these)
    for (const at of ["", "a longer log again", "read-only"]) {
      if (at) await ctl("set", { set: { rewriteWelcome: at === "read-only" ? { state: "readonly", index_head: read - 1 } : null } });
      if (at === "read-only") await rawPut(w.ws, "meta", undefined, `sync:${ns}:ahead`);
      await ctl("log", { reset: true });
      const states = new Set(), c = viewClient(w);
      c.onStatus((st) => states.add(st.state));
      // (what comes while the stop is being recorded: a change here, a refresh, a notice, the sender's turn)
      const put = c.metaPut.bind(c);
      let held = 0;
      c.metaPut = async (k, v) => {
        if (k.endsWith(":ahead")) {
          held++;
          await w.mkdir("/during" + at.length);
          c.refresh("duringstop01");
          c.kick();
          await ctl("notice", { head: read + 5 });
          await sleep(150);
        }
        return put(k, v);
      };
      check(await until(() => c.debug().halted === "ahead" && older(c.status)), "ahead: stopped" + (at && ", " + at) + ": " + J(c.status));
      check(held === (at === "a longer log again" ? 0 : 1), "ahead: …kept once: " + held);
      await w.mkdir("/after" + at.length);
      c.refresh("whilestop001");
      // (the account's state asked again, several times)
      await sleep(500);
      const l = await ctl("log");
      check(older(c.status) && !states.has("synced") && !!(await w.stat("/a2")), "ahead: …said, never synced, its change still here: " + J([c.status, [...states]]));
      check(l.sent.every((m) => m.t === "hello") && l.sent.length === held && !c.conn, "ahead: …nothing sent and nothing read: " + J(l.sent.map((m) => m.t)));
      check((await metaGet(w.ws, `sync:${ns}:rebuild`)) === undefined, "ahead: …and no rebuild asked for");
      await stop(c);
    }
    // (deleted and turned on again: a new generation, which starts anew by itself)
    await ctl("set", { set: { rewriteWelcome: null } });
    const c = viewClient(w);
    check(await until(() => older(c.status)), "ahead: stopped before the synced data is deleted");
    check((await post("/api/sync/v1/delete", { confirm: "delete", generation: Number(ns.split(":")[1]) })).status === 202 && (await post("/api/sync/v1/enable", {})).ok, "(ahead: deleted, and sync on again)");
    check(await until(async () => nsOf(c) !== ns && (await settled(w, c)) && (await serverOps(w)).mine.some((o) => o.path === "/a2"), 20_000), "ahead: a new generation: synced again, its change sent: " + J(c.status));
    await stop(c);
  } finally {
    W.CLIENT.aheadMs = keep;
    await ctl("set", { set: { rewriteWelcome: null } });
  }
}

async function aheadRebuild() {
  // (a rebuild interrupted after it read the log further than this device's own place: that counts too)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  await w.mkdir("/r1");
  await w.mkdir("/r2");
  check(await until(async () => (await settled(w, c0)) && c0.debug().cursor > 1), "ahead, rebuild: synced");
  const ns = nsOf(c0);
  await stop(c0);
  const f = await w.create("/gone.txt", { content: "bytes gone" });
  await rawTx(w.ws, ["fileBytes"], (tx) => { tx.objectStore("fileBytes").delete(f.fid); });
  const c1 = viewClient(w);
  let at = 0;
  const before = W.REBUILD.before;
  W.REBUILD.before = async (phase) => { if (phase === "capture" && !at++) void c1.stop(); };
  try {
    check(await until(() => at > 0 && c1.status.state === "off"), "ahead, rebuild: interrupted once it had read the log");
    await c1.run;
  } finally {
    W.REBUILD.before = before;
  }
  const passed = await metaGet(w.ws, `sync:${ns}:pass:cursor`);
  check(passed > 1 && (await metaGet(w.ws, `sync:${ns}:pass`))?.phase === "capture", "ahead, rebuild: its place kept: " + passed);
  // (this device's own place behind it, as when the last changes came while the rebuild ran)
  await rawPut(w.ws, "meta", passed - 1, `sync:${ns}:cursor`);
  await ctl("set", { set: { rewriteWelcome: { index_head: passed - 1 } } });
  await ctl("log", { reset: true });
  const c2 = viewClient(w);
  try {
    check(await until(() => c2.debug().halted === "ahead" && c2.status.state === "paused"), "ahead, rebuild: stopped: " + J(c2.status));
    await sleep(100);
    const l = await ctl("log");
    check(l.sent.map((m) => m.t).join() === "hello" && !l.rebuilt.length, "ahead, rebuild: …not finished, not announced: " + J(l.sent.map((m) => m.t)));
  } finally {
    await stop(c2);
    await ctl("set", { set: { rewriteWelcome: null } });
  }
}

async function aheadDownload() {
  // (a download waiting for its time when the server went back: never asked for)
  const { a, b, ca, cb } = await twoDevices();
  await ctl("set", { set: { fakeHttp: [{ method: "GET", path: "/api/sync/v1/blob/", status: 429, body: { error: "rate", retry_after: 1_500 }, times: 1 }] } });
  await a.create("/q.bin", { content: bytes(1000, 1) });
  check(await until(() => settled(a, ca)), "ahead, download: up");
  await seen(b, cb, "/q.bin");
  const ns = nsOf(cb);
  check(await until(async () => (await metaGet(b.ws, `sync:${ns}:fetchPause`))?.until > 0), "ahead, download: waiting");
  // (its own row confirmed, so its place is past it; the socket closed, and the server behind at the next welcome)
  check(await until(() => settled(b, cb)), "ahead, download: read");
  await ctl("set", { set: { rewriteWelcome: { index_head: cb.debug().cursor - 1 } } });
  const urls = cb.stats.urls;
  cb.conn.end("closed");
  check(await until(() => cb.debug().halted === "ahead"), "ahead, download: stopped: " + J(cb.status));
  await sleep(2_000);
  check(cb.stats.urls === urls && (await b.stat("/q.bin")).remote && !cb.wakes.size, "ahead, download: …not asked for: " + J([urls, cb.stats.urls, cb.wakes.size]));
  await stop(ca);
  await stop(cb);
  await ctl("set", { set: { rewriteWelcome: null } });
}

async function diverged() {
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "diverged: synced");
  await stop(c0);
  await w.mkdir("/v1");
  await ctl("log", { reset: true });
  await ctl("set", { set: { rewriteWelcome: { next_dseq: 1000 } } });
  const c = client(w);
  check(await until(() => c.debug().halted === "diverged"), "diverged: the server has decided dseqs this device never made: halted " + J(c.debug()));
  await until(async () => (await metaGet(w.ws, `sync:${nsOf(c)}:rebuild`))?.why === "diverged");
  await senderTurn(c);
  const rb = await metaGet(w.ws, `sync:${nsOf(c)}:rebuild`);
  check(rb?.why === "diverged" && opsMessages(await ctl("log")).length === 0, "diverged: nothing sent, the rebuild asked for: " + J(rb));
  await unlost(w, nsOf(c), "/v1", "diverged");
  await stop(c);
}

async function storageFull() {
  await account(window.FULL);
  const w = await fresh();
  const c = client(w);
  check(await until(() => c.status.state === "synced"), "storage full: synced");
  await w.create("/big.bin", { content: bytes(12_000, 1) });
  await w.mkdir("/after-full");
  check(await until(() => c.status.state === "paused" && c.status.reason === "storage full"), "storage full: uploads paused, said: " + J(c.status));
  await sleep(300);
  const l = await ctl("log");
  const puts = l.http.filter((h) => h.method === "PUT");
  const refused = (await metaGet(w.ws, `sync:${nsOf(c)}:refused`)) ?? [];
  check(puts.length === 1 && puts[0].status === 507 && opsMessages(l).length === 0 && (await outbox(w)) === 2 && refused.length === 0, "storage full: the op naming the bytes isn't sent (a `missing` would be final), nor any after it; both kept: " + J({ puts: puts.map((p) => p.status), ops: opsMessages(l).length }));
  check((await metaGet(w.ws, `sync:${nsOf(c)}:paused`))?.why === "storage_full", "storage full: the pause kept in meta");
  await c.resume();
  check(await until(async () => (await ctl("log")).http.filter((h) => h.method === "PUT").length === 2), "storage full: the person's resume() tries again");
  await nothingApplied(w, "storage full");
  await stop(c);
}

async function tooLarge() {
  await account(window.SMALL);
  const w = await fresh();
  const c = client(w);
  check(await until(() => c.status.state === "synced"), "too large: synced");
  const from = await w.lastSeq();
  await w.create("/large.bin", { content: bytes(6_000, 2) });
  await w.mkdir("/after-large");
  check(await until(() => settled(w, c)), "too large: decided " + J(c.status));
  const refused = (await metaGet(w.ws, `sync:${nsOf(c)}:refused`)) ?? [];
  const log = await ctl("log"), puts = log.http.filter((h) => h.method === "PUT");
  check(puts.length === 1 && puts[0].status === 413 && saidMissing(log) === 1 && refused.length === 1 && refused[0].code === "too_large" && refused[0].path === "/large.bin", "too large: the upload refused for good (413), the op sent all the same and refused `missing`, listed as too large: " + J({ said: saidMissing(log), puts: puts.map((p) => p.status), refused }));
  await everyOnce(w, from, 1, "too large");
  await stop(c);
}

async function reservation() {
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "reservation: synced");
  const from = await w.lastSeq();
  await stop(c0);
  // (made while stopped, so one scan makes them one message's records; sealed files go up one after the other)
  const size = 30_000;
  for (let i = 0; i < 4; i++) await w.create(`/u${i}.bin`, { content: bytes(size, 10 + i) });
  await ctl("set", { set: { holdPut: true } });
  const c = client(w);
  check(await until(async () => (await ctl("log")).putsNow === 1), "reservation: an upload on its way");
  await sleep(400);
  const l = await ctl("log");
  const r = W.reserved();
  // (what sealing holds beside the file and its copy: its own buffers, and the frame)
  check(l.putsNow === 1 && l.maxPuts === 1 && r.held >= size * (W.COPIES + 4), "reservation: no second while one runs; it holds the file's copies and the sealing's of the page's reservation while its bytes are out: " + J({ now: l.putsNow, held: r.held }));
  await ctl("set", { set: { holdPut: false } });
  await ctl("release");
  check(await until(() => settled(w, c)), "reservation: then all decided");
  check(W.reserved().held === 0 && (await ctl("log")).maxPuts === 1 && c.stats.maxPutsAtOnce === 1, "reservation: every reservation released; never more than one PUT at once");
  await everyOnce(w, from, 0, "reservation");
  await stop(c);
}

async function pace() {
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "pace: synced");
  const from = await w.lastSeq();
  await stop(c0);
  for (let i = 0; i < 1200; i++) await w.mkdir(`/p${i}`);
  await ctl("log", { reset: true });
  const clock = fakeClock();
  const c = client(w, { clock });
  check(await until(async () => c.stats.opsSent === 500 && (await outbox(w)) === 700, 20_000), "pace: 500 ops at once (the bucket's burst), then waits " + J(c.stats));
  await armed(c, "pace");
  await clock.advance(19_000);
  await senderTurn(c);
  check(c.stats.opsSent === 500, "pace: nothing more for 20 s (25 a second): " + c.stats.opsSent);
  await clock.advance(1_000);
  check(await until(() => c.stats.opsSent === 1000), "pace: 500 more at 20 s: " + c.stats.opsSent);
  await armed(c, "pace");
  await clock.advance(8_000);
  check(await until(async () => c.stats.opsSent === 1200 && (await outbox(w)) === 0, 20_000), "pace: the last 200 at 28 s, all decided: " + c.stats.opsSent);
  check(c.stats.maxOps <= 500 && c.stats.maxInflight <= 8, "pace: at most 500 ops a message, 8 requests unanswered: " + J({ ops: c.stats.maxOps, inflight: c.stats.maxInflight }));
  await everyOnce(w, from, 0, "pace");
  await stop(c);
}


// ---- the hardening review's LIMIT-PR58-1 to 3

async function wakesBounded() {
  // (LIMIT-PR58-1: tens of thousands of changes while ops and uploads are both backed off: at most one wake-up a
  // kind pending, and as few fired when they end)
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "wakes: synced");
  await stop(c0);
  await w.mkdir("/k0");
  await w.create("/k.bin", { content: bytes(1000, 7) });
  await ctl("log", { reset: true });
  await ctl("set", { set: { fakeOps: [{ code: "rate", detail: { retry_after: 60_000 } }], fakeHttp: [{ method: "PUT", status: 503, body: { error: "busy", retry_after: 60_000 }, times: 1000 }] } });
  const clock = fakeClock();
  const c = client(w, { clock });
  check(await until(async () => { const l = await ctl("log"); return opsMessages(l).length === 1 && l.http.some((h) => h.method === "PUT"); }), "wakes: the ops refused (rate, 60 s) and the upload refused (busy, 60 s)");
  await armed(c, "ops");
  await armed(c, "upload");
  for (let i = 0; i < 50_000; i++) {
    c.kick();
    if (i % 500 === 0) await scheduler.yield();
  }
  for (let i = 1; i <= 200; i++) await w.mkdir(`/k${i}`);
  await c.conn.chain;
  const d = c.debug();
  check(d.wakes <= 8 && c.stats.maxWakes <= 8, "wakes: 50,000 kicks and 200 edits during both backoffs leave at most one wake-up a kind: " + J({ now: d.wakes, max: c.stats.maxWakes }));
  const fired = c.stats.wakesFired;
  await clock.advance(60_000);
  await c.conn.chain;
  check(c.stats.wakesFired - fired <= 8, "wakes: …and at most one a kind fires when they end: " + (c.stats.wakesFired - fired));
  await stop(c);
  check(c.debug().wakes === 0, "wakes: none left after stop()");
}

/** `f(value)` -> new value, on the first record of `store` that `match`es (a cursor, in one transaction). */
const patch = (db, store, match, f) => new Promise((ok, no) => {
  const tx = db.transaction(store, "readwrite");
  const r = tx.objectStore(store).openCursor();
  let done = false;
  r.onsuccess = () => {
    const cur = r.result;
    if (!cur || done) return;
    if (match(cur.value)) { cur.update(f(cur.value)); done = true; return; }
    cur.continue();
  };
  tx.oncomplete = () => ok(done);
  tx.onerror = () => no(tx.error);
});

async function byteMismatch() {
  // (LIMIT-PR58-2: an entry whose stored size isn't its record's; stored bytes longer than their metadata; a record
  // whose size is less than its bytes: none read beyond its reservation's cover by its metadata, hashed or PUT; each
  // read at most once, across a resend; then the files converge by their next writes)
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "byte mismatch: synced");
  const from = await w.lastSeq();
  await stop(c0);
  const m1 = await w.create("/m1.bin", { content: bytes(1000, 21) });
  const m2 = await w.create("/m2.bin", { content: bytes(1000, 22) });
  await w.create("/m3.bin", { content: bytes(1000, 23) });
  check(await patch(w.ws, "entries", (e) => e.fid === m1.fid, (e) => ({ ...e, size: 10 })), "(m1's entry says 10 bytes)");
  await new Promise((ok, no) => { const tx = w.ws.transaction("fileBytes", "readwrite"); tx.objectStore("fileBytes").put(bytes(5000, 22), m2.fid); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  check(await patch(w.ws, "ops", (o) => o.path === "/m3.bin" && o.op === "create", (o) => ({ ...o, size: 10 })), "(m3's op says 10 bytes)");
  await ctl("log", { reset: true });
  // (the first ack lost and the socket closed: the records are sent again on the next connection)
  await ctl("set", { set: { dropAcks: 1, closeAfterDrop: true, dropIndex: 1 } });
  const c = client(w);
  check(await until(() => settled(w, c), 15_000), "byte mismatch: decided " + J(c.status));
  const l = await ctl("log");
  const puts = l.http.filter((h) => h.method === "PUT");
  const refused = (await metaGet(w.ws, `sync:${nsOf(c)}:refused`)) ?? [];
  check((await metaGet(w.ws, "sync:bytes-untrusted"))?.dseq !== undefined && c.stats.maxReadsAtOnce === 1, "byte mismatch: bytes longer than their metadata mark the workspace's stored bytes untrusted, durably; reads one at a time: " + J({ reads: c.stats.maxReadsAtOnce }));
  check(puts.length === 0 && c.stats.mismatches === 3 && c.stats.connects === 2, "byte mismatch: no PUT; each mismatch found once, though the records went twice: " + J({ puts: puts.length, mismatches: c.stats.mismatches, connects: c.stats.connects }));
  check(saidMissing(l) === 3 && refused.length === 3 && refused.every((r) => r.code === "not_sent"), "byte mismatch: each sent all the same and refused `missing` by the server, listed as not sent: " + J([saidMissing(l), refused.map((r) => [r.path, r.code])]));
  // (convergence: each file's next write goes as usual)
  for (const [p, seed] of [["/m1.bin", 31], ["/m2.bin", 32], ["/m3.bin", 33]]) await w.write(p, bytes(1200, seed));
  check(await until(() => settled(w, c)), "byte mismatch: the next writes decided");
  const { mine } = await serverOps(w);
  check(["/m1.bin", "/m2.bin", "/m3.bin"].every((p) => mine.some((o) => o.op === "write" && o.path === p && o.size === 1200)), "byte mismatch: …each file's present bytes now on the server");
  check((await ctl("log")).http.filter((h) => h.method === "PUT" && (h.status === 201 || h.status === 200)).length === 3, "byte mismatch: …uploaded once each");
  check(c.stats.wideReads >= 3, "byte mismatch: …each read, once the bytes are untrusted, under the largest reservation (the page's to itself): " + c.stats.wideReads);
  await everyOnce(w, from, 3, "byte mismatch", c);
  await stop(c);
}

/** Another device's `n` mkdirs, from dseq `d0` + 1, in messages of at most 450. */
async function otherOps(n, d0 = 0, tag = "o") {
  for (let i = 0; i < n; i += 450) {
    const ops = [];
    for (let j = i; j < Math.min(n, i + 450); j++) ops.push({ dseq: d0 + j + 1, t: Date.now(), by: "person", op: "mkdir", path: `/${tag}${d0 + j}`, kind: "folder", fid: (d0 + j + 1).toString(16).padStart(16, "0") });
    const r = await otherSends(ops);
    if (!r.ack?.ops?.every((o) => o.seq)) throw new Error("another device's ops refused: " + J(r.ack).slice(0, 200));
  }
}

async function replayPaced() {
  // (LIMIT-PR58-3: the log read only to its target, the newest accepted record awaiting its echo; pulls paced)
  await account();
  const w = await fresh();
  const keep = { ...W.CLIENT };
  Object.assign(W.CLIENT, { pullBurst: 1, pullsPerSecond: 0.1 });
  const clock = fakeClock();
  const c = client(w, { clock });
  try {
    check(await until(() => settled(w, c)), "replay paced: synced");
    check(c.stats.pages === 1 && c.stats.pulls === 0, "replay paced: nothing awaiting an echo: hello's one page, no pull: " + J({ pages: c.stats.pages, pulls: c.stats.pulls }));
    await w.mkdir("/a");
    check(await until(async () => (await settled(w, c)) && c.stats.pulls === 1), "replay paced: an accepted record: one pull, to its echo");
    await otherOps(1800);
    await w.mkdir("/b");
    check(await until(async () => (await all(w.ws, "outbox")).some((r) => r.accepted !== undefined)), "replay paced: /b accepted, its echo 1,800 ops on");
    await armed(c, "pull");
    check(c.stats.pulls === 1, "replay paced: the next pull waits for the pace (a token each 10 s): " + c.stats.pulls);
    await clock.advance(10_000);
    check(await until(() => c.stats.pulls === 2), "replay paced: a pull at 10 s: " + c.stats.pulls);
    await armed(c, "pull");
    check(c.stats.pulls === 2, "replay paced: …then waits again (more to read): " + c.stats.pulls);
    await clock.advance(10_000);
    check(await until(() => c.stats.pulls === 3 && settled(w, c)), "replay paced: the next at 20 s reaches the echo; confirmed: " + J({ pulls: c.stats.pulls, cursor: c.debug().cursor }));
    // (others' ops after the target: not read, however many)
    await otherOps(100, 1800);
    await c.conn.chain;
    check(c.stats.pulls === 3, "replay paced: ops past the target aren't pulled: " + c.stats.pulls);
  } finally {
    Object.assign(W.CLIENT, keep);
    await stop(c);
  }
}

async function replayCapped() {
  // (the hardening review's LIMIT-PR58-3, and their question 2: at most CLIENT.replayPages pages a slice; then a rest, and the
  // rest of the way on the same connection, never a stall)
  await account();
  const w = await fresh();
  const keep = { ...W.CLIENT };
  Object.assign(W.CLIENT, { replayPages: 1, replayRestMs: 1_500 });
  const c = client(w);
  try {
    check(await until(() => settled(w, c)), "replay capped: synced");
    await otherOps(1800);
    await w.mkdir("/far");
    check(await until(async () => (await all(w.ws, "outbox")).some((r) => r.accepted !== undefined)), "replay capped: /far accepted, its echo two pages on");
    await sleep(600);
    check(c.stats.pulls === 0 && c.debug().wakes >= 1, "replay capped: 1 page a slice (hello's), then a rest, scheduled: " + J({ pages: c.stats.pages, pulls: c.stats.pulls, wakes: c.debug().wakes }));
    check(await until(() => c.stats.pulls === 1, 5_000), "replay capped: a slice after the first rest (one pull)");
    await sleep(600);
    check(c.stats.pulls === 1, "replay capped: …then a second rest");
    check(await until(() => settled(w, c), 10_000), "replay capped: after the second rest, the next slice reaches the echo; confirmed, never stalled");
    check(c.stats.pulls === 2 && c.stats.connects === 1, "replay capped: two boundaries crossed on the same connection, no stop: " + J({ pulls: c.stats.pulls, connects: c.stats.connects }));
    // (a page that says more and moves nothing: refused, not asked again)
    await ctl("set", { set: { emptyMore: 1, dropIndex: 0 } });
    const before = c.stats.connects;
    await w.mkdir("/again");
    check(await until(async () => c.stats.connects === before + 1 && (await settled(w, c)), 15_000), "replay capped: a `more` page that moves nothing ends the connection (no loop of pulls); the next one confirms: " + J({ connects: c.stats.connects, pulls: c.stats.pulls }));
    check(c.stats.pulls <= 4, "replay capped: …pulls stay few: " + c.stats.pulls);
  } finally {
    Object.assign(W.CLIENT, keep);
    await stop(c);
  }
}

async function echoAcrossReload() {
  // (an accepted record whose echo was lost: the next page's client reads from just before its seq, not from 0)
  await account();
  const w = await fresh();
  const c = client(w);
  check(await until(() => settled(w, c)), "echo across a reload: synced");
  await otherOps(1200);
  await ctl("set", { set: { dropPulled: 1 } });
  await w.mkdir("/e");
  check(await until(async () => (await ctl("log")).got.some((g) => g.dropped)), "echo across a reload: the pull's answer lost");
  await stop(c);
  const rec = (await all(w.ws, "outbox"))[0];
  await ctl("log", { reset: true });
  const c2 = client(w);
  check(await until(() => settled(w, c2)), "echo across a reload: confirmed by the next page's client");
  const l = await ctl("log");
  check(rec?.accepted && l.sent[0]?.index_after === rec.accepted - 1 && c2.stats.pages === 1 && c2.stats.pulls === 0, "echo across a reload: hello from just before the record's seq (not 0, not the 1,200 others): " + J({ after: l.sent[0]?.index_after, seq: rec?.accepted }));
  await stop(c2);
}


// ---- the correctness review's CORR-PR58-1 to 3

const signInOnly = (id) => ((AUTO = AUTOS.get(id) ?? null), post("/auth/dev", { token: "dev-token", account_id: id }));
const hashOf = async (id) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sagebrush-account\n" + id)))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function accountSwitch() {
  // (CORR-PR58-1: two accounts, both at generation 1; the session switched to B between discovery and the socket,
  // and during a PUT.  The invariant, checked on every message and request the proxy saw: nothing is sent on a
  // socket, or PUT, under one account's session for another account's namespace; A's records stay A's, and go to A
  // once A is signed in again.  (B's own namespace syncing this same local workspace is C1's rule, not a leak.))
  // (3b: each await at its call site is a labelled step in diagnostic mode (plan r2 §2's A-rows); in legacy, S runs
  // the thunk and named() only labels the predicate, so this case runs as before)
  const A = await S("accountSwitch A1: account() A", () => account()), B = await S("accountSwitch A1: account() B", () => account());
  await S("accountSwitch A2: signInOnly(A)", () => signInOnly(A));
  await ctl("reset");
  const w = await fresh();
  const c0 = client(w);
  check(await until(named("accountSwitch A5: settled(w, c0)", () => settled(w, c0))), "account switch: synced as A");
  const nsA = nsOf(c0);
  const from = await S("accountSwitch A6: w.lastSeq()", () => w.lastSeq());
  await stop(c0);
  await S("accountSwitch A8: w.mkdir", () => w.mkdir("/a-only"));
  // (B signs in just before the socket opens: discovery said A, the socket is B's)
  await ctl("set", { set: { switchOnUpgrade: B } });
  const c = client(w);
  const hB = await S("accountSwitch A9: hashOf(B)", () => hashOf(B)), hA = await S("accountSwitch A9: hashOf(A)", () => hashOf(A));
  check(await until(named("accountSwitch A10: ns is B's, synced", () => (nsOf(c) ?? "").startsWith(hB) && c.status.state === "synced"), 15_000), "account switch: the socket opened under B's session is refused (its hello names A), and the client goes on as B: " + J({ ns: (nsOf(c) ?? "").slice(0, 8), state: c.status.state }));
  const l1 = await ctl("log");
  const refusedHello = l1.got.some((g) => g.t === "error" && g.code === "forbidden");
  check(l1.switchedUpgrade === 1 && refusedHello && !l1.bindings.some((b) => b.hello === hA), "account switch: nothing of A's namespace sent on B's socket: " + J(l1.bindings));
  await S("accountSwitch A11: unlost", () => unlost(w, nsA, "/a-only", "account switch"));
  await stop(c);
  // (back to A; then B signs in during one of A's PUTs: refused by its binding)
  await S("accountSwitch A2: signInOnly(A) again", () => signInOnly(A));
  const c2 = client(w);
  check(await until(named("accountSwitch A12: settledIn(w, c2, nsA)", async () => nsOf(c2) === nsA && (await settledIn(w, c2, nsA)))), "account switch: A signed in again: A's namespace resumes and its records are decided");
  await ctl("set", { set: { switchOnPut: B } });
  const f = await S("accountSwitch A8: w.create", () => w.create("/a-file.bin", { content: bytes(2000, 41) }));
  check(await until(named("accountSwitch A13: ctl log, switched", async () => (await ctl("log")).http.some((h) => h.switched))), "account switch: B signed in during A's PUT");
  check(await until(named("accountSwitch A10: ns is B's", () => (nsOf(c2) ?? "").startsWith(hB)), 15_000), "account switch: the PUT refused (A's binding, B's session), and the client goes on as B");
  const put = (await ctl("log")).http.find((h) => h.switched);
  check(put.status === 403 && put.bind === hA && put.session === hB, "account switch: …refused 403, before anything was stored: " + J({ status: put.status }));
  await stop(c2);
  // (explicitly back to A: A's file goes to A)
  await S("accountSwitch A2: signInOnly(A) once more", () => signInOnly(A));
  const c3 = client(w);
  check(await until(named("accountSwitch A12: settledIn(w, c3, nsA)", async () => nsOf(c3) === nsA && (await settledIn(w, c3, nsA))), 15_000), "account switch: back as A, every record of A's decided");
  const { mine: inA } = await S("accountSwitch A14: serverOps", () => serverOps(w));
  check(inA.some((o) => o.path === "/a-only") && inA.some((o) => o.path === "/a-file.bin" && o.sha256 === f.sha256), "account switch: A's log has A's ops: " + J(inA.map((o) => o.path)));
  const l = await ctl("log");
  const opsOk = l.bindings.every((b) => b.session === b.hello);
  const putsOk = l.http.filter((h) => (h.method === "PUT" || h.check !== undefined) && h.status >= 200 && h.status < 300).every((h) => h.bind === h.session);
  check(opsOk && putsOk && l.bindings.length > 0, "account switch: every ops message went on a socket of the account its hello named, every blob request that succeeded under its own account's session: " + J({ ops: l.bindings.map((b) => [b.session?.slice(0, 6), b.hello?.slice(0, 6)]) }));
  await stop(c3);
}

/** As settled(), for one namespace's records only (another namespace's may wait for its own account). */
async function settledIn(w, c, ns) {
  if (c.status.state !== "synced" || nsOf(c) !== ns) return false;
  // (the watermark first, as settled's)
  if (!((await metaGet(w.ws, `sync:${ns}:scanned`)) >= (await w.lastSeq()))) return false;
  return !(await all(w.ws, "outbox")).some((r) => r.ns === ns) && c.debug().inflight === 0;
}

async function restoredCheckTimer() {
  // (CORR-PR58-2: a PUT's retry_after, persisted; reloads during the wait; the page idle: nothing early,
  // and the file goes when it is due)
  await account();
  const w = await fresh();
  const clock = fakeClock();
  const c1 = client(w, { clock });
  check(await until(() => settled(w, c1)), "upload timer: synced");
  await ctl("set", { set: { fakeHttp: [{ method: "PUT", status: 429, body: { error: "rate", retry_after: 30_000 }, times: 1 }] } });
  await w.create("/ct.bin", { content: bytes(500, 51) });
  check(await until(async () => (await ctl("log")).http.some((h) => h.faked)), "upload timer: the upload refused (30 s)");
  await armed(c1, "upload");
  await stop(c1);
  const puts = async () => (await ctl("log")).http.filter((h) => h.method === "PUT").length;
  const clock2 = fakeClock(clock.now() + 5_000);
  const c2 = client(w, { clock: clock2 });
  check(await until(() => c2.debug().writable === true), "upload timer: reloaded (5 s in)");
  await armed(c2, "upload");
  check((await puts()) === 1, "upload timer: idle after the reload, nothing sent early");
  await clock2.advance(10_000);
  await stop(c2);
  const clock3 = fakeClock(clock2.now());
  const c3 = client(w, { clock: clock3 });
  check(await until(() => c3.debug().writable === true), "upload timer: reloaded again (15 s in)");
  await armed(c3, "upload");
  check((await puts()) === 1, "upload timer: …still nothing early");
  await clock3.advance(15_000);
  check(await until(() => settled(w, c3)), "upload timer: at its end, with the page idle, the file goes: " + J(c3.status));
  check((await puts()) === 2, "upload timer: one PUT after the wait");
  await stop(c3);
}

async function restoredPause() {
  // (CORR-PR58-2: storage_full with retry_after, persisted; a reload just before it ends: woken at its end, idle)
  await account();
  const w = await fresh();
  const clock = fakeClock();
  const c1 = client(w, { clock });
  check(await until(() => settled(w, c1)), "pause: synced");
  await ctl("set", { set: { fakeHttp: [{ method: "PUT", status: 507, body: { error: "storage_full", retry_after: 30_000 }, times: 1 }] } });
  await w.create("/sp.bin", { content: bytes(500, 61) });
  check(await until(() => c1.status.reason === "storage full"), "pause: storage full (30 s)");
  const paused = await metaGet(w.ws, `sync:${nsOf(c1)}:paused`);
  await stop(c1);
  const puts = async () => (await ctl("log")).http.filter((h) => h.method === "PUT").length;
  const clock2 = fakeClock(paused.until - 1_000);
  const c2 = client(w, { clock: clock2 });
  check(await until(() => c2.debug().writable === true), "pause: reloaded 1 s before it ends");
  await armed(c2, "unpause");
  check((await puts()) === 1 && (await outbox(w)) === 1, "pause: nothing sent early; the record kept");
  await clock2.advance(1_000);
  check(await until(() => settled(w, c2)), "pause: at its end, with the page idle, the upload and its op go: " + J(c2.status));
  check((await puts()) === 2 && (await metaGet(w.ws, `sync:${nsOf(c2)}:paused`)) === undefined, "pause: one PUT after; the pause cleared durably");
  await stop(c2);
}

async function blobConflicts() {
  // (e2e PR 3a: the server holds other bytes under the address of one of this device's files, told by the PUT: the
  // connection halts, with its reason; no op naming that file is sent)
  const sentFor = async (w, path) => (await sentOps(await ctl("log"), w)).filter((o) => o.path === path).length;
  await account();
  const w = await fresh();
  const c = client(w);
  check(await until(() => settled(w, c)), "blob conflict: synced");
  await w.create("/before.bin", { content: bytes(300, 70) });
  check(await until(() => settled(w, c)), "blob conflict: a file up");
  check((await sentFor(w, "/before.bin")) === 1, "blob conflict: (an op naming a file is seen in what was sent)");
  const held = { address: "a1:" + "e".repeat(64), ct_sha256: "e".repeat(64), size: 1 };
  await ctl("set", { set: { fakeHttp: [{ method: "PUT", status: 409, body: { error: "conflict", message: "the server holds other bytes under this address", held }, times: 2 }] } });
  const path = "/conflict-put.bin";
  await w.create(path, { content: bytes(300, 72) });
  check(await until(() => /other bytes/.test(c.status.reason ?? "")), "blob conflict: halted, saying why: " + J(c.status));
  await senderTurn(c);
  check(c.debug().halted === "blob-conflict" && c.stats.blobConflicts >= 1, "blob conflict: the connection is halted, and counted");
  check((await sentFor(w, path)) === 0 && (await outbox(w)) >= 1, "blob conflict: no op naming the file was sent; its record is kept");
  await stop(c);
  // (a reload: the new connection sends the file again, is told the same, and halts again; still nothing naming it goes)
  const c2 = client(w);
  check(await until(() => c2.debug().halted === "blob-conflict" && /other bytes/.test(c2.status.reason ?? "")), "blob conflict: after a reload, halted again: " + J(c2.status));
  await senderTurn(c2);
  check((await sentFor(w, path)) === 0 && (await outbox(w)) >= 1, "blob conflict: after a reload, still no op naming the file");
  await stop(c2);
}

async function indexThrottled() {
  // (CORR-PR58-3: a pull refused with retry_after; ops accepted meanwhile pull nothing before it ends; a prolonged
  // timer waits on; then pages in order, every record confirmed)
  await account();
  const w = await fresh();
  const clock = fakeClock();
  const c = client(w, { clock });
  check(await until(() => settled(w, c)), "index throttled: synced");
  await ctl("set", { set: { fakePull: [{ code: "rate", detail: { retry_after: 60_000 } }, { code: "rate", detail: { retry_after: 60_000 } }] } });
  const pulls = async () => (await ctl("log")).sent.filter((m) => m.t === "pull_index").length;
  await w.mkdir("/i0");
  check(await until(async () => (await pulls()) === 1), "index throttled: the first pull refused (60 s)");
  for (let i = 1; i <= 3; i++) await w.mkdir(`/i${i}`);
  check(await until(async () => (await all(w.ws, "outbox")).filter((r) => r.accepted !== undefined).length === 4), "index throttled: four records accepted, awaiting echoes");
  await c.conn.chain;
  check((await pulls()) === 1, "index throttled: accepted acks pull nothing before the timer ends: " + (await pulls()));
  await clock.advance(60_000);
  check(await until(async () => (await pulls()) === 2), "index throttled: a pull at 60 s (refused again: prolonged)");
  await armed(c, "index");
  await clock.advance(30_000);
  await senderTurn(c);
  check((await pulls()) === 2, "index throttled: nothing during the prolonged wait");
  await clock.advance(30_000);
  check(await until(() => settled(w, c)), "index throttled: then pulled, every echo seen, every record confirmed");
  check((await pulls()) === 3 && (await all(w.ws, "outbox")).length === 0, "index throttled: three pulls in all");
  await stop(c);
}


async function corruptConcurrent() {
  // (LIMIT-PR58-2: two values stored longer than their metadata, uploaded side by side: read one at a time; the
  // first found makes the second be read under the largest reservation; at most one is ever held past its cover)
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => settled(w, c0)), "corrupt values: synced");
  await stop(c0);
  const big = 4 << 20;
  const f1 = await w.create("/x1.bin", { content: bytes(1000, 71) });
  const f2 = await w.create("/x2.bin", { content: bytes(1000, 72) });
  await new Promise((ok, no) => { const tx = w.ws.transaction("fileBytes", "readwrite"); tx.objectStore("fileBytes").put(bytes(big, 1), f1.fid); tx.objectStore("fileBytes").put(bytes(big, 2), f2.fid); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  await ctl("log", { reset: true });
  const c = client(w);
  check(await until(() => settled(w, c), 15_000), "corrupt values: decided");
  const puts = (await ctl("log")).http.filter((h) => h.method === "PUT").length;
  check(c.stats.mismatches === 2 && puts === 0 && c.stats.maxReadsAtOnce === 1 && c.stats.wideReads === 1, "corrupt values: both found, neither sent; read one at a time; the second under the largest reservation: " + J({ mismatches: c.stats.mismatches, reads: c.stats.maxReadsAtOnce, wide: c.stats.wideReads, puts }));
  check(W.reserved().held === 0, "corrupt values: every reservation released");
  check((await metaGet(w.ws, "sync:bytes-reading")) === undefined, "corrupt values: no read-in-progress mark left");
  await stop(c);
}

async function manyMismatches() {
  // (LIMIT-PR58-2: many records with mismatched bytes, all undecided across a resend: each read once, by its own durable
  // mark.  60, not the 1,100 of when ops went in the clear: a refused op ends its sealed message, so each takes one)
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => settled(w, c0)), "many mismatches: synced");
  await stop(c0);
  const n = 60;
  const fids = [];
  // (each its own bytes: uploads are by hash, so equal bytes would be read once for all)
  const own = (i, len) => new TextEncoder().encode(`mm-${i}-`.padEnd(len, "x"));
  for (let i = 0; i < n; i++) fids.push((await w.create(`/mm/${i}.bin`, { content: own(i, 64) })).fid);
  await new Promise((ok, no) => { const tx = w.ws.transaction("fileBytes", "readwrite"); const st = tx.objectStore("fileBytes"); fids.forEach((f, i) => st.put(own(i, 80), f)); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  await ctl("log", { reset: true });
  // (the first ack lost and the socket closed: every record is sent again on the next connection)
  await ctl("set", { set: { dropAcks: 1, closeAfterDrop: true, dropIndex: 1 } });
  const c = client(w);
  check(await until(() => settled(w, c), 120_000), "many mismatches: all decided " + J(c.status));
  const marks = (await keys(w.ws, "meta")).filter((k) => typeof k === "string" && k.startsWith(`sync:${nsOf(c)}:mismatch:`)).length;
  check(c.stats.mismatches === n && c.stats.connects === 2, "many mismatches: each of 60 read once, though they went twice: " + J({ mismatches: c.stats.mismatches, connects: c.stats.connects }));
  check(marks <= n, "many mismatches: at most one mark a record (decided ones pruned as new ones come): " + marks);
  await stop(c);
}


async function lateAnswer() {
  // (the correctness review's narrowed CORR-PR58-1: A's PUT answered late, storage_full with no end, after the client has gone on
  // as B: it pauses nothing, sets no timer or status of B's; B uploads as usual)
  const A = await account(), B = await account();
  await signInOnly(A);
  await ctl("reset");
  const w = await fresh();
  const held = gate(), release = gate();
  const c = client(w, { e2e: keysOfSession(w), fetch: async (url, init) => {
    const res = await fetch(url, init);
    if (init.method === "PUT" && res.status === 507) { held.open(); await release.p; }
    return res;
  } });
  check(await until(() => settled(w, c)), "late answer: synced as A");
  const nsA = nsOf(c), hB = await hashOf(B);
  await ctl("set", { set: { fakeHttp: [{ method: "PUT", status: 507, body: { error: "storage_full" }, times: 1 }] } });
  try {
    await w.create("/late.bin", { content: bytes(700, 81) });
    await S("late answer: A's PUT held", () => held.p);
    check(c.stats.putsAtOnce === 1, "late answer: A's PUT on its way");
    await signInOnly(B);
    await ctl("closeAll");
    // B can receive its welcome while A's PUT holds the sender. The sender
    // can report B synced only after the previous drain returns.
    check(await until(() => c.conn?.welcomed && c.conn.ns.startsWith(hB)), "late answer: the client went on as B");
  } finally {
    release.open();
  }
  if (!(await until(() => c.stats.putsAtOnce === 0 && c.status.state === "synced"))) throw new Error("sender did not settle after the late PUT");
  check(c.debug().paused === null && c.status.state === "synced" && (await metaGet(w.ws, `sync:${nsA}:paused`)) === undefined && (await metaGet(w.ws, `sync:${nsOf(c)}:paused`)) === undefined, "late answer: A's late storage_full paused nothing, of B's or of A's namespace: " + J({ paused: c.debug().paused, status: c.status.state }));
  await w.create("/b-file.bin", { content: bytes(900, 82) });
  check(await until(async () => (await settledIn(w, c, nsOf(c))) && (await ctl("log")).http.some((h) => h.method === "PUT" && (h.status === 201 || h.status === 200))), "late answer: B uploads and syncs as usual");
  await stop(c);
}


async function cutRead() {
  // (the hardening review's third round on LIMIT-PR58-2: a narrow read cut short (the page killed while it held the value)
  // leaves its mark; the next start takes the bytes as untrusted and reads wide; a read that ends clears its mark
  // in the transaction that read)
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => settled(w, c0)), "cut read: synced");
  await w.create("/ok.bin", { content: bytes(300, 91) });
  check(await until(() => settled(w, c0)), "cut read: an upload as usual");
  check((await metaGet(w.ws, "sync:bytes-reading")) === undefined && (await metaGet(w.ws, "sync:bytes-untrusted")) === undefined && c0.stats.wideReads === 0, "cut read: its read-in-progress mark cleared by the read's own transaction; bytes trusted");
  await stop(c0);
  // (the crash gate: bytes stored longer than their metadata, and the read's transaction cut right after the value
  // is read, before it marks or commits anything, as a page killed there would be)
  const f = await w.create("/after-cut.bin", { content: bytes(300, 92) });
  await new Promise((ok, no) => { const tx = w.ws.transaction("fileBytes", "readwrite"); tx.objectStore("fileBytes").put(bytes(3000, 93), f.fid); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  let cuts = 0;
  // (only this file's read: a client of an earlier case still finishing a read never takes the cut)
  W.PINS.cutAfterRead = (rec) => { if (rec.id !== f.fid) return; cuts++; W.PINS.cutAfterRead = null; throw new Error("cut (test)"); };
  const c = client(w);
  check(await until(() => cuts === 1), "cut read: the read cut after its value was materialized");
  await sleep(300);
  const reading = await metaGet(w.ws, "sync:bytes-reading");
  check(reading?.dseq !== undefined && (await metaGet(w.ws, `sync:${nsOf(c)}:mismatch:${String(reading?.dseq).padStart(16, "0")}`)) === undefined, "cut read: …its transaction aborted whole: nothing marked but the read-in-progress mark made before it: " + J(reading));
  await stop(c);
  // (the next page: the cut read's mark taken as untrusted bytes, durably, before any read)
  const c2 = client(w);
  check(await until(() => settled(w, c2), 15_000), "cut read: the next start decides it");
  check((await metaGet(w.ws, "sync:bytes-untrusted")) !== undefined && (await metaGet(w.ws, "sync:bytes-reading")) === undefined && c2.stats.wideReads >= 1 && c2.stats.mismatches === 1, "cut read: …the bytes untrusted, durably, and the value read again only under the largest reservation: " + J({ wide: c2.stats.wideReads, mismatches: c2.stats.mismatches }));
  await stop(c2);
}


async function restUnderAcks() {
  // (the correctness review's narrowed CORR-PR58-4: acks keep coming during a replay's rest; the rest still ends when it first said)
  await account();
  const w = await fresh();
  const keep = { ...W.CLIENT };
  Object.assign(W.CLIENT, { replayPages: 1, replayRestMs: 60_000 });
  const clock = fakeClock();
  const c = client(w, { clock });
  try {
    check(await until(() => settled(w, c)), "rest under acks: synced");
    await otherOps(1800);
    await w.mkdir("/far");
    check(await until(async () => (await all(w.ws, "outbox")).some((r) => r.accepted !== undefined) && c.debug().wakes >= 1), "rest under acks: /far accepted, its echo past the slice: a rest");
    const t0 = clock.now();
    // (an edit, so an ack, every 10 s through the rest)
    for (let k = 1; k <= 5; k++) {
      await clock.advance(10_000);
      await w.mkdir(`/during${k}`);
      await until(async () => (await all(w.ws, "outbox")).filter((r) => r.accepted !== undefined).length === k + 1);
    }
    await c.conn.chain;
    check(c.stats.pulls === 0, "rest under acks: five acks during the rest pull nothing: " + c.stats.pulls);
    await clock.advance(t0 + 60_000 - clock.now());
    check(await until(() => c.stats.pulls === 1), "rest under acks: the slice resumes at the first rest's end (60 s), not pushed back: " + J({ pulls: c.stats.pulls, at: clock.now() - t0 }));
    // (then another rest (1 page a slice), and on to the echoes)
    await armed(c, "replay");
    await clock.advance(60_000);
    check(await until(() => c.stats.pulls === 2), "rest under acks: the next slice a rest later");
    for (let i = 0; i < 3 && !(await settled(w, c)); i++) await clock.advance(60_000);
    check(await until(() => settled(w, c)), "rest under acks: every echo seen, every record confirmed, on one connection: " + J({ pulls: c.stats.pulls, connects: c.stats.connects }));
    check(c.stats.connects === 1, "rest under acks: no restart");
  } finally {
    Object.assign(W.CLIENT, keep);
    await stop(c);
  }
}


// ---- step 4

async function refusalAtomic() {
  // (D7: a refusal removes its record and records the rebuild's obligation in one transaction: cut at each of
  // acked's points, a reload finds the record still undecided and no flag, or neither record nor missing flag)
  const w = await fresh();
  const NS = "c".repeat(64) + ":1:" + w.device;
  let points = 0, ok = true;
  for (let at = 100; at < 110; at++) {
    const lease = await W.switchTo(w, NS), ob = new W.Outbox(w, lease);
    if ((await ob.status()).scanned === undefined) await ob.begin(await w.lastSeq());
    await w.mkdir(`/r${at}`);
    await ob.scan();
    const rec = (await ob.records()).find((r) => r.accepted === undefined);
    await new Promise((res, no) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").delete(`sync:${NS}:rebuild`); tx.oncomplete = res; tx.onerror = () => no(tx.error); });
    let cut = false;
    W.OUTBOX.cut = (n) => { if (n === at) { cut = true; throw new Error("cut (test)"); } };
    try { await ob.acked([{ dseq: rec.dseq, code: "forbidden" }]); } catch {}
    W.OUTBOX.cut = null;
    const still = (await ob.records()).some((r) => r.dseq === rec.dseq);
    const flag = await metaGet(w.ws, `sync:${NS}:rebuild`);
    if (cut) points++;
    // (cut: nothing of it, the record kept, no flag; not cut (past the last point): both)
    if (cut ? !(still && flag === undefined) : !(!still && flag?.why === "refused")) ok = false;
    if (!cut) {
      // (once more without a cut: removed and flagged together; and the flag isn't lowered from a stronger reason)
      await new Promise((res, no) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put({ why: "diverged" }, `sync:${NS}:rebuild`); tx.oncomplete = res; tx.onerror = () => no(tx.error); });
      await w.mkdir(`/r-strong`);
      await ob.scan();
      const r2 = (await ob.records()).find((r) => r.accepted === undefined);
      await ob.acked([{ dseq: r2.dseq, code: "forbidden" }]);
      if ((await metaGet(w.ws, `sync:${NS}:rebuild`))?.why !== "diverged") ok = false;
      break;
    }
  }
  check(ok && points >= 2, "refusal atomic (D7): cut at each of acked's " + points + " points, the record stays undecided with no flag; past them, it is removed and the rebuild flagged in one transaction; a stronger reason is kept");
}

// ---- step 4: the confirmed index and its view, live notices (D8), idle discovery (D8b)

/** A client with the confirmed index (step 4's onIndex). */
async function liveCheck() {
  // (the liveness check: A's socket goes dead without a close (the front's `dead`: nothing passes either way), B changes
  // something; A catches up once the page is shown again, or by the periodic check while visible, and never while
  // hidden; a live socket is never replaced; one check at a time)
  const clock = fakeClock();
  const fid = () => "/c-" + Math.random().toString(36).slice(2, 8) + ".txt";
  // (A connected and settled, its socket then dead; B, connected after, makes `p`; how long until A has it)
  const round = async (a, ca, b, p) => {
    check(await until(() => settled(a, ca), 20_000), "live: A settled");
    await ctl("dead");
    const cb = viewClient(b);
    try {
      check(await until(() => settled(b, cb), 20_000), "live: B settled");
      await b.create(p, { content: "x" });
      check(await until(() => settled(b, cb), 20_000), "live: B's change up");
    } finally {
      await stop(cb);
    }
  };
  const has = (w, p, ms) => until(async () => !!(await w.stat(p)), ms);
  // (a front without the `dead` control (one made before it): said, not failed)
  const probe = await ctl("dead").catch(() => null);
  if (typeof probe?.dead !== "number") return void check(true, "skipped: liveCheck, this front has no `dead` control");
  const probeDead = async (c) => {
    await armed(c, "live");
    await clock.advance(W.CLIENT.liveMs);
  };
  let ca;
  try {
    // (1) shown again: one check failed, one reconnect
    await account();
    let a = await fresh(), b = await fresh();
    ca = viewClient(a, { clock, live: true });
    let p = fid();
    await round(a, ca, b, p);
    const c0 = ca.stats.connects, f0 = ca.stats.liveFails;
    await clock.advance(1500);
    check(!(await a.stat(p)), "live: a dead socket: A doesn't have it by itself");
    document.dispatchEvent(new Event("visibilitychange"));
    await probeDead(ca);
    const ok1 = await has(a, p, 5000);
    check(ok1 && ca.stats.liveFails === f0 + 1 && ca.stats.connects === c0 + 1, "live: shown again: caught up, one check failed, one reconnect: " + J({ fails: ca.stats.liveFails - f0, connects: ca.stats.connects - c0 }));
    // (a live socket: checks pass, nothing replaced, however often asked; one check at a time)
    await clock.advance(1);
    const n0 = ca.stats.liveChecks, c1 = ca.stats.connects;
    for (let i = 0; i < 5; i++) { document.dispatchEvent(new Event("visibilitychange")); dispatchEvent(new Event("focus")); }
    await armed(ca, "live");
    if (!(await until(() => ca.conn.heard === clock.now()))) throw new Error("live pull not answered");
    await clock.advance(W.CLIENT.liveMs);
    check(ca.stats.liveChecks - n0 >= 1 && ca.stats.liveChecks - n0 <= 2 && ca.stats.liveFails === f0 + 1 && ca.stats.connects === c1, "live: a live socket checked (once per check at most), never replaced: " + J({ checks: ca.stats.liveChecks - n0, fails: ca.stats.liveFails - f0, connects: ca.stats.connects - c1, state: ca.status.state, reason: ca.status.reason, ends: ca.stats.ends }));
    await stop(ca);
    // (2) the periodic check while visible: caught up with nothing shown or focused
    a = await fresh();
    ca = viewClient(a, { clock, live: true });
    p = fid();
    await round(a, ca, b, p);
    await clock.advance(W.CLIENT.liveEveryMs);
    await probeDead(ca);
    check(await has(a, p, 5000), "live: visible, nothing done: the periodic check catches up");
    await stop(ca);
    // (3) hidden: no periodic check; shown: caught up
    let back = null;
    const net = { online: () => true, onBack: (f) => { back = f; return () => { back = null; }; }, visible: () => false };
    a = await fresh();
    ca = viewClient(a, { clock, live: true, net });
    p = fid();
    await round(a, ca, b, p);
    const h0 = ca.stats.liveChecks;
    await clock.advance(W.CLIENT.liveEveryMs + W.CLIENT.liveMs);
    await ca.conn.chain;
    check(!(await a.stat(p)) && ca.stats.liveChecks === h0, "live: hidden: no periodic check, not caught up: " + J({ checks: ca.stats.liveChecks - h0 }));
    net.visible = () => true;
    back?.();
    await probeDead(ca);
    check(await has(a, p, 5000), "live: …then shown: caught up");
  } finally {
    if (ca) await stop(ca);
  }
}

/** A page that is hidden, online, and never shown again: no liveness checks of its own. */
const HIDDEN = { online: () => true, onBack: () => () => {}, visible: () => false };
const viewClient = (w, opts = {}) => client(w, { onIndex: W.confirmedIndex(w), ...opts });

async function echoNoCopy() {
  // (C3's first test: a local create, then its echo: confirmed, applied to the index, and no `x (2)`)
  await account();
  const w = await fresh();
  const c = viewClient(w);
  try {
    check(await until(() => settled(w, c)), "echo, no copy: synced");
    const f = await w.create("/x.txt", { content: "x" });
    check(await until(async () => (await settled(w, c)) && (await W.cursorOf(w, nsOf(c))) > 0), "echo, no copy: decided, and the durable cursor past its echo");
    const list = await w.list("/");
    check(list.filter((e) => e.path.startsWith("/x")).length === 1 && (await w.stat("/x.txt"))?.fid === f.fid, "echo, no copy: one /x.txt, the same file: " + J(list.map((e) => e.path)));
    const conf = await W.confirmedEntry(w, nsOf(c), f.fid);
    check(conf?.path === "/x.txt" && conf.sha256 === f.sha256, "echo, no copy: in the confirmed index: " + J(conf));
    check((await w.ops()).filter((o) => o.origin === "server").length === 0, "echo, no copy: nothing logged from the server (the view had it already)");
  } finally {
    await stop(c);
  }
}

async function liveNotice() {
  // (D8, plan-sync-index-changed r1 test 7, the notice injected by the front: another device's create appears within
  // 1 s, with no reconnect and no edit here; without a notice, nothing is pulled)
  await account();
  const w = await fresh();
  const c = viewClient(w);
  try {
    check(await until(() => settled(w, c)), "live notice: synced");
    const pulls = c.stats.pulls;
    const r = await otherSends([{ dseq: 1, t: Date.now(), by: "person", op: "mkdir", path: "/theirs", kind: "folder", fid: "00000000000000a1" }]);
    const head = r.ack.ops[0].seq;
    await sleep(500);
    check(!(await w.stat("/theirs")) && c.stats.pulls === pulls, "live notice: no notice, nothing pulled yet");
    const t0 = Date.now();
    await ctl("notice", { head });
    check(await until(async () => (await w.stat("/theirs"))?.fid === "00000000000000a1", 1_000), "live notice: the other device's folder here within 1 s: " + (Date.now() - t0) + " ms");
    check(c.stats.connects === 1 && c.stats.pulls === pulls + 1, "live notice: by one pull, on the same connection: " + J({ pulls: c.stats.pulls, connects: c.stats.connects }));
    // (a notice that isn't a safe integer, or isn't past the cursor: nothing)
    await ctl("notice", { head: "9" });
    await ctl("notice", { head });
    await sleep(300);
    check(c.stats.pulls === pulls + 1, "live notice: a malformed or old head moves nothing");
  } finally {
    await stop(c);
  }
}

async function noticeFlood() {
  // (plan-sync-index-changed r1 test 8: 1,000 notices in a second pull only at the bucket's pace, never two at once)
  await account();
  const w = await fresh();
  const keep = { ...W.CLIENT };
  Object.assign(W.CLIENT, { pullBurst: 1, pullsPerSecond: 0.1 });
  const clock = fakeClock();
  const c = viewClient(w, { clock });
  try {
    check(await until(() => settled(w, c)), "notice flood: synced");
    await otherOps(5, 0, "f");
    const head = (await serverOps(w)).all.at(-1).seq;
    const pulls = c.stats.pulls;
    await ctl("notice", { head, times: 1000 });
    await sleep(800);
    check(c.stats.pulls - pulls <= 1 && c.debug().inflight <= 1, "notice flood: at most one pull for 1,000 notices (a token each 10 s): " + J({ pulls: c.stats.pulls - pulls, inflight: c.debug().inflight }));
    check(await until(async () => !!(await w.stat("/f4"))), "notice flood: …and that pull brings the ops");
  } finally {
    Object.assign(W.CLIENT, keep);
    await stop(c);
  }
}

async function idleMidPage() {
  // (a timer's pull while a page is being applied: the page clears `pulling` before it moves the cursor, so a pull asked
  // then, from the old cursor, would be answered with ops the cursor has passed and end the connection.  The timers'
  // pulls run on the message chain, after the page: the idle pull's wake fired mid-page leaves one connection)
  await account();
  const w = await fresh();
  const clock = fakeClock();
  const base = W.confirmedIndex(w);
  let hold = null, entered = false;
  const onIndex = async (page) => { if (hold) { entered = true; await hold.wait; } return base(page); };
  const c = viewClient(w, { clock, net: HIDDEN, onIndex });
  try {
    check(await until(() => settled(w, c)), "idle mid-page: synced");
    await otherOps(10, 0, "m");
    let release;
    hold = { wait: new Promise((r) => { release = r; }) };
    await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq });
    check(await until(() => entered, 10_000), "idle mid-page: a page is being applied (held)");
    const pulls = c.stats.pulls;
    await clock.advance(W.CLIENT.idlePullMs + 1000);
    hold = null;
    release();
    check(await until(async () => !!(await w.stat("/m9")), 10_000), "idle mid-page: the page applied");
    await c.conn.chain;
    if (!(await until(() => c.debug().inflight === 0 && c.status.state === "synced"))) throw new Error("pull did not settle");
    check(!c.stats.ends.closed && c.stats.connects === 1 && c.status.state === "synced", "idle mid-page: the idle pull waited for the page; the same connection: " + J({ ends: c.stats.ends, connects: c.stats.connects, pulls: c.stats.pulls - pulls, state: c.status.state }));
  } finally {
    await stop(c);
  }
}

async function indexRetryMidPage() {
  // (the index timer's retry, set by the server's refusal of a pull, fired while a page the server sent is being
  // applied: the pull waits for the page (on the message chain); the same connection, no close)
  await account();
  const w = await fresh();
  const clock = fakeClock();
  const base = W.confirmedIndex(w);
  let hold = null, entered = false;
  const onIndex = async (page) => { if (hold) { entered = true; await hold.wait; } return base(page); };
  const c = viewClient(w, { clock, net: HIDDEN, onIndex });
  try {
    check(await until(() => settled(w, c)), "index retry mid-page: synced");
    await otherOps(5, 0, "q");
    const { all, rows } = await serverOps(w);
    const head = all.at(-1).seq;
    // (the next pull refused for a while: the index timer set, its retry a wake-up)
    await ctl("set", { set: { fakePull: [{ code: "rate", detail: { message: "faked", retry_after: 4000 } }] } });
    await ctl("notice", { head });
    await armed(c, "index");
    check(await until(() => c.debug().inflight === 0 && c.debug().wakes > 0, 5000), "index retry mid-page: the pull refused, its retry set: " + J(c.debug()));
    // (a page of those ops, pushed by the server, held while it is applied; the retry's time comes meanwhile)
    let release;
    hold = { wait: new Promise((r) => { release = r; }) };
    await ctl("frame", { frame: { t: "index", ops: rows.filter((_, i) => /^\/q\d$/.test(all[i].path)), more: false } });
    check(await until(() => entered, 10_000), "index retry mid-page: a page is being applied (held)");
    await clock.advance(5000);
    hold = null;
    release();
    check(await until(async () => !!(await w.stat("/q4")), 10_000), "index retry mid-page: the page applied");
    await c.conn.chain;
    if (!(await until(() => c.debug().inflight === 0 && c.status.state === "synced"))) throw new Error("pull did not settle");
    check(!c.stats.ends.closed && c.stats.connects === 1 && c.status.state === "synced", "index retry mid-page: the retry's pull waited for the page; the same connection: " + J({ ends: c.stats.ends, connects: c.stats.connects, state: c.status.state }));
  } finally {
    await stop(c);
  }
}

async function liveSlowPage() {
  // (a liveness check asked while a page is being applied for longer than the check's deadline: the check begins when
  // the page is done, its deadline from then; the live connection is kept)
  const clock = fakeClock();
  await account();
  const w = await fresh();
  const base = W.confirmedIndex(w);
  let hold = null, entered = false;
  const onIndex = async (page) => { if (hold) { entered = true; await hold.wait; } return base(page); };
  const c = viewClient(w, { clock, onIndex });
  try {
    check(await until(() => settled(w, c)), "slow page: synced");
    await otherOps(5, 0, "s");
    let release;
    hold = { wait: new Promise((r) => { release = r; }) };
    await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq });
    check(await until(() => entered, 10_000), "slow page: a page is being applied (held)");
    const f0 = c.stats.liveFails, k0 = c.stats.liveChecks;
    document.dispatchEvent(new Event("visibilitychange"));
    await clock.advance(3 * W.CLIENT.liveMs);
    check(c.stats.liveChecks === k0, "slow page: no probe started during the held page");
    hold = null;
    release();
    check(await until(async () => !!(await w.stat("/s4")), 10_000), "slow page: the page applied");
    await armed(c, "live");
    if (!(await until(() => c.conn.heard === clock.now()))) throw new Error("live pull not answered");
    await clock.advance(W.CLIENT.liveMs);
    check(c.stats.liveChecks - k0 === 1 && c.stats.liveFails === f0 && !c.stats.ends.stale && c.stats.connects === 1, "slow page: the check asked mid-page ran after it, with its own deadline; the live connection kept: " + J({ checks: c.stats.liveChecks - k0, fails: c.stats.liveFails - f0, ends: c.stats.ends, connects: c.stats.connects }));
  } finally {
    await stop(c);
  }
}

async function idleDiscovery() {
  // (D8b r2: the only notice dropped; the ops arrive at the 5-minute idle pull, every page of a log longer than one
  // page, with no edit and no reconnect, and no pull before it)
  await account();
  const w = await fresh();
  const clock = fakeClock();
  // (a hidden page: no periodic liveness check (a visible one pulls every CLIENT.liveEveryMs of silence, liveCheck),
  // so the idle pull is the only one)
  const c = viewClient(w, { clock, net: HIDDEN });
  try {
    check(await until(() => settled(w, c)), "idle discovery: synced");
    await otherOps(1500, 0, "i");
    const pulls = c.stats.pulls;
    await clock.advance(W.CLIENT.idlePullMs - 1000);
    await c.conn.chain;
    check(c.stats.pulls === pulls && !(await w.stat("/i0")), "idle discovery: nothing pulled before the 5 minutes: " + (c.stats.pulls - pulls));
    await clock.advance(1000);
    check(await until(async () => !!(await w.stat("/i1499")), 20_000), "idle discovery: at 5 minutes, every op of a two-page log here");
    check(c.stats.pulls - pulls === 2 && c.stats.connects === 1, "idle discovery: two pulls (two pages), the same connection: " + J({ pulls: c.stats.pulls - pulls, connects: c.stats.connects }));
    const listed = (await w.list("/")).filter((e) => /^\/i\d+$/.test(e.path)).length;
    check(listed === 1500, "idle discovery: all 1,500 folders listed: " + listed);
    await c.conn.chain;
    check(c.stats.pulls - pulls === 2, "idle discovery: …then idle again (no further pull until the next 5 minutes)");
  } finally {
    await stop(c);
  }
}

// ---- step 4: downloads (C5, L1, L2, D9)

/** Two devices of one account in this page, each with its own workspace and the confirmed index. */
async function twoDevices(optsB = {}) {
  await account();
  const a = await fresh(), b = await fresh();
  const ca = viewClient(a), cb = viewClient(b, optsB);
  if (!(await until(() => settled(a, ca))) || !(await until(() => settled(b, cb)))) throw new Error("two devices: not synced");
  return { a, b, ca, cb };
}
const sameBytes = (x, y) => x && y && x.length === y.length && x.every((v, i) => v === y[i]);
/** B's entry for A's file `p` listed (remote), via a notice (no waiting for the idle pull). */
async function seen(b, cb, p) {
  for (let i = 0; i < 50 && !(await b.stat(p)); i++) {
    const head = (await serverOps(b)).all.at(-1)?.seq ?? 0;
    await ctl("notice", { head });
    await sleep(100);
  }
  return b.stat(p);
}

async function downloadBasic() {
  const { a, b, ca, cb } = await twoDevices();
  try {
    const data = bytes(70_000, 7);
    await a.create("/doc.bin", { content: data });
    check(await until(() => settled(a, ca)), "download: A's file up");
    const e = await seen(b, cb, "/doc.bin");
    check(e?.size === 70_000 && e.sha256 === (await a.stat("/doc.bin")).sha256, "download: B lists it (remote until fetched): " + J(e && { remote: e.remote, size: e.size }));
    check(await until(async () => { const x = await b.stat("/doc.bin"); return x && !x.remote; }), "download: …then has its bytes (installed)");
    check(sameBytes(await b.contents(await b.stat("/doc.bin")), data), "download: the same bytes as A's");
    check(cb.stats.urls === 1 && cb.stats.installed === 1, "download: one URL asked for, one install: " + J({ urls: cb.stats.urls, installed: cb.stats.installed }));
    check((await b.stat("/doc.bin")).fetch === undefined, "download: no longer queued (its fetch cleared)");
    // (then A writes it again: B's copy follows)
    const data2 = bytes(5_000, 9);
    await a.write("/doc.bin", data2);
    check(await until(() => settled(a, ca)), "download: A's write up");
    for (let i = 0; i < 50; i++) { const x = await b.stat("/doc.bin"); if (x && x.sha256 !== e.sha256 && !x.remote) break; await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq }); await sleep(100); }
    check(sameBytes(await b.contents(await b.stat("/doc.bin")), data2), "download: a remote write's bytes installed in turn");
  } finally {
    await stop(ca);
    await stop(cb);
  }
}

async function downloadChecks() {
  // (D9: Content-Length missing, malformed, different; a body longer than declared; a size past the cap: each fails
  // its item under the retry timer and is never installed; then the real answer installs)
  let mode = null;
  const real = window.fetch.bind(window);
  const fakeFetch = async (url, init) => {
    const r = await real(url, init);
    const m = mode;
    if (!m || !r.ok || !String(r.url).includes("/__files/")) return r;
    mode = null;
    const body = new Uint8Array(await r.arrayBuffer());
    const headers = { "content-type": "application/octet-stream" };
    // (a made Response keeps the real one's url and redirected, as the browser's own would)
    const as = (x) => Object.defineProperties(x, { url: { value: r.url }, redirected: { value: r.redirected } });
    if (m === "missing") return as(new Response(body, { headers }));
    if (m === "malformed") return as(new Response(body, { headers: { ...headers, "content-length": "0" + body.length } }));
    if (m === "different") return as(new Response(body, { headers: { ...headers, "content-length": String(body.length + 1) } }));
    if (m === "longer") { const more = new Uint8Array(body.length + 1); more.set(body); return as(new Response(more, { headers: { ...headers, "content-length": String(body.length) } })); }
    return r;
  };
  // (the clock from now: a signed URL's expiry is the server's wall clock, 5 minutes on)
  const clock = fakeClock(Date.now());
  const { a, b, ca, cb } = await twoDevices({ fetch: fakeFetch, clock });
  try {
    for (const [i, m] of ["missing", "malformed", "different", "longer"].entries()) {
      mode = m;
      const p = `/c-${m}.bin`, data = bytes(3000, m.length);
      const failed = cb.stats.fetchFailed;
      await a.create(p, { content: data });
      check(await until(() => settled(a, ca)), `download checks (${m}): up`);
      await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq });
      // fetchFail counts and notes the failure before it persists the backoff and arms the wake.
      // Move only to that wake, once the failed queue has returned and can be kicked again.
      const due = clock.now() + W.CLIENT.backoff.min;
      check(await until(() => cb.stats.fetchFailed === failed + 1), `download checks (${m}): the item failed: ` + cb.stats.fetchFailed);
      check(await until(() => !cb.fetching && cb.wakes.get("fetch")?.at === due && clock.nextAt() === due), `download checks (${m}): retry armed for the first backoff`);
      const entry = await b.stat(p);
      check(entry?.remote === true && cb.stats.installed === i, `download checks (${m}): not installed`);
      // (B5: the failure said on the file's row, never "on another device" in silence)
      check(typeof entry?.fetchFailed?.why === "string" && !entry.fetchFailed.final, `download checks (${m}): the failure noted on its entry, to be tried again: ` + J(entry?.fetchFailed));
      check(clock.fireNext(due), `download checks (${m}): retry timer fired`);
      check(await until(async () => {
        const file = await b.stat(p);
        return file && file.remote === undefined && !cb.fetching && cb.stats.installed === i + 1 && sameBytes(await b.contents(file), data);
      }), `download checks (${m}): the retry, after its timer, installs the real bytes`);
      check((await b.stat(p))?.fetchFailed === undefined, `download checks (${m}): …and the note is gone`);
    }
    check(cb.stats.urls === 4, "download checks: each item's signed URL asked for once, reused for its retry: " + cb.stats.urls);
    // (a size past the cap: never reserved or asked for; set apart, listed)
    const ns = nsOf(cb);
    const big = { fid: "00000000000000b1", sha256: "e".repeat(64), size: 95 * 2 ** 20 + 1, rev: 0 };
    await new Promise((res, no) => { const tx = b.ws.transaction("entries", "readwrite"); tx.objectStore("entries").put({ path: "/big.bin", kind: "file", ref: "/big.bin", created: 1, updated: 1, size: big.size, rev: 0, fid: big.fid, ident: big.fid, migrated: true, sha256: big.sha256, fetch: big.sha256, remote: true, nkey: "/\u0000big.bin" }); tx.oncomplete = res; tx.onerror = () => no(tx.error); });
    const urls = cb.stats.urls;
    await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq + 1 });
    check(await until(async () => (await metaGet(b.ws, `sync:${ns}:fetchFinal:${big.fid}`))?.why === "too large to sync" && (await b.stat("/big.bin")).fetch === undefined && (await b.stat("/big.bin")).remote), "download checks: a size past 95 MiB set apart, too large to sync (listed, still remote)");
    check((await b.stat("/big.bin")).fetchFailed?.final === true && (await b.stat("/big.bin")).fetchFailed.why === "too large to sync", "download checks: …said on its entry (final): " + J((await b.stat("/big.bin")).fetchFailed));
    check(cb.stats.urls === urls, "download checks: …with no URL asked for");
  } finally {
    await stop(ca);
    await stop(cb);
  }
}

async function downloadRestart() {
  // (#22869: a start of the queue asked for while it runs isn't lost: a reconnect while a download is held, whose run
  // then ends with its connection)
  const { a, b, ca, cb } = await twoDevices();
  try {
    await ctl("set", { set: { holdGet: true } });
    await a.create("/k.bin", { content: bytes(2000, 1) });
    check(await until(() => settled(a, ca)), "download restart: up");
    await seen(b, cb, "/k.bin");
    check(await until(async () => (await ctl("log")).http.filter((h) => h.files).length >= 1), "download restart: a GET held");
    const was = cb.stats.connects;
    await ctl("closeAll");
    check(await until(() => cb.stats.connects > was && cb.status.state === "synced", 20_000), "download restart: reconnected: " + J(cb.status));
    await sleep(300);
    await ctl("set", { set: { holdGet: false } });
    await ctl("release");
    check(await until(async () => !(await b.stat("/k.bin")).remote, 15_000), "download restart: the file still comes down, with nothing else to start the queue: " + J(await b.stat("/k.bin")));
  } finally {
    await ctl("set", { set: { holdGet: false } });
    await ctl("release");
    await stop(ca);
    await stop(cb);
  }
}

/** B with its downloads in the test's hand: each request for a file waits in `asked` until `go(i, answer)`: a Response,
 * or none for the server's own. */
async function heldDownloads(clock) {
  const asked = [], most = { n: 0 };
  let open = 0;
  const fetchB = async (url, init) => {
    if (!String(url).includes("/api/sync/v1/blob/")) return fetch(url, init);
    most.n = Math.max(most.n, ++open);
    try {
      const r = await new Promise((ok) => asked.push({ sha: String(url).split("/").at(-1), go: ok }));
      return r ?? (await fetch(url, init));
    } finally { open--; }
  };
  const t = await twoDevices({ clock, fetch: fetchB });
  /** /<name>1.bin … /<name>n.bin made on A and listed on B, then asked for in one run of B's queue. */
  const oneRun = async (name, n) => {
    t.cb.fetching = true;
    for (let i = 1; i <= n; i++) await t.a.create(`/${name}${i}.bin`, { content: bytes(1000, i) });
    const up = await until(() => settled(t.a, t.ca));
    await seen(t.b, t.cb, `/${name}${n}.bin`);
    t.cb.fetching = t.cb.fetchAgain = false;
    t.cb.fetchKick(t.cb.conn);
    return up && (await until(() => asked.length === n));
  };
  return { ...t, asked, most, oneRun, go: (i, r) => asked[i].go(r) };
}
const refused = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function downloadWaitKept() {
  // (#22869, L3: two downloads at once, one refused with a wait: the other's success, and a start of the queue asked for
  // meanwhile, leave the wait as it is; at its end the file comes down with nothing else to start the queue.  The same
  // for the read budget's pause)
  for (const [status, body, wake] of [[503, { error: "busy", retry_after: 10_000 }, "fetch"], [429, { error: "rate", retry_after: 10_000 }, "fetchPause"]]) for (const again of [true, false]) {
    const what = `download wait (${status}${again ? ", another page meanwhile" : ""})`;
    const clock = fakeClock();
    const { b, ca, cb, asked, oneRun, go } = await heldDownloads(clock), n = 2;
    try {
      check(await oneRun("w", 2), `${what}: two asked for at once`);
      if (again) cb.fetchKick(cb.conn);
      go(0, refused(status, body));
      check(await until(() => cb.wakes.has(wake)), `${what}: the wait set`);
      go(1);
      check(await until(() => !cb.fetching && cb.stats.installed >= 1), `${what}: the other came down`);
      await sleep(100);
      check(asked.length === n && cb.wakes.has(wake), `${what}: not asked again early, and the wait stands: ` + J([asked.length, n, [...cb.wakes.keys()]]));
      await clock.advance(9_000);
      await sleep(50);
      check(asked.length === n, `${what}: nothing asked before its end`);
      await clock.advance(1_001);
      check(await until(() => asked.length > n), `${what}: asked again at its end`);
      check(await until(async () => { for (let i = n; i < asked.length; i++) go(i); return !(await b.stat("/w1.bin")).remote && !(await b.stat("/w2.bin")).remote; }), `${what}: both are here`);
    } finally {
      for (const x of asked) x.go();
      await stop(ca);
      await stop(cb);
    }
  }
}

async function downloadStoreFails() {
  // (#22869, L2: four downloads at once, a fifth file listed meanwhile, one's storing fails: the queue doesn't start over
  // beside the three still open; the failed one is tried again under the timer)
  const clock = fakeClock();
  const { a, b, ca, cb, asked, most, oneRun, go } = await heldDownloads(clock);
  try {
    check(await oneRun("f", 4), "download store: four asked for at once");
    await a.create("/f5.bin", { content: bytes(1000, 5) });
    await until(() => settled(a, ca));
    await seen(b, cb, "/f5.bin");
    const own = IDBDatabase.prototype.transaction;
    let failed = 0;
    b.ws.transaction = function (stores, ...more) {
      const tx = own.call(this, stores, ...more);
      // (the download's own write: the outbox's scan and the view write there too, with the pins)
      if (!failed && more[0] === "readwrite" && [].concat(stores).includes("fileBytes") && !stores.includes("pins")) { failed++; tx.abort(); }
      return tx;
    };
    go(0);
    check(await until(() => failed === 1 && cb.stats.fetchFailed === 1), "download store: one couldn't be stored: " + J([failed, cb.stats.fetchFailed]));
    await sleep(200);
    check(asked.length === 4 && most.n === 4, "download store: no second run beside the three open: " + J([asked.length, most.n]));
    for (let i = 1; i < 4; i++) go(i);
    check(await until(() => !cb.fetching), "download store: the run ended with its lanes");
    await armed(cb, "fetch");
    await clock.advance(2_000);
    const all = async () => { for (const x of asked.slice(4)) x.go(); for (let i = 1; i <= 5; i++) if ((await b.stat(`/f${i}.bin`)).remote) return false; return true; };
    check(await until(all), "download store: all five are here after the wait");
    check(most.n <= 4 && asked.length === 6, "download store: four at once at most, each asked for once but the failed one: " + J([most.n, asked.length]));
  } finally {
    delete b.ws.transaction;
    for (const x of asked) x.go();
    await stop(ca);
    await stop(cb);
  }
}

async function downloadStale() {
  // (C5, a GET held open: a local overwrite meanwhile: the fetched bytes are discarded, the local ones kept; a rename
  // meanwhile: installed at the new path)
  const { a, b, ca, cb } = await twoDevices();
  const installed = [];
  const unwatch = b.watch((c) => { if (c.installed) installed.push(c.installed); });
  try {
    await ctl("set", { set: { holdGet: true } });
    await a.create("/s.bin", { content: bytes(2000, 1) });
    await a.create("/r.bin", { content: bytes(2000, 2) });
    check(await until(() => settled(a, ca)), "download stale: up");
    await seen(b, cb, "/r.bin");
    check(await until(async () => (await ctl("log")).http.filter((h) => h.files).length >= 1), "download stale: a GET held");
    const mine = bytes(10, 3);
    await b.write("/s.bin", mine);
    await b.rename("/r.bin", "/r2.bin");
    await ctl("set", { set: { holdGet: false } });
    await ctl("release");
    check(await until(async () => cb.stats.installed + cb.stats.stale >= 2, 10_000), "download stale: both fetches answered: " + J({ installed: cb.stats.installed, stale: cb.stats.stale }));
    check(sameBytes(await b.contents(await b.stat("/s.bin")), mine) && !(await b.stat("/s.bin")).remote, "download stale: the local overwrite kept; the download discarded");
    check(cb.stats.stale === 1 && sameBytes(await b.contents(await b.stat("/r2.bin")), bytes(2000, 2)), "download stale: the renamed one installed at its new path");
    check(J(installed) === '["/r2.bin"]', "download stale: watchers see only the installed bytes, at their new path: " + J(installed));
  } finally {
    unwatch();
    await ctl("set", { set: { holdGet: false } });
    await ctl("release");
    await stop(ca);
    await stop(cb);
  }
}

async function downloadBudget() {
  // (L1: a 429 on asking for a URL pauses the whole queue, durably, until retry_after; nothing asked meanwhile)
  const clock = fakeClock();
  const keep = { ...W.CLIENT };
  // (one lane: the 429 is the first URL asked for, nothing else in flight beside it)
  W.CLIENT.downloadsAtOnce = 1;
  const { a, b, ca, cb } = await twoDevices({ clock });
  try {
    await ctl("set", { set: { fakeHttp: [{ method: "GET", path: "/api/sync/v1/blob/", status: 429, body: { error: "rate", retry_after: 600_000 }, times: 1 }] } });
    await a.create("/q1.bin", { content: bytes(1000, 1) });
    await a.create("/q2.bin", { content: bytes(1000, 2) });
    check(await until(() => settled(a, ca)), "download budget: up");
    await seen(b, cb, "/q2.bin");
    const ns = nsOf(cb);
    check(await until(async () => (await metaGet(b.ws, `sync:${ns}:fetchPause`))?.until > clock.now()), "download budget: the queue paused, durably");
    const asked = cb.stats.urls;
    if (!(await until(() => !cb.fetching))) throw new Error("download queue still running");
    await clock.advance(300_000);
    await armed(cb, "fetchPause");
    check(cb.stats.urls === asked && (await b.stat("/q1.bin")).remote && (await b.stat("/q2.bin")).remote, "download budget: nothing asked during the pause: " + J({ asked, urls: cb.stats.urls, installed: cb.stats.installed }));
    await clock.advance(300_001);
    check(await until(async () => !(await b.stat("/q1.bin")).remote && !(await b.stat("/q2.bin")).remote), "download budget: resumed at its end; both installed: " + J({ urls: cb.stats.urls, installed: cb.stats.installed, failed: cb.stats.fetchFailed, debug: cb.debug() }));
  } finally {
    Object.assign(W.CLIENT, keep);
    await stop(ca);
    await stop(cb);
  }
}

async function downloadStale2() {
  // (C5, the rest, each with the GET held open: a newer remote write (the older fetch discarded, the newer one
  // installed); Trash (installed into the trashed entry); a remove and a new file at the same path (the new one's
  // bytes its own, the removed one's installed in Trash))
  const { a, b, ca, cb } = await twoDevices();
  try {
    await ctl("set", { set: { holdGet: true } });
    await a.create("/n.bin", { content: bytes(1500, 1) });
    await a.create("/t.bin", { content: bytes(1500, 2) });
    await a.create("/p.bin", { content: bytes(1500, 3) });
    check(await until(() => settled(a, ca)), "download stale 2: up");
    await seen(b, cb, "/p.bin");
    check(await until(async () => (await ctl("log")).http.filter((h) => h.files).length >= 1), "download stale 2: a GET held");
    const newest = bytes(1600, 4);
    await a.write("/n.bin", newest);
    check(await until(() => settled(a, ca)), "download stale 2: A's newer write up");
    for (let i = 0; i < 30 && (await b.stat("/n.bin")).sha256 !== (await a.stat("/n.bin")).sha256; i++) { await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq }); await sleep(100); }
    const tb = await b.remove("/t.bin");
    const pOld = await b.stat("/p.bin");
    const pTrash = await b.remove("/p.bin");
    const pNew = await b.create("/p.bin", { content: bytes(10, 5) });
    await ctl("set", { set: { holdGet: false } });
    await ctl("release");
    check(await until(async () => !(await b.stat("/n.bin")).remote && !(await b.stat(tb.path))?.remote && !(await b.stat(pTrash.path))?.remote, 20_000), "download stale 2: every fetch answered: " + J({ installed: cb.stats.installed, stale: cb.stats.stale }));
    check(sameBytes(await b.contents(await b.stat("/n.bin")), newest), "download stale 2: a newer remote write meanwhile: the newer bytes installed, never the older");
    check(sameBytes(await b.contents(await b.stat(tb.path)), bytes(1500, 2)) && (await b.stat(tb.path)).trashed, "download stale 2: put in Trash meanwhile: installed there");
    check(sameBytes(await b.contents(await b.stat("/p.bin")), bytes(10, 5)) && (await b.stat("/p.bin")).fid === pNew.fid, "download stale 2: a new file at the removed one's path keeps its own bytes");
    check((await b.stat(pTrash.path))?.fid === pOld.fid && sameBytes(await b.contents(await b.stat(pTrash.path)), bytes(1500, 3)), "download stale 2: the removed one's bytes installed in Trash, by its identity");
  } finally {
    await ctl("set", { set: { holdGet: false } });
    await ctl("release");
    await stop(ca);
    await stop(cb);
  }
}

async function conflictFresh() {
  // (a write that loses to another device's: the server keeps both, the other's under the name and this one's as
  // `name (conflict, …)`; this device then shows the same, not its own bytes under the name.  The other's write
  // comes down first, while this one's record is still undecided (its upload held), so the page that decides it
  // changes only the copy)
  const { a, b, ca, cb } = await twoDevices();
  try {
    const base = bytes(3000, 1), mineA = bytes(3000, 2), mineB = bytes(3000, 3);
    await a.create("/w.bin", { content: base });
    check(await until(() => settled(a, ca)), "conflict, fresh: A's file up");
    await seen(b, cb, "/w.bin");
    check(await until(async () => { const x = await b.stat("/w.bin"); return x && !x.remote; }), "conflict, fresh: B has its bytes");
    const fid = (await b.stat("/w.bin")).fid;
    await ctl("set", { set: { holdPut: true } });
    await b.write("/w.bin", mineB);
    check(await until(async () => (await ctl("log")).putsNow === 1), "conflict, fresh: B's upload held (its record undecided)");
    await ctl("set", { set: { holdPut: false } });
    await a.write("/w.bin", mineA);
    check(await until(() => settled(a, ca)), "conflict, fresh: A's write up first");
    for (let i = 0; i < 30 && (await W.confirmedEntry(b, nsOf(cb), fid))?.sha256 !== (await a.stat("/w.bin")).sha256; i++) { await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq }); await sleep(100); }
    check((await W.confirmedEntry(b, nsOf(cb), fid))?.sha256 === (await a.stat("/w.bin")).sha256 && sameBytes(await b.contents(await b.stat("/w.bin")), mineB), "conflict, fresh: A's write in B's confirmed index while B's own is undecided: B still shows its own");
    await ctl("release");
    check(await until(() => settled(b, cb)), "conflict, fresh: B's write decided");
    // (the copy comes down as the server's own op, after B's write is decided: waited for, as the rows below wait for
    // theirs; read once at once, it was missing in about one CI run in many)
    let copy;
    await until(async () => !!(copy = (await b.list("/")).find((e) => e.path.startsWith("/w (conflict, "))));
    check(!!copy, "conflict, fresh: B has the conflict copy: " + J((await b.list("/")).map((e) => e.path)));
    check(await until(async () => { const x = await b.stat("/w.bin"); return x && !x.remote && x.sha256 === (await a.stat("/w.bin")).sha256; }), "conflict, fresh: B shows the server's version under the name: " + J(await b.stat("/w.bin")));
    check(sameBytes(await b.contents(await b.stat("/w.bin")), mineA), "conflict, fresh: …A's bytes");
    const vs = await b.history("/w.bin");
    check(vs.some((v) => v.sha256 === copy?.sha256), "conflict, fresh: …and what B had there is in the file's version history: " + J(vs.map((v) => v.sha256?.slice(0, 6))));
    check(await until(async () => { const x = copy && (await b.stat(copy.path)); return x && !x.remote; }) && sameBytes(await b.contents(await b.stat(copy.path)), mineB), "conflict, fresh: …and its own beside it, in the copy");
    // (and A, which never lost: the same two)
    check(await until(async () => !!(await seen(a, ca, copy.path)) && !(await a.stat(copy.path)).remote) && sameBytes(await a.contents(await a.stat(copy.path)), mineB) && sameBytes(await a.contents(await a.stat("/w.bin")), mineA), "conflict, fresh: A has the same two");
  } finally {
    await ctl("set", { set: { holdPut: false } });
    await ctl("release");
    await stop(ca);
    await stop(cb);
  }
}

// ---- step 4: the rebuild (D6, D7 r2; plan-sync-rebuilt r3 tests 14-19)

/** The live state a failed pass must leave exactly as it was (D6 r4): entries, outbox, pins, pending, and the
 * namespace's cursor, watermark, active generation, next dseq and outbox totals. */
async function liveState(w, ns) {
  const meta = {};
  for (const k of ["cursor", "scanned", "indexGen", "dseq", "outbox", "journal"]) meta[k] = await metaGet(w.ws, `sync:${ns}:${k}`);
  return J({ entries: await all(w.ws, "entries"), outbox: await all(w.ws, "outbox"), pins: await all(w.ws, "pins"), pending: await all(w.ws, "pending"), meta });
}
/** The prefixes of syncIndex's generations present (at most two, D6 r3). */
async function generations(w) {
  return [...new Set((await keys(w.ws, "syncIndex")).map((k) => k[0]))];
}

async function rebuildAfterRefusal() {
  // (test 14's shape, on a per-op refusal: the rebuild runs before anything else is sent, announces through =
  // server_next - 1, and resumes; later ops are accepted)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0)), "rebuild: synced");
  await stop(c0);
  const f = await w.create("/gone.txt", { content: "bytes gone" });
  await new Promise((ok, no) => { const tx = w.ws.transaction("fileBytes", "readwrite"); tx.objectStore("fileBytes").delete(f.fid); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  await ctl("log", { reset: true });
  const c = viewClient(w);
  try {
    check(await until(() => c.stats.rebuildPasses >= 1 && !c.debug().halted && c.status.state === "synced", 20_000), "rebuild: refused, rebuilt and resumed: " + J({ passes: c.stats.rebuildPasses, phase: c.stats.rebuildPhase, status: c.status }));
    const ns = nsOf(c);
    const lg = await ctl("log");
    const welcome = lg.got.find((m) => m.t === "welcome");
    check(lg.rebuilt.length === 1 && lg.rebuilt[0].through >= 1, "rebuild: one announce, through = server_next - 1: " + J(lg.rebuilt));
    check(!(await metaGet(w.ws, `sync:${ns}:rebuild`)) && !(await metaGet(w.ws, `sync:${ns}:pass`)), "rebuild: the flag and the pass cleared");
    check((await metaGet(w.ws, `sync:${ns}:floor`)) === lg.rebuilt[0].through, "rebuild: the acknowledged floor recorded");
    check((await generations(w)).length <= 2 && (await metaGet(w.ws, `sync:${ns}:indexGen`)) >= 1, "rebuild: the new generation active, at most two present: " + J(await generations(w)));
    check(!!(await w.stat("/gone.txt")), "rebuild: the refused file kept here");
    await w.mkdir("/later");
    check(await until(async () => (await settled(w, c)) && (await serverOps(w)).mine.some((o) => o.path === "/later")), "rebuild: sending resumed, a later op accepted");
    void welcome;
  } finally {
    await stop(c);
  }
}

async function rebuildRate() {
  // (test 15: `rate` on rebuilt: halted and said; retried at retry_after; no op sent meanwhile)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0)), "rebuild rate: synced");
  const ns = nsOf(c0);
  await stop(c0);
  await w.mkdir("/r1");
  await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  await ctl("set", { set: { rebuilt: [{ code: "rate", detail: { message: "slow down", retry_after: 1500 } }] } });
  await ctl("log", { reset: true });
  const c = viewClient(w);
  try {
    check(await until(() => (c.status.reason ?? "").includes("wait")), "rebuild rate: halted, the foot says why: " + J(c.status));
    check(opsMessages(await ctl("log")).length === 0, "rebuild rate: no op sent while halted");
    check(await until(async () => (await ctl("log")).rebuilt.length === 2 && (await settled(w, c)), 15_000), "rebuild rate: retried after retry_after, acked, resumed: " + J((await ctl("log")).rebuilt));
  } finally {
    await stop(c);
  }
}

async function rebuildCrashAfterAnnounce() {
  // (test 16: a crash after announce is recorded, before the ack: the next start sends rebuilt again and converges)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0)), "rebuild crash: synced");
  const ns = nsOf(c0);
  await stop(c0);
  await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  await ctl("set", { set: { rebuilt: [{ hold: true }] } });
  await ctl("log", { reset: true });
  const c1 = viewClient(w);
  check(await until(async () => (await ctl("log")).rebuilt.length === 1), "rebuild crash: announced, the ack held");
  const pass = await metaGet(w.ws, `sync:${ns}:pass`);
  check(pass?.phase === "announce" && pass.through === (await ctl("log")).rebuilt[0].through, "rebuild crash: announce recorded with its through before it was sent: " + J(pass && { phase: pass.phase, through: pass.through }));
  await stop(c1);
  const t2 = Date.now();
  const c2 = viewClient(w);
  try {
    check(await until(async () => (await ctl("log")).rebuilt.length >= 2 && (await settled(w, c2)), 15_000), "rebuild crash: the next start sends rebuilt again, with the same through, and converges: " + J((await ctl("log")).rebuilt.map((r) => r.through)));
    // (exactly one more, from the next start, and none after it (r4: no second send while its answer is recorded))
    await senderTurn(c2);
    const r = (await ctl("log")).rebuilt;
    check(r.length === 2 && r[1].at >= t2 && r[0].through === r[1].through, "rebuild crash: …exactly one send after the restart, with the same through " + J(r.map((x) => ({ through: x.through, afterRestart: x.at - t2 }))));
  } finally {
    await ctl("release");
    await stop(c2);
  }
}

/** An obligation to rebuild, recorded (as a refusal records it), and the log reset: a client started next rebuilds. */
async function rebuildReady(what) {
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0)), `${what}: synced`);
  const ns = nsOf(c0);
  await stop(c0);
  await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  await ctl("log", { reset: true });
  return w;
}

async function rebuildAckWindow() {
  // (r4: the driver run again (twice) while the announce's answer is being recorded, as a page or a wake can: it finds
  // the announce still pending and sends nothing; one `rebuilt`, and the pass converges)
  const w = await rebuildReady("rebuild ack window");
  let ran = 0;
  W.REBUILD.before = async (phase, _ns, again) => { if (phase === "rebuilt-ack" && again && !ran++) { again(); again(); await sleep(200); } };
  const c = viewClient(w);
  try {
    check(await until(async () => (await ctl("log")).rebuilt.length >= 1 && (await settled(w, c)), 15_000), "rebuild ack window: announced and converged");
    await senderTurn(c);
    const r = (await ctl("log")).rebuilt;
    check(ran === 1 && r.length === 1 && c.debug().inflight === 0, `rebuild ack window: the driver run twice inside the answer, one rebuilt sent, nothing left pending (${J({ ran, sent: r.length, inflight: c.debug().inflight })})`);
  } finally {
    W.REBUILD.before = null;
    await stop(c);
  }
}

async function rebuildAckThrows() {
  // (r4, no wedge: recording the answer throws; the pending announce is cleared all the same, the connection ends, and
  // the next connection announces again and converges)
  const w = await rebuildReady("rebuild ack throws");
  let thrown = 0;
  W.REBUILD.before = async (phase) => { if (phase === "rebuilt-ack" && !thrown++) throw new Error("recording the answer fails (test)"); };
  const c = viewClient(w);
  try {
    check(await until(async () => (await ctl("log")).rebuilt.length >= 2 && (await settled(w, c)), 20_000), `rebuild ack throws: announced again on the next connection and converged (${J({ thrown, sent: (await ctl("log")).rebuilt.length, connects: c.stats.connects })})`);
    await senderTurn(c);
    const r = (await ctl("log")).rebuilt;
    check(thrown >= 1 && r.length === 2 && r[0].through === r[1].through && c.stats.connects >= 2 && c.debug().inflight === 0, `rebuild ack throws: two sends (one a connection), the same through, nothing left pending (${J({ thrown, sent: r.length, connects: c.stats.connects, inflight: c.debug().inflight })})`);
  } finally {
    W.REBUILD.before = null;
    await stop(c);
  }
}

async function rebuildExclusive() {
  // (r5, CORR-D11-R4-1: nothing else is sent on the connection while the announce's answer is held: an index_changed
  // notice, the idle wake (the pulls) and a local change (ops) wait; once it is answered, the waiting pull runs, once)
  for (const via of ["notice", "idle", "ops"]) {
    const what = `rebuild exclusive (${via})`;
    const w = await rebuildReady(what);
    const clock = via === "idle" ? fakeClock() : undefined;
    await ctl("set", { set: { rebuilt: [{ hold: true }] } });
    const c = viewClient(w, clock ? { clock } : {});
    try {
      check(await until(async () => (await ctl("log")).rebuilt.length === 1), `${what}: announced, its answer held`);
      const t1 = (await ctl("log")).rebuilt[0].at, d0 = c.stats.deferred, r0 = c.stats.resumed;
      let noticeHead;
      if (via === "notice") {
        const r = await otherSends([{ dseq: 1, t: Date.now(), by: "person", op: "mkdir", path: "/theirs", kind: "folder", fid: "00000000000000b1" }]);
        noticeHead = r.ack.ops[0].seq;
        await ctl("notice", { head: noticeHead });
      }
      if (via === "idle") await clock.advance(W.CLIENT.idlePullMs + 1000);
      if (via === "ops") await w.mkdir("/mine");
      if (via === "ops") await senderTurn(c);
      else await until(() => c.stats.deferred > d0);
      const during = (await ctl("log")).sent.filter((m) => m.at >= t1 && m.t !== "rebuilt").map((m) => m.t);
      const waited = via === "ops" || c.stats.deferred > d0;
      check(during.length === 0 && waited, `${what}: nothing else sent while the answer is held (${J({ sent: during, deferred: c.stats.deferred - d0 })})`);
      if (via === "notice") check(c.debug().cursor < noticeHead, `${what}: the announced op is still ahead of the cursor`);
      await ctl("release");
      // An index reply leaves the pending requests before its page is applied. The cursor advances after application.
      check(await until(async () => (via !== "notice" || c.debug().cursor >= noticeHead) && await settled(w, c), 15_000), `${what}: answered, and converged`);
      const after = (await ctl("log")).sent.filter((m) => m.at >= t1 && m.t !== "rebuilt").map((m) => m.t);
      const ran = via === "ops" ? after.includes("sops") && !!(await w.stat("/mine")) : c.stats.resumed - r0 === 1 && after.includes("pull_index");
      check(ran && (via !== "notice" || !!(await w.stat("/theirs"))), `${what}: what waited ran after the answer${via === "ops" ? "" : ", the pull resumed once"} (${J({ resumed: c.stats.resumed - r0, after })})`);
    } finally {
      await ctl("release");
      await stop(c);
    }
  }
}

async function rebuildInvalidCrash() {
  // (the correctness review's qualification on #104: the page dies between halt() (in memory) and its flag's write.  The server's
  // invalid comes only once this device's refusals are at its cap, and each refusal acked here recorded the obligation
  // "refused" with its record's removal (refusalAtomic): so the crash loses the reason (invalid), never the rebuild.
  // Here the hook records that obligation, as those refusals have, then the page dies; restarted, the client rebuilds
  // before it sends anything, sends the record after, and converges)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0)), "rebuild invalid crash: synced");
  const ns = nsOf(c0);
  await stop(c0);
  await w.mkdir("/k1");
  await ctl("log", { reset: true });
  await ctl("set", { set: { fakeOps: [{ code: "invalid", detail: { message: "too many refused ops: rebuild from the server's log" } }] } });
  let crashed = false;
  W.REBUILD.before = async (phase, at) => {
    if (phase !== "halt" || crashed) return;
    crashed = true;
    await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), at, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    throw new Error("the page dies before the halt's flag is written (test)");
  };
  const c1 = viewClient(w);
  try {
    check(await until(() => crashed), "rebuild invalid crash: invalid answered, halted, and the page died before the flag");
  } finally {
    W.REBUILD.before = null;
    await stop(c1);
  }
  const rb = await metaGet(w.ws, `sync:${ns}:rebuild`);
  check(rb?.why === "refused" && (await outbox(w)) === 1, "rebuild invalid crash: the reason lost (\"refused\" kept, not \"invalid\"), the obligation and the undecided record kept: " + J(rb));
  await ctl("log", { reset: true });
  const c2 = viewClient(w);
  try {
    check(await until(async () => (await outbox(w)) === 0 && (await settled(w, c2)), 20_000), "rebuild invalid crash: restarted, converged, the record decided " + J(c2.status));
    // (the order the front received them in: log.sent is appended as each message arrives (the correctness review's CORR-PR111-1: not
    // their times, which can be equal))
    const log = await ctl("log"), sent = log.sent.map((m) => m.t);
    const iReb = sent.indexOf("rebuilt"), iOps = sent.indexOf("sops"), nReb = sent.filter((t) => t === "rebuilt").length;
    const left = await metaGet(w.ws, `sync:${ns}:rebuild`);
    check(nReb === 1 && log.rebuilt.length === 1 && iOps >= 0 && iReb >= 0 && iReb < iOps && !left, "rebuild invalid crash: rebuilt announced once, before any ops, and no obligation left " + J({ rebuilt: nReb, rebuiltAt: iReb, firstOpsAt: iOps, left }));
  } finally {
    await stop(c2);
  }
}

async function rebuildCounter() {
  // (test 19, CORR-REBUILT-1: done services n0; a refusal (n0 + 1) recorded during view, during retire, before the
  // announce, and during the held ack: the ack records the floor, the flag stays set, another pass runs, and its
  // announce is acked; n0 + 1 is never cleared unserviced)
  for (const at of ["view-page", "retire-page", "announce", "ack"]) {
    await account();
    const w = await fresh();
    const c0 = viewClient(w);
    check(await until(() => settled(w, c0)), `rebuild counter (${at}): synced`);
    const ns = nsOf(c0);
    await stop(c0);
    await w.mkdir("/x");
    const bump = () => new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    await bump();
    const n0 = (await metaGet(w.ws, `sync:${ns}:rebuild`)).n;
    let fired = false;
    W.REBUILD.before = async (phase) => { if (!fired && phase === at) { fired = true; await bump(); } };
    await ctl("set", { set: { rebuilt: at === "ack" ? [{ hold: true }] : [] } });
    await ctl("log", { reset: true });
    const c = viewClient(w);
    try {
      if (at === "ack") {
        check(await until(async () => (await ctl("log")).rebuilt.length === 1), `rebuild counter (${at}): announced, ack held`);
        await bump();
        fired = true;
        await ctl("release");
      }
      check(await until(async () => (await settled(w, c)) && !(await metaGet(w.ws, `sync:${ns}:rebuild`)), 20_000), `rebuild counter (${at}): converged, the flag cleared only by the pass that serviced it: ` + J({ passes: c.stats.rebuildPasses, phase: c.stats.rebuildPhase, rebuilt: (await ctl("log")).rebuilt.length }));
      check(fired && c.stats.rebuildPasses >= 2 && (await ctl("log")).rebuilt.length >= 2, `rebuild counter (${at}): n0 = ${n0} serviced, then n0 + 1 by another pass and its own announce: ` + J({ passes: c.stats.rebuildPasses, rebuilt: (await ctl("log")).rebuilt.length }));
    } finally {
      W.REBUILD.before = null;
      await ctl("release");
      await stop(c);
    }
  }
}

async function rebuildFailedPass() {
  // (D6 r4: a mismatched n during log and during capture: no live entry, record, pin, watermark or cursor changed,
  // compared before and after; the pass's generations go to the cleanup list, and the next pass completes)
  for (const at of ["log", "capture"]) {
    await account();
    const w = await fresh();
    const c0 = viewClient(w);
    check(await until(() => settled(w, c0)), `failed pass (${at}): synced`);
    const ns = nsOf(c0);
    await stop(c0);
    await w.create("/keep.txt", { content: "k" });
    await w.mkdir("/kd");
    // (records made, undecided: the replaced prefix a capture would read)
    await new W.Outbox(w, await W.currentLease(w)).scan();
    const bump = () => new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    await bump();
    let before = null, after = null, fired = false;
    W.REBUILD.before = async (phase) => {
      if (phase === "log" && !before) before = await liveState(w, ns);
      if (!fired && phase === at) { fired = true; await bump(); }
      // (the failed pass's done has run, its generations cleaned: the next pass is at its log)
      if (fired && phase === "log" && before && !after && c.stats.rebuildPasses >= 2) after = await liveState(w, ns);
    };
    // (assigned before the hook can run: the client's first phase comes after its connection)
    let c = null;
    c = viewClient(w);
    try {
      check(await until(() => !!after, 20_000), `failed pass (${at}): the pass failed its compare-and-swap, another began`);
      check(before === after, `failed pass (${at}): the live state exactly as it was`);
      check(await until(async () => (await settled(w, c)) && !(await metaGet(w.ws, `sync:${ns}:rebuild`)), 20_000), `failed pass (${at}): the next pass completes`);
      check((await generations(w)).length <= 2, `failed pass (${at}): at most two generations: ` + J(await generations(w)));
    } finally {
      W.REBUILD.before = null;
      await stop(c);
    }
  }
}

async function rebuildBehind() {
  // (D6: local behind the server, as a restored older copy: a second workspace with the first one's device, its own
  // edits at dseqs the server decided for other ops.  welcome's next_dseq is past them: halted, rebuilt; the
  // replaced records' identities reissued at fresh dseqs from server_next, each once; the server's tree listed here)
  await account();
  const w1 = await fresh();
  const c1 = viewClient(w1);
  check(await until(() => settled(w1, c1)), "behind: the first copy synced");
  for (let i = 1; i <= 5; i++) await w1.mkdir(`/a${i}`);
  check(await until(() => settled(w1, c1)), "behind: its five folders up");
  const ns = nsOf(c1);
  await stop(c1);
  const nm = names();
  let w2 = await W.Workspace.open(nm);
  w2.close();
  await new Promise((ok, no) => { const r = indexedDB.open(nm.name); r.onsuccess = () => { const db = r.result; const tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put(w1.device, "device"); tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => no(tx.error); }; r.onerror = () => no(r.error); });
  w2 = await W.Workspace.open(nm);
  used.push(w2);
  check(w2.device === w1.device, "behind: the older copy has the same device");
  const ob = new W.Outbox(w2, await W.switchTo(w2, ns));
  await ob.begin(await w2.lastSeq());
  const f = await w2.create("/mine.txt", { content: "mine" });
  await w2.mkdir("/mine-d");
  await ob.scan();
  check((await ob.records()).map((r) => r.dseq).join() === "1,2", "behind: its own records at dseqs 1 and 2 (the server's are other ops)");
  await ctl("log", { reset: true });
  const c2 = viewClient(w2);
  try {
    check(await until(async () => (await settled(w2, c2)) && c2.stats.rebuildPasses >= 1, 30_000), "behind: halted, rebuilt, resumed: " + J({ passes: c2.stats.rebuildPasses, phase: c2.stats.rebuildPhase, error: c2.stats.rebuildError, status: c2.status }));
    const { mine } = await serverOps(w2);
    const adopts = mine.filter((o) => o.fid === f.fid), dirs = mine.filter((o) => o.path === "/mine-d" && o.op === "mkdir");
    check(adopts.length === 1 && adopts[0].op === "adopt" && adopts[0].dseq >= 6, "behind: the file reissued once, as an adopt from server_next: " + J(adopts.map((o) => [o.op, o.dseq])));
    check(dirs.length === 1 && dirs[0].dseq >= 6, "behind: the folder reissued once: " + J(dirs.map((o) => o.dseq)));
    const sent = (await ctl("log")).sent.filter((m) => m.t === "sops").flatMap((m) => m.dseqs);
    check(sent.every((d) => d >= 6) && new Set(sent).size === sent.length, "behind: nothing sent below server_next, no dseq twice: " + J(sent));
    const here = (await w2.list("/")).map((e) => e.path).sort();
    check(["/a1", "/a2", "/a3", "/a4", "/a5", "/mine-d", "/mine.txt"].every((p) => here.includes(p)) && !here.some((p) => / \(2\)/.test(p)), "behind: the server's folders listed here, its own kept, no copies: " + J(here));
    await w2.mkdir("/after");
    check(await until(async () => (await settled(w2, c2)) && (await serverOps(w2)).mine.some((o) => o.path === "/after")), "behind: a later edit accepted");
  } finally {
    await stop(c2);
  }
}

// ---- step 4: the first sync's adoption (C3)

async function readopted() {
  // (#22868: after "Delete my synced data" two devices that had one file each sync it anew, with other bytes: neither is
  // lost, whichever comes first, and also when both send before either has read the other's)
  for (const how of ["one after the other", "at once"]) {
    let { a, b, ca, cb } = await twoDevices();
    try {
      for (const p of ["/same.txt", "/r.txt"]) await a.create(p, { content: "start" });
      check(await until(() => settled(a, ca)), `readopted, ${how}: up`);
      for (const p of ["/same.txt", "/r.txt"]) {
        await seen(b, cb, p);
        check(await until(async () => { const e = await b.stat(p); return e && !e.remote; }), `readopted, ${how}: ${p} on B`);
      }
      await stop(ca);
      await stop(cb);
      await account();
      await a.write("/r.txt", "device one");
      await b.write("/r.txt", "device two");
      if (how === "at once") {
        const go = await holdDrains();
        ca = viewClient(a);
        cb = viewClient(b);
        await go();
      } else {
        ca = viewClient(a);
        check(await until(() => settled(a, ca), 20_000), `readopted, ${how}: A first`);
        cb = viewClient(b);
      }
      const texts = async (w) => { const o = []; for (const e of await w.list("/")) if (e.kind === "file") o.push(e.remote ? "(not here)" : new TextDecoder().decode(await w.contents(e))); return o.sort(); };
      const want = J(["device one", "device two", "start"]);
      const both = async () => { for (const w of [a, b]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq }); await sleep(150); return J(await texts(a)) === want && J(await texts(b)) === want; };
      check(await until(both, 15_000), `readopted, ${how}: both devices have both texts, and one copy of the file that is the same on both: ` + J([await texts(a), await texts(b)]));
    } finally {
      await stop(ca);
      await stop(cb);
    }
  }
}
async function readoptedTrash() {
  // (#22868: the same start, a file put in Trash on A only.  B, whose bytes are the same, doesn't bring it back; with
  // bytes of its own, the edit wins: both texts are there, on both.  With B first the server has B's bytes when A's
  // removal comes: B's text is in Trash on both, and A's, in Trash and not known to be an edit, only in A's history)
  for (const how of ["A first", "B first", "at once"]) for (const edited of [false, true]) {
    const what = `readopted, Trash on A (${how}${edited ? ", other bytes on B" : ""})`;
    let { a, b, ca, cb } = await twoDevices();
    try {
      await a.create("/del.txt", { content: "init" });
      check(await until(() => settled(a, ca)), `${what}: up`);
      await seen(b, cb, "/del.txt");
      check(await until(async () => { const e = await b.stat("/del.txt"); return e && !e.remote; }), `${what}: on B`);
      await stop(ca);
      await stop(cb);
      await account();
      await a.remove("/del.txt");
      if (edited) await b.write("/del.txt", "B's own");
      const go = how === "at once" ? await holdDrains() : null;
      if (how !== "B first") ca = viewClient(a);
      if (how === "A first") check(await until(() => settled(a, ca), 20_000), `${what}: A up`);
      cb = viewClient(b);
      if (how === "B first") { check(await until(() => settled(b, cb), 20_000), `${what}: B up`); ca = viewClient(a); }
      if (go) await go();
      const list = async (w) => { const o = []; for (const d of ["/", "/Trash"]) for (const e of await w.list(d).catch(() => [])) if (e.kind === "file") o.push(d + " " + (e.remote ? "(not here)" : new TextDecoder().decode(await w.contents(e)))); return J(o.sort()); };
      const last = {};
      // (at once, either may be first: whose adopt the server has first decides)
      let firstBy;
      const order = async () => { firstBy = (await serverOps(a)).all.find((o) => o.op === "adopt" && o.path === "/del.txt")?.device; }, bFirst = () => firstBy === b.device;
      const same = async () => { for (const w of [a, b]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq }); await sleep(150); [last.a, last.b] = [await list(a), await list(b)]; await order(); const want = !edited ? last.a === J(["/Trash init"]) : bFirst() ? last.a === J(["/Trash B's own"]) : last.a.includes("init") && last.a.includes("/ B's own"); return last.a === last.b && want && settled(a, ca) && settled(b, cb); };
      check(await until(same, 12_000), `${what}: ${!edited ? "in Trash on both, no live copy" : bFirst() ? "B's text in Trash on both" : "both texts on both"}: ` + J([last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.sha256?.slice(0, 4), o.base?.slice(0, 4)])]));
      // (A's own text, replaced there: in the file's version history on A, in Trash and once it is restored)
      if (edited && bFirst()) {
        const had = async (p) => { for (const v of await a.history(p)) if (new TextDecoder().decode(await a.versionById(p, v.id)) === "init") return true; return false; };
        const trash = await had("/Trash/del.txt");
        await a.restore("/Trash/del.txt");
        check(trash && (await had("/del.txt")) && (await contentOf(a, "/del.txt")) === "B's own", `${what}: A's own text in its version history on A, before and after it is restored: ` + J([trash, (await a.history("/del.txt")).length]));
      }
    } finally {
      await stop(ca);
      await stop(cb);
    }
  }
}
/** `w` connected with the log unread until its writes are accepted, then stopped: its next pull has them after what other
 * devices did before. */
async function sentUnread(w, n = 1) {
  const count = async () => (await serverOps(w)).mine.filter((o) => o.op === "write").length, had = await count();
  // (the server's index answers dropped, whether asked for or sent by itself)
  await ctl("set", { set: { dropPulled: 1000, dropIndex: 1000 } });
  const c = viewClient(w);
  try {
    return await until(async () => (await count()) >= had + n, 15_000);
  } finally {
    await stop(c);
    await ctl("set", { set: { dropPulled: 0, dropIndex: 0 } });
  }
}
const textsKept = async (w) => (await keys(w.ws, "meta")).filter((k) => typeof k === "string" && k.startsWith("conflictText:"));
async function noCopyKept() {
  // (#22928: what a conflict had no name for is kept with its bytes until it is a file)
  const p = "/x." + "e".repeat(240), texts = (o) => J(Object.values(o ?? {}).sort());
  const both = async (setup) => {
    const { a, b, ca, cb } = await twoDevices();
    await a.create(p, { content: "init" });
    await until(() => settled(a, ca));
    await seen(b, cb, p);
    check(await until(async () => { const e = await b.stat(p); return e && !e.remote; }), `${setup}: on B`);
    await stop(ca);
    await stop(cb);
    await b.write(p, "B's own");
    return { a, b };
  };
  const last = {}, keep = W.CLIENT.textsMs, units = W.OVERLAY.pageUnits;
  // (one: B applies each op of the pull in a transaction of its own, so A's come before the one that skips B's write)
  for (const one of [false, true]) {
    // (A deletes the file for good before B's text comes)
    const what = `a conflict with no name, the file deleted for good${one ? ", an op at a time" : ""}`, { a, b } = await both(what);
    const ca = viewClient(a);
    let cb;
    try {
      await a.remove(p);
      await a.emptyTrash();
      check(await until(() => settled(a, ca), 20_000), `${what}: A up`);
      if (one) {
        check(await sentUnread(b), `${what}: B's sent, the log unread`);
        W.OVERLAY.pageUnits = 1;
      }
      cb = viewClient(b);
      check(await until(agreeing(a, b, last, (o) => texts(o) === J(["B's own"])), 15_000), `${what}: B's text on both: ` + J([texts(last.a), texts(last.b)]));
      check((await textsKept(b)).length === 0, `${what}: nothing left to make`);
    } finally {
      W.OVERLAY.pageUnits = units;
      await stop(ca);
      if (cb) await stop(cb);
    }
  }
  for (const how of ["by itself", "at the next connection"]) {
    // (B's workspace is full; A's text takes the file's place meanwhile, and B's is in none of its versions any more)
    const what = `a conflict with no name, no room, ${how}`, { a, b } = await both(what), limits = b.limits;
    const ca = viewClient(a);
    let cb;
    try {
      await a.write(p, "A's own");
      check(await until(() => settled(a, ca), 20_000), `${what}: A up`);
      W.CLIENT.textsMs = how === "by itself" ? 300 : 600_000;
      if (how === "by itself") {
        check(await sentUnread(b), `${what}: B's sent, the log unread`);
        W.OVERLAY.pageUnits = 1;
      }
      b.limits = { ...limits, maxEntries: (await all(b.ws, "entries")).length };
      cb = viewClient(b);
      check(await until(async () => (await settled(b, cb)) && (await (async () => { const e = await b.stat(p); return e && !e.remote && new TextDecoder().decode(await b.contents(e)); })()) === "A's own", 15_000), `${what}: A's text here`);
      check((await textsKept(b)).length === 1, `${what}: B's kept`);
      await new Promise((ok, no) => { const t = b.ws.transaction(["versions", "versionBytes"], "readwrite"); t.objectStore("versions").clear(); t.objectStore("versionBytes").clear(); t.oncomplete = ok; t.onabort = () => no(t.error); });
      await sleep(700);
      check((await textsKept(b)).length === 1 && !(await b.list("/")).some((e) => e.path.includes("conflict")), `${what}: still kept`);
      b.limits = limits;
      if (how !== "by itself") {
        // (and by two tabs at once: made once)
        await Promise.all([W.makeNoCopies(b), W.makeNoCopies(b), W.makeNoCopies(b)]);
        check((await b.list("/")).filter((e) => e.path.includes("conflict")).length === 1, `${what}: made at once by several, one file: ` + J((await b.list("/")).map((e) => e.path.slice(-30))));
        await stop(cb);
        cb = viewClient(b);
      }
      check(await until(agreeing(a, b, last, (o) => texts(o) === J(["A's own", "B's own"])), 15_000), `${what}: both texts on both: ` + J([texts(last.a), texts(last.b)]));
      check((await textsKept(b)).length === 0, `${what}: nothing left to make`);
      if (how === "by itself") continue;
      // (the copy deleted, then sync reset on B: it reads the log from its start, and what was settled doesn't come back)
      const copy = Object.keys(last.b).find((q) => q !== p);
      await b.remove(copy);
      await b.emptyTrash();
      check(await until(agreeing(a, b, last, (o) => texts(o) === J(["A's own"])), 15_000), `${what}: the copy deleted on both`);
      // (its text in this browser again, as a version of the file: what was settled stays so, not for want of the text)
      for (const t of ["B's own", "A's own"]) {
        await b.write(p, t);
        check(await until(() => settled(b, cb), 15_000), `${what}: a version of it, ${t}`);
      }
      check(await until(agreeing(a, b, last, (o) => texts(o) === J(["A's own"])), 15_000), `${what}: as before`);
      await stop(cb);
      await W.resetSyncHere(b);
      await b.create("/after", { content: "after" });
      cb = viewClient(b);
      check(await until(agreeing(a, b, last, (o) => o["/after"] === "after"), 20_000), `${what}: after a reset, in sync`);
      check(texts(last.b) === J(["A's own", "after"]) && (await textsKept(b)).length === 0, `${what}: after a reset, no copy again: ` + texts(last.b));
    } finally {
      W.CLIENT.textsMs = keep;
      W.OVERLAY.pageUnits = units;
      b.limits = limits;
      await stop(ca);
      if (cb) await stop(cb);
    }
  }
}
async function noCopyFull() {
  await noCopyFullOnce("a conflict with no name, the browser full", async () => { await account(); return [{}, {}]; });
}
async function sealedNoCopyFull() {
  // (the same with end-to-end encryption: B's write, read back sealed, is confirmed before its page is kept; that page failed,
  // it is read again all the same)
  await noCopyFullOnce("a conflict with no name, the browser full, sealed", async () => {
    const f = await sealedFixture(await account()), pb = await f.device();
    return [{ e2e: { keys: f.provider, kit: f.kit } }, { e2e: { keys: pb, kit: f.kit } }];
  });
}
async function noCopyFullOnce(what, setup) {
  // (#22928: B's browser is so full that not even a text whose copy has no name can be kept: nothing is replaced, and it goes
  // on once there is room)
  const p = "/x." + "e".repeat(240), put = IDBObjectStore.prototype.put;
  const [oa, ob] = await setup(), a = await fresh(), b = await fresh();
  let ca = viewClient(a, oa), cb = viewClient(b, ob), full = true, refused = 0, first = null, looks = 0, looking = null;
  const said = [], last0 = b.lastSeq;
  try {
    check((await until(() => settled(a, ca))) && (await until(() => settled(b, cb))), `${what}: both synced`);
    await a.create(p, { content: "init" });
    await until(() => settled(a, ca));
    await seen(b, cb, p);
    check(await until(async () => { const e = await b.stat(p); return e && !e.remote; }), `${what}: on B`);
    await stop(ca);
    await stop(cb);
    await b.write(p, "B's own");
    await a.write(p, "A's own");
    ca = viewClient(a, oa);
    check(await until(() => settled(a, ca), 20_000), `${what}: A up`);
    IDBObjectStore.prototype.put = function (...x) {
      if (full && this.transaction.db === b.ws && String(x[1]).startsWith("conflictText:")) { if (!refused++) first = said.length; if (looking) { looks++; looking(); looking = null; } throw new DOMException("the quota (a test's)", "QuotaExceededError"); }
      return put.apply(this, x);
    };
    // (each page waits for a look at what is left to send that finds nothing left; that look ends as the page is refused)
    b.lastSeq = async function () {
      const n = await last0.call(this);
      if (full && !looking && (await outbox(b)) === 0) await new Promise((ok) => { looking = ok; });
      return n;
    };
    cb = viewClient(b, ob);
    const on = cb.opts.onIndex;
    cb.opts.onIndex = async (x) => { if (full) await until(() => looking, 2000); return on(x); };
    cb.onStatus((x) => { if (full) said.push(x.state); });
    check(await until(() => refused >= 2 && looks > 0, 20_000), `${what}: tried, and tried again, a look under way: ` + J([refused, looks]));
    // (before the first refusal it may say "synced": B's own write is up, and what the server made of it isn't read.  From then
    // on never, though nothing waits to be sent: "offline" until the next try, and "syncing" while there is a page to keep)
    check(await until(() => said.filter((x) => x === "offline").length >= 2, 10_000), `${what}: it says "offline" each time: ` + J(said));
    const e = await b.stat(p);
    check(!e.remote && new TextDecoder().decode(await b.contents(e)) === "B's own", `${what}: B's text stays`);
    full = false;
    looking?.();
    check(!said.slice(first).includes("synced"), `${what}: and never "synced" from the first refusal on: ` + J([first, said]));
    const last = {};
    check(await until(agreeing(a, b, last, (o) => o[p] === "A's own" && J(Object.values(o).sort()) === J(["A's own", "B's own"])), 40_000), `${what}: it goes on once there is room: ` + J([last, cb.status]));
  } finally {
    delete b.lastSeq;
    full = false;
    looking?.();
    IDBObjectStore.prototype.put = put;
    await stop(ca);
    await stop(cb);
  }
}
async function noCopyPlaces() {
  // (#22928: where a text whose copy has no name goes when its own folder can't take it, and however many there are)
  const ext = "e".repeat(238), last = {}, keep = W.CLIENT.textsMs;
  const start = async (what, files) => {
    const { a, b, ca, cb } = await twoDevices();
    for (const p of files) {
      if (p.startsWith("/in/") && !(await a.stat("/in"))) await a.mkdir("/in");
      await a.create(p, { content: "init" });
    }
    await until(() => settled(a, ca), 20_000);
    await seen(b, cb, files.at(-1));
    check(await until(async () => { for (const p of files) { const e = await b.stat(p); if (!e || e.remote) return false; } return true; }, 30_000), `${what}: on B`);
    await stop(ca);
    await stop(cb);
    return { a, b };
  };
  const both = async (what, a, b, paths) => {
    for (const [i, p] of paths.entries()) { await a.write(p, "A's " + i); await b.write(p, "B's " + i); }
    const ca = viewClient(a);
    check(await until(() => settled(a, ca), 30_000), `${what}: A up`);
    return ca;
  };
  const texts = (o) => J(Object.values(o ?? {}).sort());
  try {
    W.CLIENT.textsMs = 300;
    {
      // (its folder is full: the one above)
      const what = "no name for a conflict's copy, its folder full", p = `/in/x.${ext}`, others = ["/in/1.txt", "/in/2.txt", "/in/3.txt"];
      const { a, b } = await start(what, [p, ...others]);
      b.limits = { ...b.limits, maxFolderEntries: 4 };
      const ca = await both(what, a, b, [p]), cb = viewClient(b);
      check(await until(agreeing(a, b, last, (o) => texts(o) === J(["A's 0", "B's 0", "init", "init", "init"])), 20_000), `${what}: both texts on both: ` + J([texts(last.a), texts(last.b)]));
      check(Object.entries(last.b).some(([q, t]) => t === "B's 0" && q.lastIndexOf("/") === 0) && (await textsKept(b)).length === 0, `${what}: in the folder above`);
      await stop(ca);
      await stop(cb);
    }
    for (const gone of [false, true]) {
      // (its folder renamed, or deleted, while it waits for room; then there is room for one entry)
      const what = `no name for a conflict's copy, its folder ${gone ? "deleted" : "renamed"} meanwhile`, p = `/in/x.${ext}`;
      const { a, b } = await start(what, [p, "/other.txt"]);
      const ca = await both(what, a, b, [p]), limits = b.limits;
      b.limits = { ...limits, maxEntries: (await all(b.ws, "entries")).length };
      const cb = viewClient(b);
      check(await until(async () => (await textsKept(b)).length === 1, 15_000), `${what}: B's kept`);
      if (gone) {
        b.limits = { ...limits, maxEntries: 2 };
        await a.remove("/in");
        await a.emptyTrash();
      } else {
        await a.rename("/in", "/moved");
        await a.remove("/other.txt");
        await a.emptyTrash();
      }
      const want = gone ? ["B's 0", "init"] : ["A's 0", "B's 0"];
      check(await until(agreeing(a, b, last, (o) => texts(o) === J(want)), 20_000), `${what}: B's text on both: ` + J([texts(last.a), texts(last.b)]));
      const at = Object.entries(last.b).find(([, t]) => t === "B's 0")?.[0] ?? "";
      check((gone ? at.lastIndexOf("/") === 0 : at.startsWith("/moved/")) && !(await b.stat("/in")) && (await textsKept(b)).length === 0, `${what}: ${gone ? "at the top" : "beside its file"}, the old folder not made again: ` + at.slice(0, 40));
      await stop(ca);
      await stop(cb);
    }
    for (const inFolder of [false, true]) {
      // (a file is there already whose name looks the same as the copy's, written another way: the next name)
      const what = `no name for a conflict's copy, one that looks the same there${inFolder ? ", in a folder" : ""}`, dir = inFolder ? "/in/" : "/", p = `${dir}\u00e9.${ext}`;
      const { a, b } = await start(what, [p]);
      const ca = await both(what, a, b, [p]), limits = b.limits;
      b.limits = { ...limits, maxEntries: (await all(b.ws, "entries")).length };
      W.CLIENT.textsMs = 600_000;
      const cb = viewClient(b);
      check(await until(async () => (await textsKept(b)).length === 1 && (await settled(b, cb)), 15_000), `${what}: B's kept`);
      await sleep(500);
      W.CLIENT.textsMs = 300;
      b.limits = limits;
      await b.create([...W.copyFolders(p, b.device)][0].name(1).normalize("NFD"), { content: "twin" });
      check((await textsKept(b)).length === 1, `${what}: the other file there first`);
      await W.makeNoCopies(b);
      check(await until(agreeing(a, b, last, (o) => texts(o) === J(["A's 0", "B's 0", "twin"])), 20_000), `${what}: every text on both: ` + J([texts(last.a), texts(last.b)]));
      check(Object.entries(last.b).find(([, t]) => t === "B's 0")?.[0].startsWith(dir) && (await textsKept(b)).length === 0, `${what}: in its folder`);
      await stop(ca);
      await stop(cb);
    }
    {
      // (many whose shortened names are the same: each made)
      const n = 53, what = `no name for a conflict's copy, ${n} alike`, paths = Array.from({ length: n }, (_, i) => `/x.${ext}${String(i).padStart(2, "0")}`);
      const { a, b } = await start(what, paths);
      const ca = await both(what, a, b, paths), cb = viewClient(b);
      const want = J(paths.flatMap((_, i) => ["A's " + i, "B's " + i]).sort());
      check(await until(agreeing(a, b, last, (o) => texts(o) === want), 60_000), `${what}: every text on both: ` + J([last.a, last.b].map((o) => Object.keys(o ?? {}).length)));
      check((await textsKept(b)).length === 0, `${what}: nothing left to make`);
      await stop(ca);
      await stop(cb);
    }
  } finally {
    W.CLIENT.textsMs = keep;
  }
}
async function noCopyName() {
  // (#22928: both edit one file at once, and `name (conflict, <device>).ext` doesn't fit: the path's length, or an extension
  // that fills the name.  B's text, whose write does nothing, is on both as a file under a name that fits)
  const deep = ("/" + "d".repeat(246)).repeat(4), long = "x." + "e".repeat(240);
  for (const [how, p] of [["a long path", deep + "/abcdefghijklmnopqrstuv.txt"], ["a path with no room at all", deep + "/" + "a".repeat(30) + ".txt"], ["a long extension", "/" + long], ["a long extension, in a folder", "/in/" + long]]) {
    const what = `no name for a conflict's copy, ${how}`;
    let { a, b, ca, cb } = await twoDevices();
    try {
      const up = p.split("/").slice(1, -1);
      for (let i = 0; i < up.length; i++) await a.mkdir("/" + up.slice(0, i + 1).join("/"));
      await a.create(p, { content: "init" });
      await until(() => settled(a, ca));
      await seen(b, cb, p);
      check(await until(async () => { const e = await b.stat(p); return e && !e.remote; }), `${what}: on B`);
      await stop(ca);
      await stop(cb);
      await a.write(p, "A's own");
      await b.write(p, "B's own");
      ca = viewClient(a);
      check(await until(() => settled(a, ca), 20_000), `${what}: A up`);
      cb = viewClient(b);
      const last = {}, both = (o) => o[p] === "A's own" && J(Object.values(o).sort()) === J(["A's own", "B's own"]);
      check(await until(agreeing(a, b, last, both), 15_000), `${what}: both texts on both: ` + J([last.a, last.b].map((o) => Object.entries(o ?? {}).map(([q, t]) => [q.length, q.slice(-60), t]))));
      const copy = Object.keys(last.b).find((q) => q !== p) ?? "";
      check(copy.includes(`(conflict, ${b.device.slice(0, 8)})`) && copy.length <= 1024, `${what}: its name says what it is: ` + J([copy.length, copy.slice(-60)]));
      check((await textsKept(b)).length === 0, `${what}: nothing left to make`);
      // (each goes on by itself)
      await b.write(copy, "B's next");
      check(await until(agreeing(a, b, last, (o) => o[p] === "A's own" && o[copy] === "B's next"), 15_000), `${what}: the copy is a file like any other`);
    } finally {
      await stop(ca);
      await stop(cb);
    }
  }
}
async function noRoomForBoth() {
  for (const how of ["by itself", "resumed"]) await noRoomOnce(how);
}
async function noRoomOnce(how) {
  // (#23025: A's own text of a file in its Trash is only there; the server has B's, which comes in its place.  While A's
  // browser has no room for both, A's bytes stay, the row says why, nothing is downloaded again and other files still come;
  // once there is room the download goes on, and A's text is in the file's version history)
  const roomMs = W.CLIENT.roomMs;
  W.CLIENT.roomMs = 700;
  let { a, b, ca, cb } = await twoDevices();
  let full = false;
  const put = IDBObjectStore.prototype.put;
  try {
    await a.create("/del.txt", { content: "init" });
    await until(() => settled(a, ca));
    await seen(b, cb, "/del.txt");
    check(await until(async () => { const e = await b.stat("/del.txt"); return e && !e.remote; }), `no room for both, ${how}: on B`);
    await stop(ca);
    await stop(cb);
    await account();
    await a.remove("/del.txt");
    await b.write("/del.txt", "B's own");
    cb = viewClient(b);
    check(await until(() => settled(b, cb), 20_000), `no room for both, ${how}: B up`);
    IDBObjectStore.prototype.put = function (...x) {
      if (full && this.name === "versionBytes" && this.transaction.db === a.ws) throw new DOMException("the quota (a test's)", "QuotaExceededError");
      return put.apply(this, x);
    };
    const have = async () => new TextDecoder().decode(await new Promise((ok, no) => { const r = a.ws.transaction("fileBytes").objectStore("fileBytes").get(fid); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
    const fid = (await a.stat("/Trash/del.txt")).fid;
    // (another file's download fails all along)
    const bad = (await b.create("/bad.txt", { content: "bad" })).sha256;
    await until(() => settled(b, cb));
    const theirs = (await b.stat("/del.txt")).sha256;
    let gets = 0;
    const opts = { fetch: blobFetch((x) => (x === theirs && gets++, x === bad ? refused(404, {}) : undefined)) };
    full = true;
    ca = viewClient(a, opts);
    check(await until(async () => (await a.stat("/Trash/del.txt")).fetchFailed?.room?.n >= 1, 15_000), `no room for both, ${how}: the row says it waits for room: ` + J(await a.stat("/Trash/del.txt")));
    check((await have()) === "init" && (await a.stat("/Trash/del.txt")).remote === true && /no room in this browser/.test((await a.stat("/Trash/del.txt")).fetchFailed.why), `no room for both, ${how}: this device's text is still there: ` + J(await have()));
    // (another file comes meanwhile, one with nothing here to keep)
    await b.create("/other.txt", { content: "other" });
    await until(() => settled(b, cb));
    await seen(a, ca, "/other.txt");
    check(await until(async () => (await contentOf(a, "/other.txt")) === "other"), `no room for both, ${how}: another file still comes`);
    // (asked for again after a while: still no room, so nothing is downloaded; a new page says the same)
    const n = ca.stats.noRoom;
    check(await until(() => ca.stats.noRoom > n), `no room for both, ${how}: looked at again`);
    await stop(ca);
    if (how === "resumed") W.CLIENT.roomMs = 60_000;
    ca = viewClient(a, opts);
    check(await until(() => ca.stats.noRoom > 0, 25_000) && gets === 1 && (await have()) === "init", `no room for both, ${how}: nothing downloaded while there is none, on a new page too: ` + J([gets, await have()]));
    full = false;
    if (how === "resumed") await ca.resume();
    check(await until(async () => { const e = await a.stat("/Trash/del.txt"); return !e.remote && !e.fetchFailed; }, 40_000) && (await have()) === "B's own", `no room for both, ${how}: it goes on once there is room`);
    const kept = [];
    for (const v of await a.history("/Trash/del.txt")) kept.push(new TextDecoder().decode(await a.versionById("/Trash/del.txt", v.id)));
    check(kept.filter((t) => t === "init").length === 1, `no room for both, ${how}: …this device's text in its version history, once: ` + J(kept));
  } finally {
    IDBObjectStore.prototype.put = put;
    W.CLIENT.roomMs = roomMs;
    await stop(ca);
    await stop(cb);
  }
}
/** A client's fetch that says which blob each request is for (its SHA-256) to `asked`, which may answer it itself: by the
 * site's address, or by the signed one it led to, kept by the client for the next time (the Workers server's doesn't name
 * the blob, and both servers' have a query). */
function blobFetch(asked) {
  const signed = new Map();
  return async (url, init) => {
    const at = new URL(String(url), location.href).pathname, sha = signed.get(at) ?? fileOf(at.split("/").at(-1)), own = asked(sha);
    if (own) return own;
    const res = await fetch(url, init);
    if (res.redirected) signed.set(new URL(res.url).pathname, sha);
    return res;
  };
}
/** B has "old" as /f.txt and A's "new" listed, with no room in B's browser for both: it waits.  `full`: what can't be
 * stored on B ("versions", or "notes" too, so not even why it waits); `gets`: downloads of "new"; `answers`: what a
 * blob's requests are answered instead, by its SHA-256. */
async function waitingForRoom(roomMs, full = "versions", old = "old", now = "new") {
  const t = { full: null, gets: 0, answers: new Map() }, ms = W.CLIENT.roomMs, put = IDBObjectStore.prototype.put;
  let sha;
  Object.assign(t, await twoDevices({ fetch: blobFetch((x) => {
    if (x === sha) t.gets++;
    return t.answers.get(x)?.();
  }) }));
  const { a, b, ca, cb } = t;
  W.CLIENT.roomMs = roomMs;
  IDBObjectStore.prototype.put = function (...x) {
    if (t.full && this.transaction.db === b.ws && (this.name === "versionBytes" || (t.full === "notes" && this.name === "entries" && x[0].fetchFailed))) throw new DOMException("the quota (a test's)", "QuotaExceededError");
    return put.apply(this, x);
  };
  t.end = async () => {
    IDBObjectStore.prototype.put = put;
    W.CLIENT.roomMs = ms;
    await stop(ca);
    await stop(cb);
  };
  try {
    await a.create("/f.txt", { content: old });
    await until(() => settled(a, ca));
    await seen(b, cb, "/f.txt");
    await until(async () => (await contentOf(b, "/f.txt")) === old);
    t.fid = (await b.stat("/f.txt")).fid;
    t.full = full;
    sha = (await a.write("/f.txt", now)).entry.sha256;
    t.bytes = async () => { const x = await new Promise((ok, no) => { const r = b.ws.transaction("fileBytes").objectStore("fileBytes").get(t.fid); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); return x && new TextDecoder().decode(x); };
    t.kept = async () => { const out = []; for (const v of await b.history("/f.txt")) out.push(new TextDecoder().decode(await b.versionById("/f.txt", v.id))); return out; };
    t.arrived = async () => (await contentOf(b, "/f.txt")) === now && !(await b.stat("/f.txt")).fetchFailed;
    await until(() => settled(a, ca));
    await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq });
    check((await until(() => cb.stats.noRoom > 0 && !cb.fetching)) && t.gets === 1 && (await t.bytes()) === old, `waiting for room (${full}): downloaded once, what B has stays: ` + J([cb.stats.noRoom, t.gets, await t.bytes()]));
    return t;
  } catch (e) {
    await t.end();
    throw e;
  }
}
async function noRoomSleeps() {
  // (#23025: the time a file waits for room until is past, and nothing can be asked for: the file deleted for good on the
  // other device, or the downloads' own wait or pause still on.  The queue sleeps until something can be, never runs over
  // and over; a file deleted leaves nothing of it here)
  for (const how of ["deleted", "busy", "rate"]) {
    const t = await waitingForRoom(300), { a, b, ca, cb } = t, what = `no room, ${how}`;
    try {
      if (how === "deleted") {
        await a.remove("/f.txt");
        await a.emptyTrash();
        await until(() => settled(a, ca));
        await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq });
        check(await until(async () => (await b.list("/", { recursive: true })).length === 0 && !(await b.stat("/Trash/f.txt"))), `${what}: gone on B`);
        check((await t.bytes()) === undefined, `${what}: …its bytes too: ` + J(await t.bytes()));
      } else {
        const x = await a.create("/x.txt", { content: "x" });
        t.answers.set(x.sha256, () => refused(how === "rate" ? 429 : 503, { error: how, retry_after: 5000 }));
        await until(() => settled(a, ca));
        await seen(b, cb, "/x.txt");
        check(await until(() => cb.wakes.has(how === "rate" ? "fetchPause" : "fetch")), `${what}: the downloads wait`);
      }
      // (past the time it waited for room until; then the runs over a second)
      await sleep(700);
      const own = cb.fetchQueue;
      let runs = 0;
      cb.fetchQueue = function (...x) { runs++; return own.apply(this, x); };
      await sleep(1000);
      check(runs <= 10, `${what}: the queue sleeps: ${runs} runs in a second`);
      if (how === "deleted") check(await until(() => !cb.wakes.has("fetchRoom")), `${what}: nothing left waiting: ` + J([...cb.wakes.keys()]));
      else {
        t.answers.clear();
        t.full = null;
        check(await until(async () => (await t.arrived()) && (await contentOf(b, "/x.txt")) === "x", 40_000), `${what}: both come by themselves once they can: ` + J([await b.stat("/f.txt"), await b.stat("/x.txt")]));
      }
    } finally { await t.end(); }
  }
}
async function noRoomForNote() {
  // (#23025: so full that not even why it waits can be written on the file's row: said all the same, and "Resume", on the
  // same connection or the next, looks for room before anything is downloaded again)
  const t = await waitingForRoom(60_000, "notes"), { b, cb } = t;
  const said = async () => [await b.stat("/f.txt"), (await b.list("/")).find((e) => e.path === "/f.txt")].every((e) => /^not synced: no room/.test(W.fileRowMeta(e, { notebook: new Set(), board: new Set() })));
  try {
    const raw = await new Promise((ok) => { b.ws.transaction("entries").objectStore("entries").get("/f.txt").onsuccess = (e) => ok(e.target.result); });
    check(raw.remote && !raw.fetchFailed && (await said()), "no room for the note: the row says it waits, with nothing written: " + J([raw, await b.stat("/f.txt")]));
    for (const at of ["resumed", "resumed on another connection"]) {
      if (at !== "resumed") {
        const was = cb.conn;
        await ctl("closeAll");
        check(await until(() => cb.conn && cb.conn !== was && cb.conn.welcomed, 20_000), `no room for the note, ${at}: connected again`);
      }
      const n = cb.stats.noRoom;
      await cb.resume();
      check((await until(() => cb.stats.noRoom > n && !cb.fetching)) && t.gets === 1 && (await t.bytes()) === "old" && (await said()), `no room for the note, ${at}: nothing downloaded, and the row still says it: ` + J([t.gets, await t.bytes(), await b.stat("/f.txt")]));
    }
    t.full = null;
    await cb.resume();
    check((await until(t.arrived)) && t.gets === 2 && J((await t.kept()).filter((x) => x === "old")) === J(["old"]), "no room for the note: once there is room it comes, what B had in its history: " + J([t.gets, await t.kept()]));
  } finally { await t.end(); }
}
async function noRoomReserves() {
  // (L2: before a file that waited for room is asked for again, what this device has of it is read and hashed: only in the
  // download's reservation, which covers that too, however small what comes in its place is)
  const mib = "old ".repeat(2 ** 18);
  for (const [what, old, now, free] of [["", "old", "new", 0], [", an empty file in place of 1 MiB", mib, "", 0], [", one byte in place of 1 MiB", mib, "x", 2]]) {
    const t = await waitingForRoom(60_000, "versions", old, now), { cb } = t, kept = async () => (await t.kept()).map((x) => (x === mib ? "1 MiB" : x)), last = old === mib ? "1 MiB" : old;
    let release;
    try {
      release = await W.reserve(W.RESERVE_BYTES - free);
      t.full = null;
      await cb.resume();
      check(await until(() => W.reserved().waiting > 0), `no room, all memory reserved${what}: the download waits for its share`);
      await sleep(200);
      check((await kept()).length === 0 && t.gets === 1, `no room, all memory reserved${what}: …nothing read or kept before it has it: ` + J([await kept(), t.gets]));
      release();
      check((await until(t.arrived)) && (await kept()).includes(last), `no room, all memory reserved${what}: then it comes, what B had in its history: ` + J(await kept()));
      check(await until(() => W.reserved().held === 0), `no room, all memory reserved${what}: every reservation released`);
      check((await t.b.stat("/f.txt")).had === undefined, `no room, all memory reserved${what}: nothing noted of what was here once it is replaced`);
    } finally {
      release?.();
      await t.end();
    }
  }
}
/** Every file of `w`, Trash's too, by path: its text. */
async function filesOf(w) {
  const o = {};
  for (const d of ["/", "/Trash"]) for (const e of await w.list(d, { recursive: true }).catch(() => [])) if (e.kind === "file") o[e.path] = e.remote ? "(not here)" : new TextDecoder().decode(await w.contents(e));
  return Object.fromEntries(Object.entries(o).sort());
}
const liveOf = (o) => Object.entries(o).filter(([p]) => !p.startsWith("/Trash/")).map(([, t]) => t).sort();
/** Whether both have the same files, `ok` of them, once each has read the log. */
const agreeing = (a, b, last, ok = () => true, of = (o) => o) => async () => {
  for (const w of [a, b]) await ctl("notice", { head: (await serverOps(w)).all.at(-1)?.seq ?? 0 });
  await sleep(150);
  [last.a, last.b] = [await filesOf(a), await filesOf(b)];
  return J(of(last.a)) === J(of(last.b)) && ok(last.a) && ok(last.b);
};
/** A file /f.txt and a folder whose identity comes before it (`order` "folder first") or after it: ids are random, so a
 * file that has no such folder within four is drawn again (else, once in a while, more than a thousand folders go up). */
async function fileAndFolder(w, content, order) {
  let f = await w.create("/f.txt", { content });
  for (let i = 0; ; i++) {
    const d = await w.mkdir("/d" + i);
    if (d.fid < f.fid === (order === "folder first")) return { f, dir: d.path };
    if (i % 4 < 3) continue;
    await w.forget("/f.txt");
    f = await w.create("/f.txt", { content });
  }
}
async function readoptedFolder() {
  // (#22868: a folder put in Trash on A, with a file in it that has other bytes on B.  A folder's file has no Trash mark of
  // its own, and once A's removal has reached B, its place there is inside Trash, where nothing can be made.  In both
  // orders of the first sync's journal, which goes by identity: the folder before the file, and after it)
  for (const order of ["folder first", "file first"]) for (const [how, deep] of [["trashed once A is up", false], ["trashed before A is up", false], ["trashed before A is up", true], ["B first", false], ["the same bytes", false], ["the file alone, the same bytes", false], ["trashed on B too", false]]) {
    const what = `readopted, a folder in Trash on A (${order}${deep ? ", a folder in it" : ""}, ${how})`;
    let { a, b, ca, cb } = await twoDevices();
    try {
      const { dir } = await fileAndFolder(a, "init", order);
      const at = dir + (deep ? "/in" : "") + "/f.txt";
      if (deep) await a.mkdir(dir + "/in");
      await a.rename("/f.txt", at);
      check(await until(() => settled(a, ca)), `${what}: up`);
      await seen(b, cb, at);
      check(await until(async () => { const e = await b.stat(at); return e && !e.remote; }), `${what}: on B`);
      await stop(ca);
      await stop(cb);
      await account();
      const same = how.endsWith("the same bytes"), late = how === "trashed once A is up" || same;
      if (!same) await b.write(at, "B's own");
      if (how === "trashed on B too") await b.remove(dir);
      if (late) { if (!same) await a.write(at, "A's own"); } else await a.remove(dir);
      if (how === "B first") { cb = viewClient(b); check(await until(() => settled(b, cb), 20_000), `${what}: B up`); }
      ca = viewClient(a);
      check(await until(() => settled(a, ca), 20_000), `${what}: A up`);
      if (late) { await a.remove(how.startsWith("the file") ? at : dir); check(await until(() => settled(a, ca), 20_000), `${what}: A's removal up`); }
      if (how !== "B first") cb = viewClient(b);
      const last = {}, want = { "trashed once A is up": ["A's own", "B's own"], "trashed before A is up": ["B's own", "init"] }[how] ?? [];
      const fine = (o) => J(liveOf(o)) === J(want) && (how !== "B first" || Object.values(o).includes("B's own"));
      const ok = how === "trashed on B too" ? async () => { [last.a, last.b] = [await filesOf(a), await filesOf(b)]; return !liveOf(last.a).length && !liveOf(last.b).length && J(last.a) === J(last.b) && J(Object.values(last.a)) === J(["init"]) && (await settled(b, cb)); } : agreeing(a, b, last, fine);
      check(await until(ok, 12_000), `${what}: ${want.length ? want.join(" and ") + " back in its folder, on both" : "in Trash on both"}: ` + J([last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.sha256?.slice(0, 4)])]));
    } finally {
      await stop(ca);
      await stop(cb);
    }
  }
}
/** Whose removal it was, where that decides whether B's own bytes go up (#22868). */
async function readoptedWhose() {
  const start = async (paths) => {
    const d = await twoDevices();
    // (its folder's identity before each file's: both go in the journal's first round)
    let dir = await d.a.mkdir("/d");
    for (let i = 0; dir.fid > "2"; i++) { await d.a.rename("/d", "/old" + i); dir = await d.a.mkdir("/d"); }
    let n = 0;
    for (const p of paths) for (;;) {
      const e = await d.a.create(p, { content: "init" });
      if (e.fid > dir.fid) break;
      await d.a.rename(p, `/older${n++}.txt`);
    }
    // (none of those left on either: a file B never changed goes up only once B has read the log, which some of these hold until
    // B has sent)
    for (let i = 0; i < n; i++) await d.a.remove(`/older${i}.txt`);
    await d.a.emptyTrash();
    await until(() => settled(d.a, d.ca));
    // (B has these very files, not the ones that had their names before)
    const has = async (w) => J((await w.list("/", { recursive: true })).map((e) => [e.path, e.ident]).sort());
    const same = async () => { await ctl("notice", { head: (await serverOps(d.b)).all.at(-1)?.seq ?? 0 }); await sleep(100); return (await has(d.a)) === (await has(d.b)) && (await Promise.all(paths.map((p) => d.b.stat(p)))).every((e) => e && !e.remote); };
    check(await until(same, 20_000), "readopted, whose removal: (the same on both before)");
    await stop(d.ca);
    await stop(d.cb);
    await account();
    return d;
  };
  {
    // (B had put the folder in Trash before; the file it edited, elsewhere here, is in it there: A's move, A's removal)
    let { a, b, ca, cb } = await start(["/i.txt"]);
    try {
      await b.remove("/d");
      await b.write("/i.txt", "B's own");
      await a.rename("/i.txt", "/d/m.txt");
      await a.write("/d/m.txt", "A's own");
      ca = viewClient(a);
      await until(() => settled(a, ca), 20_000);
      await a.remove("/d");
      await until(() => settled(a, ca), 20_000);
      cb = viewClient(b);
      const last = {};
      check(await until(agreeing(a, b, last, (o) => J(liveOf(o).filter((t) => t !== "init")) === J(["A's own", "B's own"])), 12_000), "readopted, whose removal: a file A moved into a folder both put in Trash: B's edit wins, both texts in place: " + J([last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path])]));
    } finally {
      await stop(ca);
      await stop(cb);
    }
  }
  // (A's removal reaches B after B's file is known to need sending, and before it is sent.  `first`: what B does
  // first.  Its send, before it reads A's log: only then it comes by the gate.  Or it reads: then its text is up at once, as a
  // file beside A's, and A's removal comes after both)
  for (const first of ["sent", "read"]) for (const file of [true, false]) {
    let { a, b, ca, cb } = await start(["/d/f.txt"]);
    const was = W.Outbox.prototype.scanPage, drains = W.Outbox.prototype.drainJournal;
    // (B's looks at what it has to send are held from before the page that says its file is to go once more: none begun
    // earlier is still going as that page is kept, which could send it before A's removal)
    let open, held = false, closing = false;
    const looks = new Set(), gate = new Promise((ok) => (open = ok));
    try {
      await a.write("/d/f.txt", "A's own");
      await b.write("/d/f.txt", "B's own");
      ca = viewClient(a);
      await until(() => settled(a, ca), 20_000);
      W.Outbox.prototype.scanPage = async function (...x) {
        if (this.w.device !== b.device) return was.apply(this, x);
        if (closing && !held) { held = true; await gate; }
        const run = was.apply(this, x);
        looks.add(run);
        try { return await run; } finally { looks.delete(run); }
      };
      const head = (await serverOps(a)).all.at(-1).seq, sent = async () => (await serverOps(b)).mine.some((o) => o.path === "/d/f.txt");
      if (first === "read") W.Outbox.prototype.drainJournal = async function (...x) {
        if (this.w.device === b.device && ((await metaGet(b.ws, `sync:${this.ns}:cursor`)) ?? 0) < head) return { made: 0, full: false, more: true, wait: true };
        return drains.apply(this, x);
      };
      const index = W.confirmedIndex(b);
      cb = viewClient(b, first === "sent" ? { onIndex: async (page) => { await until(sent, 20_000); closing = true; await Promise.allSettled([...looks]); return index(page); } } : {});
      const got = await until(first === "sent" ? async () => held && ((await metaGet(b.ws, `sync:${nsOf(cb)}:successors`)) ?? []).length > 0 : async () => (await sent()) && (await settled(b, cb)), 20_000);
      await a.remove(file ? "/d/f.txt" : "/d");
      await until(() => settled(a, ca), 10_000);
      const gone = await until(async () => { await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq }); await sleep(100); return !(await b.stat("/d/f.txt")); }, 6_000);
      open();
      const last = {};
      const both = (o) => J((first === "sent" ? liveOf(o) : Object.values(o)).filter((t) => t !== "init").sort()) === J(["A's own", "B's own"]);
      const agree = await until(agreeing(a, b, last, both), 12_000);
      check(got && gone && agree, `readopted, whose removal: A's of the ${file ? "file" : "folder"}, ${first === "sent" ? "read before B's bytes went: both texts in place" : "after B's bytes went: both texts there, in Trash or in place"}: ` + J([got, gone, last]));
    } finally {
      open();
      Object.assign(W.Outbox.prototype, { scanPage: was, drainJournal: drains });
      await stop(ca);
      await stop(cb);
    }
  }
  {
    // (the person on B puts a large folder in Trash, its removal and its files' echoes read together: it stays there)
    const was = W.D11.chunk;
    W.D11.chunk = 10;
    const files = Array.from({ length: 14 }, (_, i) => `/d/f${i}.txt`);
    let { a, b, ca, cb } = await start(files);
    try {
      const d = (await b.stat("/d")).fid;
      let f = files[0];
      for (const p of files) if ((await b.stat(p)).fid > d) f = p;
      await b.write(f, "B's own");
      await a.write(f, "A's own");
      ca = viewClient(a);
      await until(() => settled(a, ca), 20_000);
      await ctl("set", { set: { dropPulled: 50 } });
      cb = viewClient(b);
      const sent = await until(async () => (await serverOps(b)).mine.some((o) => (o.op === "adopt" || o.op === "write") && o.path === f), 20_000);
      // (a write, where A's file has been read by then)
      await sleep(300);
      await b.remove("/d");
      const removed = await until(async () => (await serverOps(b)).mine.some((o) => o.op === "remove"), 8_000);
      await ctl("set", { set: { dropPulled: 0, dropIndex: 0 } });
      await stop(cb);
      cb = viewClient(b);
      await until(() => settled(b, cb), 15_000);
      await sleep(1500);
      const last = {};
      // (A's side of the large move may take a moment more)
      const both = await until(agreeing(a, b, last, (o) => !Object.keys(o).some((p) => p.startsWith("/d/"))), 12_000);
      check(sent && removed && both, "readopted, whose removal: a large folder the person here put in Trash stays there: " + J([sent, removed, liveOf(last.a).length, liveOf(last.b).length]));
    } finally {
      W.D11.chunk = was;
      await ctl("set", { set: { dropPulled: 0, dropIndex: 0 } });
      await stop(ca);
      await stop(cb);
    }
  }
}
/** (#22868) Two devices that synced a small tree, stopped, the synced data deleted; then at random: files written, moved and
 * put in Trash on both, folders too, before they sync again and (A) once it has; one after the other or at once.  At rest
 * both have the same files, in place and in Trash, and each text that was in place on a device as it started again is on
 * both: in place, or in Trash if anyone put something there; but a text a device wrote over may give way to what it wrote.  (Folders in folders aren't put in Trash by themselves: one put there before the
 * folder it was in can come back in another place on one device, #22957.) */
async function readoptedAtRandom(from, count) {
  for (let seed = from; seed < from + count; seed++) {
    let r = (seed + 1) * 0x9e3779b1 >>> 0;
    const rnd = (n) => { r = (r + 0x6d2b79f5) >>> 0; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
    let { a, b, ca, cb } = await twoDevices(), texts = 0, trashed = false;
    // (texts someone wrote over on the device that had them: older versions of what is there now, by that device's word)
    const over = new Set();
    const log = [];
    try {
      for (const d of rnd(2) ? ["/d", "/d/s", "/e"] : ["/e", "/d", "/d/s"]) await a.mkdir(d);
      const start = ["/d/f.txt", "/d/s/g.txt", "/e/h.txt", "/i.txt"];
      for (const p of start) await a.create(p, { content: "init " + p });
      await until(() => settled(a, ca));
      for (const p of start) { await seen(b, cb, p); await until(async () => { const e = await b.stat(p); return e && !e.remote; }); }
      await stop(ca);
      await stop(cb);
      await account();
      const act = async (w, name) => {
        const all = (await w.list("/", { recursive: true })).filter((e) => !e.path.startsWith("/Trash")), files = all.filter((e) => e.kind === "file"), dirs = all.filter((e) => e.kind === "folder"), tops = dirs.filter((e) => e.path.lastIndexOf("/") === 0);
        const e = files[rnd(files.length || 1)], k = rnd(10);
        const step = k < 5 && e ? ["write", e.path, `${name} ${++texts}`] : k < 6 && e ? ["remove", e.path] : k < 8 && tops.length ? ["remove", tops[rnd(tops.length)].path] : k < 9 && e ? ["rename", e.path, (dirs.length ? dirs[rnd(dirs.length)].path : "") + "/m" + ++texts + ".txt"] : ["create", `/n${++texts}.txt`];
        log.push(name + " " + step.join(" "));
        if (step[0] === "remove") trashed = true;
        if (step[0] === "write") over.add(new TextDecoder().decode(await w.contents(e)));
        if (step[0] === "create") await w.create(step[1], { content: `${name} new ${texts}` });
        else await w[step[0]](step[1], step[2]);
      };
      for (let n = rnd(4); n > 0; n--) await act(a, "A");
      for (let n = rnd(4); n > 0; n--) await act(b, "B");
      const how = rnd(3), go = how === 2 ? await holdDrains() : null, before = [...liveOf(await filesOf(a)), ...liveOf(await filesOf(b))];
      log.push(["A first", "B first", "at once"][how]);
      if (how === 1) { cb = viewClient(b); await until(() => settled(b, cb), 20_000); }
      ca = viewClient(a);
      if (how === 2) { cb = viewClient(b); await go(); }
      await until(() => settled(a, ca), 20_000);
      const dropped = new Set();
      if (how === 0) {
        for (let n = rnd(3); n > 0; n--) { const was = await filesOf(a); await act(a, "A"); const is = Object.values(await filesOf(a)); for (const t of Object.values(was)) if (!is.includes(t)) dropped.add(t); }
        await until(() => settled(a, ca), 20_000);
        cb = viewClient(b);
      }
      const last = {}, fine = (o) => { const all = Object.values(o), live = liveOf(o); return before.every((t) => (trashed ? all : live).includes(t) || dropped.has(t) || over.has(t)); };
      check(await until(agreeing(a, b, last, fine), 12_000), `readopted at random, seed ${seed}: ` + J([log, before, last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.sha256?.slice(0, 4), o.base?.slice(0, 4)])]));
    } finally {
      await stop(ca);
      await stop(cb);
    }
  }
}
/** The next two clients' first drains held until each has one to make: neither has read the other's. */
async function holdDrains() {
  const was = W.Outbox.prototype.drainJournal;
  let n = 0, open;
  const both = new Promise((ok) => (open = ok));
  W.Outbox.prototype.drainJournal = async function (...x) { if (!this.heldOnce) { this.heldOnce = true; if (++n >= 2) open(); await both; } return was.apply(this, x); };
  return async () => { await Promise.race([both, sleep(8000)]); open(); W.Outbox.prototype.drainJournal = was; };
}

async function readoptedModel() {
  await readoptedAtRandom(0, 5);
}

async function firstTrashFolder() {
  // (#22984: what is in a folder already in Trash as the first sync begins goes up too, before the folder's removal, so
  // the folder can come back anywhere with all that was in it.  Both orders of the journal, which goes by identity)
  for (const order of ["folder first", "file first"]) {
    const start = async () => {
      const d = await twoDevices();
      return { ...d, ...(await fileAndFolder(d.a, "init", order)) };
    };
    const again = async (d, paths) => {
      check(await until(() => settled(d.a, d.ca)), `first sync, Trash's folder (${order}): up`);
      for (const p of paths) { await seen(d.b, d.cb, p); await until(async () => { const e = await d.b.stat(p); return e && !e.remote; }); }
      await stop(d.ca);
      await stop(d.cb);
      await account();
    };
    const log = async (w) => (await serverOps(w)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.sha256?.slice(0, 4)]);
    {
      // (never on a server: a file in a folder in it, a notebook; brought back on the other device)
      let { a, b, ca, cb, f, dir } = await start();
      const what = `first sync, Trash's folder (${order}), new`;
      try {
        await again({ a, b, ca, cb }, []);
        await a.mkdir(dir + "/in");
        await a.rename("/f.txt", dir + "/in/f.txt");
        const nb = await a.create(dir + "/n.ipynb");
        await a.remove(dir);
        ca = viewClient(a);
        check(await until(() => settled(a, ca), 20_000), `${what}: up`);
        const sent = (await serverOps(a)).all, at = (g) => sent.findIndex(g), rm = at((o) => o.op === "remove");
        check(at((o) => o.fid === f.fid) >= 0 && at((o) => o.fid === f.fid) < rm && at((o) => o.ref === nb.ref) >= 0 && at((o) => o.ref === nb.ref) < rm && sent.filter((o) => o.op === "remove").length === 1, `${what}: its files sent, then its removal, once: ` + J(await log(a)));
        const here = await a.list("/", { recursive: true }), listed = await metaGet(a.ws, `sync:${nsOf(ca)}:listed`);
        check(here.filter((e) => e.kind !== "folder").every((e) => e.path.startsWith("/Trash/")) && !(listed?.paths ?? []).length, `${what}: still in Trash here, nothing listed: ` + J([here.map((e) => e.path), listed]));
        cb = viewClient(b);
        const t = "/Trash" + dir;
        check(await until(async () => !!(await b.stat(t + "/in/f.txt")) && !!(await b.stat(t + "/n.ipynb")), 12_000), `${what}: in Trash on the other device`);
        await b.restore(t);
        const last = {};
        check(await until(agreeing(a, b, last, (o) => o[dir + "/in/f.txt"] === "init"), 12_000) && !!(await a.stat(dir + "/n.ipynb")), `${what}: brought back there: in place on both, with its text: ` + J([last, await log(a)]));
      } finally { await stop(ca); await stop(cb); }
    }
    for (const how of ["A first", "B first"]) {
      // (A's newer text in a folder it put in Trash, B's old one in place)
      let { a, b, ca, cb, dir } = await start();
      const what = `first sync, Trash's folder (${order}), a newer text in it (${how})`;
      try {
        await a.rename("/f.txt", dir + "/f.txt");
        await again({ a, b, ca, cb }, [dir + "/f.txt"]);
        await a.write(dir + "/f.txt", "A's newer");
        await a.remove(dir);
        if (how === "A first") { ca = viewClient(a); await until(() => settled(a, ca), 20_000); cb = viewClient(b); }
        else { cb = viewClient(b); await until(() => settled(b, cb), 20_000); ca = viewClient(a); }
        const last = {}, want = how === "A first" ? (o) => J(liveOf(o)) === J(["A's newer", "init"]) : (o) => J(Object.entries(o)) === J([["/Trash" + dir + "/f.txt", "init"]]);
        check(await until(agreeing(a, b, last, want), 12_000), `${what}: ${how === "A first" ? "both texts in place" : "in Trash, as a file by itself"}, on both: ` + J([last, await log(a)]));
      } finally { await stop(ca); await stop(cb); }
    }
    {
      // (B moved the file into a folder and put that in Trash; A has written it since)
      let { a, b, ca, cb, dir } = await start();
      const what = `first sync, Trash's folder (${order}), a file moved into it`;
      try {
        await again({ a, b, ca, cb }, ["/f.txt", dir]);
        await b.rename("/f.txt", dir + "/f.txt");
        await b.remove(dir);
        ca = viewClient(a);
        await until(() => settled(a, ca), 20_000);
        await a.write("/f.txt", "A's newer");
        await until(() => settled(a, ca), 20_000);
        cb = viewClient(b);
        const last = {};
        check(await until(agreeing(a, b, last, (o) => Object.values(o).includes("A's newer")), 12_000), `${what}: A's newer text on both: ` + J([last, await log(a)]));
      } finally { await stop(ca); await stop(cb); }
    }
    {
      // (a new folder, and a file, at the place the one in Trash had: they keep their names, on both)
      let { a, b, ca, cb, f } = await start();
      const what = `first sync, Trash's folder (${order}), its name taken again`;
      try {
        await again({ a, b, ca, cb }, []);
        // (the one in Trash first in the journal, or last)
        let dir = "", old;
        for (let i = 0; !dir; i++) {
          const p = "/same" + i;
          old = await a.mkdir(p);
          await a.create(p + "/in.txt", { content: "old" });
          await a.remove(p);
          if ((await a.mkdir(p)).fid > old.fid === (order === "folder first")) dir = p; else await a.remove(p);
        }
        await a.create(dir + "/in.txt", { content: "new" });
        ca = viewClient(a);
        check(await until(() => settled(a, ca), 20_000), `${what}: up`);
        cb = viewClient(b);
        const last = {};
        check(await until(agreeing(a, b, last, (o) => o[dir + "/in.txt"] === "new" && Object.values(o).filter((t) => t === "old").length >= 1), 12_000) && !(await b.stat(dir + " (2)")) && !(await a.stat(dir + " (2)")), `${what}: the new one at its place, the old one's file in Trash, on both: ` + J([last, await log(a)]));
        check(!((await metaGet(a.ws, `sync:${nsOf(ca)}:listed`))?.paths ?? []).length, `${what}: nothing listed`);
      } finally { await stop(ca); await stop(cb); }
    }
    {
      // (a folder put in Trash, then the folder it was in: each by itself in Trash)
      let { a, b, ca, cb } = await start();
      const what = `first sync, Trash's folder (${order}), one that was in another`;
      try {
        await again({ a, b, ca, cb }, []);
        let q, n = 0;
        for (;;) {
          const p = await a.mkdir("/out" + ++n);
          q = await a.mkdir("/out" + n + "/q");
          if (q.fid > p.fid === (order === "folder first")) break;
        }
        await a.create("/out" + n + "/q/f.txt", { content: "deep" });
        await a.remove("/out" + n + "/q");
        await a.remove("/out" + n);
        ca = viewClient(a);
        check(await until(() => settled(a, ca), 20_000), `${what}: up`);
        cb = viewClient(b);
        const last = {};
        check(await until(agreeing(a, b, last, (o) => o["/Trash/q/f.txt"] === "deep"), 12_000) && !!(await b.stat("/Trash/out" + n)) && !(await b.stat("/out" + n)), `${what}: both in Trash, on both, neither in the other: ` + J([last, await log(a)]));
      } finally { await stop(ca); await stop(cb); }
    }
    {
      // (put in Trash here, its removal not up yet; the other device has deleted a file in it for good: gone here too.
      // Then the folder brought back here while its first removal is still to be read: nothing listed)
      let { a, b, ca, cb, dir } = await start();
      const what = `Trash's folder (${order}), a file in it deleted for good elsewhere`;
      try {
        await a.rename("/f.txt", dir + "/f.txt");
        await a.create(dir + "/g.txt", { content: "g" });
        check(await until(() => settled(a, ca)), `${what}: up`);
        for (const p of [dir + "/f.txt", dir + "/g.txt"]) await seen(b, cb, p);
        await stop(ca);
        await b.remove(dir + "/f.txt");
        await b.emptyTrash();
        check(await until(() => settled(b, cb)), `${what}: deleted there`);
        await a.remove(dir);
        ca = viewClient(a);
        const last = {};
        check(await until(agreeing(a, b, last, (o) => J(Object.values(o)) === J(["g"])), 12_000), `${what}: only the other file, in Trash, on both: ` + J([last, await log(a)]));
        await stop(ca);
        await a.restore("/Trash" + dir);
        await a.remove(dir);
        await a.restore("/Trash" + dir);
        await a.write(dir + "/g.txt", "g2");
        ca = viewClient(a);
        check(await until(agreeing(a, b, last, (o) => J(Object.entries(o)) === J([[dir + "/g.txt", "g2"]])), 12_000) && !((await metaGet(a.ws, `sync:${nsOf(ca)}:listed`))?.paths ?? []).length, `${what}: brought back: in place on both, nothing listed: ` + J([last, await log(a)]));
      } finally { await stop(ca); await stop(cb); }
    }
  }
}
async function readoptedPurged() {
  // (#23027: B's own text of a file, its adopt sent but the answer not read, as A puts the file in Trash and empties it: A
  // never saw that text, so it stays and goes up again)
  for (const how of ["trash and purge unseen", "trash unseen, purge none"]) {
    let { a, b, ca, cb } = await twoDevices();
    try {
      await a.create("/p.txt", { content: "init" });
      await until(() => settled(a, ca));
      await seen(b, cb, "/p.txt");
      await until(async () => { const e = await b.stat("/p.txt"); return e && !e.remote; });
      await stop(ca); await stop(cb); await account();
      await a.write("/p.txt", "A's own");
      await b.write("/p.txt", "B's own");
      ca = viewClient(a);
      check(await until(() => settled(a, ca), 20_000), `readopted, ${how}: A up`);
      await ctl("set", { set: { dropPulled: 50 } });
      cb = viewClient(b);
      const sent = await until(async () => (await serverOps(b)).mine.some((o) => o.op === "adopt" && o.path === "/p.txt"), 8_000);
      await sleep(300);
      await stop(cb);
      await ctl("set", { set: { dropPulled: 0, dropIndex: 0 } });
      await a.remove("/p.txt");
      await until(() => settled(a, ca), 15_000);
      if (how.startsWith("trash and")) await a.emptyTrash();
      await until(() => settled(a, ca), 15_000);
      const pre = await filesOf(b);
      cb = viewClient(b);
      await until(() => settled(b, cb), 15_000);
      const last = {};
      const ok = await until(agreeing(a, b, last, (o) => Object.values(o).includes("B's own")), 10_000);
      check(sent && ok, `readopted, ${how}: B's text kept: ` + J([sent, pre, last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.sha256?.slice(0, 4)])]));
    } finally {
      await ctl("set", { set: { dropPulled: 0, dropIndex: 0 } });
      await stop(ca); await stop(cb);
    }
  }
}

async function overtakenTrash() {
  // (#22856: in Trash on both; A brings it back (and edits it) while B, which hasn't read that, empties its Trash.  A's
  // side stays and is made again, on both, under its own identity; what was in Trash as it was deleted goes)
  const names = async (w) => (await w.list("/", { recursive: true })).filter((e) => !e.path.startsWith("/Trash")).map((e) => e.path).sort();
  for (const how of ["a file", "a folder", "a notebook", "read before", "put back in Trash", "a large folder"]) {
    const what = `overtaken Trash, ${how}`;
    const { a, b, ca: ca0, cb: cb0 } = await twoDevices();
    let ca = ca0, cb = cb0;
    const chunk = W.D11.chunk;
    if (how === "a large folder") W.D11.chunk = 20;
    try {
      await a.mkdir("/d/in");
      const f = await a.create("/d/f.txt", { content: "f" });
      await a.create("/d/in/g.txt", { content: "g" });
      const nb = await a.create("/d/n.ipynb");
      const top = how === "a file" ? "/d/f.txt" : how === "a notebook" ? "/d/n.ipynb" : "/d", there = "/Trash" + top.slice(top.lastIndexOf("/"));
      if (how === "a large folder") for (let i = 0; i < 40; i++) await a.create(`/d/x${i}.txt`, { content: "x" + i });
      await a.remove(top);
      check(await until(() => settled(a, ca), 20_000), `${what}: up`);
      const trash = async (w) => (await w.list("/Trash", { recursive: true }).catch(() => [])).map((e) => e.path).sort();
      // (the server here tells no other device by itself)
      const tell = async () => { for (const w of [a, b]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq }); await sleep(150); };
      // (what is in it too: a file there may stay without its bytes here)
      check(await until(async () => (await tell(), await b.stat(there)) && J(await trash(b)) === J(await trash(a)), 20_000), `${what}: in Trash on B: ` + J([await trash(a), await trash(b)].map((x) => x.slice(0, 6))));
      await stop(cb);
      // (its own large removal may still be on its way back in: later, then)
      const later = async (f) => { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i > 100 || !String(e).includes("large move")) throw e; await sleep(100); } };
      const back = async () => { await later(() => a.restore(there)); if (how === "a file" || how === "a folder") await a.write("/d/f.txt", "f2"); };
      if (how !== "read before") await back();
      if (how === "put back in Trash") await a.remove(top);
      check(await until(() => settled(a, ca), 20_000), `${what}: brought back on A`);
      const want = how === "put back in Trash" || how === "read before" ? [] : await names(a), ids = (await a.list("/d", { recursive: true }).catch(() => [])).map((e) => e.ident).sort();
      // (B's own empties Trash as it was, then connects; "put back in Trash": the deletion finds it in Trash)
      await later(() => b.emptyTrash());
      cb = viewClient(b);
      check(await until(() => settled(b, cb), 20_000) && (await serverOps(b)).mine.some((o) => o.op === "forget"), `${what}: B's deletion up`);
      const last = {};
      const same = async () => { await tell(); [last.a, last.b] = [await names(a), await names(b)]; return J(last.a) === J(want) && J(last.b) === J(want) && (await settled(a, ca)) && (await settled(b, cb)); };
      check(await until(same, 20_000), `${what}: ${want.length ? "in place" : "gone"} on both: ` + J([want.slice(0, 8), last.a?.slice(0, 8), last.b?.slice(0, 8), (await serverOps(a)).all.slice(-12).map((o) => [o.device.slice(0, 4), o.op, o.path])]));
      if (want.length) {
        const now = (await a.list("/d", { recursive: true })).map((e) => e.ident).sort(), text = how === "a file" || how === "a folder" ? "f2" : "f";
        check(J(now) === J(ids) && (how === "a notebook" || (await until(async () => (await contentOf(b, "/d/f.txt")) === text, 8_000))), `${what}: the same identities, A's text on B`);
      } else check(await until(async () => (await tell(), !(await trash(a)).length) && !(await trash(b)).length, 10_000), `${what}: not in Trash either: ` + J([await trash(a), await trash(b)]));
      check(!((await metaGet(a.ws, `sync:${nsOf(ca)}:again`)) ?? []).length, `${what}: nothing left to make again`);
      void f; void nb;
    } finally {
      W.D11.chunk = chunk;
      await stop(ca);
      await stop(cb);
    }
  }
}
async function emptiedUnread() {
  // (B, away, deletes a folder and empties its Trash, while A's file made in it, its text edited there, and what it moved into it are
  // on the server: B can't have meant those.  They stay, on both; what B had read goes.  B's deletion says what it had read,
  // in its sealed op only)
  for (const how of ["", "a large folder", "B starts over", "A away too"]) {
    const what = `Trash emptied unread${how && `, ${how}`}`, f = await sealedFixture(await account()), pb = await f.device(), a = await fresh(), b = await fresh(), chunk = W.D11.chunk;
    let ca = viewClient(a, sealedWith(f)), cb = viewClient(b, sealedWith(f, pb));
    await ctl("set", { set: { serverNotices: true } });
    try {
      if (how === "a large folder") W.D11.chunk = 5;
      await a.create("/d/old.txt", { content: "old" });
      await a.create("/d/f.txt", { content: "f" });
      await a.create("/m/k.txt", { content: "k" });
      if (how === "a large folder") for (let i = 0; i < 12; i++) await a.create(`/d/x${i}.txt`, { content: "x" + i });
      const want0 = await filesHere(a);
      check(await until(async () => J(await filesHere(b)) === J(want0) && (await settled(a, ca)) && (await settled(b, cb)), 20_000), `${what}: on both first: ` + J([want0, await filesHere(b)]));
      const read = cb.debug().cursor;
      await stop(cb);
      await a.create("/d/new.txt", { content: "new" });
      const r = await a.read("/d/f.txt");
      await a.write("/d/f.txt", "f2", { base: r.rev, fid: r.entry.fid });
      await a.rename("/m", "/d/m");
      check(await until(() => settled(a, ca), 20_000), `${what}: A's up`);
      if (how === "A away too") await stop(ca);
      await b.remove("/d");
      await b.emptyTrash();
      if (how === "B starts over") await obligeRebuild(b, nsOf(cb));
      cb = viewClient(b, sealedWith(f, pb));
      const forgot = (await all(b.ws, "ops")).at(-1);
      check(forgot.op === "emptyTrash" && forgot.view === read, `${what}: its op says what B had read: ` + J([forgot, read]));
      if (how === "A away too") { await until(() => settled(b, cb), 20_000); ca = viewClient(a, sealedWith(f)); }
      const want = { "/d/f.txt": "f2", "/d/m/k.txt": "k", "/d/new.txt": "new" }, last = [];
      // (/m, which A moved into the folder and B had where it was: at one of the two, the same on both)
      const want2 = { "/d/f.txt": "f2", "/d/new.txt": "new", "/m/k.txt": "k" };
      const same = async () => { last.splice(0, 2, await filesHere(a), await filesHere(b)); return [want, want2].some((w) => last.every((x) => J(Object.entries(x).sort()) === J(Object.entries(w)))) && (await settled(a, ca)) && (await settled(b, cb)); };
      check(await until(same, 25_000), `${what}: what B hadn't read stays, on both, the rest goes: ` + J(last));
      check(!(await a.list("/Trash")).length && !(await b.list("/Trash")).length, `${what}: nothing left in Trash: ` + J([(await a.list("/Trash")).map((e) => e.path), (await b.list("/Trash")).map((e) => e.path)]));
    } finally {
      W.D11.chunk = chunk;
      await ctl("set", { set: { serverNotices: false } });
      await stop(ca);
      await stop(cb);
    }
  }
}
async function emptiedAtRandom() {
  // (two devices that go on and off at random, make, edit, move, delete and take back files and folders, and empty their Trash
  // without having read what the other did; ops refused, acks lost, connections closed.  No text is lost, and both come to rest.
  // Each text has a token of its own: it may be missing at the end only if a person deleted it for good who had it in Trash then,
  // and nobody has taken it back since, by what that person's device had read, without putting it in Trash again.  SYNC_ROUNDS=n: n rounds from other seeds, for a machine
  // of its own.)
  const more = window.__rounds ?? 0;
  for (let i = 0; i < (more || 4); i++) {
    const seed = more ? (Math.random() * 2 ** 32) >>> 0 : i + 1, { bad, trace, tokens } = await unreadRound(seed);
    check(!bad.length, `Trash emptied at random, round ${i + 1}, seed ${seed}, ${tokens} texts: no text lost` + (bad.length ? ": " + J({ bad, trace }) : ""));
  }
}
async function unreadRound(seed) {
  let s = seed | 0;
  const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const below = (n) => Math.floor(rnd() * n), pick = (l) => l[below(l.length)];
  const f0 = await sealedFixture(await account()), pb = await f0.device(), wa = await fresh(), wb = await fresh(), restores = [], texted = [];
  // (each restore of the log, and each text, as a device reads it)
  const f = { ...f0, kit: { ...f0.kit, verifyRow: async (...x) => { const v = await f0.kit.verifyRow(...x); if (v.op.op === "restore") restores.push([x[2].seq, x[2].device, v.op.fid]); if (v.op.sha256) texted.push([x[2].seq, v.op.sha256]); return v; } } };
  await f.provider.chain(true);
  await ctl("set", { set: { serverNotices: true } });
  const devices = [{ n: "A", w: wa, with: () => sealedWith(f) }, { n: "B", w: wb, with: () => sealedWith(f, pb) }];
  const trace = [], tokens = [], textOf = {}, purged = new Map(), back = new Map();
  // (taken back, and not read of by a device that deleted it for good)
  const stillBack = (t) => { const b = back.get(t), seq = b && Math.max(...restores.filter(([, dv, fid]) => dv === b[0] && fid === b[1]).map(([n]) => n)); return !!b && !(seq > 0 && seq <= purged.get(t)); };
  let k = 0;
  const dec = (c) => (c instanceof Uint8Array ? new TextDecoder().decode(c) : typeof c === "string" ? c : "");
  const listed = async (w) => (await Promise.all(["/", "/Trash"].map((p) => w.list(p, { recursive: true }).catch(() => [])))).flat();
  const texts = async (w) => { const out = new Map(); for (const e of await listed(w)) if (e.kind === "file") out.set(e.path, e.remote ? "(remote)" : dec(await w.contents(e).catch(() => "(not read)"))); return out; };
  // (the tokens a person sees at a path; one of a file not downloaded yet too)
  const tokensAt = async (w, at) => {
    const seen = await texts(w);
    for (const e of await listed(w)) if (e.kind === "file" && textOf[e.sha256] !== undefined) seen.set(e.path, textOf[e.sha256]);
    return [...seen].filter(([p]) => p === at || p.startsWith(at + "/")).flatMap(([, t]) => t.match(/<[AB]\d+>/g) ?? []);
  };
  const token = async (d, make, before = "") => {
    const t = `<${d.n}${++k}>`;
    await make(before + t);
    tokens.push(t);
    const o = (await all(d.w.ws, "ops")).at(-1);
    if (o?.sha256) textOf[o.sha256] = before + t;
    return t;
  };
  const create = (d, p) => token(d, (content) => d.w.create(p, { content }));
  const remove = async (d, p) => { for (const t of await tokensAt(d.w, p)) back.delete(t); return d.w.remove(p); };
  const restore = async (d, p) => { const ts = await tokensAt(d.w, p), e = await d.w.restore(p); for (const t of ts) back.set(t, [d.w.device, e.fid]); return e; };
  const purge = async (d, p) => {
    // (what goes from the device by it: something may come into Trash in the moment before)
    const from = d.c ? ((await metaGet(d.w.ws, `sync:${nsOf(d.c)}:cursor`)) ?? 0) : 0, was = new Set(await tokensAt(d.w, ""));
    await d.w.emptyTrash([p]);
    const now = new Set(await tokensAt(d.w, "")), { view = 0 } = (await all(d.w.ws, "ops")).findLast((o) => o.op === "emptyTrash");
    for (const [seq, sha] of texted) if (seq > from && seq <= view) for (const t of textOf[sha]?.match(/<[AB]\d+>/g) ?? []) was.add(t);
    for (const t of was) if (!now.has(t)) purged.set(t, Math.max(view, purged.get(t) ?? 0));
  };
  const act = async (d, trashy) => {
    const w = d.w, x = rnd(), live = (await w.list("/", { recursive: true })).filter((e) => !e.path.startsWith("/Trash")), trash = (await w.list("/Trash")).filter((e) => e.trashed);
    const folders = live.filter((e) => e.kind === "folder"), files = live.filter((e) => e.kind === "file" && !e.remote), said = (...a) => trace.push([d.n, ...a]);
    const name = () => `${folders.length && rnd() < 0.6 ? pick(folders).path : ""}/${pick(["a", "b", "c", "d", "e"])}`;
    try {
      if (!trashy) {
        if (x < 0.32) { const p = name() + ".txt"; said("create", p, await create(d, p)); }
        else if (x < 0.66 && files.length) {
          const e = pick(files), r = await w.read(e.path), was = dec(r.content);
          if (!r.entry?.remote) said("append", e.path, was, await token(d, (t) => w.write(e.path, t, { base: r.rev, fid: r.entry.fid }), was));
        } else if (x < 0.77) { const p = name(); await w.mkdir(p); said("mkdir", p); }
        else if (x < 0.93 && live.length) { const e = pick(live), to = name() + (e.kind === "file" ? ".txt" : ""); await w.rename(e.path, to); said("rename", e.path, to); }
        else if (live.length) { const e = pick(live); await remove(d, e.path); said("remove", e.path); }
      } else if (x < 0.4) {
        // (taken back, a folder of it moved out)
        const deep = [];
        for (const e of trash) for (const y of e.kind === "folder" ? await w.list(e.path, { recursive: true }) : []) if (y.kind === "folder") deep.push([e, y]);
        if (deep.length) {
          const [e, y] = pick(deep), at = await restore(d, e.path), to = "/s" + ++k;
          await w.rename(at.path + y.path.slice(e.path.length), to);
          said("restore", e.path, at.path, "and move out", y.path, to);
        } else if (trash.length) { const e = pick(trash), at = await restore(d, e.path); said("restore", e.path, at.path); }
        else if (folders.length) { const e = pick(folders); await remove(d, e.path); said("remove", e.path); }
      } else if (x < 0.6 && folders.length) {
        // (a folder deleted for good and made anew, one file of it kept)
        const e = pick(folders), inIt = (await w.list(e.path)).filter((y) => y.kind === "file");
        if (!inIt.length) return;
        const y = pick(inIt), out = `/o${++k}.txt`;
        await w.rename(y.path, out);
        await purge(d, (await remove(d, e.path)).path);
        await w.mkdir(e.path);
        await w.rename(out, y.path);
        said("made anew", e.path, "with", y.path, await create(d, `${e.path}/new${k}.txt`));
      } else if (x < 0.8 && trash.length) { const e = pick(trash); await purge(d, e.path); said("delete for good", e.path); }
      else if (folders.length) { const p = `${pick(folders).path}/${pick(["a", "b", "c"])}`; await w.mkdir(p); said("deeper", p, await create(d, `${p}/f${++k}.txt`)); }
    } catch (e) { said("refused here", String(e?.message ?? e).slice(0, 80)); }
  };
  const on = (d) => { d.c = viewClient(d.w, d.with()); }, off = async (d) => { const c = d.c; d.c = undefined; await stop(c); };
  if (rnd() < 0.5) for (let i = 0; i < 6; i++) await act(devices[0], false);
  for (const d of devices) on(d);
  try {
    for (let i = 30 + below(40); i > 0; i--) {
      const d = pick(devices), y = rnd();
      if (y < 0.12 && d.c) { const at = ((await metaGet(d.w.ws, `sync:${nsOf(d.c)}:dseq`)) ?? 1) + below(4); await ctl("refuseSealed", { dseq: at, code: "missing" }); trace.push([d.n, "refused", at]); }
      else if (y < 0.17 && d.c && (await metaGet(d.w.ws, "sync:proto")) === 2) { trace.push([d.n, "starts over"]); await obligeRebuild(d.w, nsOf(d.c)); d.c.kick(); }
      else if (y < 0.23) { trace.push([d.n, d.c ? "off" : "on"]); if (d.c) await off(d); else on(d); }
      else if (y < 0.27) { trace.push(["an ack lost"]); await ctl("set", { set: { dropAcks: 1, closeAfterDrop: true } }); }
      else if (y < 0.3) { trace.push(["connections closed"]); await ctl("closeAll"); }
      else await act(d, y < 0.55);
      if (rnd() < 0.4) await sleep(below(250));
    }
    await ctl("refuseSealed", { dseq: -1, code: "missing" });
    await ctl("set", { set: { dropAcks: 0, closeAfterDrop: false } });
    for (const d of devices) if (!d.c) on(d);
    const [a, b] = devices.map((d) => d.c), bad = [];
    let ta, tb;
    const calm = await until(async () => {
      if (!(await settled(wa, a)) || !(await settled(wb, b)) || a.debug().cursor !== b.debug().cursor) return false;
      [ta, tb] = [await texts(wa), await texts(wb)];
      return ![...ta.values(), ...tb.values()].includes("(remote)");
    }, 60_000);
    [ta, tb] = [await texts(wa), await texts(wb)];
    if (!calm) bad.push(["not settled", a.status, b.status, a.debug().cursor, b.debug().cursor]);
    const has = [...ta.values(), ...tb.values()].join("|"), lost = tokens.filter((t) => !has.includes(t) && (!purged.has(t) || stillBack(t)));
    if (lost.length) bad.push(["lost", lost]);
    return { bad, trace, tokens: tokens.length };
  } finally {
    await ctl("set", { set: { serverNotices: false, dropAcks: 0, closeAfterDrop: false } });
    for (const d of devices) if (d.c) await stop(d.c);
  }
}
async function emptiedOwnMoved() {
  // (B, away, makes a file in a folder, then deletes another folder for good; meanwhile A put the first in the second.  B's
  // deletion takes on the server what B has elsewhere: B keeps it, and it is on both)
  for (const how of ["", "a large folder", "B starts over"]) {
    const what = `Trash emptied unread, one's own file in what was moved there${how && `, ${how}`}`, f = await sealedFixture(await account()), pb = await f.device(), a = await fresh(), b = await fresh(), chunk = W.D11.chunk;
    const ca = viewClient(a, sealedWith(f));
    let cb = viewClient(b, sealedWith(f, pb));
    await ctl("set", { set: { serverNotices: true } });
    try {
      if (how === "a large folder") W.D11.chunk = 5;
      await a.create("/d/old.txt", { content: "old" });
      await a.create("/m/k.txt", { content: "k" });
      if (how === "a large folder") for (let i = 0; i < 12; i++) await a.create(`/d/x${i}.txt`, { content: "x" + i });
      const want0 = await filesHere(a);
      check(await until(async () => J(await filesHere(b)) === J(want0) && (await settled(a, ca)) && (await settled(b, cb)), 20_000), `${what}: on both first`);
      await stop(cb);
      await a.rename("/m", "/d/m");
      check(await until(() => settled(a, ca), 20_000), `${what}: A's up`);
      await b.create("/m/own.txt", { content: "own" });
      await b.remove("/d");
      await b.emptyTrash();
      if (how === "B starts over") await obligeRebuild(b, nsOf(cb));
      cb = viewClient(b, sealedWith(f, pb));
      const want = ["k", "own"], last = [];
      const same = async () => { last.splice(0, 2, await filesHere(a), await filesHere(b)); return J(last[0]) === J(last[1]) && last.every((x) => J(Object.values(x).sort()) === J(want)) && (await settled(a, ca)) && (await settled(b, cb)); };
      check(await until(same, 25_000), `${what}: both files stay, on both: ` + J(last));
    } finally {
      W.D11.chunk = chunk;
      await ctl("set", { set: { serverNotices: false } });
      await stop(ca);
      await stop(cb);
    }
  }
}
async function overtakenAway() {
  // (#22856: A brings a folder back and edits a file in it; then, offline, does one thing more, with an op of its own still
  // to go.  B empties its Trash without having read any of that, and connects first: A's text is on both, at A's places)
  for (const [how, act] of [
    ["renames the file", (a) => a.rename("/d/f.txt", "/d/f2.txt")],
    ["moves the file out", (a) => a.rename("/d/f.txt", "/k/f.txt")],
    ["renames the folder", (a) => a.rename("/d", "/d9")],
    ["puts the file in Trash and back", async (a) => { await a.remove("/d/f.txt"); await a.restore("/Trash/f.txt"); }],
    ["makes a file in the folder", (a) => a.create("/d/new.txt", { content: "new" })],
    ["makes a folder in the folder, and a file in it", async (a) => { await a.mkdir("/d/s"); await a.create("/d/s/new.txt", { content: "new" }); }],
  ]) {
    const what = `overtaken Trash, then A ${how}`;
    let { a, b, ca, cb } = await twoDevices();
    try {
      await a.mkdir("/k");
      await a.mkdir("/d");
      await a.create("/d/f.txt", { content: "f" });
      await a.create("/d/g.txt", { content: "g" });
      await a.remove("/d");
      const last = {}, tell = async () => { for (const w of [a, b]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq }); await sleep(150); };
      check(await until(async () => (await tell(), J(await treeOf(a)) === J(await treeOf(b))) && (await settled(a, ca)) && (await settled(b, cb)), 20_000), `${what}: the same on both`);
      await stop(cb);
      await a.restore("/Trash/d");
      await a.write("/d/f.txt", "f edited");
      check(await until(() => settled(a, ca), 20_000), `${what}: brought back`);
      await stop(ca);
      await act(a);
      const want = await filesOf(a);
      await b.emptyTrash();
      cb = viewClient(b);
      check(await until(() => settled(b, cb), 20_000), `${what}: B's deletion up`);
      ca = viewClient(a);
      const same = async () => { await tell(); [last.a, last.b] = [await treeOf(a), await treeOf(b)]; last.f = [await filesOf(a), await filesOf(b)]; return J(last.a) === J(last.b) && last.f.every((f) => J(liveOf(f)) === J(liveOf(want))) && (await settled(a, ca)) && (await settled(b, cb)); };
      check(await until(same, 20_000), `${what}: the same on both, every text in place: ` + J([want, last, (await serverOps(a)).all.slice(-12).map((o) => [o.device.slice(0, 4), o.op, o.path, o.to])]));
      // (and one that looks empty is)
      const names = Object.keys(last.a), empty = names.filter((p) => last.a[p] === "/" && !names.some((q) => q.startsWith(p + "/")));
      check(J(empty.filter((p) => p !== "/k")) === "[]", `${what}: no folder left empty: ` + J(last.a));
    } finally {
      await stop(ca);
      await stop(cb);
    }
  }
}
/** The tree overtakenOffline starts from. */
const OFFLINE = { "/k": "/", "/d": "/", "/d/f.txt": "f", "/d/s": "/", "/d/s/g.txt": "g" };
/** Two devices with OFFLINE, `top` put in Trash.  A goes offline and does `act`; B removes `bin`, if any, and empties its
 * Trash; then A comes back as `first` says: it reads B's deletion first, or its own op is sent first, or it reads the deletion
 * before its own ops are in the outbox, which has no room, or it hadn't read its own removal either as it brought it back, so
 * it reads all of it at once.  `after`: what A does once it has read the deletion, its ops still not in the outbox.  `large`: with a large deletion's replay.  At the end both are the
 * same and `fine(tree, files)` holds of A. */
const FIRSTS = ["B's deletion read first", "A's op sent first", "A's op not in the outbox yet", "A's removal not read there either"];
async function offlineAgainst({ what, top, act, bin, after, first, large, sends = () => true, fine, told = () => [] }) {
  const chunk = W.D11.chunk, room = W.OUTBOX.maxRecords, D = Object.fromEntries(Object.entries(OFFLINE).sort());
  let { a, b, ca, cb } = await twoDevices();
  if (large) W.D11.chunk = 2;
  try {
    for (const p of ["/k", "/d", "/d/s"]) await a.mkdir(p);
    await a.create("/d/f.txt", { content: "f" });
    await a.create("/d/s/g.txt", { content: "g" });
    const last = {}, tell = async () => { for (const w of [a, b]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq }); await sleep(150); };
    const same = async () => { await tell(); [last.a, last.b] = [await treeOf(a), await treeOf(b)]; return J(last.a) === J(last.b) && !J(last).includes("(not here)") && (await settled(a, ca)) && (await settled(b, cb)); };
    check(await until(async () => (await same()) && J(last.a) === J(D), 20_000), `${what}: on both`);
    // (A's ops sent, and nothing read there: B away meanwhile, for it would hear nothing either)
    const unread = async (f) => {
      const n = (await serverOps(a)).mine.length;
      await stop(cb);
      await ctl("set", { set: { dropPulled: 1000, dropIndex: 1000 } });
      const sent = await f(n);
      await sleep(200);
      await stop(ca);
      await ctl("set", { set: { dropPulled: 0, dropIndex: 0 } });
      cb = viewClient(b);
      return sent;
    };
    const up = (n) => until(async () => (await serverOps(a)).mine.length > n, 8_000);
    if (first === FIRSTS[3]) {
      check(await unread(async (n) => { await a.remove(top); return up(n); }), `${what}: A's removal up`);
      check(await until(async () => { await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq }); await sleep(100); return !(await b.stat(top)) && settled(b, cb); }, 20_000), `${what}: in Trash on B`);
    } else {
      if (top) await a.remove(top);
      check(await until(same, 20_000), `${what}: in Trash on both`);
    }
    const later = async (f) => { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i > 100 || !String(e).includes("large move")) throw e; await sleep(100); } };
    await stop(ca);
    await later(() => act(a));
    if (bin) await later(() => b.remove(bin));
    await later(() => b.emptyTrash());
    check(await until(async () => (await serverOps(b)).mine.some((o) => o.op === "forget") && settled(b, cb), 20_000), `${what}: B's deletion up`);
    // (A hears nothing of the log until its op is there, then goes away once more)
    if ((first === FIRSTS[1] || first === FIRSTS[3]) && sends()) check(await unread((n) => { ca = viewClient(a); return up(n); }), `${what}: A's op went first`);
    if (first === FIRSTS[2]) {
      W.OUTBOX.maxRecords = 0;
      ca = viewClient(a);
      const upTo = (await serverOps(b)).all.at(-1).seq;
      check(await until(async () => ((await metaGet(a.ws, `sync:${nsOf(ca)}:cursor`)) ?? 0) >= upTo, 10_000), `${what}: A read the deletion`);
      await sleep(300);
      if (after) await later(() => after(a));
      await stop(ca);
      W.OUTBOX.maxRecords = room;
    }
    ca = viewClient(a);
    check(await until(async () => (await same()) && fine(last.a, await filesOf(a)), 20_000), `${what}: the same on both: ` + J([told(), last, (await serverOps(a)).all.slice(-12).map((o) => [o.device.slice(0, 4), o.op, o.path, o.to])]));
    check(!((await metaGet(a.ws, `sync:${nsOf(ca)}:again`)) ?? []).length, `${what}: nothing left to make again`);
  } finally {
    W.D11.chunk = chunk;
    W.OUTBOX.maxRecords = room;
    await ctl("set", { set: { dropPulled: 0, dropIndex: 0 } });
    await stop(ca);
    await stop(cb);
  }
}
// (three cases, each a third of them: all in one took close to two minutes)
async function overtakenOffline(part = 0) {
  // (what the person brought back from Trash while offline, another device having emptied its Trash first: that counts like
  // a write, so it stays, and is on both (a file edited too: its text, as a copy: `copy`), whatever was done to it since.
  // Each in the two orders that say most of it, READ (the first and third) or SENT; overtakenAtRandom mixes them all)
  const D = OFFLINE, without = (...ps) => Object.fromEntries(Object.entries(D).filter(([p]) => !ps.includes(p))), copy = "f2", READ = [FIRSTS[0], FIRSTS[2]], SENT = [FIRSTS[1], FIRSTS[3]];
  const both = (f) => (large) => f.map(([how, ...x]) => [large ? how.replace("the folder", "a large folder") : how, ...x, large]);
  const folder = both([
    ["the folder", SENT, "/d", (a) => a.restore("/Trash/d"), D],
    ["the folder, a file edited", READ, "/d", async (a) => { await a.restore("/Trash/d"); await a.write("/d/f.txt", copy); }, [copy, "g"]],
    ["the folder, a file saved unchanged", READ, "/d", async (a) => { await a.restore("/Trash/d"); await a.write("/d/f.txt", "f"); }, D],
    ["the folder, one in it moved out", SENT, "/d", async (a) => { await a.restore("/Trash/d"); await a.rename("/d/s", "/k/s"); }, { ...without("/d/s", "/d/s/g.txt"), "/k/s": "/", "/k/s/g.txt": "g" }],
    ["the folder, a file in it moved out", SENT, "/d", async (a) => { await a.restore("/Trash/d"); await a.rename("/d/s/g.txt", "/k/g.txt"); }, { ...without("/d/s/g.txt"), "/k/g.txt": "g" }],
    ["the folder, a file in it renamed", SENT, "/d", async (a) => { await a.restore("/Trash/d"); await a.rename("/d/s/g.txt", "/d/s/h.txt"); }, { ...without("/d/s/g.txt"), "/d/s/h.txt": "g" }],
    ["the folder, and in Trash again", READ, "/d", async (a) => { await a.restore("/Trash/d"); await a.remove("/d"); }, { "/k": "/" }],
  ]);
  for (const [how, firsts, top, act, want, large, bin, after] of [
    ...folder(false),
    ...folder(true),
    ["one file", SENT, "/d/f.txt", (a) => a.restore("/Trash/f.txt"), D],
    ["one file, edited", READ, "/d/f.txt", async (a) => { await a.restore("/Trash/f.txt"); await a.write("/d/f.txt", copy); }, [copy, "g"]],
    ["one file, saved unchanged", READ, "/d/f.txt", async (a) => { await a.restore("/Trash/f.txt"); await a.write("/d/f.txt", "f"); }, D],
    ["one file, and in Trash again", READ, "/d/f.txt", async (a) => { await a.restore("/Trash/f.txt"); await a.remove("/d/f.txt"); }, without("/d/f.txt")],
    ["the folder, a file made in it", SENT, "/d", async (a) => { await a.restore("/Trash/d"); await a.create("/d/m.txt", { content: "new" }); }, ["f", "g", "new"]],
    ["nothing", READ, "/d", async () => {}, { "/k": "/" }],
    ["the folder, and in Trash again later", [FIRSTS[2]], "/d", (a) => a.restore("/Trash/d"), { "/k": "/" }, false, null, (a) => a.remove("/d")],
    ["the folder, a file in it in Trash again later", [FIRSTS[2]], "/d", (a) => a.restore("/Trash/d"), without("/d/f.txt"), false, null, (a) => a.remove("/d/f.txt")],
    ["a large folder, and in Trash again later", [FIRSTS[2]], "/d", (a) => a.restore("/Trash/d"), { "/k": "/" }, true, null, (a) => a.remove("/d")],
    ["nothing, the folder renamed", READ, null, (a) => a.rename("/d", "/e"), { "/k": "/" }, false, "/d"],
    ["nothing, a file renamed", READ, null, (a) => a.rename("/d/f.txt", "/d/h.txt"), without("/d/f.txt"), false, "/d/f.txt"],
    ["nothing, a file renamed in the folder", READ, null, (a) => a.rename("/d/f.txt", "/d/h.txt"), { "/k": "/" }, false, "/d"],
  ].filter((_, i) => i % 3 === part)) for (const first of firsts) {
    const texts = Array.isArray(want), wanted = texts ? want : Object.fromEntries(Object.entries(want).sort());
    // (an edited one's text has a conflict copy's name)
    const named = (files) => !want.includes(copy) || Object.entries(files).some(([p, t]) => t === copy && /conflict/i.test(p));
    await offlineAgainst({
      what: `overtaken offline, ${how} (${first})`, top, act, bin, after, first, large, sends: () => how !== "nothing", told: () => want,
      fine: (tree, files) => (texts ? J(liveOf(files)) === J(want) && named(files) : J(tree) === J(wanted)),
    });
  }
}
const overtakenOffline2 = () => overtakenOffline(1), overtakenOffline3 = () => overtakenOffline(2);
/** (#22856) The same at random: A brings back all, some or nothing of what B empties from Trash, and does up to four more
 * things to it offline.  What then holds: a file brought back is on both, wherever it is by then; so is any text A wrote; one
 * only moved, or in Trash again, goes. */
async function overtakenAtRandom(from, count) {
  for (let seed = from; seed < from + count; seed++) {
    let r = (seed + 1) * 0x9e3779b1 >>> 0;
    const rnd = (n) => { r = (r + 0x6d2b79f5) >>> 0; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
    const file = ["f", "g"], log = [], wrote = new Set();
    const top = [null, "/d", "/d", "/d/s", "/d/s/g.txt", "/d/f.txt"][rnd(6)], bin = top ? null : ["/d", "/d/s", "/d/f.txt"][rnd(3)], first = FIRSTS[rnd(top ? 4 : 3)], large = rnd(2) === 1;
    const under = (t, d) => { const p = t === "f" ? "/d/f.txt" : "/d/s/g.txt"; return p === d || p.startsWith(d + "/"); };
    const deleted = new Set(file.filter((t) => under(t, top ?? bin))), back = new Set();
    // (each file's own text, by its identity, for it may be written over)
    const last = new Map();
    let n = 0;
    const act = async (a) => {
      const step = async (what, ...x) => { log.push([what, ...x]); await (what === "create" ? a.create(x[0], { content: x[1] }) : a[what](...x)); };
      const ids = {};
      for (const e of [...(await a.list("/", { recursive: true })), ...(await a.list("/Trash", { recursive: true }).catch(() => []))]) if (e.kind === "file") ids[e.path.endsWith("f.txt") ? "f" : "g"] = e.fid;
      if (top && rnd(5)) { await step("restore", "/Trash" + top.slice(top.lastIndexOf("/"))); for (const t of deleted) back.add(t); }
      for (let k = rnd(5); k > 0; k--) {
        const all = (await a.list("/", { recursive: true })).filter((e) => !e.path.startsWith("/Trash")), files = all.filter((e) => e.kind === "file"), dirs = all.filter((e) => e.kind === "folder"), e = files[rnd(files.length || 1)], d = dirs[rnd(dirs.length)], what = rnd(9);
        if (what < 2 && e) await step("write", e.path, new TextDecoder().decode(await a.contents(e)));
        else if (what < 3 && e) { const t = "w" + ++n; await step("write", e.path, t); wrote.add(t); }
        else if (what < 5 && e) await step("rename", e.path, `${rnd(2) && d ? d.path : "/k"}/m${++n}.txt`.replace("//", "/"));
        else if (what < 6 && d && d.path !== "/k") await step("rename", d.path, "/k/n" + ++n);
        else if (what < 7 && d) { const t = "w" + ++n; await step("create", `${d.path}/c${n}.txt`, t); wrote.add(t); }
        else if (what < 8 && e) await step("remove", e.path);
      }
      for (const t of file) { const e = (await a.list("/", { recursive: true })).find((x) => x.fid === ids[t]); last.set(t, e && !e.path.startsWith("/Trash") ? new TextDecoder().decode(await a.contents(e)) : null); }
      for (const e of await a.list("/", { recursive: true })) if (e.kind === "file" && !e.path.startsWith("/Trash")) last.set(e.fid, new TextDecoder().decode(await a.contents(e)));
    };
    const want = () => { const must = new Set(), not = new Set(); for (const [t, now] of last) if (now !== null && (!deleted.has(t) ? !file.includes(now) || !deleted.has(now) : back.has(t) || now !== t)) must.add(now); for (const t of deleted) if (!must.has(t)) not.add(t); return { must: [...must], not: [...not] }; };
    await offlineAgainst({
      what: `overtaken at random, seed ${seed}`, top, act, bin, first, large, sends: () => log.some(([k, , t]) => k !== "write" || t.startsWith("w")), told: () => [{ top, bin, first, large }, log, want()],
      fine: (_, files) => { const { must, not } = want(), live = liveOf(files), all = Object.values(files); return must.every((t) => live.filter((x) => x === t).length === 1) && !not.some((t) => all.includes(t)) && all.every((t) => file.includes(t) || wrote.has(t)); },
    });
  }
}
async function overtakenModel() {
  await overtakenAtRandom(4, 4);
}
async function overtakenThenTrash() {
  // (a file edited where it is, that another device deleted for good without having read that; and its folder put in Trash by
  // one that had read neither: the edit is made again, in its folder, on every device, for it is newer than all they had read.
  // Each connects by itself, in turn)
  const start = [["mkdir", "/c"], ["create", "/c/f.txt", "f"], ["create", "/b.txt", "b"], ["mkdir", "/k"], ["create", "/x.txt", "x"]];
  const moved = [[0, ["remove", "/b.txt"]], [2, ["rename", "/b.txt", "/c/d.txt"], ["write", "/c/d.txt", "EDITED"]], [0, ["emptyTrash"]]];
  const inPlace = [[0, ["remove", "/c/f.txt"]], [2, ["write", "/c/f.txt", "EDITED"]], [0, ["emptyTrash"]]];
  for (const [how, turns, want] of [
    ["the folder in Trash", [...moved, [1, ["remove", "/c"]]], { "/c/d.txt": "EDITED", "/c/f.txt": "f", "/x.txt": "x" }],
    ["by the device that deleted it", [...inPlace, [0, ["remove", "/c"]]], { "/b.txt": "b", "/c/f.txt": "EDITED", "/x.txt": "x" }],
    ["the folder in another that goes to Trash", [...moved, [1, ["rename", "/c", "/k/c"], ["remove", "/k"]]], { "/k/c/d.txt": "EDITED", "/k/c/f.txt": "f", "/x.txt": "x" }],
    ["something else removed meanwhile", [...moved, [1, ["remove", "/c"]], [2, ["remove", "/x.txt"]]], { "/Trash/x.txt": "x", "/c/d.txt": "EDITED", "/c/f.txt": "f" }],
    ["the folder deleted for good too", [...inPlace, [1, ["remove", "/c"], ["emptyTrash"]]], { "/b.txt": "b", "/c/f.txt": "EDITED", "/x.txt": "x" }],
  ]) {
    await account();
    await ctl("set", { set: { serverNotices: true } });
    const ws = [await fresh(), await fresh(), await fresh()], t = `an edit deleted for good, then ${how}`;
    const up = async (w) => { const c = viewClient(w), e = (await ctl("probe")).index.at(-1)?.seq ?? 0, ok = await until(async () => (await settled(w, c)) && (c.debug().cursor ?? 0) >= e, 15_000); await stop(c); return ok; };
    try {
      let ok = true;
      for (const [d, ...acts] of [[0, ...start], [1], [2], ...turns]) {
        for (const [f, ...a] of acts) await ws[d][f](...(f === "create" ? [a[0], { content: a[1] }] : a));
        ok = (await up(ws[d])) && ok;
      }
      for (const w of [...ws, ...ws]) ok = (await up(w)) && ok;
      const on = ws.map((w) => viewClient(w));
      let got;
      const same = await until(async () => { got = await Promise.all(ws.map((w) => filesOf(w))); return got.every((o) => J(Object.entries(o).sort()) === J(Object.entries(want).sort())); }, 15_000);
      for (const c of on) await stop(c);
      check(ok && same, `${t}: all three have it: ` + J([ok, got]));
    } finally { for (const w of ws) w.close(); }
  }
  await ctl("set", { set: { serverNotices: false } });
}

async function overtakenThree() {
  // (#22856, a third device C: B empties its Trash without having read that A brought /d back.  Each connects by itself, so
  // the deletion and what came of it are read together by the one that comes last)
  const what = (how) => `overtaken Trash, three devices, ${how}`;
  const start = async () => {
    const { a, b, ca, cb } = await twoDevices();
    const c = await fresh(), on = new Map([[a, ca], [b, cb], [c, viewClient(c)]]);
    const up = async (w) => { on.set(w, viewClient(w)); if (!(await until(() => settled(w, on.get(w)), 20_000))) throw new Error("not settled: " + J(on.get(w).status)); };
    const down = async (w) => { await until(() => settled(w, on.get(w)), 20_000); await stop(on.get(w)); on.delete(w); };
    const have = async (w, ok) => until(async () => { await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq }); await sleep(100); return ok(await filesOf(w)); }, 15_000);
    await a.mkdir("/d");
    await a.create("/d/f.txt", { content: "s0" });
    const all = [b, c].map((w) => have(w, (o) => o["/d/f.txt"] === "s0"));
    if (!(await Promise.all(all)).every(Boolean)) throw new Error("three devices: the file isn't on all");
    return { a, b, c, on, up, down, have, end: async () => { for (const x of on.values()) await stop(x); } };
  };
  // (all three as `want` says of the files' texts, and the same)
  const agree = async (d, name, want) => {
    const last = [];
    const ok = await until(async () => {
      for (const w of [d.a, d.b, d.c]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq });
      await sleep(150);
      for (const [i, w] of [d.a, d.b, d.c].entries()) last[i] = await filesOf(w);
      return last.every((o) => J(o) === J(want));
    }, 15_000);
    check(ok, `${what(name)}: ` + J([want, last, (await serverOps(d.a)).all.slice(-14).map((o) => [o.seq, o.device.slice(0, 4), o.op, o.path, o.sha256?.slice(0, 4)])]));
  };
  // (B has it in Trash and is away; `more` on A; then A is away too, and B empties its Trash)
  const emptied = async (d, more, cAway) => {
    if (cAway) await d.down(d.c);
    await d.a.remove("/d");
    if (!(await d.have(d.b, (o) => "/Trash/d/f.txt" in o))) throw new Error("three devices: not in Trash on B");
    await d.down(d.b);
    await d.a.restore("/Trash/d");
    await more();
    if (!cAway) await until(async () => (await d.have(d.c, (o) => "/d/f.txt" in o)), 15_000);
    await d.down(d.a);
    if (!cAway) await d.down(d.c);
    await d.b.emptyTrash();
    await d.up(d.b);
  };
  {
    // (C behind: it has only the text from before A's edit.  It doesn't make that again, but A's, which B hadn't read,
    // once it has that; or A does)
    const d = await start();
    try {
      await emptied(d, () => d.a.write("/d/f.txt", "s1"), true);
      await d.up(d.c);
      // (C is up once its own changes are: what the others did may still be on its way in, so its old text goes a moment later)
      const gone = await until(async () => !Object.values(await filesOf(d.c)).includes("s0"), 10_000);
      const old = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("s0")))].map((x) => x.toString(16).padStart(2, "0")).join("");
      const sent = (await serverOps(d.c)).mine.map((o) => [o.op, o.path, o.sha256]);
      check(gone && sent.every(([, p, x]) => p !== "/d/f.txt" || (x && x !== old)), `${what("one behind")}: C doesn't bring the old text back: ` + J([await filesOf(d.c), sent]));
      await d.up(d.a);
      await agree(d, "one behind", { "/d/f.txt": "s1" });
    } finally { await d.end(); }
  }
  {
    // (C makes the folder again without a file only A has the bytes of: A, which reads all of it at once, brings that back)
    const d = await start();
    try {
      await emptied(d, () => d.a.create("/d/new.txt", { content: "only A's" }), true);
      await d.up(d.c);
      await d.up(d.a);
      await agree(d, "a file only one has", { "/d/f.txt": "s0", "/d/new.txt": "only A's" });
    } finally { await d.end(); }
  }
  {
    // (C, which had it in place, makes it again; its person then deletes it for good: that stands, though A reads both
    // deletions at once)
    const d = await start();
    try {
      await emptied(d, () => {}, false);
      await d.up(d.c);
      check(await until(async () => (await serverOps(d.c)).mine.some((o) => o.op === "adopt" && o.path === "/d/f.txt"), 10_000), `${what("deleted again")}: C made it again`);
      await d.c.remove("/d");
      await d.c.emptyTrash();
      check(await until(async () => (await serverOps(d.c)).mine.some((o) => o.op === "forget"), 10_000), `${what("deleted again")}: C's deletion up`);
      await d.up(d.a);
      await agree(d, "deleted again", {});
      await sleep(500);
      await agree(d, "deleted again, and later", {});
    } finally { await d.end(); }
  }
  {
    // (A writes it while away, after B's deletion went up: that text comes back once, not twice)
    const d = await start();
    try {
      await emptied(d, () => {}, true);
      await d.a.write("/d/f.txt", "s2");
      await d.up(d.a);
      await d.up(d.c);
      const last = [];
      const ok = await until(async () => {
        for (const w of [d.a, d.b, d.c]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq });
        await sleep(150);
        for (const [i, w] of [d.a, d.b, d.c].entries()) last[i] = await filesOf(w);
        return last.every((o) => J(o) === J(last[0]) && J(Object.values(o)) === J(["s2"]));
      }, 15_000);
      check(ok, `${what("edited after")}: its text once, on all: ` + J([last, (await serverOps(d.a)).all.slice(-10).map((o) => [o.device.slice(0, 4), o.op, o.path, o.sha256?.slice(0, 4)])]));
    } finally { await d.end(); }
  }
  for (const how of ["the log an op at a time", "a large folder", "a rename of A's still to go"]) {
    // (C, away as B emptied its Trash, writes the file and connects before A: its text comes back as a copy, and A, which has
    // the text it was made from, doesn't bring that one back too, however the log comes)
    const d = await start(), chunk = W.D11.chunk;
    if (how === "a large folder") W.D11.chunk = 1;
    try {
      await d.a.create("/d/g.txt", { content: "g0" });
      await d.have(d.c, (o) => o["/d/g.txt"] === "g0");
      await emptied(d, () => {}, false);
      await d.c.write("/d/f.txt", "s2");
      await d.up(d.c);
      class ByOne extends WebSocket {
        set onmessage(f) {
          super.onmessage = (e) => {
            const m = typeof e.data === "string" ? JSON.parse(e.data) : {};
            f(m.t === "index" && m.ops?.length > 1 ? { data: JSON.stringify({ ...m, ops: m.ops.slice(0, 1), more: true }) } : e);
          };
        }
      }
      if (how.startsWith("a rename")) await d.a.rename("/d/f.txt", "/d/latest.txt");
      const ca = viewClient(d.a, how === "the log an op at a time" ? { WebSocket: ByOne } : {});
      d.on.set(d.a, ca);
      check(await until(() => settled(d.a, ca), 20_000), `${what("written after")}, ${how}: A up`);
      const last = [];
      const ok = await until(async () => {
        for (const w of [d.a, d.b, d.c]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq });
        await sleep(150);
        for (const [i, w] of [d.a, d.b, d.c].entries()) last[i] = await filesOf(w);
        return last.every((o) => J(o) === J(last[0]) && J(Object.values(o).sort()) === J(["g0", "s2"]));
      }, 15_000);
      check(ok, `${what("written after")}, ${how}: its text once, the older one nowhere: ` + J([last, (await serverOps(d.a)).all.slice(-12).map((o) => [o.device.slice(0, 4), o.op, o.path, o.sha256?.slice(0, 4)])]));
    } finally { W.D11.chunk = chunk; await d.end(); }
  }
  {
    // (C makes the folder again without the file only A has the bytes of (its download held), then deletes it for good.  A's is on
    // all by itself, in one folder)
    const d = await start();
    try {
      await emptied(d, () => d.a.create("/d/new.txt", { content: "only A's" }), true);
      let held = true;
      d.on.set(d.c, viewClient(d.c, { fetch: async (u, i) => (held && (i?.method ?? "GET") === "GET" && String(u).includes("/api/sync/v1/blob/") ? Response.json({ error: "busy" }, { status: 503 }) : fetch(u, i)) }));
      await until(async () => (await serverOps(d.c)).mine.some((o) => o.op === "adopt"), 10_000);
      await d.c.remove("/d");
      await d.c.emptyTrash();
      await until(async () => (await serverOps(d.c)).mine.some((o) => o.op === "forget"), 10_000);
      held = false;
      await d.up(d.a);
      const last = [];
      const ok = await until(async () => {
        for (const w of [d.a, d.b, d.c]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq });
        await sleep(150);
        for (const [i, w] of [d.a, d.b, d.c].entries()) last[i] = await treeOf(w);
        return last.every((o) => J(o) === J({ "/d": "/", "/d/new.txt": "only A's" }));
      }, 15_000);
      check(ok, `${what("deleted again, but for one file")}: on all, in one folder: ` + J([last, (await serverOps(d.a)).all.slice(-12).map((o) => [o.device.slice(0, 4), o.op, o.path, o.to])]));
    } finally { await d.end(); }
  }
  for (const again of ["at the root", "in a folder of that name, made again"]) {
    // (B's deletion of the folder, then what was in it made again elsewhere by C, in one read: A keeps nothing of the folder)
    const d = await start(), name = `made again ${again}`;
    try {
      for (const w of [d.a, d.b, d.c]) await d.down(w);
      await account();
      await d.c.rename("/d/f.txt", "/f.txt");
      await d.c.remove("/d");
      await d.c.emptyTrash();
      if (again !== "at the root") { await d.c.mkdir("/d"); await d.c.rename("/f.txt", "/d/f.txt"); }
      const want = await treeOf(d.c);
      await d.up(d.a);
      await d.down(d.a);
      await d.up(d.b);
      await d.b.remove("/d");
      await d.b.emptyTrash();
      check(await until(async () => (await serverOps(d.b)).mine.some((o) => o.op === "forget"), 10_000), `${what(name)}: B's deletion up`);
      await d.up(d.c);
      await d.up(d.a);
      const last = [];
      const ok = await until(async () => {
        for (const w of [d.a, d.b, d.c]) await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq });
        await sleep(150);
        for (const [i, w] of [d.a, d.b, d.c].entries()) last[i] = await treeOf(w);
        return last.every((o) => J(o) === J(want));
      }, 15_000);
      check(ok, `${what(name)}: the same on all: ` + J([want, last, (await serverOps(d.a)).all.slice(-12).map((o) => [o.device.slice(0, 4), o.op, o.path, o.to])]));
    } finally { await d.end(); }
  }
  for (const size of ["by itself", "in a large folder"]) {
    // (a notebook: B's deletion and C's making it again come in one read, and A has cells nobody else does)
    const d = await start(), chunk = W.D11.chunk, nb = size === "by itself" ? "/n.ipynb" : "/d/n.ipynb", top = size === "by itself" ? nb : "/d";
    try {
      await d.a.create(nb);
      for (const w of [d.b, d.c]) await until(async () => { await ctl("notice", { head: (await serverOps(w)).all.at(-1).seq }); await sleep(100); return w.stat(nb); }, 15_000);
      for (const w of [d.a, d.b, d.c]) await d.down(w);
      await account();
      if (size !== "by itself") W.D11.chunk = 1;
      await d.a.write(nb, { ...(await d.a.read(nb)).content, cells: [{ id: "c1", cell_type: "code", source: "only here", metadata: {}, outputs: [], execution_count: null }] });
      await d.up(d.a);
      await d.down(d.a);
      await d.up(d.b);
      await d.b.remove(top);
      await d.b.emptyTrash();
      await until(async () => (await serverOps(d.b)).mine.some((o) => o.op === "forget"), 10_000);
      await d.down(d.b);
      await d.up(d.c);
      const again = await until(async () => (await serverOps(d.c)).all.some((o, i, l) => (o.op === "adopt" || o.op === "create") && o.path === nb && l.slice(0, i).some((x) => x.op === "forget")), 10_000);
      await d.up(d.a);
      // (while A reads the deletion and what came after, the notebook is away for a moment: until it is back)
      const cellsOf = async () => J(await d.a.read(nb).then((r) => r.content?.cells ?? r.content, (e) => String(e)));
      await sleep(500);
      await until(async () => (await cellsOf()).includes("only here"), 10_000);
      const text = await cellsOf();
      check(again && text.includes("only here"), `${what("a notebook " + size)}: its cells are still on A: ` + J([again, text.slice(0, 200), (await serverOps(d.a)).all.slice(-12).map((o) => [o.device.slice(0, 4), o.op, o.path])]));
    } finally { W.D11.chunk = chunk; await d.end(); }
  }
}
async function overtakenOwnLater() {
  // (#22856: B has deleted a notebook and a file for good before A's first sync sends them, A not having read that; A then
  // reads the removal, the deletion and its own adopt in one pull.  They are back, and what they hold here was never
  // dropped: a notebook's cells may be nowhere else)
  let { a, b, ca, cb } = await twoDevices();
  const nbs = (w) => w.read("/n.ipynb").then((r) => J(r.content?.cells ?? r.content), (e) => String(e));
  try {
    await a.create("/n.ipynb");
    await a.create("/f.txt", { content: "init" });
    check(await until(() => settled(a, ca)), "own op later: up");
    await seen(b, cb, "/n.ipynb");
    await seen(b, cb, "/f.txt");
    await stop(ca);
    await stop(cb);
    await account();
    const nb = await a.stat("/n.ipynb"), rec = () => a.read("/n.ipynb");
    await a.write("/n.ipynb", { ...(await rec()).content, cells: [{ id: "c1", cell_type: "code", source: "only here", metadata: {}, outputs: [], execution_count: null }] });
    const before = await nbs(a);
    // (A's ops are made, and wait while B's come first; A asks for nothing more of the log)
    let hold = true;
    const held = [];
    class Holding extends WebSocket {
      send(data) {
        if (hold && typeof data === "string" && /"t":"s?ops"/.test(data)) { held.push(() => super.send(data)); return; }
        if (!hold && typeof data === "string" && data.includes('"t":"pull_index"')) return;
        super.send(data);
      }
    }
    ca = viewClient(a, { WebSocket: Holding });
    const made = await until(() => held.length > 0, 10_000);
    cb = viewClient(b);
    await until(() => settled(b, cb), 20_000);
    await b.remove("/n.ipynb");
    await b.remove("/f.txt");
    await until(() => settled(b, cb), 20_000);
    await b.emptyTrash();
    await until(() => settled(b, cb), 20_000);
    hold = false;
    for (const f of held.splice(0)) f();
    const sent = made && (await until(async () => (await serverOps(a)).mine.filter((o) => o.op === "adopt").length >= 2, 10_000));
    await stop(ca);
    const dropped = [], was = a.dropContents;
    a.dropContents = function (gone) { dropped.push(...gone.map((e) => e.path)); return was.call(this, gone); };
    ca = viewClient(a);
    check(await until(() => settled(a, ca), 20_000), "own op later: A read it");
    await sleep(500);
    const e = await a.stat("/n.ipynb"), after = await nbs(a);
    check(sent && before.includes("only here") && after === before && !dropped.length && e?.ref === nb.ref, "own op later: the notebook's cells are still here: " + J([sent, dropped, after.slice(0, 200), (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path])]));
    check((await contentOf(a, "/f.txt")) === "init" && !(await a.stat("/f.txt")).remote, "own op later: the file too");
  } finally {
    await stop(ca);
    await stop(cb);
  }
}
/** Every entry of `w`, Trash's too, by path: a file's text, a folder's "/", and for what is in Trash by itself the place it had. */
async function treeOf(w) {
  const o = await filesOf(w);
  for (const d of ["/", "/Trash"]) for (const e of await w.list(d, { recursive: true }).catch(() => [])) if (e.path !== "/Trash") o[e.path] = (e.kind === "folder" ? "/" : o[e.path] ?? e.kind) + (e.trashed ? " < " + e.trashed.from : "");
  return Object.fromEntries(Object.entries(o).sort());
}
async function firstTrashPlaces() {
  // (#22984: what is in Trash as a first sync begins has, on every device, the place it had, and what is in place here keeps
  // its name.  `make`: A's tree, before its first sync; the other device then has the same, and each restore in `back`, done
  // there, gives `then` on both.  Identities are random: each tree is made until `order` holds of two of them, both ways)
  const long = (c) => c.repeat(253);
  const deep = "/outer/x/" + long("a") + "/" + long("b") + "/" + long("c");
  const cases = [
    ["a folder named Trash", async (a) => {
      const o = await a.mkdir("/outer"), t = await a.mkdir("/outer/Trash");
      await a.create("/outer/Trash/f.txt", { content: "text" });
      await a.remove("/outer/Trash");
      await a.rename("/outer", "/different");
      return [o, t];
      // (the folder it was in is there no more: elsewhere its place is by its name alone)
    }, (o) => J(Object.keys(o)) === J(["/Trash/Trash", "/Trash/Trash/f.txt", "/different"]) && ["/ < /outer/Trash", "/ < /Trash (2)"].includes(o["/Trash/Trash"]) && o["/Trash/Trash/f.txt"] === "text", ["/Trash/Trash"], (o) => J(liveOf(o)) === J(["/", "/", "text"])],
    ["a path as long as they go, its folder made again", async (a) => {
      await a.mkdir("/outer");
      const x = await a.mkdir("/outer/x");
      for (const n of [1, 2, 3]) await a.mkdir(deep.split("/").slice(0, 3 + n).join("/"));
      await a.create(deep + "/" + long("f").slice(0, 1020 - deep.length), { content: "text" });
      await a.remove("/outer/x");
      return [x, await a.mkdir("/outer/x")];
    }, (o) => o["/outer/x"] === "/" && o["/Trash/x"] === "/ < /outer/x" && Object.entries(o).some(([p, t]) => t === "text" && p.startsWith("/Trash/x/"))],
    ["one name, twice in Trash", async (a) => {
      await a.mkdir("/outer");
      const x = await a.mkdir("/outer/x");
      await a.create("/outer/x/f.txt", { content: "one" });
      await a.remove("/outer/x");
      const y = await a.mkdir("/outer/x");
      await a.create("/outer/x/f.txt", { content: "two" });
      await a.remove("/outer/x");
      return [x, y];
    }, (o) => J(Object.values(o).filter((t) => t.startsWith("/ < "))) === J(["/ < /outer/x", "/ < /outer/x"]) && Object.values(o).includes("one") && Object.values(o).includes("two")],
    ["one in Trash that was in another", async (a) => {
      const o = await a.mkdir("/outer"), x = await a.mkdir("/outer/x");
      await a.create("/outer/x/f.txt", { content: "text" });
      await a.create("/outer/g.txt", { content: "g" });
      await a.remove("/outer/x");
      await a.remove("/outer/g.txt");
      await a.remove("/outer");
      return [o, x];
    }, { "/Trash/g.txt": "g < /outer/g.txt", "/Trash/outer": "/ < /outer", "/Trash/x": "/ < /outer/x", "/Trash/x/f.txt": "text" }, ["/Trash/outer", "/Trash/x", "/Trash/g.txt"], { "/outer": "/", "/outer/g.txt": "g", "/outer/x": "/", "/outer/x/f.txt": "text" }],
    ["one in Trash that was deep in another, made again", async (a) => {
      const o = await a.mkdir("/outer");
      await a.mkdir("/outer/x");
      const y = await a.mkdir("/outer/x/y");
      await a.create("/outer/x/y/f.txt", { content: "text" });
      await a.create("/outer/x/g.txt", { content: "g" });
      await a.remove("/outer/x/g.txt");
      await a.remove("/outer/x/y");
      await a.remove("/outer");
      await a.mkdir("/outer");
      return [o, y];
    }, { "/outer": "/", "/Trash/outer": "/ < /outer", "/Trash/outer/x": "/", "/Trash/g.txt": "g < /outer/x/g.txt", "/Trash/y": "/ < /outer/x/y", "/Trash/y/f.txt": "text" }],
    ["a file made again, then its folder in Trash", async (a) => {
      const o = await a.mkdir("/box"), f = await a.create("/box/n.txt", { content: "one" });
      await a.remove("/box/n.txt");
      await a.create("/box/n.txt", { content: "two" });
      await a.remove("/box");
      return [o, f];
    }, { "/Trash/box": "/ < /box", "/Trash/box/n.txt": "two", "/Trash/n.txt": "one < /box/n.txt" }],
    ...["file", "folder"].map((kind) => [`a ${kind} from a folder made again, then the one that was in`, async (a) => {
      // (the folder made again has waited for the first of that name, and goes up before what was in it)
      await a.mkdir("/a");
      await a.mkdir("/a/x");
      await a.remove("/a/x");
      const x = await a.mkdir("/a/x"), f = kind === "file" ? await a.create("/a/x/f", { content: "text" }) : await a.mkdir("/a/x/f");
      await a.remove("/a/x/f");
      await a.remove("/a");
      return [x, f];
    }, { "/Trash/a": "/ < /a", "/Trash/a/x": "/", "/Trash/f": (kind === "file" ? "text" : "/") + " < /a/x/f", "/Trash/x": "/ < /a/x" }, ["/Trash/a", "/Trash/f"], { "/Trash/x": "/ < /a/x", "/a": "/", "/a/x": "/", "/a/x/f": kind === "file" ? "text" : "/" }]),
    ["three, each in the next, the outer one's name taken again", async (a) => {
      await a.mkdir("/p");
      const q = await a.mkdir("/p/q");
      await a.mkdir("/p/q/r");
      await a.create("/p/q/r/f.txt", { content: "text" });
      await a.remove("/p/q/r");
      await a.remove("/p/q");
      await a.remove("/p");
      const p = await a.mkdir("/p");
      await a.create("/p/new.txt", { content: "new" });
      return [q, p];
    }, { "/p": "/", "/p/new.txt": "new", "/Trash/p": "/ < /p", "/Trash/q": "/ < /p/q", "/Trash/r": "/ < /p/q/r", "/Trash/r/f.txt": "text" }],
  ];
  for (const [name, make, want, back = [], then] of cases) for (const first of [true, false]) {
    const what = `first sync, places in Trash: ${name} (${first ? "in" : "out of"} order)`;
    await account();
    const b = await fresh();
    let a, ca, cb;
    for (let i = 0; !a; i++) {
      const w = await fresh(), [x, y] = await make(w);
      if (x.fid < y.fid === first || i > 12) a = w;
    }
    const was = await treeOf(a), loose = name === "a folder named Trash", ok = (o, w) => (typeof w === "function" ? w(o) : J(o) === J(Object.fromEntries(Object.entries(w).sort())));
    try {
      check(ok(was, want), `${what}: A's own: ` + J(was));
      ca = viewClient(a);
      check(await until(() => settled(a, ca), 20_000), `${what}: up`);
      cb = viewClient(b);
      const last = {}, same = (w) => async () => {
        for (const d of [a, b]) await ctl("notice", { head: (await serverOps(d)).all.at(-1)?.seq ?? 0 });
        await sleep(100);
        [last.a, last.b] = [await treeOf(a), await treeOf(b)];
        return (loose || J(last.a) === J(last.b)) && ok(last.a, w) && ok(last.b, w);
      };
      const log = async () => (await serverOps(a)).all.map((o) => [o.op, o.path.slice(0, 60), o.to?.slice(0, 60)]);
      check(await until(same(typeof want === "function" && !loose ? was : want), 12_000), `${what}: the same on both: ` + J([last, await log()]));
      check(!((await metaGet(a.ws, `sync:${nsOf(ca)}:listed`))?.paths ?? []).length, `${what}: nothing listed`);
      for (const p of back) await b.restore(p);
      if (then) check(await until(same(then), 12_000), `${what}: brought back there: ` + J([last, await log()]));
    } finally { await stop(ca); if (cb) await stop(cb); }
  }
  for (const order of ["old first", "new first"]) for (const late of [true, false]) {
    // (a folder both had, put in Trash on A and made again; B is up first, with its own; A's first page of the index late)
    const what = `first sync, places in Trash: a folder made again on one of two (${order}${late ? ", the index late" : ""})`;
    let { a, b, ca, cb } = await twoDevices();
    try {
      const old = {};
      for (const p of ["/box0", "/box1", "/box2", "/box3", "/box4", "/box5"]) { old[p] = (await a.mkdir(p)).fid; await a.create(p + "/f.txt", { content: "old" }); }
      check(await until(() => settled(a, ca)), `${what}: up`);
      for (const p in old) { await seen(b, cb, p + "/f.txt"); await until(async () => { const e = await b.stat(p + "/f.txt"); return e && !e.remote; }); }
      await stop(ca);
      await stop(cb);
      await account();
      let dir;
      for (const p in old) {
        await a.remove(p);
        const n = await a.mkdir(p);
        await a.create(p + "/f.txt", { content: "new" });
        if (old[p] < n.fid === (order === "old first")) dir = p;
      }
      cb = viewClient(b);
      await until(() => settled(b, cb), 20_000);
      if (late) await ctl("set", { set: { fakePull: [{ code: "rate", detail: { retry_after: 400 } }] } });
      ca = viewClient(a);
      const last = {};
      check(await until(agreeing(a, b, last, (o) => Object.keys(old).every((p) => o[p + "/f.txt"] === "new")), 15_000), `${what}: the new ones at their place, on both: ` + J([dir, last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.to])]));
      const [ta, tb] = [await treeOf(a), await treeOf(b)];
      check(J(ta) === J(tb) && !Object.keys(ta).some((p) => p.includes(" (2)")), `${what}: the same folders, and places in Trash: ` + J([ta, tb]));
    } finally { await stop(ca); await stop(cb); }
  }
  {
    // (more than one page of the journal, nothing in Trash: all of it goes)
    const what = "first sync, more than a page";
    await account();
    const a = await fresh();
    await a.mkdir("/data");
    for (let i = 0; i < 99; i++) await a.mkdir("/data/d" + i);
    const ca = viewClient(a);
    try {
      check(await until(() => settled(a, ca), 20_000) && (await serverOps(a)).all.filter((o) => o.op === "mkdir").length === 100, `${what}: a hundred folders up: ` + (await serverOps(a)).all.length);
    } finally { await stop(ca); }
  }
  for (const kept of [true, false]) {
    // (B put the folder in Trash first.  A, which had put a file of its own in it in Trash, has the folder in Trash too, or
    // in place: either way it isn't brought back for that file)
    const what = `first sync, places in Trash: a folder the other device put in Trash (${kept ? "in place" : "in Trash"} here)`;
    let { a, b, ca, cb } = await twoDevices();
    try {
      await a.mkdir("/box");
      await a.create("/box/k.txt", { content: "k" });
      check(await until(() => settled(a, ca)), `${what}: up`);
      await seen(b, cb, "/box/k.txt");
      await until(async () => { const e = await b.stat("/box/k.txt"); return e && !e.remote; });
      await stop(ca);
      await stop(cb);
      await account();
      await b.remove("/box");
      await a.create("/box/n.txt", { content: "n" });
      await a.remove("/box/n.txt");
      if (!kept) await a.remove("/box");
      cb = viewClient(b);
      await until(() => settled(b, cb), 20_000);
      ca = viewClient(a);
      const last = {};
      check(await until(agreeing(a, b, last, (o) => J(o) === J({ "/Trash/box/k.txt": "k", "/Trash/n.txt": "n" })), 12_000) && !(await a.stat("/box")) && !(await b.stat("/box")), `${what}: in Trash on both: ` + J([last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.to])]));
    } finally { await stop(ca); await stop(cb); }
  }
  // (both have the tree; then, before either syncs again, B's step and A's; B is up first.  `want`: on both, in the end)
  for (const [name, tree, there, here, want] of [
    ["a folder made again, in one the other device put in Trash", ["/box/x/f.txt"], (b) => b.remove("/box"), async (a) => {
      await a.remove("/box/x");
      await a.mkdir("/box/x");
    }, { "/Trash/x": "/", "/Trash/x/f.txt": "/box/x/f.txt", "/box": "/", "/box/x": "/" }],
    ["a file, then its folder, which the other device put in Trash whole", ["/d/g.txt"], (b) => b.remove("/d"), async (a) => {
      await a.remove("/d/g.txt");
      await a.remove("/d");
    }, { "/Trash/d": "/", "/Trash/d/g.txt": "/d/g.txt" }],
    ["a new file in a folder the other device put in Trash by itself", ["/a/b/f.txt"], async (b) => { await b.remove("/a/b"); await b.remove("/a"); }, async (a) => {
      await a.create("/a/b/new.txt", { content: "new" });
      await a.remove("/a");
    }, { "/Trash/a": "/", "/Trash/a/b": "/", "/Trash/a/b/f.txt": "/a/b/f.txt", "/Trash/a/b/new.txt": "new" }],
    ["a folder moved out of one in Trash, into one made again", ["/b/c/f.txt", "/a/g.txt"], async () => {}, async (a) => {
      await a.remove("/a");
      await a.mkdir("/a");
      await a.rename("/b/c", "/a/c");
      await a.create("/a/c/new.txt", { content: "new" });
      await a.remove("/b");
    }, { "/Trash/a": "/", "/Trash/a/g.txt": "/a/g.txt", "/Trash/b": "/", "/a": "/", "/a/c": "/", "/a/c/f.txt": "/b/c/f.txt", "/a/c/new.txt": "new" }],
    ["a folder in Trash with the one it was in inside it", ["/a/b/h.txt", "/a/f.txt"], async () => {}, async (a) => {
      await a.rename("/a/b", "/b");
      await a.rename("/a", "/b/a");
      await a.remove("/b");
    }, { "/Trash/b": "/", "/Trash/b/a": "/", "/Trash/b/a/f.txt": "/a/f.txt", "/Trash/b/h.txt": "/a/b/h.txt" }],
    ["a file moved out of a folder in Trash, to that one's old name", ["/a/t.txt"], async () => {}, async (a) => {
      await a.rename("/a/t.txt", "/t.txt");
      await a.rename("/a", "/b");
      await a.remove("/b");
      await a.rename("/t.txt", "/a");
    }, { "/Trash/b": "/", "/a": "/a/t.txt" }],
  ]) {
    const what = `first sync, places in Trash: ${name}`;
    let { a, b, ca, cb } = await twoDevices();
    try {
      for (const p of tree) {
        for (let k = p.indexOf("/", 1); k > 0; k = p.indexOf("/", k + 1)) if (!(await a.stat(p.slice(0, k)))) await a.mkdir(p.slice(0, k));
        await a.create(p, { content: p });
      }
      check(await until(() => settled(a, ca)), `${what}: up`);
      for (const p of tree) { await seen(b, cb, p); await until(async () => { const e = await b.stat(p); return e && !e.remote; }); }
      await stop(ca);
      await stop(cb);
      await account();
      await there(b);
      await here(a);
      cb = viewClient(b);
      await until(() => settled(b, cb), 20_000);
      ca = viewClient(a);
      const last = {}, bare = async (w) => Object.fromEntries(Object.entries(await treeOf(w)).map(([p, t]) => [p, t.replace(/ < .*/, "")]));
      check(await until(async () => (await agreeing(a, b, last)()) && [(last.a = await bare(a)), (last.b = await bare(b))].every((o) => J(o) === J(want)), 12_000), `${what}: the same on both: ` + J([last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.to])]));
    } finally { await stop(ca); await stop(cb); }
  }
  for (const [name, then, want] of [
    ["in place", async () => {}, { "/Trash/a": "/ < /a", "/a": "/", "/a/f": "text", "/a/s": "/", "/a/s/g": "g" }],
    ["in Trash", async (a) => { await a.remove("/a/f"); await a.remove("/a/s"); }, { "/Trash/a": "/ < /a", "/Trash/f": "text < /a/f", "/Trash/s": "/ < /a/s", "/Trash/s/g": "g", "/a": "/" }],
  ]) {
    // (a folder made again, and what was in the first moved into it.  A reads none of the log while its journal drains, so
    // its index has them in the first folder all along)
    const what = `first sync, places in Trash: moved into the folder made again, ${name}, the index behind`;
    let { a, b, ca, cb } = await twoDevices();
    const was = W.Outbox.prototype.drainJournal, deaf = (n) => ctl("set", { set: { dropPulled: n, dropIndex: n } });
    try {
      await a.mkdir("/a");
      await a.create("/a/f", { content: "text" });
      await a.mkdir("/a/s");
      await a.create("/a/s/g", { content: "g" });
      check(await until(() => settled(a, ca)), `${what}: up`);
      for (const p of ["/a/f", "/a/s/g"]) { await seen(b, cb, p); await until(async () => { const e = await b.stat(p); return e && !e.remote; }); }
      await stop(ca);
      await stop(cb);
      await account();
      for (const p of ["f", "s"]) await a.rename("/a/" + p, "/" + p);
      await a.remove("/a");
      await a.mkdir("/a");
      for (const p of ["f", "s"]) await a.rename("/" + p, "/a/" + p);
      await then(a);
      cb = viewClient(b);
      await until(() => settled(b, cb), 20_000);
      await stop(cb);
      let drained = false, made = 0;
      W.Outbox.prototype.drainJournal = async function (indexed) {
        if (indexed && !made && (await metaGet(this.w.ws, `sync:${this.ns}:journal`)) !== undefined) await deaf(1000);
        const r = await was.call(this, indexed);
        made += r.made;
        if (made && !r.more) drained = true;
        return r;
      };
      ca = viewClient(a);
      const sent = await until(() => drained, 15_000);
      await sleep(300);
      W.Outbox.prototype.drainJournal = was;
      await deaf(0);
      await stop(ca);
      ca = viewClient(a);
      const up = await until(() => settled(a, ca), 20_000);
      check(sent && up, `${what}: A up: ` + J([sent, up, made, ca.status, (await serverOps(a)).mine.map((o) => [o.op, o.path, o.to])]));
      const c = await fresh(), cc = viewClient(c), last = {};
      try {
        const same = async () => (await agreeing(a, c, last)()) && [(last.a = await treeOf(a)), (last.b = await treeOf(c))].every((o) => J(o) === J(want));
        check(await until(same, 12_000), `${what}: the same on a new device: ` + J([last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.to])]));
      } finally { await stop(cc); }
      // (B, away all the while, reads the moves out and back in one go: at their places too, not in Trash with the folder)
      cb = viewClient(b);
      const other = async () => { await ctl("notice", { head: (await serverOps(b)).all.at(-1).seq }); await sleep(150); return J(last.b = await treeOf(b)) === J(want) && settled(b, cb); };
      check(await until(other, 12_000), `${what}: and on the other device: ` + J(last.b));
    } finally {
      W.Outbox.prototype.drainJournal = was;
      await deaf(0);
      await stop(ca);
      await stop(cb);
    }
  }
  {
    // (a file in a folder in Trash on both, which B had put in Trash by itself: A, with nothing to send of it, has it where
    // the server does)
    const what = "first sync, places in Trash: a file in Trash by itself on the other device, first";
    let { a, b, ca, cb } = await twoDevices();
    try {
      await a.mkdir("/d");
      await a.mkdir("/d/s");
      await a.create("/d/s/g.txt", { content: "g" });
      check(await until(() => settled(a, ca)), `${what}: up`);
      await seen(b, cb, "/d/s/g.txt");
      await until(async () => { const e = await b.stat("/d/s/g.txt"); return e && !e.remote; });
      await stop(ca);
      await stop(cb);
      await account();
      await b.remove("/d/s/g.txt");
      await b.remove("/d");
      await a.remove("/d");
      cb = viewClient(b);
      await until(() => settled(b, cb), 20_000);
      ca = viewClient(a);
      const last = {};
      check(await until(agreeing(a, b, last, (o) => J(Object.entries(o)) === J([["/Trash/g.txt", "g"]])), 12_000), `${what}: by itself, on both: ` + J([last, (await serverOps(a)).all.map((o) => [o.device.slice(0, 4), o.op, o.path, o.to])]));
    } finally { await stop(ca); await stop(cb); }
  }
}
async function firstSync() {
  // (a tree made before sync: each identity up once, adopted or made; one in Trash as adopt then remove; one inside a
  // folder in Trash adopted too, before the folder's removal (#22984); a folder before what is in it)
  await account();
  const w = await fresh();
  await w.mkdir("/p");
  const f = await w.create("/p/f.txt", { content: "ff" });
  const g = await w.create("/g.txt", { content: "gg" });
  const nb = await w.create("/n.ipynb");
  const t = await w.create("/t.txt", { content: "tt" });
  await w.remove("/t.txt");
  await w.mkdir("/q");
  const inq = await w.create("/q/in.txt", { content: "in" });
  await w.remove("/q");
  const c = viewClient(w);
  try {
    check(await until(() => settled(w, c), 20_000), "first sync: settled: " + J(c.status));
    const { mine } = await serverOps(w);
    const by = (id) => mine.filter((o) => o.fid === id || o.ref === id);
    const p = await w.stat("/p");
    check(by(p.fid).length === 1 && by(p.fid)[0].op === "mkdir", "first sync: the folder made once: " + J(by(p.fid).map((o) => o.op)));
    check(by(f.fid).length === 1 && by(f.fid)[0].op === "adopt" && by(f.fid)[0].parent === p.fid && by(f.fid)[0].dseq > by(p.fid)[0].dseq, "first sync: its file adopted once, into it by identity, after it");
    check(by(g.fid).length === 1 && by(nb.ref).length === 1, "first sync: a root file and a notebook adopted once each");
    check(J(by(t.fid).map((o) => o.op)) === J(["adopt", "remove"]), "first sync: one in Trash: adopted where it was, then removed: " + J(by(t.fid).map((o) => o.op)));
    const q = mine.filter((o) => o.path === "/q" || o.fid === (by(inq.fid)[0]?.parent ?? "-"));
    check(by(inq.fid).length === 1 && by(inq.fid)[0].op === "adopt" && J(q.map((o) => o.op)) === J(["mkdir", "rename", "remove"]) && q[0].dseq < by(inq.fid)[0].dseq && by(inq.fid)[0].dseq < q[1].dseq, "first sync: inside a folder in Trash: adopted, then the folder removed: " + J([q.map((o) => o.op), by(inq.fid).map((o) => o.op)]));
    const puts = (await ctl("log")).http.filter((h) => h.method === "PUT" && (h.status === 201 || h.status === 200)).length;
    check(puts >= 3, "first sync: the files' bytes uploaded: " + puts);
    const ns = nsOf(c);
    check(!(await metaGet(w.ws, `sync:${ns}:journal`)) && !(await metaGet(w.ws, `sync:${ns}:adopt`)), "first sync: the journal drained and dropped");
    await w.mkdir("/later");
    check(await until(async () => (await settled(w, c)) && (await serverOps(w)).mine.some((o) => o.path === "/later")), "first sync: then the scanner goes on");
  } finally {
    await stop(c);
  }
}

async function firstSyncRace() {
  // (C3: a final local write racing the closing transaction: in the journal or sent by the scan, exactly once)
  await account();
  const w = await fresh();
  const f = await w.create("/r.txt", { content: "one" });
  let wrote = false;
  W.ADOPT.before = async (step) => { if (step === "close" && !wrote) { wrote = true; await w.write("/r.txt", "two"); } };
  const c = viewClient(w);
  try {
    check(await until(() => settled(w, c), 20_000), "first sync race: settled");
    const { mine } = await serverOps(w);
    const ops = mine.filter((o) => o.fid === f.fid);
    const last = ops[ops.length - 1], now = (await w.stat("/r.txt")).sha256;
    check(wrote && last?.sha256 === now, "first sync race: the server ends with the written bytes: " + J(ops.map((o) => [o.op, o.sha256?.slice(0, 6)])));
    check(ops.filter((o) => o.sha256 === now).length === 1, "first sync race: …sent exactly once");
  } finally {
    W.ADOPT.before = null;
    await stop(c);
  }
}

async function firstSyncCollision() {
  // (C3's last test: the cloud has /x; this device's first sync with its own /x: the cloud's is /x, this one /x (2),
  // here as on the server)
  await account();
  const r = await otherSends([{ dseq: 1, t: Date.now(), by: "person", op: "mkdir", path: "/x", kind: "folder", fid: "00000000000000c1" }]);
  check(r.ack?.ops?.[0]?.seq, "first sync collision: the cloud has /x");
  const w = await fresh();
  const mine = await w.mkdir("/x");
  const c = viewClient(w);
  try {
    check(await until(() => settled(w, c), 20_000), "first sync collision: settled");
    const here = await w.stat("/x"), ours = (await w.list("/")).find((e) => e.fid === mine.fid);
    check(here?.fid === "00000000000000c1" && ours?.path === "/x (2)", "first sync collision: the cloud's /x here, this device's at /x (2): " + J({ x: here?.fid, ours: ours?.path }));
  } finally {
    await stop(c);
  }
}

async function resetRejoin() {
  // (sync reset (sync-reset.ts): a browser holding an older build's sync state can't sync; reset, it joins as a new
  // device, and nothing is overwritten or lost on either side: the cloud's /x.txt stays /x.txt with its bytes, this
  // browser's own /x.txt is kept as /x (2).txt with its bytes, listed as renamed, and its other files go up as they are)
  await account();
  const a = await fresh(), ca = viewClient(a);
  const cloud = bytes(3_000, 1), local = bytes(2_000, 2), only = bytes(1_000, 3);
  try {
    await a.create("/x.txt", { content: cloud });
    check(await until(() => settled(a, ca)), "reset, rejoin: the cloud has /x.txt");
  } finally {
    await stop(ca);
  }
  const b = await fresh();
  const mine = await b.create("/x.txt", { content: local });
  await b.create("/only.txt", { content: only });
  // (an older build's state: its lease, a cursor and an outbox record, without this build's marker)
  await new Promise((ok, no) => {
    const tx = b.ws.transaction(["meta", "outbox"], "readwrite"), meta = tx.objectStore("meta");
    const old = `${"e".repeat(64)}:7:${b.device}`;
    meta.put({ ns: old, gen: 3 }, "sync:current");
    meta.put(5, `sync:${old}:cursor`);
    tx.objectStore("outbox").put({ ns: old, dseq: 1 });
    tx.oncomplete = ok;
    tx.onerror = tx.onabort = () => no(tx.error);
  });
  const d0 = await W.detectOldSync(b);
  let refused = null;
  try { await W.switchToIf(b, `${"f".repeat(64)}:1:${b.device}`); } catch (e) { refused = e; }
  check(d0.old && refused instanceof W.OldSyncError, "reset, rejoin: old here, a lease refused: " + J({ d0, refused: refused?.name }));
  await W.resetSyncHere(b);
  const d1 = await W.detectOldSync(b);
  check(!d1.old && (await metaGet(b.ws, W.PROTO_KEY)) === W.PROTO && (await outbox(b)) === 0 && (await metaGet(b.ws, "sync:current"))?.off === true, "reset, rejoin: clean after the reset, the link forgotten (the lease kept turned off, which fences): " + J(d1));
  check(sameBytes(await b.contents(await b.stat("/x.txt")), local) && sameBytes(await b.contents(await b.stat("/only.txt")), only), "reset, rejoin: this browser's files untouched by the reset");
  const cb = viewClient(b);
  try {
    check(await until(() => settled(b, cb), 20_000), "reset, rejoin: synced as a new device");
    const x = await seen(b, cb, "/x.txt");
    const ours = (await b.list("/")).find((e) => e.fid === mine.fid);
    check(x?.fid !== mine.fid && ours?.path === "/x (2).txt", "reset, rejoin: the cloud's /x.txt here, this browser's at /x (2).txt: " + J({ x: x?.fid, ours: ours?.path }));
    check(await until(async () => { const e = await b.stat("/x.txt"); return e && !e.remote; }), "reset, rejoin: the cloud's /x.txt fetched");
    check(sameBytes(await b.contents(await b.stat("/x.txt")), cloud) && sameBytes(await b.contents(await b.stat("/x (2).txt")), local) && sameBytes(await b.contents(await b.stat("/only.txt")), only), "reset, rejoin: every file's bytes here are its own: the cloud's, this browser's renamed, the other");
    const listed = await metaGet(b.ws, `sync:${nsOf(cb)}:listed`);
    check(listed?.renamed >= 1 && W.listedSummary(listed).includes("renamed (another device has one with the name)"), "reset, rejoin: said on the page (the Sync panel's list): " + J(listed && W.listedSummary(listed)));
    // (the log keeps each op as sent: this browser's /x.txt went up under its own identity, beside the cloud's; its
    // name `x (2).txt` is the reducer's, seen by the other device below)
    const { all: server, mine: up } = await serverOps(b);
    const xs = server.filter((o) => o.path === "/x.txt").map((o) => o.fid);
    check(up.some((o) => o.fid === mine.fid) && new Set(xs).size === 2 && up.some((o) => o.path === "/only.txt"), "reset, rejoin: the server has both /x.txt files, each its own, and /only.txt: " + J(server.map((o) => [o.op, o.path, o.fid?.slice(0, 6)])));
  } finally {
    await stop(cb);
  }
  // (A, the other device, sees both, the cloud's bytes unchanged)
  const ca2 = viewClient(a);
  try {
    check(await until(() => settled(a, ca2)), "reset, rejoin: A synced again");
    const r = await seen(a, ca2, "/x (2).txt");
    check(r && sameBytes(await a.contents(await a.stat("/x.txt")), cloud), "reset, rejoin: A has its /x.txt unchanged and lists this browser's /x (2).txt");
  } finally {
    await stop(ca2);
  }
}

async function sameNameRenamed() {
  // (two devices, each with its own /spiral.ipynb made before sync, both turned on: two documents, nothing lost; the
  // second's own put at /spiral (2).ipynb by the reducer is retitled "spiral (2)" (its title is its file's name again,
  // as after a rename made here), and the change that moved it says so (Change.renamed), for a page that has it open)
  await account();
  const a = await fresh(), b = await fresh();
  const na = await a.create("/spiral.ipynb"), nb = await b.create("/spiral.ipynb");
  const title = async (w, e) => (await w.contents(e))?.name;
  const t0 = [await title(a, na), await title(b, nb)];
  const told = [];
  const off = b.watch((c) => { if (c.renamed) told.push(...c.renamed); });
  const ca = viewClient(a);
  try {
    check(await until(() => settled(a, ca), 20_000), "same name: A synced");
    const cb = viewClient(b);
    try {
      check(await until(() => settled(b, cb), 20_000), "same name: B synced");
      const mineB = (await b.list("/")).find((e) => e.ref === nb.ref), theirsB = await b.stat("/spiral.ipynb");
      check(mineB?.path === "/spiral (2).ipynb" && mineB.renamed?.to === "/spiral (2).ipynb" && theirsB?.ref === na.ref && theirsB.remote, "same name: two documents; B's own at /spiral (2).ipynb, A's at /spiral.ipynb: " + J({ mine: mineB?.path, theirs: theirsB?.ref === na.ref }));
      check(await until(async () => (await title(b, mineB)) === "spiral (2)", 5000), `same name: B's own retitled with its file: ${J(t0)} -> ${J(await title(b, mineB))}`);
      check(told.length === 1 && J(told[0]) === J({ kind: "notebook", ref: nb.ref, from: "/spiral.ipynb", to: "/spiral (2).ipynb" }), "same name: the change says it was renamed: " + J(told));
      const theirsA = await seen(a, ca, "/spiral (2).ipynb");
      check(theirsA?.ref === nb.ref && (await title(a, na)) === "spiral" && (await a.stat("/spiral.ipynb"))?.ref === na.ref, "same name: A keeps its own /spiral.ipynb titled spiral, and lists B's as /spiral (2).ipynb");
    } finally {
      await stop(cb);
    }
  } finally {
    off();
    await stop(ca);
  }
}

async function rebuildKickAfterHalt() {
  // (web-sync's "cap, no reset" flake: the server's invalid "rebuild" refusal answered after the sender went idle, so
  // nothing but that answer can start the rebuild: it must start by itself, at once, not wait for a reconnect)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0)), "rebuild after an idle refusal: synced");
  await stop(c0);
  await w.mkdir("/kicked");
  await ctl("log", { reset: true });
  await ctl("set", { set: { fakeOps: [{ code: "invalid", hold: true, detail: { message: "too many refused ops: rebuild from the server's log" } }] } });
  const c = viewClient(w);
  const prev = W.REBUILD.before, atHalt = [];
  try {
    // (the handshake, not a timing: the server holds the refusal; the test releases it only once it observes, all at
    // once, (1) the server's log holding exactly that one ops message, (2) the client's current connection still the
    // one that sent it, with that ops request pending (unanswered: the held refusal), and (3) the sender idle: its loop
    // not running and no further run queued (running and again both false).  The log is read first; then the client's
    // state is read synchronously, with no await between those reads and the release's request (the correctness review's snapshot
    // hole: state read before an await is stale after it).  No sleep gates the release: the polling only waits for
    // that state, and then the state itself is the condition)
    const conn = await (async () => { for (let i = 0; i < 400; i++) { const k = c.conn; if (k && [...k.pending.values()].some((p) => p.kind === "ops")) return k; await sleep(25); } return null; })();
    // (and at the refusal's handling itself, the halt, synchronously at its entry: the same connection, the sender
    // still idle; that covers the gap between the release and the answer's delivery)
    W.REBUILD.before = async (phase, ...rest) => {
      if (phase === "halt") atHalt.push({ same: c.conn === conn, running: c.running, again: c.again });
      if (prev) return prev(phase, ...rest);
    };
    let seen = null, idleSeen = false;
    for (let i = 0; i < 400; i++) {
      const lg = await ctl("log");
      seen = { conn: !!conn, same: c.conn === conn, pending: !!conn && [...conn.pending.values()].some((p) => p.kind === "ops"), running: c.running, again: c.again, ops: opsMessages(lg).length };
      idleSeen = seen.conn && seen.same && seen.pending && !seen.running && !seen.again && seen.ops === 1;
      if (idleSeen) break;
      await sleep(25);
    }
    check(idleSeen, "rebuild after an idle refusal: before the refusal, its ops request pending on the connection that sent it and the sender idle (not running, nothing queued): " + J(seen));
    const connects = c.stats.connects, wakes = c.stats.wakesFired, passes = c.stats.rebuildPasses;
    check((await ctl("release")).released === 1 && passes === 0, "rebuild after an idle refusal: the held refusal released, no rebuild before it");
    check(await until(() => c.stats.rebuildPasses >= 1, 6000) && c.conn === conn && c.stats.connects === connects && c.stats.wakesFired === wakes, "rebuild after an idle refusal: the rebuild starts by itself, on the same connection, with no timer's wake: " + J({ passes: c.stats.rebuildPasses, same: c.conn === conn, connects: [connects, c.stats.connects], wakes: [wakes, c.stats.wakesFired], status: c.status }));
    check(atHalt.length === 1 && atHalt[0].same && !atHalt[0].running && !atHalt[0].again, "rebuild after an idle refusal: at the refusal's handling (the halt), the same connection and the sender idle: " + J(atHalt));
    check(await until(() => settled(w, c), 20_000), "rebuild after an idle refusal: …and completes, synced: " + J(c.status));
  } finally {
    W.REBUILD.before = prev;
    await stop(c);
  }
}

async function rebuildCapUnsupported() {
  // (the correctness review's CORR-PR65-IMPL-2: the server's refusal limit (its exact answer, `invalid` "too many refused ops"), then
  // the rebuild's announce to core's real server, which has no `rebuilt` ("unknown message"): no reset, so a stable,
  // said halt, never a fabricated ack; nothing sent, no rebuild again, across a reconnect too)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0)), "cap, no reset: synced");
  await stop(c0);
  await w.mkdir("/capped");
  await ctl("log", { reset: true });
  await ctl("set", { set: { rebuiltReal: true, fakeOps: [{ code: "invalid", detail: { message: "too many refused ops: rebuild from the server's log" } }] } });
  const c = viewClient(w);
  try {
    check(await until(() => (c.status.reason ?? "").includes("can't reset"), 20_000), "cap, no reset: halted, said: " + J(c.status));
    const ns = nsOf(c);
    await senderTurn(c);
    const lg = await ctl("log");
    check(opsMessages(lg).length === 1 && lg.rebuilt.length === 1 && c.stats.rebuildPasses === 1, "cap, no reset: one announce, no op sent after it, no second rebuild (no loop): " + J({ ops: opsMessages(lg).length, rebuilt: lg.rebuilt.length, passes: c.stats.rebuildPasses }));
    check((await metaGet(w.ws, `sync:${ns}:rebuild`))?.why === "invalid" && (await all(w.ws, "outbox")).length === 1, "cap, no reset: the obligation kept, the record kept (nothing cleared by a made-up ack)");
    await stop(c);
    await ctl("log", { reset: true });
    const c2 = viewClient(w);
    check(await until(() => (c2.status.reason ?? "").includes("can't reset"), 20_000), "cap, no reset: a reconnect finds it halted");
    await senderTurn(c2);
    const lg2 = await ctl("log");
    check(opsMessages(lg2).length === 0 && lg2.rebuilt.length === 0 && c2.stats.rebuildPasses === 0, "cap, no reset: …and neither rebuilds nor sends: " + J({ ops: opsMessages(lg2).length, rebuilt: lg2.rebuilt.length, passes: c2.stats.rebuildPasses }));
    await stop(c2);
  } finally {
    await ctl("set", { set: { rebuiltReal: false } });
  }
}

async function rebuildRefusalCoreServer() {
  // (the correctness review: an ordinary local rebuild against core's server (no `rebuilt`): a plain refusal needs no reset, so the
  // pass completes on "unknown message" and sending resumes, once)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0)), "core rebuild: synced");
  await stop(c0);
  const f = await w.create("/gone2.txt", { content: "bytes gone" });
  await new Promise((ok, no) => { const tx = w.ws.transaction("fileBytes", "readwrite"); tx.objectStore("fileBytes").delete(f.fid); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  await ctl("log", { reset: true });
  await ctl("set", { set: { rebuiltReal: true } });
  const c = viewClient(w);
  try {
    check(await until(() => c.stats.rebuildPasses >= 1 && c.status.state === "synced", 20_000), "core rebuild: refused, rebuilt, resumed: " + J({ passes: c.stats.rebuildPasses, status: c.status }));
    await senderTurn(c);
    check(c.stats.rebuildPasses === 1 && (await ctl("log")).rebuilt.length === 1, "core rebuild: one pass, one announce (no loop)");
    await w.mkdir("/after-core");
    check(await until(async () => (await settled(w, c)) && (await serverOps(w)).mine.some((o) => o.path === "/after-core")), "core rebuild: a later op accepted");
  } finally {
    await ctl("set", { set: { rebuiltReal: false } });
    await stop(c);
  }
}

async function scanAtomic() {
  // (the scan writes its records and the watermark in one transaction: sampled in ONE transaction throughout a
  // create-and-send cycle, the watermark never passes an op whose record isn't there, or wasn't there before (decided).
  // The client's side of the lost-ack diagnosis: only a reader using two transactions could see otherwise)
  await account();
  const w = await fresh();
  const c = client(w);
  check(await until(() => c.status.state === "synced"), "scan atomic: synced");
  const ns = nsOf(c), seen = new Set(), bad = [];
  let samples = 0, halt = false;
  const sample = () => new Promise((ok, no) => {
    const tx = w.ws.transaction(["meta", "outbox", "ops"]);
    const m = tx.objectStore("meta").get(`sync:${ns}:scanned`), o = tx.objectStore("outbox").getAll(), ops = tx.objectStore("ops").getAll();
    tx.oncomplete = () => {
      const W = m.result ?? 0;
      for (const r of o.result) seen.add(r.lseq);
      for (const op of ops.result) if (op.seq <= W && sendable([op]).length && !seen.has(op.seq)) bad.push([op.seq, op.path, W]);
      samples++;
      ok();
    };
    tx.onerror = () => no(tx.error);
  });
  const sampler = (async () => { while (!halt) { await sample(); await sleep(1); } })();
  for (let i = 0; i < 5; i++) await w.create(`/atomic${i}.txt`, { content: "a" + i });
  await w.mkdir("/atomic-folder");
  const ok = await until(() => settled(w, c), 15_000);
  halt = true;
  await sampler;
  // (an op whose record came and went between two samples is decided: the server has it)
  const { mine } = await serverOps(w);
  const decided = new Set(mine.map((o) => o.path));
  const missed = bad.filter(([, path]) => !decided.has(path));
  check(ok && samples > 20 && missed.length === 0, `scan atomic: in ${samples} one-transaction samples, the watermark never passed an op without its record (${missed.length}: ${J(missed.slice(0, 3))})`);
  await stop(c);
}

const caught = async (p) => { try { await p; return null; } catch (e) { return e; } };

// ---- step 5: the page's sync owner, the Storage panel's Sync section, the foot and the rows' icons
// (plan-step5-sync-ui r4)

/** A fake server for the panel: answers by path, counts POSTs; `next` answers the next delete/enable. */
function fakeServer(status, account = "acct-x") {
  // (statusGates: each status read waits for the next gate, if any; statusReads counts the reads begun)
  // (meGates: each /me read takes the session's account first, then waits for the next gate, if any, before answering
  // (a response held while the session changes); meReads counts them)
  // (echo: the status names the account it was computed for, as the server does (PR #130); false, an old server's;
  // statusAs: the status computed for another session's account than /me answers (A, B, A))
  const s = { status, posts: [], deletes: [], next: [], me: account, statusGates: [], statusReads: 0, meGates: [], meReads: 0, echo: true, statusAs: null };
  s.fetch = async (url, init = {}) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, "");
    if (path === "/api/share/me") {
      s.meReads++;
      const id = s.me, g = s.meGates.shift();
      if (g) await g;
      return Response.json({ account_id: id });
    }
    if (path === "/api/sync/v1/status") {
      s.statusReads++;
      // (statusEarly: the answer computed when asked, then held (an answer already in flight); else when released)
      const val = async () => {
        const v = typeof s.status === "function" ? s.status() : s.status;
        return s.echo ? { ...v, account: await hashOf(s.statusAs ?? s.me) } : v;
      };
      const early = s.statusEarly ? await val() : undefined;
      const g = s.statusGates.shift();
      if (g) await g;
      return Response.json(early ?? (await val()));
    }
    if (init.method === "POST") {
      s.posts.push(path);
      if (path.endsWith("/delete")) s.deletes.push(JSON.parse(init.body));
      const a = s.next.shift() ?? { status: 202, body: { state: "deleting" } };
      if (a.gate) await a.gate;
      if (a.throw) throw new TypeError("lost");
      return new Response(JSON.stringify(a.body ?? {}), { status: a.status, headers: { "content-type": "application/json", ...(a.headers ?? {}) } });
    }
    return new Response("{}", { status: 404 });
  };
  return s;
}
const hostOf = (w, answers = {}) => ({ say: () => {}, fail: () => {}, usage: () => w.usage(), confirm: () => answers.confirm ?? true, prompt: (t) => { answers.asked = t; return answers.prompt ?? "delete"; } });
const buttons = (el) => [...el.querySelectorAll("button")].map((b) => (b.disabled ? "[x] " : "") + b.textContent);
const text = (el) => el.textContent;

// PanelPoll itself is in test-sync-client-units.mjs.
async function s5Section() {
  // (the switch's shapes, from status alone; delete only with the server's precondition)
  const w = await fresh();
  const shapes = [
    [{ available: false, reason: "not_allowlisted", state: "off" }, (el) => el.textContent === "", "not_allowlisted: hidden"],
    [{ available: false, reason: "not_on_this_site", state: "off", message: "Files stay in this browser." }, (el) => /Files stay in this browser\./.test(text(el)) && buttons(el).length === 0, "not_on_this_site: the server's sentence, and nothing to turn on"],
    [{ available: false, reason: "plan_has_no_sync", state: "off" }, (el) => /\[x\] Turn on sync/.test(buttons(el).join()) && /Your plan doesn't include sync/.test(text(el)) && !/plan_has_no_sync/.test(text(el)), "plan_has_no_sync: disabled, in plain words (never the code)"],
    [{ available: false, reason: "cocalc_unreachable", state: "off", message: "The plan service says no" }, (el) => /The plan service says no/.test(text(el)), "cocalc_unreachable: the server's own words"],
    [{ available: false, reason: "plan_unavailable", state: "off" }, (el) => /\[x\] Turn on sync/.test(buttons(el).join()) && /plan can't be checked right now/.test(text(el)) && !/plan_unavailable|CoCalc/.test(text(el)), "plan_unavailable: disabled, in plain words (never the code, never CoCalc)"],
    [{ available: false, reason: "cocalc_unreachable", state: "off" }, (el) => /plan can't be checked right now/.test(text(el)) && !/cocalc_unreachable|CoCalc/.test(text(el)), "cocalc_unreachable (core's older name): the same plain words, never CoCalc"],
    [{ available: true, state: "deleting", generation: 2 }, (el) => /\[x\] Deleting your synced data/.test(buttons(el).join()), "deleting: said, disabled"],
    [{ available: true, state: "active", generation: 2 }, (el) => !/Delete my synced data/.test(buttons(el).join()), "active, no limit_bytes (no server precondition): no delete"],
    [{ available: true, state: "active", generation: 2, limit_bytes: 2 ** 30, used_bytes: 2 ** 20 }, (el) => /Delete my synced data/.test(buttons(el).join()) && /1\.0 MB of 1\.00 GB used/.test(text(el)), "active with limit_bytes: delete offered, the limit shown"],
    [{ available: true, state: "off", limit_bytes: null, used_bytes: 0 }, (el) => /Turn on sync/.test(buttons(el).join()) && !/storage:/.test(text(el)), "off, limit_bytes null: no limit (shown after enabling)"],
  ];
  for (const [status, ok, what] of shapes) {
    const el = document.createElement("div"), srv = fakeServer(status);
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch });
    check(await until(() => srv.statusReads > 0 && !s.poll.busy && ok(el), 3000), "section: " + what + ": " + J(buttons(el)) + " " + text(el).slice(0, 120));
    check(srv.posts.length === 0, "section: " + what + ": nothing POSTed without a click");
    s.dispose();
  }
  const el = document.createElement("div"), down = W.syncSection(w, el, hostOf(w), { fetch: async () => { throw new TypeError("down"); } });
  await until(() => /Can't check sync/.test(el.textContent), 3000);
  check(/Can't check sync right now/.test(el.textContent) && down.poll.armed, "section: status unreadable: unknown (neither off nor on), asked again later");
  down.dispose();
  check(!down.poll.armed && !down.poll.busy, "section: dispose (the panel closed) leaves no timer, no request");
}

async function s5Reasons() {
  // (the server's reason codes in plain words, one table for the foot and the panel; the code only in the foot's tooltip;
  // the server's own sentence first; a browser that synced before told why sync stopped, and as whom)
  const codes = ["not_allowlisted", "not_on_this_site", "plan_has_no_sync", "plan_unavailable", "cocalc_unreachable", "deleted", "unavailable"];
  const lines = codes.map((c) => W.sidebarLine({ state: "off", reason: c }));
  check(codes.every((c) => W.REASON_WORDS[c] && W.reasonWords(c).code === c) && lines.every((l, i) => l === "Sync off: " + W.REASON_WORDS[codes[i]] && !l.includes("_")), "reasons: every server code has words, and the foot never shows a code: " + J(lines));
  const unknown = W.reasonWords("email_not_listed"), phrase = W.reasonWords("sign in first");
  check(unknown.text === W.REASON_WORDS.unavailable && unknown.code === "email_not_listed" && phrase.text === "sign in first" && phrase.code === undefined, "reasons: an unknown code gets generic words (the code kept for the tooltip); a reason already in words is said as it is: " + J({ unknown, phrase }));
  check(W.sidebarLine({ state: "off", reason: "not_allowlisted", message: "Sync isn't available yet" }) === "Sync isn't available yet" && W.sidebarTitle({ state: "off", reason: "not_allowlisted" }) === "Sync off (not_allowlisted): opens the Storage panel" && W.sidebarTitle({ state: "off", reason: "sign in first" }) === undefined && W.sidebarTitle({ state: "synced" }) === undefined, "reasons: the server's own sentence first; the code in the tooltip only");
  // (the panel: not_allowlisted hidden for a browser that never synced, said with the account's email for one that did)
  const fetchAs = (status) => async (url) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, "");
    if (path === "/api/share/me") return Response.json({ account_id: "acct-reasons", email: "someone@example.com" });
    if (path === "/api/sync/v1/status") return Response.json(status);
    return new Response("{}", { status: 404 });
  };
  const panel = async (w, status) => {
    const el = document.createElement("div"), s = W.syncSection(w, el, hostOf(w), { fetch: fetchAs(status) });
    // The hidden shape never acquires text. The status answer starts a
    // final read of the local lifecycle, so queue a write barrier behind it.
    if (!(await until(() => !s.poll.busy))) throw new Error("status unanswered");
    await rawTx(w.ws, ["meta"], () => {});
    const t = text(el);
    s.dispose();
    return t;
  };
  const never = await fresh();
  check((await panel(never, { available: false, reason: "not_allowlisted", state: "off" })) === "", "reasons: not_allowlisted, this browser never synced: hidden");
  const used = await fresh();
  await W.switchToIf(used, `${await hashOf("acct-reasons")}:1:${used.device}`);
  await W.syncOffIf(used);
  const t1 = await panel(used, { available: false, reason: "not_allowlisted", state: "off" });
  check(/Sync is off here: not available for this account/.test(t1) && /signed in as someone@example\.com/.test(t1) && !/not_allowlisted/.test(t1), "reasons: not_allowlisted, this browser synced before: said, as whom, never the code: " + J(t1));
  const t2 = await panel(used, { available: false, reason: "not_allowlisted", state: "off", message: "Sync isn't available yet" });
  check(/Sync isn't available yet \(signed in as someone@example\.com\)/.test(t2), "reasons: …with the server's own sentence when it gives one: " + J(t2));
  const others = await fresh();
  await W.switchToIf(others, `${await hashOf("acct-other")}:1:${others.device}`);
  await W.syncOffIf(others);
  const t3 = await panel(others, { available: false, reason: "not_allowlisted", state: "off" });
  check(t3 === "", "reasons: not_allowlisted, this browser synced before for another account only: hidden: " + J(t3));
  // (a self-hosted site that syncs nobody's files any more, and a browser that had sync on there: it turns itself off, as
  //  "Turn off sync here" does, and lets go of what it kept to upload.  Any other answer, or none, leaves sync on.  The
  //  answer is about the site: it counts whoever is signed in, and with nobody signed in, as after a session's end)
  const NOT_HERE = { available: false, reason: "not_on_this_site", state: "off" }, ended = () => new Response("{}", { status: 401 });
  // (the page's own decision, not this file's client with no keys: the key routes can't be read, or the site has none)
  const client = W.SYNC_E2E_HOOK.client;
  delete W.SYNC_E2E_HOOK.client;
  try {
  for (const chain of [403, 404]) for (const [what, status, off, me = () => Response.json({ account_id: "acct-reasons" })] of [
    ["the site syncs nobody's files", NOT_HERE, true],
    ["the site syncs nobody's files, the session having ended", NOT_HERE, true, ended],
    ["the site syncs nobody's files, somebody else being signed in", NOT_HERE, true, () => Response.json({ account_id: "acct-other" })],
    ["the session ended, and the status says so", 401, false, ended],
    ["the session ended, and the status can't be read", null, false, ended],
    ["the session ended, and the site does sync", { available: true, state: "off" }, false, ended],
    ["the plan can't be checked", { available: false, reason: "plan_unavailable", state: "off" }, false],
    ["the account isn't on the list", { available: false, reason: "not_allowlisted", state: "off" }, false],
    ["the status can't be read", null, false],
  ]) {
    const u = await fresh(), hash = await hashOf("acct-reasons");
    await u.create("/kept.csv", { content: new Uint8Array(70_000).fill(65) });
    await W.switchToIf(u, `${hash}:1:${u.device}`);
    // (deleted for good while sync was on: kept for its upload)
    await u.create("/gone.bin", { content: new Uint8Array(70_000).fill(66) });
    await u.remove("/gone.bin");
    await u.emptyTrash();
    const pins = () => new Promise((ok, no) => { const r = u.ws.transaction("pins").objectStore("pins").count(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), pinned = await pins();
    // (every record of the workspace that holds the deleted file's bytes, wherever it is kept)
    const bytes = async () => {
      const has = (v) => v instanceof Uint8Array ? v.length === 70_000 && v[0] === 66 : v instanceof ArrayBuffer ? has(new Uint8Array(v)) : !!v && typeof v === "object" && Object.values(v).some(has);
      let n = 0;
      for (const s of u.ws.objectStoreNames) n += (await all(u.ws, s)).filter(has).length;
      return n;
    }, held = await bytes();
    let asked = 0;
    const o = W.SyncOwner.of(u, { origin: location.origin, clock: fakeClock(), fetch: async (url) => {
      const path = String(url).replace(/^https?:\/\/[^/]+/, "");
      if (path === "/api/share/me") return me();
      if (path !== "/api/sync/v1/status") return new Response("{}", { status: chain });
      asked++;
      return status === 401 ? ended() : status ? Response.json(status) : new Response("busy", { status: 503 });
    } });
    const was = await W.readLife(u);
    o.start();
    await until(async () => asked > 0 && !o.reconciling, 5000);
    // (asked beside the start's reconcile: turned off by an answer of its own, or left on)
    if (off) await until(async () => (await W.readLife(u)).off, 5000);
    await sleep(50);
    while (o.reconciling) await o.reconciling;
    const now = await W.readLife(u), v = o.view().s;
    check(was.off === false && now.off === off && (now.epoch > was.epoch) === off && o.client === null, `reasons: sync was on here (key routes: ${chain}), and ${what}: ${off ? "turned off here" : "it stays on"}: ` + J({ was, now, asked, v }));
    if (off) check(v.used === true && W.sidebarLine(v) === "Sync off: " + W.REASON_WORDS.not_on_this_site && !o.retry, "reasons: …the foot says why, and nothing is tried again: " + J(W.sidebarLine(v)));
    if (off) check(pinned > 0 && held > 0 && await until(async () => (await pins()) === 0 && (await bytes()) === 0, 5000), "reasons: …a file deleted for good is no longer kept for its upload, nor its bytes: " + J([pinned, await pins(), held, await bytes()]));
    else check((await pins()) === pinned && pinned > 0 && held > 0 && (await bytes()) === held, "reasons: …and what waits for its upload is kept: " + J([pinned, await pins(), held, await bytes()]));
    check((await u.read("/kept.csv")).content.length === 70_000, "reasons: …this browser's files stay");
    o.destroy();
  }
  } finally {
    W.SYNC_E2E_HOOK.client = client;
  }
}

async function s5Delete() {
  // (the delete's outcomes, bound to the account and generation shown; never a POST without a click)
  const w = await fresh();
  const status = { available: true, state: "active", generation: 3, limit_bytes: 1000, used_bytes: 10 };
  const run = async (answers, what, extra = {}) => {
    const el = document.createElement("div"), srv = fakeServer(extra.status ?? status), clock = fakeClock();
    srv.next = [...answers];
    const s = W.syncSection(w, el, hostOf(w, extra), { fetch: srv.fetch, random: () => 0.5, after: (ms, f) => clock.after(ms, f) });
    await until(() => /Delete my synced data/.test(buttons(el).join()), 3000);
    [...el.querySelectorAll("button")].find((b) => /Delete my synced data/.test(b.textContent)).click();
    // The prompt follows the lifecycle read. The cancelled path ends
    // there, the others redraw on a reply (or the follow-up status).
    if (!answers.length) await rawTx(w.ws, ["meta"], () => {});
    const reply = /another account|Try again in|turned on again since|Deleting your synced data|Couldn't confirm the deletion/;
    if (answers.length && !(await until(() => reply.test(text(el))))) throw new Error("delete not drawn");
    return { el, srv, clock, s, what };
  };
  // (409: nothing deleted, said; the body carried the account and the generation)
  let r = await run([{ status: 409, body: { error: "account_mismatch" } }]);
  check(r.srv.deletes.length === 1 && r.srv.deletes[0].generation === 3 && typeof r.srv.deletes[0].account === "string" && r.srv.deletes[0].confirm === "delete" && /another account: nothing was deleted/.test(text(r.el)), "delete: the POST carries confirm, generation and account; 409 account_mismatch said: " + J(r.srv.deletes));
  r.s.dispose();
  // (the confirmation not typed: no POST)
  const no = { prompt: "nope" };
  r = await run([], "", no);
  check(r.srv.deletes.length === 0, "delete: not typed \"delete\": nothing sent");
  check(/deletes your synced files and notebooks, with their history, from the server, for all your browsers\./.test(no.asked) && /can't be undone/.test(no.asked) && /this browser may not have everything.*is lost.*Look in the others first/.test(no.asked) && !/\d/.test(no.asked), "delete: the question says what goes, that it's for good, and that this browser may not have everything; no amount, for the plan's counts what is shared too: " + no.asked);
  const own = r.el.querySelector(".sync-delete");
  check(!!own && [...own.querySelectorAll("button")].length === 1 && /Deletes your synced files and notebooks/.test(own.textContent) && !/\d|Turn on/.test(own.textContent), "delete: a part of its own, with what it deletes: " + own?.textContent);
  r.s.dispose();
  // (429: the button off for the clamped wait, then back; never a POST by itself)
  r = await run([{ status: 429, body: { retry_after: 5000 } }]);
  check(/\[x\] Try again in 5 s/.test(buttons(r.el).join()), "delete: 429: Retry disabled for the server's wait: " + J(buttons(r.el)));
  await r.clock.advance(60_000);
  check(r.srv.deletes.length === 1 && /Delete my synced data/.test(buttons(r.el).join()) && !/\[x\] Delete/.test(buttons(r.el).join()), "delete: after the wait, enabled again, still one POST (no automatic retry): " + J(buttons(r.el)));
  r.s.dispose();
  check(r.clock.nextAt() === null, "delete: closed: no timer left");
  // (stale: a newer generation; nothing done here, a new confirmation needed)
  r = await run([{ status: 202, body: { state: "stale", generation: 4 } }]);
  check(/turned on again since; confirm again/.test(text(r.el)) && r.srv.deletes.length === 1, "delete: stale: said, nothing sent again");
  r.s.dispose();
  // (deleting: sync off here, followed until status says off for the same account)
  let st = { ...status };
  r = await run([{ status: 202, body: { state: "deleting", generation: 3 } }], "", { status: () => st });
  check(/\[x\] Deleting your synced data/.test(buttons(r.el).join()), "delete: deleting: said, and followed: " + J(buttons(r.el)));
  st = { available: true, state: "off" };
  await r.clock.advance(2000);
  await until(() => /was deleted/.test(text(r.el)), 3000);
  check(/was deleted/.test(text(r.el)), "delete: done only once status says off");
  r.s.dispose();
  // (a lost answer: one read-only status; same generation active: Retry by a click only)
  r = await run([{ throw: true }]);
  check(r.srv.deletes.length === 1 && /Couldn't confirm the deletion/.test(text(r.el)), "delete: a lost answer: said, no POST again: " + text(r.el).slice(0, 100));
  r.s.dispose();
  // (a lost answer, and status shows a later generation: the stale branch)
  // (the first status read (the panel's draw) at generation 3; every later one (the lost answer's) at 5)
  let reads = 0;
  r = await run([{ throw: true }], "", { status: () => (reads++ === 0 ? status : { ...status, generation: 5 }) });
  check(/turned on again since/.test(text(r.el)) && r.srv.deletes.length === 1, "delete: lost, then a later generation active: the stale branch");
  r.s.dispose();
}

async function s5Lifecycle() {
  // (turned on through the panel against the real server; the owner runs the client, renews its lease on a
  // reconnect (eligible throughout), and stops for good on off)
  await account();
  const w = await fresh();
  const owner = W.SyncOwner.of(w, { origin: location.origin });
  owner.start();
  const el = document.createElement("div");
  const s = W.syncSection(w, el, hostOf(w));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
  check(await until(() => owner.view().s.state === "synced", 15_000), "lifecycle: on through the panel: the owner's client synced: " + J(owner.view()));
  const c1 = owner.client, gen1 = (await metaGet(w.ws, "sync:current")).gen;
  await ctl("closeAll");
  check(await until(async () => owner.view().s.state === "synced" && (await metaGet(w.ws, "sync:current")).gen > gen1, 15_000), "lifecycle: a reconnect renews the lease (gen raised), the owner keeps its client");
  check(owner.client === c1, "lifecycle: the same client throughout (eligibility is the lifecycle, not gen)");
  const epoch = (await metaGet(w.ws, "sync:epoch")) ?? 0;
  await until(() => /Turn off sync here/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn off sync here/.test(b.textContent)).click();
  check(await until(() => owner.client === null, 10_000), "lifecycle: off: the client stopped");
  const cur = await metaGet(w.ws, "sync:current");
  check(cur.off === true && (await metaGet(w.ws, "sync:epoch")) === epoch + 1, "lifecycle: off is durable, the epoch moved on");
  // (a renewal can't bring it back: the compare-and-set refuses an off lease)
  const e = await caught(W.renewLease(w, cur.ns, epoch + 1));
  check(e instanceof W.Fenced, "lifecycle: renewLease refuses an off lease (only enable clears off)");
  s.dispose();
  owner.destroy();
}

async function s5Docs() {
  // (DEV's switch for notebooks' contents (doc-sync-switch.ts): the owner says whether its client runs, waiting up to a
  // bound; and a DocSync handed to it (setDocs) goes on its client's connection: a running client made again with it)
  await account();
  const w = await fresh();
  const owner = W.SyncOwner.of(w, { origin: location.origin });
  owner.start();
  const t0 = Date.now(), none = await owner.clientRunning(400);
  check(none === false && Date.now() - t0 >= 350, "docs: sync off here: clientRunning false, after its wait");
  const el = document.createElement("div");
  const s = W.syncSection(w, el, hostOf(w));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
  check((await owner.clientRunning(15_000)) === true, "docs: sync on: clientRunning true");
  await until(() => owner.view().s.state === "synced", 15_000);
  const calls = [];
  const docs = { sealed: true, connected(l) { calls.push("connected:" + typeof l.ask); }, disconnected() { calls.push("disconnected"); }, changed() {} };
  const c1 = owner.client;
  owner.setDocs(docs);
  check(await until(() => calls.includes("connected:function") && !!owner.client && owner.client !== c1, 15_000), "docs: setDocs: the client made again with it, and its welcome connects document sync: " + J(calls));
  check(!el.textContent.includes("Notebooks sync between your devices"), "docs: the Sync panel's notebooks note isn't shown on this test origin (DEV's only)");
  s.dispose();
  owner.destroy();
}

async function s5Retry() {
  // (a session that couldn't be asked: /api/share/me unreachable (offline, a 5xx, a 429) is neither yes nor no; with no
  // client running the owner tries again, the wait doubling to its bound, and at once when the browser is back online;
  // a client starting resets the wait.  401, 403 and another account are a final no: no try again.  pagehide clears
  // the waiting try; nothing waits while sync is off here)
  await account();
  const w = await fresh();
  // (sync turned on here first, through the panel, with the real session: the durable lease is on)
  const o0 = W.SyncOwner.of(w, { origin: location.origin });
  o0.start();
  const el = document.createElement("div");
  const s = W.syncSection(w, el, hostOf(w));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
  check(await until(() => o0.view().s.state === "synced", 15_000), "retry: sync on, a client synced");
  s.dispose();
  o0.destroy();
  // (a page loaded afresh, its /api/share/me answered as `me` says; every other request real)
  const real = window.fetch.bind(window);
  let me = "throw", asked = 0;
  const fetchMe = async (url, init) => {
    if (!String(url).endsWith("/api/share/me")) return real(url, init);
    asked++;
    if (me === "throw") throw new TypeError("Failed to fetch");
    // (a request that hangs: it answers only by being aborted)
    if (me === "hang") return new Promise((_, no) => init?.signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError"))));
    if (me === "real") return real(url, init);
    if (me === "other") return new Response(JSON.stringify({ account_id: "00000000-0000-4000-8000-0000000000ff" }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response("{}", { status: me, headers: { "content-type": "application/json" } });
  };
  const clock = fakeClock();
  const saved = { ...W.OWNER };
  Object.assign(W.OWNER, { retryMs: 100, retryMaxMs: 400 });
  try {
    for (const transient of ["throw", 503, 429]) {
      me = transient;
      asked = 0;
      const o = W.SyncOwner.of(w, { origin: location.origin, clock, fetch: fetchMe });
      o.start();
      // Each completed reconcile has either armed the retry or started the client.
      for (const [i, ms] of [100, 200, 400, 400].entries()) {
        await S("retry: reconcile", () => o.reconciling);
        check(o.client === null && asked === i + 1 && clock.nextAt() === clock.now() + ms, `retry (${transient}): ask ${asked}, next in ${ms} ms`);
        if (i === 3) me = "real";
        await clock.advance(ms);
      }
      check(await until(() => o.view().s.state === "synced", 15_000), `retry (${transient}): the session answers: a client starts and syncs`);
      check(!o.retry && o.retryWait === W.OWNER.retryMs && o.stats.retries === 4, `retry (${transient}): once running, no more tries`);
      o.destroy();
    }
    // (a request that hangs is given up after its bound, and tried again: the owner never waits on it for good)
    me = "hang";
    asked = 0;
    const oh = W.SyncOwner.of(w, { origin: location.origin, clock, fetch: fetchMe });
    oh.start();
    for (const [i, ms] of [100, 200].entries()) {
      if (!(await until(() => asked === i + 1))) throw new Error("session request missing");
      await clock.advance(W.OWNER.askMs);
      await S("retry: reconcile", () => oh.reconciling);
      if (i === 1) me = "real";
      await clock.advance(ms);
    }
    check(await until(() => asked >= 3 && oh.stats.retries >= 2), "retry: a hung /api/share/me is given up after its bound and tried again: " + J({ asked, retries: oh.stats.retries }));
    check(await until(() => oh.view().s.state === "synced", 15_000), "retry: …and once it answers, a client starts");
    oh.destroy();
    // (final answers: no try again)
    for (const final of [401, 403, "other"]) {
      me = final;
      asked = 0;
      const o = W.SyncOwner.of(w, { origin: location.origin, clock, fetch: fetchMe });
      o.start();
      await S("retry: reconcile", () => o.reconciling);
      check(asked === 1 && o.client === null && o.stats.retries === 0 && !o.retry, `retry: ${final} is a final no: asked once, no client, no try again (${asked})`);
      o.destroy();
    }
    // (back online: a waiting try goes at once, the wait being long)
    Object.assign(W.OWNER, { retryMs: 60_000, retryMaxMs: 60_000 });
    me = "throw";
    asked = 0;
    const o1 = W.SyncOwner.of(w, { origin: location.origin, clock, fetch: fetchMe });
    o1.start();
    await S("retry: reconcile", () => o1.reconciling);
    me = "real";
    window.dispatchEvent(new Event("online"));
    // (synced long before the 60 s wait, its timer never having fired; the client itself asks /api/share/me too)
    check(await until(() => o1.view().s.state === "synced", 15_000) && o1.stats.retries === 0, "retry: an online event sends the waiting try at once (not its timer): " + J({ retries: o1.stats.retries }));
    o1.destroy();
    Object.assign(W.OWNER, { retryMs: 100, retryMaxMs: 400 });
    // (pagehide: the waiting try cleared, nothing more asked)
    me = "throw";
    asked = 0;
    const o2 = W.SyncOwner.of(w, { origin: location.origin, clock, fetch: fetchMe });
    o2.start();
    await S("retry: reconcile", () => o2.reconciling);
    o2.suspend();
    await clock.advance(W.OWNER.retryMs);
    check(asked === 1 && o2.stats.retries === 0 && !o2.retry, "retry: pagehide clears the waiting try: " + asked);
    o2.destroy();
    // (sync off here: the session isn't asked, and nothing waits)
    await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); const m = tx.objectStore("meta"); const r = m.get("sync:current"); r.onsuccess = () => m.put({ ...r.result, off: true }, "sync:current"); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    asked = 0;
    const o3 = W.SyncOwner.of(w, { origin: location.origin, clock, fetch: fetchMe });
    o3.start();
    await S("retry: reconcile", () => o3.reconciling);
    check(asked === 0 && o3.stats.retries === 0 && o3.client === null && !o3.retry, "retry: sync off here: nothing asked, nothing waits: " + asked);
    o3.destroy();
  } finally {
    Object.assign(W.OWNER, saved);
  }
}

async function s5Unsent() {
  // (changes not sent: while sync is on here, the line says how many of this browser's changes haven't gone up, the
  // outbox's records and the ops past the scan watermark, whatever the client's state; never "Synced", nor nothing)
  const f = (s) => W.foot(s, 0), line = (s) => W.sidebarLine(s, 0);
  check(f({ state: "synced" }) === "Synced" && f({ state: "synced", unsent: 3 }) === "3 changes not sent", "unsent: synced with changes not sent says them, never Synced: " + J(f({ state: "synced", unsent: 3 })));
  check(f({ state: "connecting", unsent: 1 }) === "Connecting… · 1 change not sent" && f({ state: "paused", reason: "x", unsent: 2 }) === "Paused: x · 2 changes not sent", "unsent: connecting and paused add them");
  check(f({ state: "syncing", waiting: 1, unsent: 4 }) === "Syncing 4 changes…" && f({ state: "offline", waiting: 5, unsent: 2 }) === "Offline: 5 changes wait", "unsent: syncing and offline count the larger of the two");
  check(line({ state: "off", unsent: 2 }) === "2 changes not sent" && line({ state: "off" }) === "" && line({ state: "off", unsent: 1000, unsentMore: true }) === "1,000 or more changes not sent", "unsent: sync on here but not running: said, not an empty line");
  await account();
  const w = await fresh();
  const o0 = W.SyncOwner.of(w, { origin: location.origin });
  o0.start();
  const el = document.createElement("div");
  const s = W.syncSection(w, el, hostOf(w));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
  check(await until(() => o0.view().s.state === "synced", 15_000), "unsent: sync on, a client synced");
  check(await until(() => line(o0.view().s) === "Synced · just now", 5000), "unsent: nothing waiting: Synced: " + line(o0.view().s));
  s.dispose();
  o0.destroy();
  // (a page loaded later whose session can't be asked: sync on here, no client running)
  const real = window.fetch.bind(window);
  const offMe = async (url, init) => { if (String(url).endsWith("/api/share/me")) throw new TypeError("Failed to fetch"); return real(url, init); };
  const o1 = W.SyncOwner.of(w, { origin: location.origin, fetch: offMe });
  o1.start();
  await until(() => o1.stats.reconciles >= 1, 5000);
  check(o1.client === null && line(o1.view().s) === "", "unsent: no client, nothing changed yet: nothing to say: " + J(o1.view().s));
  await w.create("/u1.txt", { content: "one" });
  await w.write("/u1.txt", "one two");
  check(await until(() => o1.view().s.unsent === 2, 5000), "unsent: two changes made here while no client runs: counted, past the scan watermark: " + J(o1.view().s));
  check(line(o1.view().s) === "2 changes not sent", "unsent: …and said on the line, not an empty one: " + J(line(o1.view().s)));
  o1.destroy();
  // (a page that can ask: the client sends them, and the line is Synced again)
  const o2 = W.SyncOwner.of(w, { origin: location.origin });
  o2.start();
  check(await until(() => o2.view().s.state === "synced" && !o2.view().s.unsent, 15_000), "unsent: once sent, none left: " + J(o2.view().s));
  check(line(o2.view().s) === "Synced · just now", "unsent: …and Synced again: " + line(o2.view().s));
  o2.destroy();
}

async function s5UnsentTail() {
  // (the count's cost: a long tail of the server's own ops past the watermark (a client stopped mid-download) is read
  // UNSENT.visit records a time, each read going on from the last, so a burst of nudges doesn't read it again; until its
  // end the line says "some changes not sent", never "Synced" nor nothing; then one late change of this browser's is
  // counted exactly)
  const line = (s) => W.sidebarLine(s, 0);
  check(line({ state: "off", unsentMore: true }) === "some changes not sent" && W.foot({ state: "synced", unsentMore: true }, 0) === "some changes not sent" && line({ state: "off", unsent: 3, unsentMore: true }) === "3 or more changes not sent", "tail: not all read yet: said, never Synced");
  await account();
  const w = await fresh();
  const o0 = W.SyncOwner.of(w, { origin: location.origin });
  o0.start();
  const el = document.createElement("div");
  const sec = W.syncSection(w, el, hostOf(w));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
  check(await until(() => o0.view().s.state === "synced", 15_000), "tail: sync on, a client synced");
  sec.dispose();
  const run = o0.run, c0 = o0.client;
  o0.destroy();
  await S("unsent: sender stopped", () => run);
  // (the sender's loop (kick, drain: what scans and writes the watermark) runs outside `run`: a drain under way when the
  // client stopped finishes after it, so it is waited for too)
  check(await until(() => !c0?.running, 15_000), "unsent: the stopped client's sender drained");
  // (the watermark, once the stopped client has left it still: what the tail is counted from)
  const scannedMark = () => new Promise((ok, no) => {
    const st = w.ws.transaction("meta").objectStore("meta"), k = st.getAllKeys();
    k.onsuccess = () => { const key = k.result.find((x) => /^sync:.*:scanned$/.test(String(x))); if (key === undefined) return ok(null); const g = st.get(key); g.onsuccess = () => ok(g.result ?? null); g.onerror = () => no(g.error); };
    k.onerror = () => no(k.error);
  });
  const mark = await scannedMark();
  // (the tail: TAIL ops applied from the server, logged past the watermark, as a stopped client leaves them)
  const TAIL = 5000;
  await new Promise((ok, no) => { const tx = w.ws.transaction("ops", "readwrite"); const ops = tx.objectStore("ops"); for (let i = 0; i < TAIL; i++) ops.add({ op: "noop", origin: "server", t: 0 }); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  const real = window.fetch.bind(window);
  const offMe = async (url, init) => { if (String(url).endsWith("/api/share/me")) throw new TypeError("Failed to fetch"); return real(url, init); };
  const o1 = W.SyncOwner.of(w, { origin: location.origin, fetch: offMe });
  // (no nudge from here: the reads go on by themselves to the end, each line it says recorded)
  const seen = [];
  o1.onChange(() => { const l = line(o1.view().s); if (seen.at(-1) !== l) seen.push(l); });
  o1.start();
  const ended = await until(() => o1.stats.unsentMostRead > 0 && !o1.view().s.unsentMore && !o1.countingNow(), 10_000);
  const most = o1.stats.unsentMostRead;
  check(most <= 2000 && seen.includes("some changes not sent") && seen.every((l) => l === "some changes not sent" || l === ""), "tail: each read visits UNSENT.visit records at most; until the end, \"some changes not sent\": " + J({ most, seen }));
  check(ended && line(o1.view().s) === "", "tail: with no nudge, read on to its end by itself, the server's own ops: nothing not sent: " + J({ s: o1.view().s, reads: o1.stats.unsentReads }));
  const visited = o1.stats.unsentVisited;
  const past = await new Promise((ok, no) => { const c = w.ws.transaction("ops").objectStore("ops").count(IDBKeyRange.lowerBound(mark, true)); c.onsuccess = () => ok(c.result); c.onerror = () => no(c.error); });
  check(typeof mark === "number" && (await scannedMark()) === mark && past >= TAIL && visited <= past, "tail: the whole tail read once, not once a read: " + J({ visited, past, reads: o1.stats.unsentReads, TAIL }));
  // (one late change of this browser's: counted exactly, and a burst of nudges reads only what's new)
  await w.create("/late.txt", { content: "late" });
  check(await until(() => o1.view().s.unsent === 1 && !o1.view().s.unsentMore, 5000), "tail: one late change: 1 not sent: " + J(o1.view().s));
  check(line(o1.view().s) === "1 change not sent", "tail: …said: " + J(line(o1.view().s)));
  const v1 = o1.stats.unsentVisited, r1 = o1.stats.unsentReads, t1 = performance.now();
  await Promise.all(Array.from({ length: 50 }, () => o1.recount()));
  const burst = { visited: o1.stats.unsentVisited - v1, reads: o1.stats.unsentReads - r1, ms: Math.round(performance.now() - t1) };
  check(burst.reads <= 2 && burst.visited <= 2 && o1.view().s.unsent === 1, "tail: 50 nudges at once: at most two reads, nothing read again: " + J(burst));
  console.log("  tail: " + J({ TAIL, past, visitedTail: visited, reads: o1.stats.unsentReads, mostRead: o1.stats.unsentMostRead, burst }));
  o1.destroy();
}

async function s5UnsentCap() {
  // (the count's cap: past UNSENT.max (1,000), from the outbox or from the ops, it is "1,000 or more", even when the read
  // ends there; exactly 1,000 is 1,000)
  await account();
  const w = await fresh();
  const o0 = W.SyncOwner.of(w, { origin: location.origin });
  o0.start();
  const el = document.createElement("div");
  const sec = W.syncSection(w, el, hostOf(w));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
  check(await until(() => o0.view().s.state === "synced", 15_000), "cap: sync on, a client synced");
  sec.dispose();
  const run = o0.run, c0 = o0.client;
  o0.destroy();
  await S("unsent: sender stopped", () => run);
  // (the sender's loop (kick, drain: what scans and writes the watermark) runs outside `run`: a drain under way when the
  // client stopped finishes after it, so it is waited for too)
  check(await until(() => !c0?.running, 15_000), "unsent: the stopped client's sender drained");
  // (the namespace's watermark moved to the last op: nothing past it; then the outbox and the ops set as each control asks)
  const tx = (mode, f) => new Promise((ok, no) => { const t = w.ws.transaction(["meta", "ops"], mode); let out; Promise.resolve(f(t)).then((x) => (out = x)); t.oncomplete = () => ok(out); t.onerror = () => no(t.error); });
  const ns = await tx("readonly", (t) => new Promise((ok) => { const k = t.objectStore("meta").getAllKeys(); k.onsuccess = () => ok(String(k.result.find((x) => /^sync:.*:scanned$/.test(String(x)))).slice(5, -8)); }));
  const last = await tx("readonly", (t) => new Promise((ok) => { const c = t.objectStore("ops").openKeyCursor(null, "prev"); c.onsuccess = () => ok(c.result?.key ?? 0); }));
  const outboxOf = await tx("readonly", (t) => new Promise((ok) => { const g = t.objectStore("meta").get(`sync:${ns}:outbox`); g.onsuccess = () => ok(g.result ?? {}); }));
  const setOutbox = (count) => tx("readwrite", (t) => { t.objectStore("meta").put({ ...outboxOf, count }, `sync:${ns}:outbox`); });
  await tx("readwrite", (t) => { t.objectStore("meta").put(last, `sync:${ns}:scanned`); });
  const real = window.fetch.bind(window);
  const offMe = async (url, init) => { if (String(url).endsWith("/api/share/me")) throw new TypeError("Failed to fetch"); return real(url, init); };
  const o1 = W.SyncOwner.of(w, { origin: location.origin, fetch: offMe });
  o1.start();
  await until(() => o1.stats.reconciles >= 1, 5000);
  const now = async () => { await o1.recount(); const s = o1.view().s; return { unsent: s.unsent, more: !!s.unsentMore, line: W.sidebarLine(s, 0) }; };
  await setOutbox(1001);
  let v = await now();
  check(v.unsent === 1000 && v.more && v.line === "1,000 or more changes not sent", "cap: an outbox of 1,001, nothing past the watermark: \"1,000 or more\": " + J(v));
  await setOutbox(1000);
  v = await now();
  check(v.unsent === 1000 && !v.more && v.line === "1,000 changes not sent", "cap: an outbox of exactly 1,000: 1,000, not \"or more\": " + J(v));
  // (this browser's own ops past the watermark, the read ending where the cap is passed: 1,000, then 1,001)
  await setOutbox(0);
  await tx("readwrite", (t) => { const ops = t.objectStore("ops"); for (let i = 0; i < 1000; i++) ops.add({ op: "noop", t: 0 }); });
  v = await now();
  check(v.unsent === 1000 && !v.more && v.line === "1,000 changes not sent", "cap: exactly 1,000 ops of this browser's past the watermark: 1,000: " + J(v));
  await tx("readwrite", (t) => { t.objectStore("ops").add({ op: "noop", t: 0 }); });
  v = await now();
  check(v.unsent === 1000 && v.more && v.line === "1,000 or more changes not sent", "cap: 1,001, the read ending at the cap: \"1,000 or more\": " + J(v));
  o1.destroy();
  await setOutbox(outboxOf.count ?? 0);
}

async function s5Tabs() {
  // (status across tabs: only the holder publishes; a follower opened later gets it at once; a flood of status? costs
  // one bit and at most one message a slot; an old holder's messages dropped; nothing echoed)
  await account();
  const nm = names();
  const w1 = await fresh(nm), w2 = await fresh(nm);
  const o1 = W.SyncOwner.of(w1, { origin: location.origin });
  o1.start();
  const el = document.createElement("div");
  const s = W.syncSection(w1, el, hostOf(w1));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
  check(await until(() => o1.view().s.state === "synced" && o1.isHolder(), 15_000), "tabs: the first tab holds and syncs");
  await sleep(1200);
  const o2 = W.SyncOwner.of(w2, { origin: location.origin });
  o2.start();
  check(await until(() => o2.view().from === "holder" && o2.view().s.state === "synced", 5000), "tabs: a follower opened after a steady second gets the holder's snapshot: " + J(o2.view()));
  // (a change that waits, counted in both; sent by the holder, which logs nothing by it: the follower counts again)
  await ctl("set", { set: { fakeOps: [{ code: "rate", detail: { message: "too many ops", retry_after: 1500 } }] } });
  await w1.create("/waits.txt", { content: "waits" });
  check(await until(() => o2.view().s.unsent === 1, 5000), "tabs: a change that waits: the follower says so: " + J(o2.view()));
  check(await until(() => o1.view().s.state === "synced" && !o1.view().s.unsent && o2.view().s.state === "synced" && !o2.view().s.unsent, 10_000), "tabs: once it is sent, the follower says synced, with nothing not sent: " + J([o1.view(), o2.view()]));
  // (a flood of requests: the holder's state is one boolean; publications at most one a slot)
  const p0 = o1.stats.published, t0 = Date.now();
  const ch = new BroadcastChannel(`sagebrush-sync-status:${w1.ws.name}:${(await metaGet(w1.ws, "sync:current")).ns}`);
  const epoch = (await metaGet(w1.ws, "sync:epoch")) ?? 0, ns = (await metaGet(w1.ws, "sync:current")).ns;
  for (let i = 0; i < 10_000; i++) ch.postMessage({ t: "status?", ns, epoch });
  await sleep(2000);
  const pubs = o1.stats.published - p0, secs = (Date.now() - t0) / 1000;
  check(pubs <= Math.ceil(secs / 0.5) + 1 && pubs >= 1, `tabs: 10,000 status? in a burst: ${pubs} publications in ${secs.toFixed(1)} s (at most one per 500 ms)`);
  // (an old holder's status: dropped by (gen, rev))
  const h0 = o2.holder;
  ch.postMessage({ t: "status", ns, epoch, gen: 1, rev: 99, snapshot: { state: "offline" } });
  await sleep(200);
  check(o2.view().s.state === "synced" && o2.holder.gen === h0.gen, "tabs: an old holder's message dropped");
  ch.close();
  s.dispose();
  o2.destroy();
  o1.destroy();
}

// ---- syncReady: a barrier per call (refresh tokens), never a time
/** A WebSocket whose incoming index pages are held while `held.on`, then let through in order. */
function holdingIndexWS(held) {
  return class extends WebSocket {
    constructor(...a) {
      super(...a);
      const deliver = (ev) => { for (const f of this.__on) f.call(this, ev); };
      this.__on = [];
      super.addEventListener("message", (ev) => {
        let t = null;
        try { t = JSON.parse(ev.data)?.t; } catch {}
        if (t === "index" && held.on) held.queue.push(() => deliver(ev));
        else deliver(ev);
      });
    }
    addEventListener(type, f, o) { if (type === "message") this.__on.push(f); else super.addEventListener(type, f, o); }
    set onmessage(f) { this.__on.push(f); }
  };
}
async function readyClient() {
  // (the client's barrier: a token is answered only by a pull asked after it was given that reads the log to its end;
  // an answer already in the status (made in the same millisecond or not), and a pull asked before the token, don't)
  await account();
  const w = await fresh();
  const held = { on: false, queue: [] };
  const c = viewClient(w, { WebSocket: holdingIndexWS(held) });
  try {
    check(await until(() => settled(w, c)), "ready: synced");
    const t1 = "aaaaaaaaaaa1", t2 = "aaaaaaaaaaa2", t3 = "aaaaaaaaaaa3";
    c.refresh(t1);
    check(await until(() => c.status.ready?.includes(t1), 10_000), "ready: a token answered on an empty log: " + J(c.status));
    // (a pull asked before the token: held, the other device's ops written after it was answered by the server)
    held.on = true;
    c.refresh(t2);
    check(await until(() => held.queue.length > 0, 10_000), "ready: the token's pull asked, its page held");
    await otherOps(3, 0, "pre");
    c.refresh(t3);
    const stale = c.status.ready ?? [];
    check(stale.includes(t1) && !stale.includes(t3), "ready: right after the call, the status's answers (an earlier token's) don't answer it: " + J(stale));
    held.on = false;
    for (const f of held.queue.splice(0)) f();
    check(await until(() => c.status.ready?.includes(t2), 10_000), "ready: the held page answers the token given before it was asked");
    const t3First = c.status.ready.includes(t3);
    check(!t3First || !!(await w.stat("/pre2")), "ready: the held page, asked before the later token, doesn't answer it alone");
    check(await until(() => c.status.ready?.includes(t3), 10_000), "ready: a pull asked after the later token answers it");
    check(!!(await w.stat("/pre0")) && !!(await w.stat("/pre2")), "ready: …once the ops written before that token are in this device's index");
    // (a token answered, given again: a new barrier, not answered by its old answer)
    held.on = true;
    c.refresh(t1);
    check(!c.status.ready.includes(t1), "ready: an answered token given again is taken back, not answered at once");
    held.on = false;
    for (const f of held.queue.splice(0)) f();
    check(await until(() => c.status.ready?.includes(t1), 10_000), "ready: …and answered by a pull asked after it");
    // (a token not of its form is ignored: given alone, then a pull that reads the log to its end (another token's), it
    // is never answered)
    held.on = false;
    c.refresh("not a token");
    c.refresh("ccccccccccc1");
    check(await until(() => c.status.ready?.includes("ccccccccccc1"), 10_000) && !c.status.ready.includes("not a token"), "ready: a malformed token, given alone, then a pull to the log's end: never taken: " + J(c.status.ready));
    // (at most READY.tokens kept)
    c.refresh("not a token");
    for (let i = 0; i < 12; i++) c.refresh("bbbbbbbbbb" + String(i).padStart(2, "0"));
    check(await until(() => c.status.ready?.includes("bbbbbbbbbb11"), 10_000), "ready: many tokens, the newest answered");
    check(c.status.ready.length <= W.READY.tokens && !c.status.ready.includes("not a token"), "ready: the answers kept are bounded, and a malformed token was never taken: " + J(c.status.ready));
  } finally {
    await stop(c);
  }
}
// The wrapper with a stand-in owner is in test-sync-client-units.mjs.
async function readyOwner() {
  // (syncReady through the owner: the holding tab answers; a follower's call answered by the holder; the holder going
  // away meanwhile (another tab takes over): answered by the new one; sync turned off meanwhile: "off"; never "current"
  // before the ops written before the call are in this browser's index)
  await account();
  const nm = names();
  const w1 = await fresh(nm), w2 = await fresh(nm);
  const o1 = W.SyncOwner.of(w1, { origin: location.origin });
  o1.start();
  const el = document.createElement("div");
  const s = W.syncSection(w1, el, hostOf(w1));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
  check(await until(() => o1.view().s.state === "synced" && o1.isHolder(), 15_000), "ready owner: the first tab holds and syncs");
  const r0 = await W.syncReady(o1, { timeoutMs: 15_000 });
  check(r0 === "current", "ready owner: the holder's own call: current: " + J({ r0, view: o1.view(), status: o1.client?.status, debug: o1.client?.debug(), holder: o1.isHolder(), life: o1.lifecycle() }));
  await otherOps(2, 0, "own");
  const r1 = await W.syncReady(o1, { timeoutMs: 15_000 });
  check(r1 === "current" && !!(await w1.stat("/own1")), "ready owner: ops written before the call: current only with them in the index");
  const o2 = W.SyncOwner.of(w2, { origin: location.origin });
  o2.start();
  await until(() => o2.view().from === "holder", 10_000);
  await otherOps(2, 2, "fol");
  const r2 = await W.syncReady(o2, { timeoutMs: 15_000 });
  check(r2 === "current" && !!(await w2.stat("/fol3")), "ready owner: a follower's call, answered by the holder's pull: " + r2);
  // (the holder goes away while a follower waits: the token given to the next holder)
  await otherOps(1, 4, "xfer");
  const p = W.syncReady(o2, { timeoutMs: 30_000 });
  o1.destroy();
  const r3 = await p;
  check(r3 === "current" && o2.isHolder() && !!(await w2.stat("/xfer4")), "ready owner: the holder gone meanwhile: the new holder answers: " + J({ r3, holder: o2.isHolder() }));
  // (sync turned off while a call waits: "off")
  const el2 = document.createElement("div");
  const s2 = W.syncSection(w2, el2, hostOf(w2));
  await until(() => /Turn off sync here/.test(buttons(el2).join()), 5000);
  const p2 = W.syncReady(o2, { timeoutMs: 30_000 });
  [...el2.querySelectorAll("button")].find((b) => /Turn off sync here/.test(b.textContent)).click();
  const r4 = await p2;
  check(r4 === "off" || r4 === "current", "ready owner: turned off meanwhile: off (or answered just before): " + r4);
  check((await W.syncReady(o2, { timeoutMs: 2000 })) === "off", "ready owner: sync off here: off at once");
  s.dispose();
  s2.dispose();
  o2.destroy();
}

/** The front has dropped an ack since its log was last reset: the op was sent and its answer withheld. */
const ackDropped = async () => (await ctl("log")).got.some((g) => g.t === "ack" && g.dropped);

/** What s5Rows saw, said only when one of its checks fails: the rows' icons, each identity's outbox records and pending
 * state, the scan's watermark, the client, and what the front sent and answered since its log was reset */
async function rowsWhy(w, owner, ids) {
  const ns = (await metaGet(w.ws, "sync:current"))?.ns;
  const outbox = await all(w.ws, "outbox"), pending = await all(w.ws, "pending");
  return J({
    up: [...(await W.rowIcons(w, ids, [])).up].map((id) => ids.indexOf(id)),
    ids: ids.map((id) => ({ recs: outbox.filter((x) => x.id === id).map((x) => ({ dseq: x.dseq, lseq: x.lseq, op: x.op.op, accepted: x.accepted })), pending: pending.find((x) => x.id === id) })),
    scanned: await metaGet(w.ws, `sync:${ns}:scanned`), last: await w.lastSeq(), status: owner.view(),
    refused: await metaGet(w.ws, `sync:${ns}:refused`), rebuild: await metaGet(w.ws, `sync:${ns}:rebuild`),
    client: owner.client?.debug(), stats: owner.client && { connects: owner.client.stats.connects, opsMessages: owner.client.stats.opsMessages },
    front: await ctl("log").then((l) => ({ sockets: l.sockets, open: l.open, sent: l.sent.filter((m) => m.t === "sops" || m.t === "hello").map((m) => m.t === "sops" ? "ops:" + m.dseqs.join(",") : "hello"), acks: l.got.filter((g) => g.t === "ack" || g.t === "error").map((g) => g.t + (g.dropped ? "(dropped)" : "") + (g.code ? ":" + g.code : "") + (g.t === "ack" && Array.isArray(g.ops) ? "[" + g.ops.map((o) => o.dseq).join(",") + "]" : "")) })),
  });
}

async function s5Rows() {
  // (↑ for every op kind until its own ack; one transaction; at most ROWICON.max identities)
  await account();
  const w = await fresh();
  const owner = W.SyncOwner.of(w, { origin: location.origin });
  owner.start();
  const el = document.createElement("div");
  const s = W.syncSection(w, el, hostOf(w));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
  check(await until(() => owner.view().s.state === "synced", 15_000), "rows: synced");
  await ctl("log", { reset: true });
  // (the client may send the two ops in one message, or the first alone: then the second waits here for its answer, as
  // sealed messages go one at a time.  EVERY ack is withheld, as one acked message would have the client pull the log, and
  // the echo there clears the ↑ before it is looked at; the hold is lifted before the resend)
  await ctl("set", { set: { dropAcks: 2 } });
  const d = await w.mkdir("/r1");
  const f = await w.create("/r1/f.txt", { content: "x" });
  // (closed only once both are records of the queue and every ack was dropped: an ↑ shows as soon as the op is logged,
  // before it is sent)
  const allWithheld = async () => {
    const l = await ctl("log"), recs = await all(w.ws, "outbox");
    const sent = opsMessages(l);
    return sent.length >= 1 && [d, f].every((e) => recs.some((r) => r.id === e.ident && r.accepted === undefined)) && l.got.filter((g) => g.t === "ack" && g.dropped).length === sent.length;
  };
  const withheld = await until(allWithheld, 10_000);
  check(withheld, "rows: the acks withheld by the front" + (withheld ? "" : " " + (await rowsWhy(w, owner, [d.ident, f.ident]))));
  const both = await until(async () => (await W.rowIcons(w, [d.ident, f.ident], [])).up.size === 2, 5000);
  check(both, "rows: a mkdir and a create waiting (scanned, what was sent of them not acked): ↑ on both" + (both ? "" : " " + (await rowsWhy(w, owner, [d.ident, f.ident]))));
  // (the hold lifted (one ack of the two may be left, when they went in one message), then the resend)
  await ctl("set", { set: { dropAcks: 0 } });
  await ctl("closeAll");
  const resent = await until(async () => (await W.rowIcons(w, [d.ident, f.ident], [])).up.size === 0, 15_000);
  check(resent, "rows: after the resend and its ack: cleared" + (resent ? "" : " " + (await rowsWhy(w, owner, [d.ident, f.ident]))));
  await ctl("log", { reset: true });
  await ctl("set", { set: { dropAcks: 1 } });
  await w.rename("/r1", "/r2");
  const renameWithheld = await until(ackDropped, 10_000);
  check(renameWithheld, "rows: the rename sent, its ack withheld by the front" + (renameWithheld ? "" : " " + (await rowsWhy(w, owner, [d.ident]))));
  const renaming = await until(async () => (await W.rowIcons(w, [d.ident], [])).up.has(d.ident), 5000);
  check(renaming, "rows: an undecided rename on a folder whose mkdir was accepted: ↑" + (renaming ? "" : " " + (await rowsWhy(w, owner, [d.ident]))));
  await ctl("closeAll");
  const cleared = await until(async () => !(await W.rowIcons(w, [d.ident], [])).up.has(d.ident), 15_000);
  const why = cleared ? "" : await rowsWhy(w, owner, [d.ident]);
  check(cleared, "rows: …cleared at its own ack " + why);
  const many = Array.from({ length: 1100 }, (_, i) => "0123456789abcd" + String(i).padStart(4, "0"));
  check((await W.rowIcons(w, many, [])).up.size === 0 && W.ROWICON.max === 1050, "rows: 1,100 identities asked: read at most 1,050 (the tree's 1,000 and Recent's most, 50), one transaction");
  s.dispose();
  owner.destroy();
}

// ---- step 5, review round 1 (#130): the correctness review's CORR-PR130-1/2, the hardening review's CORR-PR130-1 and TEST-PR130-2

/** A gate: a promise and the function that opens it. */
function gate() { let open; const p = new Promise((ok) => (open = ok)); return { p, open }; }
/** A namespace of this device's shape: `lead` repeated as the account, then the generation. */
const nsFor = (w, lead, gen = 1) => `${lead.repeat(64)}:${gen}:${w.device}`;
const click = (el, re) => [...el.querySelectorAll("button")].find((b) => re.test(b.textContent)).click();

async function s5Races() {
  // (the correctness review's CORR-PR130-1: a late delete or enable answer is applied here only if this browser's lifecycle is still
  // the one the action saw; another tab's newer lifecycle is never turned off or replaced)
  const status = { available: true, state: "active", generation: 3, limit_bytes: 1000, used_bytes: 10 };
  const lease = (w) => metaGet(w.ws, "sync:current");
  const delCase = async (answer, what, change) => {
    const w = await fresh();
    await W.switchTo(w, nsFor(w, "a"));
    let st = { ...status };
    const el = document.createElement("div"), srv = fakeServer(() => st), g = gate();
    srv.next = [{ ...answer, gate: g.p }];
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch });
    await until(() => /Delete my synced data/.test(buttons(el).join()), 3000);
    click(el, /Delete my synced data/);
    await until(() => srv.deletes.length === 1, 3000);
    // (meanwhile, another tab of this browser turns on B: a newer lifecycle in the shared workspace)
    const nsB = nsFor(w, "b");
    if (change) await W.switchTo(w, nsB);
    if (answer.throw) st = { ...status, state: "deleting" };
    g.open();
    await until(() => /changed meanwhile|Deleting your synced data|no synced data/.test(text(el) + buttons(el).join()), 3000);
    const l = await lease(w);
    if (change) check(l.ns === nsB && !l.off && /changed meanwhile/.test(text(el)), `races: delete answered ${what} after another tab turned on B: B left on, and said: ` + J({ l, note: text(el).slice(0, 160) }));
    else check(l.off === true, `races: delete answered ${what}, nothing changed meanwhile: sync off here, as before: ` + J(l));
    s.dispose();
  };
  await delCase({ status: 202, body: { state: "deleting" } }, "deleting", true);
  await delCase({ status: 202, body: { state: "none" } }, "none", true);
  await delCase({ throw: true }, "lost (status then says deleting)", true);
  await delCase({ status: 202, body: { state: "deleting" } }, "deleting", false);
  // (a late enable, the panel closed meanwhile too: never replaces a newer lifecycle; with nothing changed, applied)
  for (const change of [true, false]) {
    const w = await fresh();
    const el = document.createElement("div"), srv = fakeServer({ available: true, state: "off", limit_bytes: null, used_bytes: 0 }), g = gate();
    srv.next = [{ status: 200, body: { state: "active", generation: 9 }, gate: g.p }];
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch });
    await until(() => /Turn on sync/.test(buttons(el).join()), 3000);
    click(el, /Turn on sync/);
    await until(() => srv.posts.length === 1, 3000);
    const nsB = nsFor(w, "e");
    if (change) await W.switchTo(w, nsB);
    // (the late answer's lease transaction opens right after this hook: reached, then a meta barrier queued behind it)
    let reached = false;
    W.OLD_SYNC_HOOK.between = async () => { setTimeout(() => (reached = true), 0); };
    try {
      s.dispose();
      g.open();
      check(await until(() => reached, 5000), "races: the late answer reached its lease transaction");
    } finally { delete W.OLD_SYNC_HOOK.between; }
    await rawTx(w.ws, ["meta"], () => {});
    const l = await lease(w);
    if (change) check(l.ns === nsB && !l.off, "races: an enable answered after another tab turned on B (the panel closed): B kept: " + J(l));
    else check(l && /:9:/.test(l.ns) && !l.off, "races: an enable answered with nothing changed meanwhile: applied: " + J(l));
  }
  // (the correctness review's CORR-PR130-3, their sequence: A's delete loses its answer; the follow-up status read is held after /me;
  // another tab switches this browser to B, whose limit is 2,000; A's "off, limit 1,000" status is then released.  It
  // is never applied: not to the lease, not to the plan's limit (what the holder publishes), not to the panel; the
  // status is asked afresh and B's applied)
  {
    const w = await fresh();
    const H = await hashOf("acct-x"), nsA = `${H}:3:${w.device}`, nsB = `${H}:4:${w.device}`;
    await W.switchTo(w, nsA);
    const owner = W.SyncOwner.of(w);
    let st = { ...status };
    const el = document.body.appendChild(document.createElement("div")), srv = fakeServer(() => st);
    srv.next = [{ throw: true }];
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch });
    await until(() => /Delete my synced data/.test(buttons(el).join()), 3000);
    const held = gate(), after = gate();
    const r0 = srv.statusReads;
    srv.statusGates.push(held.p, after.p);
    click(el, /Delete my synced data/);
    check(await until(() => srv.deletes.length === 1 && srv.statusReads > r0, 3000), "races: the lost delete's status read begun, held");
    await W.switchTo(w, nsB);
    owner.limit = { limit_bytes: 2000, used_bytes: 5 };
    st = { available: true, state: "off", limit_bytes: 1000, used_bytes: 10 };
    held.open();
    await until(() => srv.statusReads >= r0 + 2);
    const l = await lease(w);
    check(l.ns === nsB && !l.off && owner.limit?.limit_bytes === 2000 && /Delete my synced data/.test(buttons(el).join()) && !/no synced data/.test(text(el)), "races: A's stale status after the switch to B: B left on, B's limit kept (the publication's source), the panel not drawn from it: " + J({ l, limit: owner.limit, buttons: buttons(el), text: text(el).slice(0, 160) }));
    st = { available: true, state: "active", generation: 4, limit_bytes: 2000, used_bytes: 5 };
    after.open();
    check(await until(() => /changed meanwhile/.test(text(el)) && /Delete my synced data/.test(buttons(el).join()) && owner.limit?.limit_bytes === 2000 && srv.statusReads >= r0 + 2, 3000), "races: …the status asked afresh, B's applied, the change said: " + J({ limit: owner.limit, reads: srv.statusReads - r0, text: text(el).slice(0, 200) }));
    s.dispose();
    el.remove();
  }
  // (a status is the account's: its limit is never taken for this browser's sync on another account's namespace)
  {
    const w = await fresh();
    await W.switchTo(w, nsFor(w, "c"));
    const owner = W.SyncOwner.of(w);
    owner.limit = null;
    const el = document.createElement("div"), srv = fakeServer({ ...status });
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch });
    await until(() => /Delete my synced data/.test(buttons(el).join()), 3000);
    check(!owner.limit, "races: a status of account x while this browser syncs another account's namespace: its limit not taken: " + J(owner.limit));
    s.dispose();
  }
}

async function s5DetailsGap() {
  // (the hardening review's CORR-PR130-1-R2: the draw's generation checked after every await: a details read completing after its
  // draw went stale (the panel closed, or redrawn) starts nothing more, not even the second durable read)
  const w = await fresh();
  await W.switchTo(w, nsFor(w, "d"));
  const owner = W.SyncOwner.of(w), durable = owner.durable;
  let durables = 0;
  owner.durable = function () { durables++; return durable.call(this); };
  try {
    const reads = [];
    const readDetails = () => { const g = gate(); reads.push(g); return g.p; };
    const result = (n) => [{ count: n, paths: [["/g" + n, "conflict"]] }, []];
    const el = document.body.appendChild(document.createElement("div")), srv = fakeServer({ available: true, state: "active", generation: 2 });
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch, readDetails });
    check(await until(() => reads.length === 1, 3000), "details gap: the draw's read begun");
    // (stale exactly in the gap: closed while the read is pending)
    s.dispose();
    const d0 = durables;
    reads[0].open(result(1));
    await reads[0].p;
    check(durables === d0, `details gap: closed between the read and the second durable read: that read never begun (${durables - d0} begun)`);
    // (redrawn in the gap: the older draw's completion begins nothing; the newer one's runs and renders)
    const el2 = document.body.appendChild(document.createElement("div"));
    const s2 = W.syncSection(w, el2, hostOf(w), { fetch: srv.fetch, readDetails });
    await until(() => reads.length === 2, 3000);
    s2.refresh();
    await until(() => reads.length === 3, 3000);
    const d1 = durables;
    reads[1].open(result(2));
    await reads[1].p;
    check(durables === d1, `details gap: redrawn between the read and the second durable read: the older draw began no read (${durables - d1} begun)`);
    reads[2].open(result(3));
    check(await until(() => /3 items sync kept aside/.test(text(el2)), 3000) && durables === d1 + 1 && !/2 items/.test(text(el2)), "details gap: …the newest draw's completion reads and renders: " + text(el2).slice(0, 120));
    s2.dispose();
    el.remove();
    el2.remove();
  } finally {
    owner.durable = durable;
  }
}

async function s5Refused() {
  // (sync-docs' follow-up, the coordinator's calls: a change the server refused never leaves the foot at "Synced" alone.  The
  // foot counts the refusals nobody has looked at and points to their list; the list shows every one kept; opening it
  // marks them looked at by number (never by clock), the mark only moving on; the count goes, the list stays open)
  const now = Date.now();
  check(W.foot({ state: "synced" }, now, 1) === `Synced · 1 change couldn't sync (see "the server refused" below)` && W.foot({ state: "synced" }, now, 0) === "Synced" && W.foot({ state: "off" }, now, 3) === "Sync off" && /· 2 changes couldn't sync/.test(W.foot({ state: "offline", waiting: 1 }, now, 2)), "refused: the foot's words with and without unseen refusals, never when sync is off");
  const rs = [{ dseq: 1, code: "conflict", path: "/a.txt", at: 10, n: 1 }, { dseq: 2, code: "too_large", path: "/b.bin", at: 20, n: 2 }, { dseq: 3, code: "x", path: "", at: 20, n: 3 }];
  // (by number: two at the same time, or a clock that went back, still counted; one without a number (kept before
  // refusals were numbered) isn't new)
  check(W.unseenRefusals(rs, 0) === 3 && W.unseenRefusals(rs, 2) === 1 && W.unseenRefusals(rs, 3) === 0 && W.unseenRefusals(undefined, 0) === 0 && W.unseenRefusals([{ dseq: 9, code: "c", path: "", at: 99 }], 0) === 0 && W.unseenRefusals([{ ...rs[0], at: 5, n: 7 }], 6) === 1, "refused: unseenRefusals counts by number after the mark, ties and older clocks included");
  const w = await fresh();
  const ns = nsFor(w, "e");
  await W.switchTo(w, ns);
  // (this browser's sync on and synced, as the owner's view says, with no client of its own: the panel draws the foot)
  const owner = W.SyncOwner.of(w), view = owner.view;
  owner.view = () => ({ from: "own", s: { state: "synced" } });
  try {
    const marks = [];
    // (the mark as the meta would keep it: a redraw after opening reads the new one)
    const readDetails = async () => [undefined, rs, marks.length ? marks.at(-1)[1] : 1];
    const markSeen = async (n, m) => { marks.push([n, m]); };
    const el = document.body.appendChild(document.createElement("div")), srv = fakeServer({ available: true, state: "active", generation: 2 });
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch, readDetails, markSeen });
    const seen = await until(() => /2 changes couldn't sync/.test(text(el)), 3000);
    const first = el.querySelector("details.sync-refused");
    check(seen && /Sync is on: Synced · 2 changes couldn't sync \(see "the server refused" below\)/.test(text(el)) && /3 changes the server refused \(3 shown of 3 kept, 2 new\)/.test(text(el)) && first?.querySelectorAll(".sync-refused-rows > div").length === 3 && !first.open, "refused: the foot counts the 2 after the mark and points to the list, which shows all 3 kept and says so: " + text(el).slice(0, 200));
    // (opened as a person would, the list as drawn now: a poll's redraw may have replaced the one found first)
    const opened = () => { const l = el.querySelector("details.sync-refused"); if (l && !l.open) l.open = true; return l; };
    const cleared = await until(() => { opened(); return marks.length > 0 && !/couldn't sync/.test(text(el)); }, 3000);
    const list = el.querySelector("details.sync-refused");
    check(cleared && J(marks) === J([[ns, 3]]) && !!list?.open && /Sync is on: Synced/.test(text(el)) && /3 changes the server refused \(3 shown of 3 kept\)/.test(text(el)) && !/new\)/.test(text(el)), "refused: opening the list marks up to the newest number (3), the foot's count goes, the list stays open with all 3: " + J(marks) + " " + text(el).slice(0, 200));
    s.dispose();
    // (nothing unseen: the foot as before, no mark written on opening)
    const el2 = document.body.appendChild(document.createElement("div"));
    const s2 = W.syncSection(w, el2, hostOf(w), { fetch: srv.fetch, readDetails: async () => [undefined, rs, 3], markSeen });
    await until(() => !!el2.querySelector("details.sync-refused"), 3000);
    for (let i = 0; i < 5; i++) { const l = el2.querySelector("details.sync-refused"); if (l) l.open = true; await sleep(100); }
    check(!/couldn't sync/.test(text(el2)) && marks.length === 1 && /Sync is on/.test(text(el2)), "refused: all seen: the foot without a count, opening writes no mark: " + text(el2).slice(0, 160));
    s2.dispose();
    // (the panel's own meta, no seams: the refusals and the mark as the client and the panel keep them; the mark raised
    // on opening, and never taken back by a panel that read an older list)
    const metaPut = (k, v) => new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put(v, k); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    await metaPut(`sync:${ns}:refused`, rs);
    await metaPut(`sync:${ns}:refusedSeen`, 1);
    const el3 = document.body.appendChild(document.createElement("div"));
    const s3 = W.syncSection(w, el3, hostOf(w), { fetch: srv.fetch });
    const counted = await until(() => /2 changes couldn't sync/.test(text(el3)), 3000);
    const raised = await until(async () => { const l = el3.querySelector("details.sync-refused"); if (l && !l.open) l.open = true; return (await metaGet(w.ws, `sync:${ns}:refusedSeen`)) === 3; }, 3000);
    check(counted && raised && (await until(() => !/couldn't sync/.test(text(el3)), 3000)), "refused: the panel's own meta: counted from it, the mark raised to 3 in it on opening, the count gone");
    s3.dispose();
    // (raiseSeen, the panel's writer: raised, never lowered (a racing panel's older list), nothing else written)
    await metaPut(`sync:${ns}:refusedSeen`, 9);
    await W.raiseSeen(w.ws, ns, 6);
    const kept9 = await metaGet(w.ws, `sync:${ns}:refusedSeen`);
    await W.raiseSeen(w.ws, ns, 12);
    const now12 = await metaGet(w.ws, `sync:${ns}:refusedSeen`);
    await W.raiseSeen(w.ws, ns, NaN);
    check(kept9 === 9 && now12 === 12 && (await metaGet(w.ws, `sync:${ns}:refusedSeen`)) === 12, "refused: raiseSeen only moves the mark on: 9 stays 9 over 6, then 12; NaN ignored: " + J({ kept9, now12 }));
    for (const e of [el, el2, el3]) e.remove();
  } finally {
    owner.view = view;
  }
}

async function s5ConfirmFetched() {
  // (the coordinator's ruling (b) on the backlog's item 3: turning sync on again where it was used before, the confirm says
  // the files may include ones fetched from other devices; a device that never used sync says nothing of it)
  const said = {};
  for (const [name, used, files] of [["used", true, 1], ["usedNoFiles", true, 0], ["never", false, 1]]) {
    const w = await fresh();
    for (let i = 0; i < files; i++) await w.create(`/f${i}.txt`, { content: "x" });
    const owner = W.SyncOwner.of(w), view = owner.view;
    owner.view = () => ({ from: "own", s: used ? { state: "off", used: true } : { state: "off" } });
    const srv = fakeServer({ available: true, state: "off", limit_bytes: null, used_bytes: 0 });
    let asked = null;
    const host = { ...hostOf(w), confirm: (t) => { asked = t; return false; } };
    const el = document.body.appendChild(document.createElement("div"));
    const sec = W.syncSection(w, el, host, { fetch: srv.fetch });
    try {
      await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
      [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent)).click();
      await until(() => asked !== null, 3000);
      said[name] = asked;
    } finally {
      sec.dispose();
      el.remove();
      owner.view = view;
    }
  }
  const phrase = "(files fetched from your other devices included)";
  check(typeof said.used === "string" && /^Turn on sync\?\n1 data file \(/.test(said.used) && said.used.includes("will be encrypted and uploaded " + phrase + "."), "turn-on confirm: used here before, with files: the fetched files said: " + J(said.used));
  check(typeof said.usedNoFiles === "string" && /^Turn on sync\?\n0 data files/.test(said.usedNoFiles) && /will be encrypted and uploaded\. /.test(said.usedNoFiles) && !said.usedNoFiles.includes(phrase), "turn-on confirm: used here before, no files: not beside \"0 data files\": " + J(said.usedNoFiles));
  check(typeof said.never === "string" && /will be encrypted and uploaded\. /.test(said.never) && !said.never.includes(phrase), "turn-on confirm: never used: not said: " + J(said.never));
}

async function s5SidebarLine() {
  // (sync-docs' follow-up on #375: the Files sidebar's line says the notebooks too, as the panel's foot does: those this
  // page's document sync stopped, and, while offline or syncing, those with edits waiting (readNotebooks, shared))
  const now = Date.now();
  const line = W.sidebarLine({ state: "offline", waiting: 2 }, now, { waiting: 3, stopped: 1 });
  check(line === "Offline: 2 changes and edits in 3 notebooks wait · 1 notebook can't sync" && W.sidebarLine({ state: "off", used: true }, now, { waiting: 3, stopped: 1 }) === "Sync off", "sidebar line: the notebooks' words while on, none when off: " + J(line));
  let state = "offline", reads = 0, answer = { ids: ["n1", "n2", "n3"], over: false };
  const nbLine = (nb) => W.sidebarLine({ state: "synced", lastSynced: now }, now, nb), at = { waiting: 0, stopped: 0 };
  const words = [nbLine({ ...at, waiting: 3, full: 1 }), nbLine({ ...at, behind: 1 }), nbLine({ ...at, behind: 2, unsure: 1 }), nbLine({ ...at, unsure: 1 }), nbLine({ ...at, waiting: 1, behind: 1 }), nbLine({ ...at, stopped: 1 }), nbLine({ ...at, unknown: true })];
  check(J(words) === J(["Storage full: edits in 3 notebooks wait", "Edits made on another device before encryption aren't here yet. Open Sagebrush there once.", "Edits made on another device before encryption aren't here yet (2 notebooks). Open Sagebrush there once.", "Edits made on another device before encryption may not be here yet. Open Sagebrush there once.", "Syncing edits in 1 notebook…", "1 notebook can't sync · the rest synced · just now", "Notebooks not checked · files synced just now"]), "sidebar line: notebooks the server has no room for, and those that lack, or may lack, another device's edits: never Synced alone: " + J(words));
  check(W.sidebarTitle({ state: "synced" }, { ...at, behind: 1 }).startsWith(words[1]) && /storage is full/.test(W.sidebarTitle({ state: "synced" }, { ...at, waiting: 1, full: 1 })) && W.sidebarTitle({ state: "synced" }, at) === undefined && /^1 notebook can't sync/.test(W.sidebarTitle({ state: "synced" }, { ...at, stopped: 1, behind: 1 })) && /isn't known/.test(W.sidebarTitle({ state: "synced" }, { ...at, unknown: true })), "sidebar line: its tooltip has the whole of it, as the line is cut short there");
  const fake = { view: () => ({ s: { state } }), stoppedDocs: () => ["n3"] };
  const read = async () => { reads++; if (answer === "fail") throw new Error("x"); return answer; };
  const r = {};
  r.offline = await W.readNotebooks(fake, read);
  state = "synced"; const r0 = reads; r.synced = await W.readNotebooks(fake, read); r.syncedReads = reads - r0;
  state = "syncing"; answer = { ids: [], over: true }; r.over = await W.readNotebooks(fake, read);
  answer = "fail"; r.failed = await W.readNotebooks(fake, read);
  r.none = await W.readNotebooks({ view: () => ({ s: { state: "synced" } }), stoppedDocs: () => [] }, read);
  check(J(r.offline) === J({ waiting: 2, stopped: 1 }) && J(r.synced) === J({ waiting: 0, stopped: 1 }) && r.syncedReads === 0 && J(r.over) === J({ waiting: 0, stopped: 1, unknown: true }) && J(r.failed) === J({ waiting: 0, stopped: 1, unknown: true }) && r.none === undefined, "readNotebooks: offline counted less the stopped; synced reads nothing, the stopped said; over and failed unknown; nothing to say, none: " + J(r));
  // (on a page that syncs notebooks' contents, synced is Files alone: the notebooks still going up are read, and said)
  state = "synced"; answer = { ids: ["n1", "n3"], over: false };
  let place;
  const page = { ...fake, docPlace: () => "acct:1" }, read2 = async (p) => { place = p; return answer; };
  const busy = await W.readNotebooks(page, read2), says = W.sidebarLine({ state: "synced", lastSynced: now }, now, busy);
  answer = { ids: ["n3"], over: false };
  const done = W.sidebarLine({ state: "synced", lastSynced: now }, now, await W.readNotebooks(page, read2));
  check(place === "acct:1" && says === "1 notebook can't sync · Syncing edits in 1 notebook…" && done === "1 notebook can't sync · the rest synced · just now", "sidebar line: Files synced, notebooks still going up: not Synced until they are: " + J([says, done]));
  // (the Files sidebar, mounted: its line reads the owner's view and the notebooks; a stopped notebook is said there)
  const w = await fresh();
  await W.switchTo(w, nsFor(w, "e"));
  const owner = W.SyncOwner.of(w), view = owner.view, stoppedDocs = owner.stoppedDocs;
  owner.view = () => ({ from: "own", s: { state: "offline", waiting: 2 } });
  owner.stoppedDocs = () => ["n3"];
  const el = document.body.appendChild(document.createElement("div"));
  let b = null;
  try {
    b = W.mountBrowser(el, { ws: w, open: () => {} });
    const fsync = () => el.querySelector(".fsync")?.textContent ?? "";
    const said = await until(() => /can't sync/.test(fsync()), 3000);
    check(said && /^Offline: 2 changes.* wait · 1 notebook can't sync$/.test(fsync()), "sidebar line, mounted: the stopped notebook said: " + J(fsync()));
  } finally {
    b?.destroy();
    el.remove();
    owner.view = view;
    owner.stoppedDocs = stoppedDocs;
  }
}

async function s5SidebarStale() {
  // (sync-docs' N-SC-1: a read begun for an older state never paints over a newer line: a read started while offline,
  // resolved after sync was turned off here, leaves "Sync off")
  const w = await fresh();
  await W.switchTo(w, nsFor(w, "e"));
  const owner = W.SyncOwner.of(w), view = owner.view, stoppedDocs = owner.stoppedDocs;
  let s = { state: "offline", waiting: 2 }, release = null, reads = 0;
  owner.view = () => ({ from: "own", s });
  owner.stoppedDocs = () => [];
  const readUnacked = () => { reads++; return new Promise((ok) => { release = ok; }); };
  const el = document.body.appendChild(document.createElement("div"));
  let b = null;
  try {
    b = W.mountBrowser(el, { ws: w, open: () => {}, readUnacked });
    const fsync = () => el.querySelector(".fsync")?.textContent ?? "";
    const pending = await until(() => !!release && /^Offline/.test(fsync()), 3000);
    // (sync turned off here meanwhile: the owner's view changes and the line is drawn again)
    s = { state: "off", used: true };
    owner.changed();
    const off = await until(() => fsync() === "Sync off", 3000);
    release({ ids: ["n1", "n2"], over: false });
    await scheduler.yield();
    check(pending && off && reads === 1 && fsync() === "Sync off", "sidebar line: a read begun while offline, resolved after sync went off, never paints over \"Sync off\": " + J({ pending, off, reads, line: fsync() }));
  } finally {
    release?.({ ids: [], over: false });
    b?.destroy();
    el.remove();
    owner.view = view;
    owner.stoppedDocs = stoppedDocs;
  }
}

async function s5Notebooks() {
  // (follow-up 3, the coordinator's (C): the foot counts notebooks with edits waiting while offline or syncing, says those
  // this page's document sync stopped as "can't sync", says "notebook edits" when they can't be counted, and nothing for
  // none; never "patches")
  const now = Date.now();
  const words = {
    both: W.foot({ state: "offline", waiting: 2 }, now, 0, { waiting: 3, stopped: 0 }),
    one: W.foot({ state: "offline", waiting: 0 }, now, 0, { waiting: 1, stopped: 0 }),
    unknown: W.foot({ state: "offline", waiting: 2 }, now, 0, { waiting: 0, stopped: 0, unknown: true }),
    none: W.foot({ state: "offline", waiting: 0 }, now, 0, { waiting: 0, stopped: 0 }),
    syncing: W.foot({ state: "syncing", waiting: 1 }, now, 0, { waiting: 2, stopped: 0 }),
    stopped: W.foot({ state: "synced" }, now, 0, { waiting: 0, stopped: 1 }),
    all: W.foot({ state: "offline", waiting: 1 }, now, 2, { waiting: 1, stopped: 2 }),
    off: W.foot({ state: "off" }, now, 1, { waiting: 1, stopped: 1 }),
    before: W.foot({ state: "offline", waiting: 1 }, now),
  };
  check(words.both === "Offline: 2 changes and edits in 3 notebooks wait" && words.one === "Offline: edits in 1 notebook wait" && words.unknown === "Offline: 2 changes and notebook edits wait" && words.none === "Offline: 0 changes wait" && words.syncing === "Syncing 1 change and edits in 2 notebooks…" && words.stopped === "1 notebook can't sync · the rest synced" && words.all === `Offline: 1 change and edits in 1 notebook wait · 2 notebooks can't sync · 2 changes couldn't sync (see "the server refused" below)` && words.off === "Sync off" && words.before === "Offline: 1 change wait" && !/patch/.test(J(words)), "notebooks: the foot's words: " + J(words));
  const w = await fresh();
  await W.switchTo(w, nsFor(w, "e"));
  const owner = W.SyncOwner.of(w), view = owner.view, stoppedDocs = owner.stoppedDocs;
  let state = "offline", reads = 0, answer = { ids: ["n1", "n2", "n3"], over: false };
  owner.view = () => ({ from: "own", s: { state, waiting: 2 } });
  owner.stoppedDocs = () => ["n3"];
  const readUnacked = async () => { reads++; if (answer === "fail") throw new Error("x"); return answer; };
  const srv = fakeServer({ available: true, state: "active", generation: 2 });
  const drawn = async (st) => {
    state = typeof st === "string" ? st : state;
    const el = document.body.appendChild(document.createElement("div"));
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch, readDetails: async () => [undefined, [], 0], readUnacked });
    await until(() => !!el.querySelector(".sync-details") && /Sync is on/.test(text(el)), 3000);
    // (every draw here has a stopped notebook: the foot's final words, after the count, say it can't sync)
    await until(() => /can't sync/.test(el.querySelector(".sync-foot")?.textContent ?? ""), 3000);
    const t = el.querySelector(".sync-foot")?.textContent ?? "";
    s.dispose();
    el.remove();
    return t;
  };
  try {
    // (offline: the waiting ones less the stopped one, and the stopped one said apart)
    const off1 = await drawn("offline"), r1 = reads;
    // (synced: no count read at all; the stopped one still said)
    const syn = await drawn("synced"), r2 = reads;
    // (too many to count, or the read failing: "notebook edits", the foot drawn all the same)
    answer = { ids: [], over: true };
    const over = await drawn("offline");
    answer = "fail";
    const failed = await drawn("offline");
    check(off1 === "Sync is on: Offline: 2 changes and edits in 2 notebooks wait · 1 notebook can't sync" && r1 >= 1 && syn === "Sync is on: 1 notebook can't sync · the rest synced" && r2 === r1 && over === "Sync is on: Offline: 2 changes and notebook edits wait · 1 notebook can't sync" && failed === over, "notebooks: the panel's foot: offline counted less the stopped, synced read nothing, over and failed say \"notebook edits\": " + J({ off1, syn, over, failed, reads: [r1, r2] }));
  } finally {
    owner.view = view;
    owner.stoppedDocs = stoppedDocs;
  }
}

async function s5Takeover() {
  // (the correctness review's CORR-PR130-2: the holder's connection drops and another tab takes the lock while it rediscovers; the
  // former holder follows the new holder's foot and publishes nothing, even asked)
  await account();
  const nm = names();
  const w1 = await fresh(nm), w2 = await fresh(nm);
  const o1 = W.SyncOwner.of(w1, { origin: location.origin });
  o1.start();
  const el = document.createElement("div");
  const s = W.syncSection(w1, el, hostOf(w1));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  click(el, /Turn on sync/);
  check(await until(() => o1.view().s.state === "synced" && o1.isHolder(), 15_000), "takeover: the first tab holds and syncs");
  const o2 = W.SyncOwner.of(w2, { origin: location.origin });
  o2.start();
  check(await until(() => o2.client !== null && !o2.isHolder(), 5000), "takeover: the second tab waits for the lock");
  await ctl("closeAll");
  check(await until(() => o2.isHolder() && !o1.isHolder() && o2.view().s.state === "synced", 20_000), "takeover: the second tab took the lock while the first rediscovered; the first no longer holds: " + J({ o1: o1.isHolder(), o2: o2.isHolder() }));
  check(await until(() => o1.view().from === "holder" && o1.view().s.state === "synced", 5000), "takeover: the former holder's foot follows the new holder: " + J(o1.view()));
  const p0 = o1.stats.published;
  const cur = await metaGet(w1.ws, "sync:current"), epoch = (await metaGet(w1.ws, "sync:epoch")) ?? 0;
  const ch = new BroadcastChannel(`sagebrush-sync-status:${w1.ws.name}:${cur.ns}`);
  ch.postMessage({ t: "status?", ns: cur.ns, epoch });
  await sleep(1500);
  ch.close();
  check(!o1.isHolder() && o1.stats.published === p0, "takeover: the former holder publishes nothing while it doesn't hold: " + J({ before: p0, after: o1.stats.published }));
  s.dispose();
  o2.destroy();
  o1.destroy();
}

async function s5Details() {
  // (the hardening review's CORR-PR130-1: details reads resolved out of order, across a lifecycle switch, after close: only the
  // newest draw's read renders, once, in its own container; nothing touches the panel after close; a failure is said)
  const w = await fresh();
  await W.switchTo(w, nsFor(w, "f"));
  const reads = [];
  const readDetails = () => { const g = gate(); reads.push(g); return g.p; };
  // (attached, as the panel is: a details box out of the document is never rendered into)
  const el = document.body.appendChild(document.createElement("div")), srv = fakeServer({ available: true, state: "active", generation: 2 });
  const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch, readDetails });
  const result = (n) => [{ count: n, paths: [["/p" + n, "conflict"]] }, []];
  const blocks = () => [...el.querySelectorAll("details > summary")].map((d) => d.textContent);
  check(await until(() => reads.length >= 1, 3000), "details: the draw reads the details");
  const n1 = reads.length;
  s.refresh();
  await until(() => reads.length > n1, 3000);
  // (the newest first, then every older one: the older answers, resolved last, are dropped)
  reads.at(-1).open(result(2));
  await until(() => blocks().includes("2 items sync kept aside"));
  for (const r of reads.slice(0, -1)) r.open(result(1));
  await Promise.all(reads.slice(0, -1).map((r) => r.p));
  // (the panel renders only after its own durable() read: barrier on meta, so a stale render lands before the check)
  await rawTx(w.ws, ["meta"], () => {});
  check(J(blocks()) === J(["2 items sync kept aside"]), "details: older reads resolved last never render; one block, the newest: " + J(blocks()));
  // (a read across a lifecycle switch: not rendered)
  const n2 = reads.length;
  s.refresh();
  await until(() => reads.length > n2, 3000);
  const across = reads.at(-1);
  await W.switchTo(w, nsFor(w, "9"));
  across.open(result(3));
  await across.p;
  await rawTx(w.ws, ["meta"], () => {});
  check(!blocks().includes("3 items sync kept aside"), "details: a read across a lifecycle switch is not rendered: " + J(blocks()));
  // (a failed read: said in its own container, nothing unhandled)
  const n3 = reads.length;
  s.refresh();
  await until(() => reads.length > n3, 3000);
  for (const r of reads.slice(n3, -1)) r.open(result(4));
  reads.at(-1).open(Promise.reject(new Error("read failed")));
  await until(() => /sync details can't be read now/.test(text(el)));
  check(/sync details can't be read now/.test(text(el)) && blocks().length === 0, "details: a failed read is said in its container: " + text(el).slice(0, 160));
  // (closed with a read pending: nothing changes after)
  const n4 = reads.length;
  s.refresh();
  await until(() => reads.length > n4, 3000);
  const before = el.innerHTML;
  s.dispose();
  for (const r of reads.slice(n4)) r.open(result(9));
  await Promise.all(reads.slice(n4).map((r) => r.p));
  await rawTx(w.ws, ["meta"], () => {});
  check(el.innerHTML === before, "details: reads resolved after close change nothing");
  el.remove();
}

async function s5Flood() {
  // (the hardening review's TEST-PR130-2, plan r4 §4: status? at 1,000 a second for 10 s; a follower opened during it answered by
  // the next slot; the holder killed during it and a waiting tab taking over; every publication within 512 UTF-8
  // bytes; at most one per STATUS_PUB.minGapMs per holder)
  await account();
  const nm = names();
  const w1 = await fresh(nm), w2 = await fresh(nm);
  // (the gap per holder is measured where the slot measures it: at each holder's send, on Date.now(), the clock its
  // lastAt uses.  An arrival on the tap is a delivery time: a page busy posting 100 status? a tick can hold one
  // publication back and deliver the next on time, so arrivals came closer than the slot sent them (TEST-PR130-2's
  // flake: 'the least gap per holder' under minGapMs - 50 with the slot intact).  Arrivals still give the count and
  // the bytes, the whole message as delivered)
  const sends = [];
  const sentBy = (o) => {
    const post = o.post.bind(o);
    o.post = (m) => {
      // (stamped with the owner's own throttle clock: lastAt, set just before this post, the time its gate measures from)
      if (m?.t === "status") sends.push({ at: o.lastAt, gen: m.gen });
      return post(m);
    };
    return o;
  };
  const o1 = sentBy(W.SyncOwner.of(w1, { origin: location.origin }));
  o1.start();
  const el = document.createElement("div");
  const s = W.syncSection(w1, el, hostOf(w1));
  await until(() => /Turn on sync/.test(buttons(el).join()), 5000);
  click(el, /Turn on sync/);
  check(await until(() => o1.view().s.state === "synced" && o1.isHolder(), 15_000), "flood: the first tab holds");
  const o2 = sentBy(W.SyncOwner.of(w2, { origin: location.origin }));
  o2.start();
  await until(() => o2.client !== null, 5000);
  const ns = (await metaGet(w1.ws, "sync:current")).ns, epoch = (await metaGet(w1.ws, "sync:epoch")) ?? 0;
  const name = `sagebrush-sync-status:${w1.ws.name}:${ns}`;
  const tap = new BroadcastChannel(name), flood = new BroadcastChannel(name);
  const pubs = [];
  tap.onmessage = (ev) => { if (ev.data?.t === "status") pubs.push({ at: performance.now(), gen: ev.data.gen, bytes: new TextEncoder().encode(JSON.stringify(ev.data)).length }); };
  const t0 = performance.now();
  let asked = 0, got = 0, o3 = null, killed = false, sent = 0;
  for (let tick = 0; tick < 100; tick++) {
    for (let i = 0; i < 100; i++) flood.postMessage({ t: "status?", ns, epoch });
    sent += 100;
    const now = performance.now() - t0;
    // (at 3 s a follower opens; at 6 s the holder dies)
    if (!o3 && now > 3000) {
      const w3 = await fresh(nm);
      o3 = sentBy(W.SyncOwner.of(w3, { origin: location.origin }));
      asked = performance.now();
      o3.start();
    }
    if (o3 && !got && o3.view().from === "holder") got = performance.now();
    if (!killed && now > 6000) { killed = true; o1.destroy(); }
    await sleep(Math.max(0, t0 + (tick + 1) * 100 - performance.now()));
  }
  const secs = (performance.now() - t0) / 1000;
  await sleep(1500);
  const leastGap = (xs) => {
    const by = {};
    for (const p of xs) (by[p.gen] ??= []).push(p.at);
    let g = Infinity;
    for (const ats of Object.values(by)) for (let i = 1; i < ats.length; i++) g = Math.min(g, ats[i] - ats[i - 1]);
    return g;
  };
  const byGen = {};
  for (const p of pubs) (byGen[p.gen] ??= []).push(p.at);
  // (the send gap on the throttle's own clock, exactly: each gate passes only at lastAt + minGapMs or later, and the next
  // lastAt is taken after its gate, so no slack; a stamp of our own taken later than lastAt measured short (cloud #78: 498))
  const gap = leastGap(sends), arrivalGap = leastGap(pubs);
  const maxBytes = Math.max(0, ...pubs.map((p) => p.bytes));
  check(sent === 10_000 && secs < 12 && pubs.length > 0 && sends.length > 0 && gap >= W.STATUS_PUB.minGapMs && maxBytes <= 512, `flood: ${sent} status? over ${secs.toFixed(1)} s: ${sends.length} publications sent (${pubs.length} arrived), the least gap per holder ${gap} ms at the sends (${W.STATUS_PUB.minGapMs}; ${Math.round(arrivalGap)} ms between arrivals), each at most ${maxBytes} UTF-8 bytes (512)`);
  check(got && got - asked <= 2000, `flood: the follower opened during it got the holder's snapshot ${Math.round(got - asked)} ms after starting (the next slot)`);
  const gens = Object.keys(byGen).map(Number), top = Math.max(...gens);
  check((o2.isHolder() || o3.isHolder()) && gens.length >= 2, "flood: the holder killed mid-flood: a waiting tab took over and published under a newer gen: " + J(gens));
  check(await until(() => [o2, o3].filter((o) => !o.isHolder()).every((o) => o.holder?.gen === top && o.view().from === "holder"), 3000), "flood: the followers follow the new holder");
  tap.close();
  flood.close();
  s.dispose();
  o3.destroy();
  o2.destroy();
}

async function s5Account() {
  // (the correctness review's CORR-PR130-4: the session's account and the status read together: the local lifecycle unchanged
  // (namespace A's), another tab signs in as B across the panel's read, (1) after /me answered A but before the status
  // is asked, (2) while A's status is in flight.  The answer is never taken as A's: B's limit never lands under A's
  // namespace, the status is asked again and is B's, and a delete then carries B's account with B's generation)
  const HA = await hashOf("acct-x"), HB = await hashOf("acct-y");
  for (const when of ["after /me", "status in flight"]) {
    const w = await fresh();
    await W.switchTo(w, `${HA}:3:${w.device}`);
    const owner = W.SyncOwner.of(w);
    const A = { available: true, state: "active", generation: 3, limit_bytes: 1000, used_bytes: 10 };
    const B = { available: true, state: "active", generation: 7, limit_bytes: 2000, used_bytes: 20 };
    const el = document.body.appendChild(document.createElement("div")), srv = fakeServer(() => (srv.me === "acct-x" ? A : B));
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch });
    check(await until(() => owner.limit?.limit_bytes === 1000 && /Delete my synced data/.test(buttons(el).join()), 3000), `account (${when}): A's status applied first`);
    const g = gate(), m0 = srv.meReads, r0 = srv.statusReads;
    if (when === "after /me") srv.meGates.push(g.p);
    else {
      srv.statusEarly = true;
      srv.statusGates.push(g.p);
    }
    s.refresh();
    await until(() => (when === "after /me" ? srv.meReads > m0 : srv.statusReads > r0), 3000);
    srv.me = "acct-y";
    g.open();
    await until(() => srv.statusReads >= r0 + 2 && !s.poll.busy);
    srv.statusEarly = false;
    check(owner.limit?.limit_bytes === 1000 && srv.statusReads >= r0 + 2, `account (${when}): the session changed to B across the read: B's limit not taken under A's namespace, the status asked again: ` + J({ limit: owner.limit, statusReads: srv.statusReads - r0, meReads: srv.meReads - m0 }));
    await until(() => /Delete my synced data/.test(buttons(el).join()), 3000);
    click(el, /Delete my synced data/);
    await until(() => srv.deletes.length === 1, 3000);
    const d = srv.deletes[0];
    check(d && d.account === HB && d.generation === 7, `account (${when}): a delete then carries B's account with B's generation, never a mix: ` + J({ account: d?.account === HB ? "B" : d?.account === HA ? "A" : d?.account, generation: d?.generation }));
    s.dispose();
    el.remove();
  }
}

async function s5Echo() {
  // (the correctness review's CORR-PR130-4, A, B, A: /me answers A, the status is computed for B (its echo B's), /me answers A again.
  // The local lifecycle unchanged (A's).  The echo doesn't match: never applied, nothing taken, and asked again only
  // after the poll's backoff (no immediate retry); a matching echo applies (the control); an old server (no echo): the
  // answer shown, its limit not taken, no delete offered)
  const HA = await hashOf("acct-x");
  const w = await fresh();
  await W.switchTo(w, `${HA}:3:${w.device}`);
  const owner = W.SyncOwner.of(w);
  const A = { available: true, state: "active", generation: 3, limit_bytes: 1000, used_bytes: 10 };
  const B = { available: true, state: "active", generation: 7, limit_bytes: 2000, used_bytes: 20 };
  const el = document.body.appendChild(document.createElement("div")), srv = fakeServer(() => ((srv.statusAs ?? srv.me) === "acct-x" ? A : B));
  const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch });
  check(await until(() => owner.limit?.limit_bytes === 1000 && /Delete my synced data/.test(buttons(el).join()), 3000), "echo: the control: A's status, its echo A's (the session's): applied, delete offered");
  const r0 = srv.statusReads;
  srv.statusAs = "acct-y";
  s.refresh();
  await until(() => srv.statusReads > r0, 3000);
  await until(() => s.poll.armed && !s.poll.busy);
  check(owner.limit?.limit_bytes === 1000 && !/Delete my synced data/.test(buttons(el).join()) && srv.statusReads === r0 + 1, "echo: /me A, the status computed for B (echo B), /me A: not applied (B's limit not taken, no delete from it), and not asked again at once: " + J({ limit: owner.limit, reads: srv.statusReads - r0, text: text(el).slice(0, 120) }));
  srv.statusAs = null;
  check(await until(() => /Delete my synced data/.test(buttons(el).join()) && srv.statusReads >= r0 + 2, 8000) && owner.limit?.limit_bytes === 1000, "echo: …asked again after the backoff, A's status (echo A's) applied: " + J({ reads: srv.statusReads - r0 }));
  s.dispose();
  el.remove();
  // (an old server: no echo: the status shown, its limit not taken, no delete offered from it)
  const w2 = await fresh();
  await W.switchTo(w2, `${HA}:3:${w2.device}`);
  const owner2 = W.SyncOwner.of(w2);
  owner2.limit = null;
  const el2 = document.createElement("div"), srv2 = fakeServer({ ...A });
  srv2.echo = false;
  const s2 = W.syncSection(w2, el2, hostOf(w2), { fetch: srv2.fetch });
  check(await until(() => /Sync/.test(text(el2)) && srv2.statusReads >= 1 && !s2.poll.busy, 3000) && !owner2.limit && !/Delete my synced data/.test(buttons(el2).join()), "echo: an old server (no echo): shown, its limit not taken, no delete offered: " + J({ limit: owner2.limit, buttons: buttons(el2) }));
  s2.dispose();
}

async function s5Verified() {
  // (the correctness review's CORR-PR130-5: a verified delete of A whose answer is lost; the fallback status has no echo (an old,
  // mixed or rolled-back server), /me says A both times: nothing durable is done from it (A stays on, its epoch kept);
  // with A's echo it applies (the controls: off, and deleting followed); a followed deletion completes only on a
  // verified answer)
  const HA = await hashOf("acct-x");
  const A = { available: true, state: "active", generation: 3, limit_bytes: 1000, used_bytes: 10 };
  const one = async (echo, state) => {
    const w = await fresh();
    await W.switchTo(w, `${HA}:3:${w.device}`);
    let st = { ...A };
    const el = document.body.appendChild(document.createElement("div")), srv = fakeServer(() => st);
    const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch });
    await until(() => /Delete my synced data/.test(buttons(el).join()), 3000);
    const e0 = (await metaGet(w.ws, "sync:epoch")) ?? 0;
    srv.next = [{ throw: true }];
    srv.echo = echo;
    st = { available: true, state, generation: 3 };
    click(el, /Delete my synced data/);
    const drawn = !echo ? /didn't say which account/ : state === "off" ? /no synced data to delete/ : /Deleting your synced data/;
    if (!(await until(() => srv.deletes.length === 1 && drawn.test(text(el))))) throw new Error("lost delete not drawn");
    const l = await metaGet(w.ws, "sync:current"), e1 = (await metaGet(w.ws, "sync:epoch")) ?? 0;
    return { w, el, s, srv, l, e0, e1, set: (v) => (st = v) };
  };
  for (const state of ["off", "deleting"]) {
    const r = await one(false, state);
    check(r.l && !r.l.off && r.e1 === r.e0 && /didn't say which account/.test(text(r.el)), `verified: a lost delete answer, the fallback status ${state} WITHOUT an echo (/me A twice): A left on, its epoch kept, said: ` + J({ off: r.l?.off, epoch: [r.e0, r.e1], text: text(r.el).slice(0, 160) }));
    r.s.dispose();
    r.el.remove();
  }
  for (const state of ["off", "deleting"]) {
    const r = await one(true, state);
    check(r.l?.off === true && r.e1 === r.e0 + 1 && (state === "off" || /Deleting your synced data/.test(buttons(r.el).join())), `verified: the control, the fallback status ${state} with A's echo: applied (sync off here, the epoch moved${state === "deleting" ? ", the deletion followed" : ""}): ` + J({ off: r.l?.off, epoch: [r.e0, r.e1], buttons: buttons(r.el) }));
    if (state === "deleting") {
      // (the followed deletion: an unverified "off" never completes it; a verified one does)
      const n0 = r.srv.statusReads;
      r.srv.echo = false;
      r.set({ available: true, state: "off" });
      await until(() => r.srv.statusReads > n0 && !r.s.poll.busy, 8000);
      const notDone = !/was deleted/.test(text(r.el)) && /Deleting your synced data/.test(buttons(r.el).join());
      r.srv.echo = true;
      const done = await until(() => /was deleted/.test(text(r.el)), 10000);
      check(notDone && done, "verified: a followed deletion is not declared done on an unverified off, and is on a verified one: " + J({ notDone, done }));
    }
    r.s.dispose();
    r.el.remove();
  }
}

// ---- task #14: each op's sync state (plan-task14-is-op-confirmed r6, delta 1 r2): the ledger, syncState, waitSync,
// and the verbs' collectors

const signalOf = () => new AbortController().signal;
const settledYet = async (p, ms = 300) => Promise.race([p.then(() => true, () => true), sleep(ms).then(() => false)]);
const rawTx = (db, stores, f) => new Promise((ok, no) => { const tx = db.transaction(stores, "readwrite"); let out; Promise.resolve(f(tx)).then((v) => { out = v; }, (e) => { try { tx.abort(); } catch {} no(e); }); tx.oncomplete = () => ok(out); tx.onerror = () => no(tx.error); });
const rawPut = (db, store, v, k) => rawTx(db, [store], (tx) => { tx.objectStore(store).put(v, k); });
/** A namespace of this device's (the form welcome's has), its lease taken, its ledger seeded: no server needed. */
async function localNs(w, lead = "ab") {
  const ns = `${lead.padEnd(16, "0")}:1:${w.device}`;
  const lease = await W.switchTo(w, ns);
  const ob = new W.Outbox(w, lease);
  await ob.begin(await w.lastSeq());
  await W.seedLedger(w, ns, W.wireOf);
  return { ns, lease, ob };
}

async function t14Collect() {
  // (the six verbs' collectors: exactly the call's own commits, once, before it returns; sync on or off)
  const nm = names();
  const w = await fresh(nm);
  const seqsOf = async (col) => (await w.ops()).filter((o) => col.includes(o.seq)).map((o) => o.op + " " + o.path);
  const a = [], b = [], other = [];
  await Promise.all([w.create("/c1.txt", { content: "one", collect: a }), w.mkdir("/cm/x/y", { collect: b }), w.create("/c3.txt", { content: "three" }).then(() => w.mkdir("/c4")).then(() => other.push(1))]);
  check(J(await seqsOf(a)) === J(["create /c1.txt"]) && a.length === 1, "collect: a create collects its one op, while other calls run: " + J(await seqsOf(a)));
  check(J(await seqsOf(b)) === J(["mkdir /cm", "mkdir /cm/x", "mkdir /cm/x/y"]) && b.length === 3, "collect: a nested mkdir collects each folder it made, in order: " + J(await seqsOf(b)));
  const r = [], wr = [], d = [], rm = [];
  await w.rename("/c1.txt", "/c1b.txt", { collect: r });
  await w.write("/c1b.txt", "one again", { collect: wr });
  await w.duplicate("/c1b.txt", undefined, { collect: d });
  await w.remove("/c3.txt", undefined, undefined, { collect: rm });
  check(J(await seqsOf(r)) === J(["rename /c1.txt"]) && J(await seqsOf(wr)) === J(["write /c1b.txt"]) && d.length === 1 && J(await seqsOf(rm)) === J(["mkdir /Trash", "remove /c3.txt"]), "collect: rename, write, duplicate and remove each collect their own ops (remove's first Trash folder with it): " + J({ r: await seqsOf(r), wr: await seqsOf(wr), d: await seqsOf(d), rm: await seqsOf(rm) }));
  const all = [...a, ...b, ...r, ...wr, ...d, ...rm];
  check(new Set(all).size === all.length, "collect: no seq collected twice, nor by two calls");
  // (a call refused before it commits collects nothing; one refused after an earlier commit keeps that commit's)
  const none = [];
  check((await caught(w.create("/c1b.txt", { content: "taken", collect: none })))?.code === "exists" && none.length === 0, "collect: a refused create collects nothing");
  const bad = await caught(w.mkdir("/z", { collect: "no" }));
  check(bad?.code === "invalid", "collect: a collector that isn't a list is refused: " + bad?.code);
  // (an agent's verbs never take a collector)
  const g = [], ag = w.forAgent("agent:t14");
  await ag.mkdir("/ag", { collect: g });
  await ag.create("/ag/f.txt", { content: "a", collect: g });
  check(g.length === 0 && !!(await w.stat("/ag/f.txt")), "collect: forAgent's verbs drop it (the host's only): " + J(g));
  // (another tab's changes, told here by the channel, are never this call's)
  const w2 = await fresh(nm);
  const mine = [];
  await Promise.all([w.mkdir("/t1", { collect: mine }), w2.mkdir("/t2"), w2.mkdir("/t3")]);
  check(J(await seqsOf(mine)) === J(["mkdir /t1"]), "collect: another tab's commits, told here meanwhile, not collected: " + J(await seqsOf(mine)));
}

async function t14Typed() {
  // (refusals immediate and typed, before anything is allocated; sync off answers none at once)
  const w = await fresh();
  const s = signalOf();
  const big = Array.from({ length: 10_001 }, (_, i) => i + 1);
  const e1 = await caught(w.waitSync(big, { signal: s }));
  check(e1?.code === "limit" && e1.max === 10_000, "typed: 10,001 seqs is limit {max: 10000}: " + J({ code: e1?.code, max: e1?.max }));
  const e2 = await caught(w.syncState(big.slice(0, 1001)));
  check(e2?.code === "limit" && e2.max === 1000, "typed: syncState with 1,001 seqs is limit {max: 1000}");
  for (const [what, seqs] of [["empty", []], ["duplicate", [1, 1]], ["fractional", [1.5]], ["zero", [0]], ["not a list", "1"]]) {
    const e = await caught(w.waitSync(seqs, { signal: s }));
    check(e?.code === "invalid", `typed: ${what} seqs is invalid: ${e?.code}`);
  }
  for (const t of [0, -1, 1.5, NaN, Infinity, 2 ** 31, "5"]) {
    const e = await caught(w.waitSync([1], { signal: s, timeoutMs: t }));
    check(e?.code === "invalid", `typed: timeoutMs ${String(t)} is invalid: ${e?.code}`);
  }
  check((await caught(w.waitSync([1], {})))?.code === "invalid" && (await caught(w.waitSync([1], { level: "done", signal: s })))?.code === "invalid", "typed: no signal, or an unknown level, is invalid");
  const ab = new AbortController();
  ab.abort();
  check((await caught(w.waitSync([1], { signal: ab.signal })))?.name === "AbortError", "typed: an already aborted signal rejects at once");
  const off = await w.waitSync([1, 2], { signal: s });
  const offState = await w.syncState([1, 2]);
  check(off.sync === "none" && off.counts.none === 2 && offState.every((x) => x.sync === "none" && x.reason === "sync-off"), "typed: sync off: none at once, sync-off: " + J({ off, offState }));
  check(W.waitCount(w) === 0, "typed: nothing registered by any of these");
  // (sync on, the ops unsent: waits stay pending; the 17th is busy; abort and timeout release everything)
  const { ns } = await localNs(w, "a1");
  const col = [];
  await w.mkdir("/pending", { collect: col });
  const l0 = W.hubOf(w.ws).listeners;
  const acs = Array.from({ length: 16 }, () => new AbortController());
  const ps = acs.map((a, i) => w.waitSync(col, { signal: a.signal, ...(i === 0 ? { timeoutMs: 2 ** 31 - 1 } : {}) }).catch((e) => e));
  await sleep(100);
  const e17 = await caught(w.waitSync(col, { signal: s }));
  check(W.waitCount(w) === 16 && e17?.code === "busy" && e17.max === 16, "typed: 16 waits pending, the 17th busy {max: 16}: " + J({ n: W.waitCount(w), code: e17?.code }));
  for (const a of acs) a.abort();
  const outs = await Promise.all(ps);
  check(outs.every((e) => e?.name === "AbortError" && e.counts?.local === 1), "typed: aborted, each with its counts");
  const t1 = await caught(w.waitSync(col, { signal: s, timeoutMs: 1 }));
  check(t1?.timeout === true && t1.counts.local === 1, "typed: timeoutMs 1 times out, with the counts");
  check(W.waitCount(w) === 0 && W.hubOf(w.ws).listeners === l0, "typed: every exit released its slot and listener: " + J({ n: W.waitCount(w), l: W.hubOf(w.ws).listeners, l0 }));
  const st = await w.syncState(col);
  check(st[0].sync === "local" && !st[0].reason, "typed: an unscanned local op is local: " + J(st));
  void ns;
}

async function t14Ladder() {
  // (local, sent, accepted, confirmed against the real server; sent with its ack held back; a disconnect)
  await account();
  const w = await fresh();
  const c = client(w);
  check(await until(() => c.status.state === "synced"), "ladder: synced");
  const l0 = W.hubOf(w.ws).listeners;
  const col = [];
  await w.create("/l1.txt", { content: "one", collect: col });
  await w.mkdir("/ld", { collect: col });
  const r = await w.waitSync(col, { level: "confirmed", signal: signalOf(), timeoutMs: 20_000 });
  const st = await w.syncState(col);
  check(r.sync === "confirmed" && r.counts.confirmed === 2 && st.every((x) => x.sync === "confirmed"), "ladder: confirmed (the echo read back): " + J({ r, st }));
  // (sent: its ack dropped, the socket kept: it stays sent, never accepted, until the reconnect)
  await ctl("set", { set: { dropAcks: 1 } });
  const s1 = [];
  await w.mkdir("/s1", { collect: s1 });
  const sent = await w.waitSync(s1, { level: "sent", signal: signalOf(), timeoutMs: 15_000 });
  check(sent.sync === "sent" && sent.counts.sent === 1, "ladder: a sent wait resolves on the send, its ack held back: " + J(sent));
  check((await w.syncState(s1))[0].sync === "sent", "ladder: syncState says sent (this page sends)");
  const tm = await caught(w.waitSync(s1, { level: "accepted", signal: signalOf(), timeoutMs: 1500 }));
  check(tm?.timeout === true && tm.counts.sent === 1, "ladder: accepted not reached without its ack: " + J(tm?.counts));
  const p = w.waitSync(s1, { level: "accepted", signal: signalOf(), timeoutMs: 20_000 });
  await ctl("closeAll");
  const after = await p;
  check(after.sync === "accepted" || after.sync === "confirmed", "ladder: after a disconnect, resent, then accepted: " + J(after));
  check(W.waitCount(w) === 0 && W.hubOf(w.ws).listeners === l0, "ladder: nothing left registered");
  await stop(c);
}

async function t14Refused() {
  // (a refusal: refused with its code, ranked worst; the op after it accepted)
  await account();
  const w = await fresh();
  const c0 = client(w);
  check(await until(() => c0.status.state === "synced"), "refused: synced");
  await stop(c0);
  const fc = [], ac = [];
  const f = await w.create("/rf.txt", { content: "bytes gone", collect: fc });
  await w.mkdir("/rafter", { collect: ac });
  await rawTx(w.ws, ["fileBytes"], (tx) => tx.objectStore("fileBytes").delete(f.fid));
  const c = client(w);
  const r = await w.waitSync([...fc, ...ac], { signal: signalOf(), timeoutMs: 20_000 });
  const st = await w.syncState(fc);
  check(r.sync === "refused" && r.counts.refused === 1 && r.counts.accepted + r.counts.confirmed === 1, "refused: the wait resolves, refused ranked worst: " + J(r));
  check(st[0].sync === "refused" && st[0].code === "missing", "refused: its code kept: " + J(st));
  await stop(c);
}

async function t14Rebuild() {
  // (a refusal, then the rebuild: a refused or confirmed row is never relabelled)
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0)), "rebuild: synced");
  const kept = [];
  await w.mkdir("/kept", { collect: kept });
  check(await until(() => settled(w, c0)), "rebuild: an op confirmed first");
  await stop(c0);
  const gone = [];
  const f = await w.create("/rgone.txt", { content: "bytes gone", collect: gone });
  await rawTx(w.ws, ["fileBytes"], (tx) => tx.objectStore("fileBytes").delete(f.fid));
  const c = viewClient(w);
  try {
    check(await until(() => c.stats.rebuildPasses >= 1 && !c.debug().halted && c.status.state === "synced", 20_000), "rebuild: refused, rebuilt, resumed");
    const st = await w.syncState([...kept, ...gone]);
    check(st[0].sync === "confirmed" && st[1].sync === "refused", "rebuild: the confirmed and the refused rows unchanged by the rebuild: " + J(st));
  } finally {
    await stop(c);
  }
}

async function t14Lifecycle() {
  // (off ends the epoch's waits as none; a delayed lifecycle message of an older epoch ends no newer wait)
  const w = await fresh();
  const { ns } = await localNs(w, "a2");
  const col = [];
  await w.mkdir("/lc", { collect: col });
  const p = w.waitSync(col, { signal: signalOf() });
  check(!(await settledYet(p)), "lifecycle: pending while the op is unsent");
  await W.syncOff(w);
  const r = await p;
  check(r.sync === "none" && r.counts.none === 1, "lifecycle: sync off ends the wait, none: " + J(r));
  // (on again, same namespace: a new epoch; an old message for the epoch before is ignored)
  await W.switchTo(w, ns);
  const epoch = await metaGet(w.ws, "sync:epoch");
  const ab = new AbortController();
  const p2 = w.waitSync(col, { signal: ab.signal });
  W.hubOf(w.ws).post({ t: "lifecycle", ns, fromEpoch: epoch - 1, toEpoch: epoch, kind: "off" });
  check(!(await settledYet(p2)), "lifecycle: a delayed message for the epoch before ends no newer wait");
  W.hubOf(w.ws).post({ t: "lifecycle", ns, fromEpoch: epoch, toEpoch: epoch + 1, kind: "switch" });
  const r2 = await p2;
  check(r2.sync === "none", "lifecycle: …its own epoch's does: " + J(r2));
}

async function t14Fencing() {
  // (in-memory events fenced by the lease generation; durable ones only hints: a rev gap re-reads the rows)
  const w = await fresh();
  const { ns } = await localNs(w, "a3");
  const epoch = (await metaGet(w.ws, "sync:epoch")) ?? 0;
  const hub = W.hubOf(w.ws);
  const a = [], b = [];
  await w.mkdir("/fa", { collect: a });
  await w.mkdir("/fb", { collect: b });
  const pa = await sentWait(w, ns, epoch, a);
  hub.post({ t: "sent", ns, epoch, gen: 50, seqs: a });
  check((await pa.result())?.sync === "sent", "fencing: a sent event of the current generation counts");
  const pb = await sentWait(w, ns, epoch, b);
  hub.post({ t: "reset", ns, epoch, gen: 51 });
  hub.post({ t: "sent", ns, epoch, gen: 50, seqs: b });
  check(pb.pending(), "fencing: an old holder's sent, after the new generation's reset, dropped");
  hub.post({ t: "sent", ns, epoch: epoch + 7, gen: 99, seqs: b });
  check(pb.pending(), "fencing: a message of another epoch dropped");
  hub.post({ t: "inflight", ns, epoch, gen: 51, nonce: "not-mine", seqs: b });
  check(pb.pending(), "fencing: a hello reply for another wait's nonce ignored");
  hub.post({ t: "sent", ns, epoch, gen: 51, seqs: b });
  check((await pb.result())?.sync === "sent", "fencing: the new generation's sent counts");
  // (a hint: the rows read again; what they say is the answer, whatever the event carried)
  const pc = await registeredWait(w, ns, epoch, a, "confirmed");
  const rev = (await metaGet(w.ws, `sync:${ns}:ledgerRev`)) ?? 0;
  await rawPut(w.ws, "syncLedger", { ns, lseq: a[0], s: "confirmed", d: 1, dseq: 1 });
  await rawPut(w.ws, "meta", rev + 2, `sync:${ns}:ledgerRev`);
  check(pc.pending(), "fencing: writing the confirmed row alone does not settle the wait");
  hub.post({ t: "rows", ns, epoch, rev: rev + 2, items: [] });
  await rawTx(w.ws, ["meta"], () => {}); // after the reread queued by the rev gap
  check((await pc.result())?.sync === "confirmed", "fencing: a rev gap re-reads the rows, which answer");
}

async function t14Seed() {
  // (the upgrade's seeding: gated until done; a record owns its op only as its sole claimant with every field but
  // base the same; what can't be proven is before-ledger, never a guessed accepted)
  const w = await fresh();
  const ns = `${"a4".padEnd(16, "0")}:1:${w.device}`;
  const lease = await W.switchTo(w, ns);
  const ob = new W.Outbox(w, lease);
  await ob.begin(await w.lastSeq());
  await w.create("/s1.txt", { content: "one" });
  await w.mkdir("/s2");
  await w.create("/s3.txt", { content: "three" });
  await ob.scan();
  // (the state before the upgrade: records, no ledger)
  const recs = await ob.records();
  await rawTx(w.ws, ["syncLedger", "meta"], (tx) => {
    tx.objectStore("syncLedger").clear();
    for (const k of ["ledgerCount", "ledgerFloor", "ledgerFrom", "ledgerSeeded", "ledgerSkips", "ledgerRev"]) tx.objectStore("meta").delete(`sync:${ns}:${k}`);
  });
  const [r1, r2, r3] = recs;
  // (r1 accepted; r2's lseq claimed twice, by a successor-like record; r3's base not its op's: still its own)
  await rawTx(w.ws, ["outbox"], (tx) => {
    const out = tx.objectStore("outbox");
    out.put({ ...r1, accepted: 77 });
    out.put({ ns, dseq: 900, lseq: r2.lseq, id: r2.id, op: { ...r2.op, dseq: 900, op: "write", t: r2.op.t + 1 } });
    out.put({ ...r3, op: { ...r3.op, base: "f".repeat(64) } });
  });
  const busy = await caught(w.syncState([r1.lseq]));
  check(busy?.code === "busy" && busy.reason === "seeding", "seed: syncState is busy until the seed is done: " + J({ code: busy?.code, reason: busy?.reason }));
  const p = w.waitSync([r1.lseq], { signal: signalOf(), timeoutMs: 10_000 });
  check(!(await settledYet(p)), "seed: a wait makes no synthetic answer before the seed");
  await W.seedLedger(w, ns, W.wireOf);
  const r = await p;
  const st = await w.syncState([r1.lseq, r2.lseq, r3.lseq]);
  check(r.sync === "accepted" && st[0].sync === "accepted", "seed: the proven accepted record answers accepted, the waiting wait too: " + J({ r, st: st[0] }));
  check(st[1].sync === "none" && st[1].reason === "before-ledger", "seed: two claimants of one lseq: neither seeded, before-ledger: " + J(st[1]));
  check(st[2].sync === "local", "seed: a record whose base the scan set differently is still its op's (delta 1 r2, D3): " + J(st[2]));
}

async function t14Cap() {
  // (the decided rows' cap, exact: pruned in the deciding transaction, its own rows kept; the floor; expired)
  const w = await fresh();
  const { ns, ob } = await localNs(w, "a5");
  const col = [];
  for (let i = 0; i < 8; i++) await w.mkdir("/cap" + i, { collect: col });
  await ob.scan();
  const recs = await ob.records();
  await ob.acked(recs.map((r, i) => ({ dseq: r.dseq, seq: 100 + i })));
  const was = W.LEDGER.maxDecided;
  W.LEDGER.maxDecided = 5;
  try {
    for (const r of recs) await ob.confirmed([r.dseq]);
  } finally {
    W.LEDGER.maxDecided = was;
  }
  const count = await metaGet(w.ws, `sync:${ns}:ledgerCount`), floor = await metaGet(w.ws, `sync:${ns}:ledgerFloor`);
  const st = await w.syncState(col);
  check(count === 5 && floor === col[2], "cap: the count exact at the cap, the floor at the highest pruned: " + J({ count, floor, col }));
  check(st.slice(0, 3).every((x) => x.sync === "none" && x.reason === "expired") && st.slice(3).every((x) => x.sync === "confirmed"), "cap: the pruned answer expired, the rest confirmed: " + J(st.map((x) => x.sync + (x.reason ? "/" + x.reason : ""))));
  const r = await w.waitSync(col, { signal: signalOf() });
  check(r.counts.none === 3 && r.counts.confirmed === 5, "cap: a fresh wait over them resolves from the rows alone: " + J(r));
}

async function t14Skips() {
  // (delta 1 r2: a rebuild's watermark jump; only a retained local wire op is superseded; the floor first)
  const w = await fresh();
  const { ns } = await localNs(w, "a6");
  const s0 = await w.lastSeq();
  const lw = [];
  await w.create("/sk.txt", { content: "x", collect: lw });
  const srv = await rawTx(w.ws, ["ops"], (tx) => new Promise((ok) => { const q = tx.objectStore("ops").add({ t: Date.now(), device: "0f0f0f0f0f0f0f0f", by: "person", op: "mkdir", path: "/srv", kind: "folder", origin: "server" }); q.onsuccess = () => ok(q.result); }));
  const nw = await rawTx(w.ws, ["ops"], (tx) => new Promise((ok) => { const q = tx.objectStore("ops").add({ t: Date.now(), device: w.device, by: "person", op: "dropVersions", path: "/sk.txt", kind: "file" }); q.onsuccess = () => ok(q.result); }));
  const s1 = await w.lastSeq();
  await rawTx(w.ws, ["meta"], async (tx) => { tx.objectStore("meta").put(s1, `sync:${ns}:scanned`); await W.noteSkip(tx.objectStore("meta"), ns, s0, s1, "refused"); });
  const st = await w.syncState([lw[0], srv, nw]);
  check(st[0].sync === "superseded" && st[0].reason === "refused" && st[1].reason === "not-local" && st[2].reason === "not-synced", "skips: a local wire op superseded/refused; a server op not-local; a non-wire op not-synced: " + J(st));
  // (16 more jumps: the oldest goes, the floor over it: expired)
  await rawTx(w.ws, ["meta"], async (tx) => { for (let i = 0; i < 16; i++) await W.noteSkip(tx.objectStore("meta"), ns, s1 + 1000 + 2 * i, s1 + 1001 + 2 * i, "invalid"); });
  const skips = await metaGet(w.ws, `sync:${ns}:ledgerSkips`);
  const st2 = await w.syncState([lw[0]]);
  check(skips.length === 16 && skips.every((t) => Array.isArray(t) && t.length === 3) && st2[0].reason === "expired" && (await metaGet(w.ws, `sync:${ns}:ledgerFloor`)) >= s1, "skips: at most 16 triples; the oldest's range expired: " + J({ n: skips.length, st2 }));
  check(JSON.stringify(skips).length <= 609, "skips: within 609 JSON characters (delta 1 r2): " + JSON.stringify(skips).length);
  await rawPut(w.ws, "meta", [["bad"]], `sync:${ns}:ledgerSkips`);
  await rawPut(w.ws, "meta", 0, `sync:${ns}:ledgerFloor`);
  const st3 = await w.syncState([lw[0]]);
  check(st3[0].sync === "none" && st3[0].reason === "not-local", "skips: a malformed value read as none: " + J(st3));
}

async function t14TwoTabs() {
  // (a wait in a tab that doesn't send: answered by the sender's events, and its rows)
  await account();
  const nm = names();
  const w1 = await fresh(nm), w2 = await fresh(nm);
  const c1 = client(w1);
  check(await until(() => c1.status.state === "synced"), "two tabs (t14): synced");
  const col = [];
  await w2.mkdir("/tt", { collect: col });
  const r = await w2.waitSync(col, { level: "confirmed", signal: signalOf(), timeoutMs: 20_000 });
  check(r.sync === "confirmed", "two tabs (t14): the other tab's wait resolves: " + J(r));
  await stop(c1);
}

async function t14Obsolete() {
  // (other namespaces' ledgers: queued, at most two, deleted a page at a time; a namespace taken again is wiped)
  const w = await fresh();
  const n1 = await localNs(w, "b1");
  await w.mkdir("/o1");
  await n1.ob.scan();
  await localNs(w, "b2");
  await localNs(w, "b3");
  check(J(await metaGet(w.ws, W.OBSOLETE_KEY)) === J([n1.ns, `${"b2".padEnd(16, "0")}:1:${w.device}`]), "obsolete: two namespaces queued");
  await localNs(w, "b4");
  const q = await metaGet(w.ws, W.OBSOLETE_KEY);
  const left = (await all(w.ws, "syncLedger")).filter((r) => r.ns === n1.ns).length;
  check(q.length === 2 && !q.includes(n1.ns) && left === 0, "obsolete: a third switch cleaned the oldest first (the queue full): " + J({ q, left }));
  while (await W.cleanObsoleteStep(w));
  check(J(await metaGet(w.ws, W.OBSOLETE_KEY)) === "[]", "obsolete: drained");
}

async function t14HeldOnce(lead, renameOk, echoFirst) {
  const w = await fresh();
  const { ns, ob } = await localNs(w, lead);
  const f = await w.create("/h.txt", { content: "v1" });
  await ob.scan();
  const [r1] = await ob.records();
  // (its record unpinned: a write now is held, its state to go as a successor once that record is decided: C2)
  await rawTx(w.ws, ["pending"], (tx) => new Promise((ok) => { const ps = tx.objectStore("pending"), q = ps.get(f.fid); q.onsuccess = () => { const p = q.result; p.byNs[ns].allocated.pinned = false; ps.put(p); ok(); }; }));
  const b = [], r = [];
  await w.write("/h.txt", "v2", { collect: b });
  await w.rename("/h.txt", "/h2.txt", { collect: r });
  await ob.scan();
  const held = await w.syncState(b);
  const r2 = (await ob.records()).find((x) => x.lseq === r[0]);
  await ob.acked([{ dseq: r1.dseq, seq: 1 }]);
  await ob.scan();
  const r3 = (await ob.records()).find((x) => x.heldSeq === b[0]);
  const tag = `held (${renameOk ? "rename accepted, successor refused" : "rename refused, successor accepted"}${echoFirst ? ", echo first" : ""})`;
  check(held[0].sync === "local" && r2 && r3 && r3.lseq === r[0] && r3.dseq !== r2.dseq, `${tag}: the successor carries the held write (heldSeq), its bookkeeping lseq the rename's: ` + J({ held, r2: r2?.dseq, r3: r3 && { lseq: r3.lseq, heldSeq: r3.heldSeq } }));
  const okRec = renameOk ? r2 : r3, noRec = renameOk ? r3 : r2;
  if (echoFirst) await ob.confirmed([okRec.dseq]);
  await ob.acked([{ dseq: okRec.dseq, seq: 2 }, { dseq: noRec.dseq, code: "invalid" }]);
  const st = await w.syncState([b[0], r[0]]);
  const want = echoFirst ? "confirmed" : "accepted";
  const [wantB, wantR] = renameOk ? ["refused", want] : [want, "refused"];
  check(st[0].sync === wantB && st[1].sync === wantR, `${tag}: each record decides only the row it owns: ` + J(st));
}
async function t14Held() {
  await t14HeldOnce("a7", true, false);
  await t14HeldOnce("a8", false, false);
  await t14HeldOnce("a9", false, true);
}

async function t14Large() {
  // (a D11 large move collects its one publication op, not its rewrite's pages)
  const was = { ...W.D11 };
  W.configureD11({ ...W.D11, chunk: 10, page: 10, planPage: 100, validatePage: 10 });
  try {
    const w = await fresh();
    await w.mkdir("/lg");
    for (let i = 0; i < 14; i++) await w.create(`/lg/f${i}.txt`, { content: "x" + i });
    const col = [];
    const top = await w.rename("/lg", "/lg2", { collect: col });
    const ops = (await w.ops()).filter((o) => col.includes(o.seq));
    check(top.path === "/lg2" && col.length === 1 && ops[0]?.op === "rename" && ops[0].path === "/lg", "large move: one op collected, the top's rename: " + J(ops.map((o) => o.op + " " + o.path)));
    await w.rewriteSettled(60_000);
  } finally {
    W.configureD11(was);
  }
}

/** The committed planning allowance for a stored ledger row, bytes (the hardening review's storage ruling after the 996.2294
 * observation, Oct 25): A = max(960, 64 ceil(1.25 M / 64)), M the largest comparable isolated live-invariant peak of
 * this 10,000-row fixture: 996.2294 at 233aa3b3 (the predeclared ten-run series that followed peaked at 776.6629; 822
 * at e074d3a1), so 1280.  A planning envelope for this canary, not a physical bound and not the full-cap P (303.4): a
 * comparable measurement above it reopens the decision. */
const ROW_ALLOWANCE = 1280;

async function t14Figures() {
  // (the first case of all: usage is the whole site's, one database underneath, so what earlier cases left would be freed
  // while these rows are written, more of it than they take (every sample negative in all three tries on CI))
  // (LIMIT-PR128-1-R2: the widest row by construction (a refusal's code is ASCII [a-z0-9_], at most CODE.max); its
  // stored size measured in the live invariant's shape (the hardening review's ruling r3, option (i)): exactly three legal
  // maximum-width namespaces, each constant across its rows, every other field maximum-width and random; the peak of
  // the usage sampled right after each commit and once settled, held to the committed allowance ROW_ALLOWANCE)
  const w = await fresh();
  const MAX = Number.MAX_SAFE_INTEGER;
  const hexr = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n / 2)), (b) => b.toString(16).padStart(2, "0")).join("");
  const digits = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => String(b % 10)).join("");
  const alnum = "abcdefghijklmnopqrstuvwxyz0123456789_";
  const coder = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => alnum[b % alnum.length]).join("");
  const nsOf = () => `${hexr(64)}:${digits(15)}:${w.device}`;
  const nss = [nsOf(), nsOf(), nsOf()], ns = nss[0];
  await W.switchTo(w, ns);
  const kinds = {
    refused: { ns, lseq: MAX, s: "refused", d: 1, dseq: MAX, code: "z".repeat(W.CODE.max) },
    // (a rebuild's supersession carries its reason, never `by`; a local one carries `by`, its reason "local")
    supersededRebuild: { ns, lseq: MAX, s: "superseded", d: 1, dseq: MAX, reason: "diverged" },
    supersededLocal: { ns, lseq: MAX, s: "superseded", d: 1, dseq: MAX, reason: "local", by: MAX },
    none: { ns, lseq: MAX, s: "none", d: 1, reason: "before-ledger" },
    accepted: { ns, lseq: MAX, s: "accepted", d: 0, dseq: MAX },
  };
  const widths = Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, JSON.stringify(v).length]));
  const [widest, maxChars] = Object.entries(widths).sort((a, b) => b[1] - a[1])[0];
  check(nss.every((x) => x.length === 97) && maxChars === 216 && widths.refused === 216, "figures: the widest valid rows by construction (a refused one, a local supersession) are 216 JSON characters, ASCII only: " + J({ widths, widest }));
  const est = async () => (await navigator.storage.estimate()).usage ?? 0;
  // (10,000 rows over the three namespaces, 3,334 / 3,333 / 3,333, in commits of at most 1,000; lseq distinct within a
  // namespace, every seq 16 digits)
  const N = 10_000, per = [3334, 3333, 3333];
  const rnd = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  // (a measurement with no sample above its baseline is void: the browser compacted or freed earlier data meanwhile,
  // so it says nothing about these rows (every sample negative on #467's CI, a peak of -55 B a row). It is done again,
  // the rows cleared, after a settle, from a fresh baseline, at most 3 times; the allowance is held to the first that
  // says something: the coordinator, agents-ui)
  let samples = [], tries = 0;
  for (; tries < 3; tries++) {
    if (tries) {
      await rawTx(w.ws, ["syncLedger"], (tx) => { tx.objectStore("syncLedger").clear(); });
      await sleep(2000);
    } else await sleep(500);
    const u0 = await est();
    samples = [];
    for (let k = 0; k < 3; k++)
      for (let i0 = 0; i0 < per[k]; i0 += 1000)
        await rawTx(w.ws, ["syncLedger"], (tx) => {
          const st = tx.objectStore("syncLedger");
          for (let i = i0; i < Math.min(i0 + 1000, per[k]); i++) st.put({ ns: nss[k], lseq: MAX - i * 2 ** 20 - rnd(2 ** 20), s: "refused", d: 1, dseq: MAX - rnd(2 ** 30) * 2 ** 10 - rnd(2 ** 10), code: coder(W.CODE.max) });
        }).then(async () => samples.push((await est()) - u0));
    await sleep(1500);
    samples.push((await est()) - u0);
    if (Math.max(...samples) > 0) break;
  }
  const rows = await all(w.ws, "syncLedger");
  const dist = nss.map((x) => rows.filter((r) => r.ns === x).length);
  check(rows.length === N && J(dist) === J(per), `figures: exactly three namespaces, each constant within its rows: ${J(dist)} of ${rows.length}`);
  const measured = Math.round(Math.max(...samples) / N);
  const A = ROW_ALLOWANCE;
  const skips = JSON.stringify(Array.from({ length: 16 }, () => [MAX, MAX, 2]));
  const meta = { ledgerCount: 50_000, ledgerFloor: MAX, ledgerFrom: MAX, ledgerRev: MAX, ledgerSeeded: true, ledgerSeedAt: MAX, ledgerWipe: true };
  const metaChars = Object.entries(meta).reduce((a, [k, v]) => a + `sync:${ns}:${k}`.length + JSON.stringify(v).length, 0) + `sync:${ns}:ledgerSkips`.length + skips.length;
  check(skips.length <= 609 && measured > 0 && measured <= A, `figures (task #14): measured a peak of ${measured} B a stored row, ${measured > A ? "EXCEEDS" : "within"} the committed allowance A = ${A}: ` + J({ peakBytesPerRow: measured, tries: Math.min(tries + 1, 3), samplesBytes: samples, namespaces: dist, committedAllowanceBytesPerRow: A, perNamespacePlanMiB: +(A * 70_000 / 2 ** 20).toFixed(1), globalPlanMiB: +(A * 210_000 / 2 ** 20).toFixed(1), rowJsonCharsMax: maxChars, skipsJsonChars: skips.length, metaKeysAndValuesCharsPerNs: metaChars, obsoleteQueueCharsMax: JSON.stringify([ns, ns]).length }));
}

async function t14Review() {
  // (regressions for the correctness review's review of #128)
  const w = await fresh();
  const { ns } = await localNs(w, "d1");
  const hub = W.hubOf(w.ws), epoch = (await metaGet(w.ws, "sync:epoch")) ?? 0, gen = (await metaGet(w.ws, "sync:current")).gen;
  const col = [];
  await w.mkdir("/rv1", { collect: col });
  // (CORR-PR128-1: an abort while the wait reads its first view: rejected, with its counts, nothing left registered)
  const ac = new AbortController();
  const p1 = w.waitSync(col, { signal: ac.signal });
  ac.abort();
  const e1 = await caught(p1);
  check(e1?.name === "AbortError" && e1.counts?.local === 1 && W.waitCount(w) === 0, "review 1: aborted during registration: rejected with counts, no wait left: " + J({ name: e1?.name, counts: e1?.counts, n: W.waitCount(w) }));
  // (CORR-PR128-2: a new wait knows the newest generation already seen; a delayed older sender's sent is dropped)
  hub.post({ t: "holder", ns, epoch, gen: gen + 10, rev: 0 });
  const ab2 = new AbortController();
  const p2 = w.waitSync(col, { level: "sent", signal: ab2.signal });
  await sleep(50);
  hub.post({ t: "sent", ns, epoch, gen: gen + 9, seqs: col });
  check(!(await settledYet(p2)), "review 2: a new wait drops a delayed sent from generation 9 after holder 10");
  hub.post({ t: "sent", ns, epoch, gen: gen + 10, seqs: col });
  check((await p2).sync === "sent", "review 2: …and takes generation 10's");
  // (CORR-PR128-3: a rebuild's skip, and a skip overflow's floor, wake waits that were already reading)
  const s0 = await w.lastSeq();
  const a = [];
  await w.create("/rv3.txt", { content: "x", collect: a });
  const s1 = await w.lastSeq();
  const pa = w.waitSync(a, { signal: new AbortController().signal });
  await sleep(100);
  check(!(await settledYet(pa)), "review 3: the wait reads local");
  await rawTx(w.ws, ["meta"], async (tx) => { tx.objectStore("meta").put(s1, `sync:${ns}:scanned`); await W.noteSkip(tx.objectStore("meta"), ns, s0, s1, "invalid"); });
  const ra = await Promise.race([pa, sleep(3000).then(() => null)]);
  check(ra?.sync === "superseded", "review 3: a skip committed: the waiting wait settles superseded, no other event: " + J(ra));
  // (its floor: a skip pushed out by 16 more; a wait over a seq in that range, local until then, settles expired)
  await rawTx(w.ws, ["meta"], (tx) => { tx.objectStore("meta").put([], `sync:${ns}:ledgerSkips`); });
  const b = [];
  await w.create("/rv4.txt", { content: "y", collect: b });
  const s2 = await w.lastSeq();
  const pb = w.waitSync(b, { level: "confirmed", signal: new AbortController().signal });
  await sleep(100);
  check(!(await settledYet(pb)), "review 3: the second wait reads local (past the watermark)");
  await rawTx(w.ws, ["meta"], async (tx) => { const m = tx.objectStore("meta"); m.put(s2, `sync:${ns}:scanned`); await W.noteSkip(m, ns, s1, s2, "invalid"); for (let i = 0; i < 16; i++) await W.noteSkip(m, ns, s2 + 100 + 2 * i, s2 + 101 + 2 * i, "invalid"); });
  const rb = await Promise.race([pb, sleep(3000).then(() => null)]);
  check(rb?.sync === "none" && rb.counts.none === 1 && (await w.syncState(b))[0].reason === "expired", "review 3: a skip pushed out raises the floor: the waiting wait settles, expired: " + J(rb));
  // (CORR-PR128-4: names inherited by every object are not levels)
  for (const lv of ["toString", "constructor", "__proto__", "hasOwnProperty", "valueOf"]) {
    const e = await caught(w.waitSync(col, { level: lv, signal: new AbortController().signal }));
    check(e?.code === "invalid", `review 4: level "${lv}" is invalid: ${e?.code}`);
  }
  // (CORR-PR128-5: the caller's array changed after the call: the wait and syncState keep the set they were given)
  const arr = [col[0]];
  const ab5 = new AbortController();
  const p5 = w.waitSync(arr, { level: "local", signal: ab5.signal });
  for (let i = 0; i < 10_000; i++) arr.push(1e9 + i);
  const r5 = await p5;
  const total = Object.values(r5.counts).reduce((x, y) => x + y, 0);
  const arr2 = [col[0]];
  const p6 = w.syncState(arr2);
  for (let i = 0; i < 2000; i++) arr2.push(1e9 + i);
  const r6 = await p6;
  check(total === 1 && r6.length === 1, "review 5: the caller's array grown after the call changes nothing (one slot, one answer): " + J({ total, answers: r6.length }));
  check(W.waitCount(w) <= 1, "review: nothing else left registered");
  ab2.abort();
}

async function t14Review2() {
  // (the hardening review's round 2: the refusal code bounded where a row takes it; the generation fence bounded and still a fence)
  const w = await fresh();
  const { ns, ob } = await localNs(w, "e1");
  const col = [];
  await w.mkdir("/rc1", { collect: col });
  await w.mkdir("/rc2", { collect: col });
  await ob.scan();
  const recs = await ob.records();
  await ob.acked([{ dseq: recs[0].dseq, code: "\u0000".repeat(64) }, { dseq: recs[1].dseq, code: "missing" }]);
  const st = await w.syncState(col);
  check(st[0].code === "other" && st[1].code === "missing", "review2: a code outside the protocol's vocabulary kept as other; a protocol code kept: " + J(st));
  const hub = W.hubOf(w.ws);
  for (let i = 0; i < 50; i++) {
    hub.post({ t: "holder", ns: `${String(i).padStart(16, "0")}:1:${w.device}`, epoch: i, gen: 5, rev: 0 });
    hub.post({ t: "lifecycle", ns, fromEpoch: 100 + i, toEpoch: 101 + i, kind: "off" });
  }
  check(hub.fences <= W.HUB.maxNamespaces, `review2: 50 namespaces and 50 epochs cycled: the fence holds ${hub.fences} (at most ${W.HUB.maxNamespaces})`);
  // (still a fence: the namespace moved to epoch 200 by a lifecycle change; its holder 10 seen, a delayed sent from 9
  // is stale)
  const epoch = 200;
  hub.post({ t: "lifecycle", ns, fromEpoch: epoch - 1, toEpoch: epoch, kind: "off" });
  hub.post({ t: "holder", ns, epoch, gen: 10, rev: 0 });
  let staleSeen = null;
  const off = hub.on((m, stale) => { if (m.t === "sent" && m.gen === 9) staleSeen = stale; });
  hub.post({ t: "sent", ns, epoch, gen: 9, seqs: [] });
  off();
  check(staleSeen === true, "review2: …and a delayed generation 9 after holder 10 is still stale");
  // (an older epoch's message is stale too)
  let olderStale = null;
  const off2 = hub.on((m, stale) => { if (m.t === "sent" && m.epoch === epoch - 1) olderStale = stale; });
  hub.post({ t: "sent", ns, epoch: epoch - 1, gen: 99, seqs: [] });
  off2();
  check(olderStale === true, "review2: a message of an older epoch is stale whatever its generation");
  // (a message claiming a newer epoch moves nothing: the current epoch's messages are not fenced by it (the hang found
  // in the full suite at 61872ea7))
  let fut = null, cur = null;
  const off3 = hub.on((m, stale) => { if (m.t === "sent" && m.epoch === epoch + 5) fut = stale; if (m.t === "sent" && m.epoch === epoch && m.gen === 10) cur = stale; });
  hub.post({ t: "sent", ns, epoch: epoch + 5, gen: 999, seqs: [] });
  hub.post({ t: "sent", ns, epoch, gen: 10, seqs: [] });
  off3();
  check(fut === false && cur === false, "review2: a future epoch's message neither applies nor fences the current epoch: " + J({ fut, cur }));
}

const sentWait = (w, ns, epoch, seqs) => registeredWait(w, ns, epoch, seqs, "sent");

/** A single wait on a seeded workspace. The initial meta read registers the listener and posts hello.
 * Its one-page ledger read is already queued at hello: a readwrite transaction on meta runs after it (and
 * any local holder's microtask reply). From then on hub.post delivers and releases a satisfied wait inline. */
async function registeredWait(w, ns, epoch, seqs, level) {
  const hub = W.hubOf(w.ws), ab = new AbortController();
  let nonce = null;
  const off = hub.on((m) => { if (m.t === "hello" && m.ns === ns && m.epoch === epoch) nonce = m.nonce; });
  const p = w.waitSync(seqs, { level, signal: ab.signal });
  try {
    await rawTx(w.ws, ["meta"], () => {}); // after registration
  } finally { off(); }
  await rawTx(w.ws, ["meta"], () => {}); // after the ledger read
  const pending = () => W.waitCount(w) === 1;
  check(nonce !== null && pending(), `${level} wait: registered at the durable epoch, hello observed and wait still pending`);
  return {
    nonce, pending,
    async result() {
      // No more progress is coming. Release a stranded wait and fail its check without a timeout.
      if (pending()) ab.abort();
      return p.catch((e) => { if (e.name === "AbortError") return null; throw e; });
    },
  };
}

async function t14Review3() {
  // (the correctness review's CORR-PR128-6: a message claiming a future epoch can't anchor the fence of a namespace it has no entry for
  // (a fresh hub, or after eviction), so a real wait registered at the durable epoch still takes that epoch's progress)
  const w = await fresh();
  const { ns, lease } = await localNs(w, "e3");
  const epoch = (await metaGet(w.ws, "sync:epoch")) ?? 0;
  const hub = W.hubOf(w.ws);
  check(hub.fences === 0, "review3: a fresh hub: no fence yet");
  const a = [];
  await w.mkdir("/fh", { collect: a });
  hub.post({ t: "sent", ns, epoch: epoch + 1, gen: 999, seqs: [] });
  hub.post({ t: "holder", ns, epoch: epoch + 1, gen: 999, rev: 0 });
  check(hub.fences <= 1 && hub.seen(ns, epoch) === 0, "review3: ordinary messages of a future epoch set nothing for the current epoch (at most a tentative entry)");
  const pa = await sentWait(w, ns, epoch, a);
  hub.post({ t: "sent", ns, epoch, gen: lease.gen, seqs: a });
  const ra = await pa.result();
  check(ra?.sync === "sent" && ra.counts.sent === a.length, "review3: fresh hub, a future-epoch claim first: a real wait at the durable epoch takes its sent: " + J(ra?.sync ?? String(ra)));
  // (after eviction: three other namespaces moved by lifecycle changes push this one out; a future claim again; a new
  // real wait re-anchors at the durable epoch and takes its progress)
  for (const lead of ["b", "c", "d"]) hub.post({ t: "lifecycle", ns: `${lead.repeat(16)}:1:${w.device}`, fromEpoch: 0, toEpoch: 1, kind: "switch" });
  check(hub.fences === W.HUB.maxNamespaces && hub.seen(ns, epoch) === 0, `review3: three other namespaces evicted this one (the fence holds ${hub.fences})`);
  hub.post({ t: "sent", ns, epoch: epoch + 1, gen: 999, seqs: [] });
  // (after an eviction a registration's generation is unknown (CORR-PR128-6-R5): the live sender's answer to the wait's
  // hello confirms it, as the real sender gives from the moment it holds)
  hub.holding(ns, epoch, lease.gen);
  const b = [];
  await w.mkdir("/fe", { collect: b });
  const pb = await sentWait(w, ns, epoch, b);
  hub.post({ t: "sent", ns, epoch, gen: lease.gen, seqs: b });
  const rb = await pb.result();
  check(rb?.sync === "sent" && rb.counts.sent === b.length, "review3: after eviction, a future-epoch claim first: a real wait at the durable epoch takes its sent: " + J(rb?.sync ?? String(rb)));
  // (an ordinary message's generation, before any wait, is still kept for the next wait of its epoch (CORR-PR128-2,
  // after eviction): tentative, then confirmed by the wait's durable read)
  for (const lead of ["b", "c", "d"]) hub.post({ t: "lifecycle", ns: `${lead.repeat(16)}:2:${w.device}`, fromEpoch: 0, toEpoch: 1, kind: "switch" });
  hub.post({ t: "holder", ns, epoch, gen: lease.gen + 5, rev: 0 });
  hub.holding(ns, epoch, lease.gen + 5);
  const d = [];
  await w.mkdir("/ft", { collect: d });
  const pd = await sentWait(w, ns, epoch, d);
  hub.post({ t: "sent", ns, epoch, gen: lease.gen + 4, seqs: d });
  check(pd.pending() && hub.seen(ns, epoch) === lease.gen + 5, "review3: after eviction, a holder announced before the wait: its older generation's sent is dropped by a new wait");
  hub.post({ t: "sent", ns, epoch, gen: lease.gen + 5, seqs: d });
  check((await pd.result())?.sync === "sent", "review3: …and the announced generation's sent counts");
  // (and still a fence: re-anchored, an older generation's sent after a newer holder is dropped by a real wait)
  const c = [];
  await w.mkdir("/fg", { collect: c });
  const pc = await sentWait(w, ns, epoch, c);
  hub.post({ t: "holder", ns, epoch, gen: lease.gen + 6, rev: 0 });
  hub.post({ t: "sent", ns, epoch, gen: lease.gen + 5, seqs: c });
  check(pc.pending() && hub.fences <= W.HUB.maxNamespaces, "review3: re-anchored, an older generation's sent after a newer holder is dropped; the bound kept");
  hub.post({ t: "sent", ns, epoch, gen: lease.gen + 6, seqs: c });
  check((await pc.result())?.sync === "sent", "review3: …and the newer generation's sent counts");
  // (the correctness review's CORR-PR128-6-R4: the announced holder and a future-epoch claim together, in both orders, on a fresh hub and
  // after eviction: the claim neither erases nor hides the durable epoch's announced generation; a real wait registered
  // after both drops the older generation's sent and takes the announced one's)
  for (const evicted of [false, true])
    for (const order of ["holder first", "claim first"]) {
      const w2 = await fresh();
      const { ns: n2, lease: l2 } = await localNs(w2, evicted ? "e5" : "e6");
      const e2 = (await metaGet(w2.ws, "sync:epoch")) ?? 0;
      const hub2 = W.hubOf(w2.ws);
      const what = `${evicted ? "after eviction" : "fresh hub"}, ${order}`;
      if (evicted) {
        hub2.fence(n2, e2, l2.gen, true);
        for (const lead of ["b", "c", "d"]) hub2.post({ t: "lifecycle", ns: `${lead.repeat(16)}:3:${w2.device}`, fromEpoch: 0, toEpoch: 1, kind: "switch" });
        check(hub2.seen(n2, e2) === 0 && hub2.fences === W.HUB.maxNamespaces, `review3: ${what}: evicted`);
      } else check(hub2.fences === 0, `review3: ${what}: a fresh hub`);
      const msgs = [{ t: "holder", ns: n2, epoch: e2, gen: l2.gen + 5, rev: 0 }, { t: "holder", ns: n2, epoch: e2 + 1, gen: 999, rev: 0 }];
      for (const m of order === "holder first" ? msgs : msgs.reverse()) hub2.post(m);
      if (evicted) hub2.holding(n2, e2, l2.gen + 5);
      const c2 = [];
      await w2.mkdir("/r4", { collect: c2 });
      const p2 = await sentWait(w2, n2, e2, c2);
      hub2.post({ t: "sent", ns: n2, epoch: e2, gen: l2.gen + 4, seqs: c2 });
      check(p2.pending(), `review3: ${what}: holder ${l2.gen + 5} announced, a claim of epoch ${e2 + 1}: a new wait drops generation ${l2.gen + 4}'s sent`);
      hub2.post({ t: "sent", ns: n2, epoch: e2, gen: l2.gen + 5, seqs: c2 });
      const r2 = await p2.result();
      check(r2?.sync === "sent" && hub2.fences <= W.HUB.maxNamespaces, `review3: ${what}: …and takes generation ${l2.gen + 5}'s: ` + J(r2?.sync ?? null));
    }
  // (the correctness review's and the hardening review's CORR-PR128-6-R5: the tentative bound overflowed (the current epoch's announced holder,
  // then HUB.maxTentative other epochs, or those first and the holder last), on a fresh hub and after eviction: no
  // overflow can let an older generation's sent resolve a real wait; the wait takes nothing until the live sender's own
  // answer to its hello, then that generation's sent)
  const orders = { "holder, then 4 older epochs": (cur, older) => [cur, ...older], "4 older epochs, then the holder": (cur, older) => [...older, cur], "holder, then 4 future epochs": (cur, older, future) => [cur, ...future], "4 future epochs, then the holder": (cur, older, future) => [...future, cur] };
  for (const evicted of [false, true])
    for (const [order, seqOf] of Object.entries(orders)) {
      const w3 = await fresh();
      const { ns: n3, lease: l3 } = await localNs(w3, evicted ? "e7" : "e8");
      // (the current epoch made 5, so four older ones exist)
      await rawTx(w3.ws, ["meta"], (tx) => { tx.objectStore("meta").put(5, "sync:epoch"); });
      const e3 = 5, hub3 = W.hubOf(w3.ws), what = `${evicted ? "after eviction" : "fresh hub"}, ${order}`;
      if (evicted) for (const lead of ["b", "c", "d"]) hub3.post({ t: "lifecycle", ns: `${lead.repeat(16)}:4:${w3.device}`, fromEpoch: 0, toEpoch: 1, kind: "switch" });
      const cur = { t: "holder", ns: n3, epoch: e3, gen: l3.gen + 5, rev: 0 };
      const older = [1, 2, 3, 4].map((e) => ({ t: "holder", ns: n3, epoch: e, gen: 1, rev: 0 }));
      const future = [6, 7, 8, 9].map((e) => ({ t: "holder", ns: n3, epoch: e, gen: 999, rev: 0 }));
      for (const m of seqOf(cur, older, future)) hub3.post(m);
      const c3 = [];
      await w3.mkdir("/r5", { collect: c3 });
      const p3 = await sentWait(w3, n3, e3, c3);
      hub3.post({ t: "sent", ns: n3, epoch: e3, gen: l3.gen + 4, seqs: c3 });
      check(p3.pending(), `review3 R5: ${what}: generation ${l3.gen + 4}'s sent after holder ${l3.gen + 5} and the overflow: the wait stays pending`);
      // (fail closed: without the live sender's answer, not even the announced generation's sent counts)
      hub3.post({ t: "sent", ns: n3, epoch: e3, gen: l3.gen + 5, seqs: c3 });
      const early = !p3.pending();
      // (the live sender answers this wait's hello (its own nonce): the generation confirmed, then its sent counts; an
      // older one never)
      hub3.holding(n3, e3, l3.gen + 5);
      hub3.post({ t: "hello", ns: n3, epoch: e3, nonce: p3.nonce });
      await Promise.resolve(); // the local holder replies in a microtask
      hub3.post({ t: "sent", ns: n3, epoch: e3, gen: l3.gen + 4, seqs: c3 });
      const still = p3.pending();
      hub3.post({ t: "sent", ns: n3, epoch: e3, gen: l3.gen + 5, seqs: c3 });
      const r3 = await p3.result();
      check(p3.nonce !== null && !early && still && r3?.sync === "sent" && hub3.unknown(n3, e3) === false && hub3.fences <= W.HUB.maxNamespaces, `review3 R5: ${what}: nothing counted before the live sender's answer, an older generation never, the answered one's sent counted: ` + J({ settledBeforeAnswer: early, olderStillPendingAfter: still, final: r3?.sync ?? null }));
    }
  // (the correctness review's CORR-PR128-6-R6: a registered unknown wait hears a newer generation (a holder, a sent or a reset of 6),
  // the namespace is then evicted (or not: the control), and a delayed answer to its own hello from an older sender
  // (5, its nonce) arrives: it never counts; the newer generation's own answer does.  Every generation-bearing hint
  // raises the wait's floor even while unknown, and none confirms it)
  for (const kind of ["holder", "sent", "reset"])
    for (const evicted of [false, true]) {
      const w4 = await fresh();
      const { ns: n4, lease: l4 } = await localNs(w4, evicted ? "e9" : "ea");
      await rawTx(w4.ws, ["meta"], (tx) => { tx.objectStore("meta").put(5, "sync:epoch"); });
      const e4 = 5, hub4 = W.hubOf(w4.ws), what = `${kind}, ${evicted ? "then evicted" : "no eviction (control)"}`;
      // (lossy before the wait: five other epochs' claims overflow the tentative map)
      for (const e of [1, 2, 3, 4, 6]) hub4.post({ t: "holder", ns: n4, epoch: e, gen: 1, rev: 0 });
      const c4 = [];
      await w4.mkdir("/r6", { collect: c4 });
      const p4 = await sentWait(w4, n4, e4, c4);
      const unknown = hub4.unknown(n4, e4);
      const newer = l4.gen + 5, older = l4.gen + 4;
      if (kind === "holder") hub4.post({ t: "holder", ns: n4, epoch: e4, gen: newer, rev: 0 });
      else if (kind === "sent") hub4.post({ t: "sent", ns: n4, epoch: e4, gen: newer, seqs: [] });
      else hub4.post({ t: "reset", ns: n4, epoch: e4, gen: newer });
      if (evicted) for (const lead of ["b", "c", "d"]) hub4.post({ t: "lifecycle", ns: `${lead.repeat(16)}:5:${w4.device}`, fromEpoch: 0, toEpoch: 1, kind: "switch" });
      const gone = evicted ? hub4.seen(n4, e4) === 0 : true;
      // (the delayed answer from the older sender, to this wait's own hello)
      hub4.post({ t: "inflight", ns: n4, epoch: e4, gen: older, nonce: p4.nonce, seqs: c4 });
      const pendingAfterOlder = p4.pending();
      // (the newer generation's own answer)
      hub4.post({ t: "inflight", ns: n4, epoch: e4, gen: newer, nonce: p4.nonce, seqs: c4 });
      const r4 = await p4.result();
      check(unknown && gone && p4.nonce !== null && pendingAfterOlder && r4?.sync === "sent" && r4.counts.sent === c4.length, `review3 R6: ${what}: a ${kind} of ${newer} heard while unknown, then the older sender's delayed answer (${older}, the wait's nonce): not counted; the ${newer} answer counts: ` + J({ unknown, evictedFromHub: evicted ? gone : null, pendingAfterOlder, final: r4?.sync ?? null }));
    }
}

// ---- 2c-3: the account connection carries document sync (doc-sync.ts) when given one: connected after a writable
// welcome with the binding's owner, its requests answered to it alone (an answer or a refusal, the ops' sender
// untouched), answered `busy` once the connection is gone, told of the end, connected again on the next welcome
async function docWire() {
  await account();
  const w = await fresh();
  const calls = [];
  let link = null;
  // (`sealed`: it says that it has keys, as an encrypted client asks of one)
  const docs = { sealed: true, connected(l) { calls.push("connected"); link = l; }, disconnected() { calls.push("disconnected"); }, changed(m) { calls.push("changed:" + m.doc); } };
  const c = client(w, { docs });
  check(await until(() => c.status.state === "synced" && link), "docWire: connected, and document sync handed the connection: " + J({ state: c.status.state, calls }));
  check(typeof link?.owner === "string" && link.owner === nsOf(c).split(":")[0], "docWire: …with the binding's account as `owner`: " + J({ owner: link?.owner, ns: nsOf(c) }));
  const id = crypto.randomUUID();
  const r1 = link.reserve(), a1 = await link.ask(r1, { t: "pull", owner: link.owner, doc: id, epoch: 1, after: 0, limit: 10 });
  check(a1.req === r1 && (a1.t === "batches" || a1.t === "error"), "docWire: a document request's answer comes back to it: " + J(a1).slice(0, 200));
  const r2 = link.reserve(), a2 = await link.ask(r2, { t: "pull", owner: link.owner, doc: "not a document", epoch: 1, after: 0 });
  check(r2 > r1 && a2.t === "error" && a2.req === r2, "docWire: a document request's refusal comes back to it too: " + J(a2).slice(0, 200));
  // (an `ack` too, as the protocol has it (§5.8): the client claimed first (doc_claim), then a new document's first
  // batch, one patch, with the claim's fgen and cseq; the ops' sender never sees it (its ack has no ops).  Core's own
  // test server predates claims: only its exact refusal of an unknown message takes the named fallback (the ack routing
  // not exercised), and never with SYNC_REQUIRE_CLAIM=1 (cloud's CI, window.REQUIRE_CLAIM); any other answer, no
  // answer, a malformed claim, or a claim followed by a refused batch fails.  The claim branch counts two checks, the
  // fallback one, so the total shows which branch ran)
  const askT = (r, m) => Promise.race([link.ask(r, m), sleep(5000).then(() => ({ t: "no answer in 5 s" }))]);
  const client1 = "docwire1", doc4 = crypto.randomUUID();
  // (its payload of a sealed slice's form, all a server can check of one (sync-protocol's isSealedSlice): the format, a
  // cekId after its length, a key epoch, then a seal id and a chunk)
  const body = Uint8Array.of(1, 0, 0, 0, 8, ...new TextEncoder().encode("docwire1"), 0, 0, 0, 0, 0, 0, 0, 1, ...crypto.getRandomValues(new Uint8Array(32 + 16 + 20))), pid = Date.now().toString(36).padStart(11, "0") + "_" + client1;
  const b64 = btoa(String.fromCharCode(...body));
  // (the control: a batch without fgen, through this page and the front, is refused (by the front's canonical check),
  // routed to its request, and never forwarded)
  const l0 = await ctl("log");
  const r0 = link.reserve(), a0 = await askT(r0, { t: "batch", owner: link.owner, doc: doc4, epoch: 1, kind: "notebook", patches: [{ cseq: 1, id: pid, parents: [], size: body.length }], body: b64 });
  const l1 = await ctl("log");
  check(a0.t === "error" && a0.req === r0 && a0.code === "invalid" && /^batch fgen/.test(a0.detail?.message ?? "") && l1.fgenRefused === l0.fgenRefused + 1 && l1.batchesUp === l0.batchesUp,
    "docWire: a batch without fgen is refused (invalid, batch fgen), routed to its request, never forwarded (no batch went upstream): " + J({ a: a0, refused: l1.fgenRefused - l0.fgenRefused, up: l1.batchesUp - l0.batchesUp }).slice(0, 200));
  const rc = link.reserve(), ac = await askT(rc, { t: "doc_claim", owner: link.owner, doc: doc4, epoch: 1, client: client1 });
  const claimed = ac.t === "ack" && ac.req === rc && ac.claim?.client === client1 && Number.isSafeInteger(ac.claim?.fgen) && ac.claim.fgen >= 0 && Number.isSafeInteger(ac.claim?.next_cseq) && ac.claim.next_cseq >= 1;
  const legacy = ac.t === "error" && ac.req === rc && ac.code === "invalid" && ac.detail?.message === "unknown message";
  if (claimed || window.REQUIRE_CLAIM || !legacy) {
    check(claimed, "docWire: the client claimed (doc_claim answered with its client, fgen and next_cseq, to its request)" + (window.REQUIRE_CLAIM ? " (SYNC_REQUIRE_CLAIM)" : "") + ": " + J(ac).slice(0, 200));
    const u4 = (await ctl("log")).batchesUp;
    const r4 = link.reserve(), a4 = claimed
      ? await askT(r4, { t: "batch", owner: link.owner, doc: doc4, epoch: 1, kind: "notebook", fgen: { [client1]: ac.claim.fgen }, patches: [{ cseq: ac.claim.next_cseq, id: pid, parents: [], size: body.length }], body: b64 })
      : { t: "not sent: no claim" };
    const u5 = (await ctl("log")).batchesUp;
    check(a4.t === "ack" && a4.req === r4 && c.status.state === "synced" && u5 === u4 + 1, "docWire: …its batch (the claim's fgen and cseq), forwarded once: the document request's `ack` comes back to it (not to the ops' sender): " + J({ a: a4, state: c.status.state, up: u5 - u4 }).slice(0, 200));
  } else check(legacy, "docWire: ack routing not exercised: server has no claim protocol (doc_claim refused as an unknown message, code invalid, routed to its request)");
  const from = await w.lastSeq();
  await w.mkdir("/docwire");
  check(await until(() => settled(w, c)), "docWire: the ops' sender untouched by them: an op sent and decided after: " + J(c.status));
  await everyOnce(w, from, 0, "docWire", c);
  await ctl("closeAll");
  check(await until(() => calls.includes("disconnected")), "docWire: the connection's end told to document sync: " + J(calls));
  const gone = link;
  const a3 = await gone.ask(gone.reserve(), { t: "pull", owner: gone.owner, doc: id, epoch: 1, after: 0 });
  check(a3.t === "error" && a3.code === "busy", "docWire: a request on a connection that's gone is answered `busy` (transient), never sent: " + J(a3));
  check(await until(() => calls.filter((x) => x === "connected").length >= 2 && c.status.state === "synced"), "docWire: connected again on the next welcome: " + J(calls));
  // (CORR-2C3-4: the server's own readonly notice (no req, as cloud's server pushes it when a plan lapses): document
  // sync told the link is gone, and a request on it answered busy, never sent, until a writable welcome)
  const link2 = link, nDisc = calls.filter((x) => x === "disconnected").length;
  const before5 = (await ctl("log")).sent.length;
  await ctl("frame", { frame: { t: "error", code: "readonly", detail: { message: "this account's plan doesn't include sync: read-only", purge_after: Date.now() + 86_400_000 } } });
  check(await until(() => calls.filter((x) => x === "disconnected").length > nDisc, 3000), "docWire: an unasked readonly notice: document sync told the link is gone: " + J(calls));
  const a5 = await Promise.race([link2.ask(link2.reserve(), { t: "pull", owner: link2.owner, doc: id, epoch: 1, after: 0 }), sleep(3000).then(() => ({ t: "no answer in 3 s" }))]);
  // (a marker frame on the same socket, after the answer: the front logs every frame it receives, in order, so once the
  // marker is logged, anything the request sent before it is too; a socket already closed sends nothing at all)
  const ws5 = c.conn?.ws;
  if (ws5?.readyState === WebSocket.OPEN) {
    ws5.send(JSON.stringify({ t: "x_barrier" }));
    check(await until(async () => (await ctl("log")).sent.some((m) => m.t === "x_barrier"), 5000), "docWire: the marker frame reached the front");
  }
  const sent5 = (await ctl("log")).sent.slice(before5).filter((m) => m.t === "pull" || m.t === "batch" || m.t === "doc_claim");
  check(a5.t === "error" && a5.code === "busy" && sent5.length === 0, "docWire: …and a document request after it answered busy, never sent: " + J({ a: a5, sent: sent5.map((m) => m.t) }));
  await stop(c);
}

/** what a client closed by another page's upgrade says (sync-client.ts CLOSED_ELSEWHERE) */
const CLOSED_REASON = "your files were upgraded by a newer Sagebrush page: reload this page to sync";
/** Another page (a newer build) upgrades `w`'s database: its version + 1, opened and closed from this page. */
const upgradeElsewhere = (w) => new Promise((ok, no) => { const r = indexedDB.open(w.ws.name, w.ws.version + 1); r.onsuccess = () => { r.result.close(); ok(); }; r.onerror = () => no(r.error); });
/** `p` settled within `ms`: "ended", "rejected: …", or "hung" */
const settledWithin = (p, ms) => Promise.race([p.then(() => "ended", (e) => "rejected: " + (e?.message ?? e)), sleep(ms).then(() => "hung")]);
const closedOff = (c) => c.status.state === "off" && c.status.reason === CLOSED_REASON;

/** A newer page upgrades the workspace's database while this page's client runs (another tab, a newer build): the
 * database closes here; the client stops itself (sync off, said), its loop ends, and nothing it was doing throws. */
async function closedByUpgrade() {
  await account();
  const w = await fresh();
  const c = client(w);
  check(await until(() => settled(w, c)), "closed by upgrade: synced first");
  await upgradeElsewhere(w);
  check(w.closed === true, "closed by upgrade: the workspace says it was closed by another page");
  // (the socket drops, as a network would: the client must not write to the closed database, nor hang)
  await ctl("closeAll");
  const ended = await settledWithin(c.run, 5000);
  check(ended === "ended" && closedOff(c), "closed by upgrade: the client stopped, its loop ended, the reload said: " + J({ ended, status: c.status }));
  await c.stop();
}
/** The database closed under a running client with no notice (no onClosed: a caller's close()): the socket then
 * drops, so the connection's end can't keep its timer.  Its end is still said and its loop settles (ended or
 * rejected, never waiting for good), and nothing throws unhandled (the runner fails on any page error). */
async function closedUnderClient() {
  await account();
  const w = await fresh();
  const c = client(w);
  check(await until(() => settled(w, c)), "closed under the client: synced first");
  // (settled or rejected, observed from now: its rejection is handled here, so only the client's own can be unhandled)
  const settledAs = c.run.then(() => "ended", (e) => "rejected: " + (e?.message ?? e));
  w.ws.close();
  await ctl("closeAll");
  const ended = await Promise.race([settledAs, sleep(10_000).then(() => "hung")]);
  check(ended !== "hung", "closed under the client: its loop settled, not waiting for good: " + J({ ended, status: c.status }));
  await c.stop();
}
/** The upgrade lands while the connection's end is keeping its retry timer (its write in flight, held here until
 * after the upgrade): the write then completes, and the reload stays the last thing said. */
async function closedDuringRetry() {
  await account();
  const w = await fresh();
  const c = client(w);
  check(await until(() => settled(w, c)), "closed during a retry: synced first");
  let hit, release;
  const inFlight = new Promise((ok) => { hit = ok; }), gate = new Promise((ok) => { release = ok; });
  const put0 = c["metaPut"];
  c["metaPut"] = function (k, v) {
    const p = put0.call(this, k, v);
    if (!/:retry:connect$/.test(k)) return p;
    p.catch(() => {});
    hit();
    return gate.then(() => p);
  };
  await ctl("closeAll");
  check(await settledWithin(inFlight, 5000) === "ended", "closed during a retry: the retry's write in flight, held");
  await upgradeElsewhere(w);
  check(w.closed === true && closedOff(c), "closed during a retry: the reload said at the upgrade: " + J(c.status));
  release();
  const ended = await settledWithin(c.run, 5000);
  check(ended === "ended" && closedOff(c), "closed during a retry: the held write completed after, and the reload is still the last thing said: " + J({ ended, status: c.status }));
  c["metaPut"] = put0;
  await c.stop();
}
/** The upgrade lands while the client is asking who is signed in (its namespace request held here until after the
 * upgrade, then answered 401): the late answer says nothing over the reload. */
async function closedDuringNamespace() {
  await account();
  const w = await fresh();
  let armed = false, hit, release;
  const asked = new Promise((ok) => { hit = ok; }), gate = new Promise((ok) => { release = ok; });
  const c = client(w, { fetch: async (u, init) => {
    if (armed && /\/api\/share\/me$/.test(String(u))) {
      armed = false;
      hit();
      await gate;
      return new Response("{}", { status: 401, headers: { "content-type": "application/json" } });
    }
    return fetch(u, init);
  } });
  check(await until(() => settled(w, c)), "closed during the namespace request: synced first");
  armed = true;
  await ctl("closeAll");
  check(await settledWithin(asked, 10_000) === "ended", "closed during the namespace request: the reconnect's request in flight, held");
  await upgradeElsewhere(w);
  check(w.closed === true && closedOff(c), "closed during the namespace request: the reload said at the upgrade: " + J(c.status));
  release();
  const ended = await settledWithin(c.run, 5000);
  check(ended === "ended" && closedOff(c), "closed during the namespace request: its late 401 said nothing over the reload: " + J({ ended, status: c.status }));
  await c.stop();
}

// ---- e2e PR 5c, its send half: sealed sends.  A fixture key provider (an epoch's keys, a device's Ed25519 key, a view
// of the key chain) stands where the page's key store will; the reference server holds the same chain (/__ctl e2eChain)
const b64u = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand32 = () => crypto.getRandomValues(new Uint8Array(32));
const e2eId = () => {
  const A = "abcdefghijklmnopqrstuvwxyz234567", r = crypto.getRandomValues(new Uint8Array(26));
  return Array.from(r.subarray(0, 25), (x) => A[x & 31]).join("") + "aeimquy4"[r[25] & 7];
};
async function sealedFixture(accountId, auto) {
  if (!auto) {
    // (a case with a chain of its own: before anything was sealed under the account's first one, which no chain replaces)
    if (AUTOS.get(accountId)?.of.size) throw new Error("this account's clients have keys already: account(null) if it syncs in the clear first");
    AUTO = null;
    AUTOS.delete(accountId);
  }
  // (the kit: the sealing module, loaded only here; the workspace's bundle doesn't carry it)
  const kit = await import("./sealkit.js");
  const account = "e2e-" + e2eId();
  const seeds = { 1: rand32() };
  const keys = await kit.deriveEpochKeys(seeds[1], account, 1);
  // (the epochs: epoch 1 from the chain's base; `epoch()` begins the next at a new head (as a device removal does), its
  // keys held by every device of the fixture)
  const keyset = { 1: keys }, epochs = [{ n: 1, at: 5 }];
  // (the key chain, as auth's verified state gives it: heads at absolute positions from `base`, devices with the
  // positions they were added and removed at; every device of the fixture reads the same chain)
  const base = 5;
  const heads = [b64u(rand32())], generation = b64u(rand32());
  const devices = new Map(); // id -> { raw, added, removed, privateKey }
  const server = { get head() { return heads[heads.length - 1]; }, generation };
  const put = () => ctl("e2eChain", { account: accountId, chain: { account, head: server.head, generation, signers: [...devices].filter(([, d]) => d.removed === null).map(([i, d]) => [i, b64u(d.raw)]) } });
  const refreshes = { n: 0 };
  const viewOf = (known) => {
    const position = (h) => { const i = heads.slice(0, known).indexOf(h); return i < 0 ? null : base + i; };
    return {
      head: heads[known - 1], generation, currentEpoch: epochs.filter((e) => e.at <= base + known - 1).at(-1).n, position,
      signerAt: (h, id) => { const p = position(h), d = devices.get(id); return p !== null && d && d.added <= p && (d.removed === null || d.removed > p) ? d.raw : null; },
      epochAt: (h) => { const p = position(h); return p === null ? null : epochs.filter((e) => e.at <= p).at(-1).n; },
      device: (id) => { const d = devices.get(id); return d ? { added: d.added, removed: d.removed } : null; },
    };
  };
  const device = async () => {
    const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    const id = e2eId();
    // (a device added moves the head: added at that new head's position)
    if (devices.size) heads.push(b64u(rand32()));
    devices.set(id, { raw, added: base + heads.length - 1, removed: null });
    await put();
    let known = heads.length;
    return {
      account,
      device: { id, sign: async (b) => new Uint8Array(await crypto.subtle.sign("Ed25519", pair.privateKey, b)) },
      chain: async (refresh) => { if (refresh) { refreshes.n++; known = heads.length; } return viewOf(known); },
      epochKeys: async (n) => keyset[n] ?? null,
    };
  };
  const provider = await device();
  return {
    provider, kit, refreshes, server, device,
    // (a device of the fixture for a frame's page (pageOver): its own sealing module, every byte array its own realm's)
    inFrame: async (p, win) => {
      const its = (b) => (b ? new win.Uint8Array(b) : b), k = await win.eval(`import("/sealkit.js")`);
      return { kit: k, keys: {
        account,
        device: { id: p.device.id, sign: async (b) => its(await p.device.sign(new Uint8Array(b))) },
        chain: async (r) => { const v = await p.chain(r); return { ...v, signerAt: (h, id) => its(v.signerAt(h, id)) }; },
        epochKeys: async (n) => (seeds[n] ? k.deriveEpochKeys(its(seeds[n]), account, n) : null),
      } };
    },
    move: async () => { heads.push(b64u(rand32())); await put(); },
    epoch: async () => {
      heads.push(b64u(rand32()));
      const n = epochs.at(-1).n + 1;
      seeds[n] = rand32();
      keyset[n] = await kit.deriveEpochKeys(seeds[n], account, n);
      epochs.push({ n, at: base + heads.length - 1 });
      await put();
      return n;
    },
    remove: async (p) => { heads.push(b64u(rand32())); devices.get(p.device.id).removed = base + heads.length - 1; await put(); },
  };
}
const sealedSends = (log) => log.sent.filter((m) => m.t === "sops");
const itemsOf = (sends) => sends.flatMap((m) => m.json.map((j) => JSON.parse(j)));

// An end-to-end client never connects notebooks' sync made without keys: it would send their patches unsealed. A
// plaintext client connects one as before, and an end-to-end client connects a keyed one.
async function sealedDocsRefused() {
  const id = await account();
  const f = await sealedFixture(id);
  // (a DocSync whose connection is counted: the one place it could begin sending patches)
  const spied = (keys) => {
    const ds = new W.DocSync(keys ? { keys } : {});
    const was = ds.connected.bind(ds);
    ds.connects = 0;
    ds.connected = (x) => { ds.connects++; return was(x); };
    return ds;
  };
  const keys = { account: f.provider.account, current: async () => { throw new Error("no patch is sealed in this case"); }, find: async () => null };
  for (const [what, e2e, docKeys, want] of [
    ["an end-to-end client given a DocSync without keys", true, null, 0],
    ["a plaintext client given a DocSync without keys", false, null, 1],
    ["an end-to-end client given a keyed DocSync", true, keys, 1],
  ]) {
    const w = await fresh();
    const ds = spied(docKeys);
    const c = client(w, { docs: ds, ...(e2e ? { e2e: { keys: f.provider, kit: f.kit } } : {}) });
    check(await until(() => settled(w, c)), `sealed docs: ${what}: synced`);
    await sleep(300);
    check(ds.connects === want && c.stats.docsRefused === (want ? 0 : 1) && ds.sealed === !!docKeys,
      `sealed docs: ${what}: ${want ? "connected" : "never connected (no patch can go), the refusal counted"}: ` + J({ connects: ds.connects, refused: c.stats.docsRefused, sealed: ds.sealed }));
    await stop(c);
  }
}
// (an end-to-end DocSync's frames, an allowlist: presence, or any frame not listed, is never sent, so nothing reaches the
// link; an answer of any other kind is dropped, unread. A plaintext DocSync is as it was. The SEC ruling on presence,
// P1 and P2)
async function sealedDocFrames() {
  const keys = { account: "a".repeat(64), current: async () => { throw new Error("no patch is sealed in this case"); }, find: async () => null };
  const link = (answer) => { const sent = []; return { sent, owner: "b".repeat(64), reserve: () => sent.length + 1, ask: async (req, m) => { sent.push(m.t); return answer(m); } }; };
  const sealed = new W.DocSync({ keys }), plain = new W.DocSync({});
  const l1 = link(() => ({ t: "ack" }));
  const p1 = await sealed["ask"](l1, 1, { t: "presence", state: { cursor: [1, 2], text: "a selection's words" } });
  const p2 = await sealed["ask"](l1, 2, { t: "doc_hello", name: "anything not listed" });
  check(p1.t === "error" && p1.code === "invalid" && p2.t === "error" && l1.sent.length === 0, "sealed doc frames: presence, or any frame not listed, is never sent by an end-to-end DocSync (nothing reaches the link): " + J({ p1, p2, sent: l1.sent }));
  const kinds = [];
  for (const t of ["doc_claim", "batch", "pull"]) kinds.push((await sealed["ask"](l1, 3, { t })).t);
  check(J(l1.sent) === J(["doc_claim", "batch", "pull"]) && kinds.every((k) => k === "ack"), "sealed doc frames: its claims, batches and pulls go as before: " + J({ sent: l1.sent, kinds }));
  const l2 = link(() => ({ t: "presence", state: { cursor: [9, 9], label: "injected" } }));
  const a2 = await sealed["ask"](l2, 4, { t: "pull" });
  check(a2.t === "error" && a2.code === "invalid" && a2.state === undefined, "sealed doc frames: an answer that is presence (or any kind not listed) is dropped, unread: " + J(a2));
  const l3 = link(() => ({ t: "presence", state: { cursor: [9, 9] } }));
  const p3 = await plain["ask"](l3, 5, { t: "presence", state: { cursor: [1, 2] } });
  check(J(l3.sent) === J(["presence"]) && p3.t === "presence", "sealed doc frames: a plaintext DocSync is unchanged (the control): " + J({ sent: l3.sent, p3 }));
  // (and a presence frame pushed on a sealed client's account connection: dropped by the dispatcher, with no effect on
  // the connection, the notebooks' sync or what the page shows)
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  const ds = new W.DocSync({ keys: { ...keys, account: f.provider.account } });
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit }, docs: ds });
  check(await until(() => settled(w, c)), "sealed doc frames: a sealed client synced");
  const before = J({ connects: c.stats.connects, state: c.status.state, ns: c.status.ns, waiting: c.status.waiting, events: ds.events.length, stopped: ds.stopped.size });
  const sent = await ctl("frame", { frame: { t: "presence", doc: "d0c5d0c5d0c5", state: { cursor: [3, 4], label: "pushed in the clear" } } });
  await sleep(500);
  const after = J({ connects: c.stats.connects, state: c.status.state, ns: c.status.ns, waiting: c.status.waiting, events: ds.events.length, stopped: ds.stopped.size });
  check(sent.sent >= 1 && after === before && c.debug().halted === undefined, "sealed doc frames: a presence frame pushed on a sealed client's account connection is dropped, with no effect: " + J({ sent, before, after }));
  await stop(c);
}
/** An account's files synced in the clear by `n` browsers (each `make(w, i)`), which then stop, each with `offline` changes
 * not sent; then the account's key chain starts, as the server does it (what is in the clear is served no more). Each is
 * marked as this build finds an earlier one's browser. */
async function plainThenKeys(n, make, offline) {
  const id = await account(null), ws = [];
  for (let i = 0; i < n; i++) {
    const w = await fresh(), c = viewClient(w, PLAIN);
    check(await until(() => settled(w, c)), `plain then keys: browser ${i} synced`);
    await make(w, i);
    check(await until(() => settled(w, c), 15_000), `plain then keys: browser ${i}'s files sent in the clear`);
    await stop(c);
    await offline?.(w, i);
    await metaPutRaw(w.ws, W.PROTO_KEY, W.PROTO_UNSEALED);
    ws.push({ w, ns: nsOf(c), dseq: await metaGet(w.ws, `sync:${nsOf(c)}:dseq`) });
  }
  const f = await sealedFixture(id);
  return { f, ws, e2e: (keys) => ({ e2e: { keys, kit: f.kit } }) };
}
// (a site with encrypted sync, as its key chain's route says)
const encryptsHere = async (u, i) => (String(u).includes("/api/sync/v1/e2e/chain") ? Response.json({ account: "e2e-a", entries: [] }) : fetch(u, i));
// (what the page does as it starts, before any client)
const clearedBy = async (w) => { const o = new W.SyncOwner(w, { origin: location.origin, fetch: encryptsHere }); const d = await o.checkOld(); await o.suspend?.(); return d; };
/** The data files of `w` that aren't in Trash, each path with its text. */
const filesHere = async (w) => Object.fromEntries(Object.entries(await filesOf(w)).filter(([p]) => !p.startsWith("/Trash/")));
// Files synced in the clear go again, sealed, once the account has its keys: the same namespace, whose index and
// confirmed state say the server has them, starts over; the device's next number goes on from the last; what was not
// sent goes as part of it. Without the start over (the control), another device never gets one of them.
async function keysOverPlain() {
  for (const over of [true, false]) {
    const what = `keys over plain${over ? "" : " (control: not started over)"}`;
    const { f, ws: [{ w, ns, dseq }], e2e } = await plainThenKeys(1,
      async (w) => { await w.mkdir("/d"); await w.create("/d/a.txt", { content: "a, sent" }); await w.create("/b.txt", { content: "b, sent" }); },
      async (w) => { await w.write("/b.txt", "b, edited offline"); await w.create("/c.txt", { content: "c, made offline" }); });
    const want = { "/d/a.txt": "a, sent", "/b.txt": "b, edited offline", "/c.txt": "c, made offline" };
    if (over) {
      const d = await clearedBy(w);
      check(d.old === false && (await outbox(w)) === 0 && (await metaGet(w.ws, `sync:${ns}:dseq`)) === dseq, `${what}: cleared by itself, the device's next number kept: ` + J([d, dseq]));
    }
    else await metaPutRaw(w.ws, W.PROTO_KEY, W.PROTO);
    await ctl("log", { reset: true });
    const c = viewClient(w, e2e(f.provider));
    const done = await until(() => settled(w, c), over ? 15_000 : 4000);
    const log = await ctl("log"), items = itemsOf(sealedSends(log));
    const w2 = await fresh(), c2 = viewClient(w2, e2e(await f.device()));
    const got = await until(async () => J(Object.entries(await filesHere(w2)).sort()) === J(Object.entries(want).sort()), over ? 15_000 : 4000);
    if (over) {
      check(done && nsOf(c) === ns && log.sent.every((m) => m.t !== "ops") && items.length >= 4 && items.every((o) => o.dseq >= dseq), `${what}: the same namespace, everything sent again, sealed, its numbers past the last ones: ` + J({ status: c.status, dseqs: items.map((o) => o.dseq), dseq }));
      check(got, `${what}: another device has every file, with the offline edits: ` + J(await filesHere(w2)));
      check(J(Object.entries(await filesHere(w)).sort()) === J(Object.entries(want).sort()), `${what}: this browser's files as they were: ` + J(await filesHere(w)));
      // (once only: a browser already sealed isn't cleared again)
      const cur = J(await metaGet(w.ws, "sync:current")), again = await clearedBy(w);
      check(again.old === false && !again.unsealed && J(await metaGet(w.ws, "sync:current")) === cur && (await metaGet(w.ws, `sync:${ns}:cursor`)) > 0, `${what}: looked at again: nothing cleared: ` + J(again));
    } else check(!got, `${what}: another device lacks files: ` + J(await filesHere(w2)));
    await stop(c);
    await stop(c2);
  }
}
// Two browsers that both hold the files from before start over: files that are equal are one file, with no copy; a file
// changed on both keeps both texts, on both.
async function keysOverPlainTwo() {
  const what = "keys over plain, two browsers";
  const { f, ws, e2e } = await plainThenKeys(2,
    async (w, i) => { if (i === 0) { await w.create("/same.txt", { content: "the same" }); await w.create("/both.txt", { content: "first" }); await w.mkdir("/dir"); await w.create("/dir/in.txt", { content: "inside" }); } else await until(async () => { const l = await filesHere(w); return l["/dir/in.txt"] === "inside" && l["/both.txt"] === "first" && l["/same.txt"] === "the same"; }, 15_000); },
    async (w, i) => { await w.write("/both.txt", i ? "changed on two" : "changed on one"); });
  for (const { w } of ws) await clearedBy(w);
  const cs = [viewClient(ws[0].w, e2e(f.provider)), viewClient(ws[1].w, e2e(await f.device()))];
  const is = (x) => Object.keys(x).length === 4 && x["/same.txt"] === "the same" && x["/dir/in.txt"] === "inside" && Object.entries(x).filter(([p]) => p.startsWith("/both")).map(([, t]) => t).sort().join() === "changed on one,changed on two";
  await ctl("set", { set: { serverNotices: true } });
  const ok = await until(async () => is(await filesHere(ws[0].w)) && is(await filesHere(ws[1].w)), 20_000);
  const [x, y] = [await filesHere(ws[0].w), await filesHere(ws[1].w)];
  check(ok && J(Object.entries(x).sort()) === J(Object.entries(y).sort()), `${what}: the equal files once, both texts of the one changed on both: ` + J([x, y, cs.map((c) => c.status)]));
  await ctl("set", { set: { serverNotices: false } });
  for (const c of cs) await stop(c);
}
// Changes made here into numbered records and never sent (their file's bytes were still on the way) are forgotten as the
// browser starts over, and their files go again: the server, which takes a device's numbers one after the other, still
// waits for the first of them.
async function keysOverPlainUnsent() {
  const what = "keys over plain, records never sent";
  let held = 0;
  const { f, ws: [{ w, ns, dseq }], e2e } = await plainThenKeys(1, async (w) => { await w.create("/a.txt", { content: "a" }); }, async (w) => {
    await ctl("set", { set: { holdPut: true } });
    const c = viewClient(w);
    await w.write("/a.txt", "a, edited");
    await w.create("/b.txt", { content: "b" });
    await until(async () => (held = await outbox(w)) >= 2, 10_000);
    await stop(c);
    await ctl("set", { set: { holdPut: false } });
    await ctl("release");
  });
  const d = await clearedBy(w), c = viewClient(w, e2e(f.provider)), done = await until(() => settled(w, c), 15_000);
  const w2 = await fresh(), c2 = viewClient(w2, e2e(await f.device())), want = { "/a.txt": "a, edited", "/b.txt": "b" };
  const got = await until(async () => J(await filesHere(w2)) === J(want), 15_000);
  check(held >= 2 && d.old === false && done && nsOf(c) === ns && got, `${what}: they go again, and another device has them: ` + J([held, dseq, c.status, await filesHere(w2)]));
  await stop(c2);
  await stop(c);
}
// Started over with numbers given to changes that never went up: a write that comes to nothing, as another device's took its
// place and no name for the copy fits, is this browser's all the same (its number is one of those), and its text is kept.
async function keysOverPlainNoCopy() {
  const what = "keys over plain, no name for a conflict's copy", p = "/x." + "e".repeat(240);
  let held = 0;
  const { f, ws, e2e } = await plainThenKeys(2,
    async (w, i) => { if (i === 0) await w.create(p, { content: "init" }); else await until(async () => (await filesHere(w))[p] === "init", 15_000); },
    async (w, i) => {
      if (!i) return w.write(p, "one's own");
      await ctl("set", { set: { holdPut: true } });
      const c = viewClient(w);
      for (const t of ["x", "y", "z"]) await w.create(`/${t}.txt`, { content: t });
      await until(async () => (held = await outbox(w)) >= 3, 10_000);
      await stop(c);
      await ctl("set", { set: { holdPut: false } });
      await ctl("release");
      // (gone again, so the write has the first number)
      for (const t of ["x", "y", "z"]) await w.remove(`/${t}.txt`);
      await w.emptyTrash();
      await w.write(p, "two's own");
    });
  await ctl("set", { set: { serverNotices: true } });
  for (const { w } of ws) await clearedBy(w);
  const a = viewClient(ws[0].w, e2e(f.provider));
  check(held >= 3 && (await until(() => settled(ws[0].w, a), 15_000)), `${what}: (the first is up; the other had ${held} changes numbered and not sent)`);
  const b = viewClient(ws[1].w, e2e(await f.device())), texts = async (w) => Object.entries(await filesHere(w)).filter(([, t]) => t.endsWith("own")).map(([q, t]) => [q === p, t]).sort((x, y) => y[0] - x[0]);
  const ok = await until(async () => J(await texts(ws[0].w)) === J([[true, "one's own"], [false, "two's own"]]) && J(await texts(ws[1].w)) === J(await texts(ws[0].w)), 15_000);
  check(ok, `${what}: both texts, on both: ` + J([await texts(ws[0].w), await texts(ws[1].w), b.status]));
  await ctl("set", { set: { serverNotices: false } });
  await stop(a);
  await stop(b);
}
// Two browsers start over, one of them out of date: a text the other one had before its own is that text's older version, so
// the newer one takes the name back.  The one out of date can't know that its own is older: beside the newer one, if that is first.
async function keysOverPlainOlder() {
  for (const newerFirst of [false, true]) {
    const what = `keys over plain, one browser out of date, ${newerFirst ? "the other" : "it"} first`, id = await account(null);
    await ctl("set", { set: { serverNotices: true } });
    const a = await fresh(), b = await fresh();
    let ca = viewClient(a), cb = viewClient(b);
    await a.create("/f.txt", { content: "older" });
    check(await until(async () => (await settled(a, ca)) && (await filesHere(b))["/f.txt"] === "older", 15_000), `${what}: (on both)`);
    await stop(cb);
    await a.write("/f.txt", "newer");
    check(await until(() => settled(a, ca), 15_000), `${what}: (the newer one from one of them, unseen by the other)`);
    await stop(ca);
    for (const w of [a, b]) { await metaPutRaw(w.ws, W.PROTO_KEY, W.PROTO_UNSEALED); await clearedBy(w); }
    const f = await sealedFixture(id), on = (w, keys) => viewClient(w, { e2e: { keys, kit: f.kit } }), pb = await f.device(), order = newerFirst ? [a, b] : [b, a], cs = [];
    for (const [i, w] of order.entries()) { cs.push(on(w, i ? pb : f.provider)); await until(() => settled(w, cs[i]), 15_000); }
    const files = async () => J([await filesHere(a), await filesHere(b)]);
    // (an older text may as well have been put back there since: both are kept)
    check(await until(async () => { const [x, y] = JSON.parse(await files()); return J(x) === J(y) && J(Object.values(x).sort()) === J(["newer", "older"]) && x["/f.txt"] === (newerFirst ? "newer" : "older"); }, 10_000), `${what}: both texts are kept, the first one under the name: ` + (await files()));
    await ctl("set", { set: { serverNotices: false } });
    for (const c of cs) await stop(c);
  }
}
/** Sync turned off here, files changed, and sync turned on again, with another device's changes to the same files read in
 * between: nothing of either is lost, whatever comes first. `n` files changed, `more` folders made before them; `pageFirst`:
 * the server's log read before any change of this browser's is looked at. Twice over. */
async function offThenOn(n, pageFirst, more = 0) {
  const what = `off, ${n + more} changed, on again${pageFirst ? ", the log read first" : ""}`, f = await sealedFixture(await account()), was = { ...W.OUTBOX };
  await ctl("set", { set: { serverNotices: true } });
  const a = await fresh(), b = await fresh(), on = (w, keys) => viewClient(w, { e2e: { keys, kit: f.kit } }), pb = await f.device();
  const names = [...Array(n).keys()].map((i) => `/f${i}.txt`), ofB = async () => filesHere(b);
  try {
    for (const p of names) await a.create(p, { content: "first " + p });
    for (const r of [1, 2]) await a.create(`/gone${r}.txt`, { content: "first" });
    let ca = on(a, f.provider), cb = on(b, pb);
    check(await until(async () => (await settled(a, ca)) && (await settled(b, cb)) && Object.values(await ofB()).filter((t) => t?.startsWith("first")).length === n + 2, 90_000), `${what}: (on both)`);
    for (const r of [1, 2]) {
      await stop(cb);
      await W.syncOffIf(b);
      for (let i = 0; i < more; i++) await b.mkdir(`/round ${r}, ${"a long name ".repeat(15)}${i}`);
      for (const p of names) await b.write(p, `mine ${r} ${p}`);
      await b.write(`/gone${r}.txt`, `mine ${r}, deleted there`);
      for (const p of names) await a.write(p, `theirs ${r} ${p}`);
      await a.remove(`/gone${r}.txt`);
      await a.emptyTrash();
      check(await until(() => settled(a, ca), 90_000), `${what}, round ${r}: (the other device's changes are up)`);
      if (pageFirst) W.OUTBOX.maxRecords = 0;
      const ns = nsOf(ca).replace(a.device, b.device), read = async () => (await metaGet(b.ws, `sync:${ns}:cursor`)) ?? 0, head = (await serverOps(a)).all.at(-1).seq;
      cb = on(b, pb);
      if (pageFirst) {
        check(await until(async () => (await read()) >= head, 60_000), `${what}, round ${r}: (its log read to the end, nothing sent yet)`);
        // (the one deleted for good there is in Trash here, with its text, until this change of it has gone up)
        const now = await ofB(), kept = Object.values(await filesOf(b));
        check(names.every((p) => now[p] === `mine ${r} ${p}`) && kept.includes(`mine ${r}, deleted there`), `${what}, round ${r}: the log read: what was changed here is as it was: ` + J(names.filter((p) => now[p] !== `mine ${r} ${p}`).slice(0, 3).map((p) => [p, now[p]])));
        W.OUTBOX.maxRecords = was.maxRecords;
        await b.create(`/kick${r}.txt`, { content: "kick" });
      }
      const want = [...names.flatMap((p) => [`mine ${r} ${p}`, `theirs ${r} ${p}`]), `mine ${r}, deleted there`];
      const lacks = async (w) => { const t = new Set(Object.values(await filesHere(w))); return want.filter((x) => !t.has(x)); };
      const ok = await until(async () => (await settled(b, cb)) && (await settled(a, ca)) && !(await lacks(a)).length && !(await lacks(b)).length, 120_000);
      const [la, lb] = [await lacks(a), await lacks(b)];
      check(ok, `${what}, round ${r}: both texts of every file are there, on both devices: ` + J({ other: [la.length, la.slice(0, 3)], here: [lb.length, lb.slice(0, 3)], status: [ca.status.state, cb.status] }));
    }
    await stop(ca);
    await stop(cb);
  } finally {
    Object.assign(W.OUTBOX, was);
    await ctl("set", { set: { serverNotices: false } });
  }
}
async function offThenOnOne() { await offThenOn(1, false); await offThenOn(1, true); }
// (more than the outbox takes at once: the files changed last are looked at only once the server has answered)
async function offThenOnMany() { await offThenOn(20, false, 1200); }
async function offThenOnManyRead() { await offThenOn(20, true, 1200); }
// …and however it is turned on again: what was changed here is noted before anything of the server's is applied, and the
// newest text here is the one that counts.
async function offThenOnWays() {
  const ways = ["it may only read", "stopped between two pages", "changed again between two pages, here", "changed again between two pages, in another tab", "the clock set back",
    "not noted, sync on, the lease taken", "not noted, sync on, the lease renewed"];
  for (const way of ways) {
    const what = `off, changed, on again, ${way}`, f = await sealedFixture(await account()), was = { ...W.SINCE }, realNow = Date.now;
    await ctl("set", { set: { serverNotices: true } });
    const nm = names(), a = await fresh(), b = await fresh(nm), on = (w, keys) => viewClient(w, { e2e: { keys, kit: f.kit } }), pb = await f.device();
    const paths = [...Array(5).keys()].map((i) => `/f${i}.txt`);
    let ca, cb;
    try {
      for (const p of paths) await a.create(p, { content: "first " + p });
      ca = on(a, f.provider);
      cb = on(b, pb);
      check(await until(async () => (await settled(a, ca)) && (await settled(b, cb)) && Object.values(await filesHere(b)).filter((t) => t?.startsWith("first")).length === 5, 30_000), `${what}: (on both)`);
      const ns = nsOf(cb), read = async () => (await metaGet(b.ws, `sync:${ns}:cursor`)) ?? 0, mine = Object.fromEntries(paths.map((p) => [p, "mine " + p]));
      await stop(cb);
      const live = way.startsWith("not noted");
      if (!live) await W.syncOffIf(b);
      if (way === "the clock set back") Date.now = () => realNow() - 30 * 864e5;
      for (const p of paths) await b.write(p, mine[p]);
      Date.now = realNow;
      // (as a change by a page that doesn't note them)
      if (live) for (const p of paths) {
        const id = (await b.stat(p)).fid, tx = b.ws.transaction("pending", "readwrite"), st = tx.objectStore("pending"), g = st.get(id);
        g.onsuccess = () => { if (g.result) { const { latest, ...x } = g.result; st.put(x); } };
        await new Promise((yes, no) => { tx.oncomplete = yes; tx.onabort = () => no(tx.error); });
      }
      for (const p of paths) await a.write(p, "theirs " + p);
      check(await until(() => settled(a, ca), 30_000), `${what}: (the other device's changes are up)`);
      const head = (await serverOps(a)).all.at(-1).seq, had = await read();
      // (a page of the server's before anything here is sent: nothing goes up until this is lifted)
      const max = W.OUTBOX.maxRecords;
      W.OUTBOX.maxRecords = 0;
      try {
        if (way.includes("two pages")) W.SINCE.page = 2;
        let between = 0;
        if (way.startsWith("stopped")) {
          W.SINCE.between = async () => { if (++between === 2) throw new Error("closed (a test's)"); };
          const e = await caught(W.switchToIf(b, ns)), cur = await metaGet(b.ws, "sync:current");
          check(/closed/.test(e?.message ?? "") && cur.off === true && (await read()) === had && J(await filesHere(b)) === J(mine), `${what}: still off, nothing of the server's here: ` + J([String(e), cur, await filesHere(b)]));
          W.SINCE.between = undefined;
        }
        if (way.startsWith("changed again")) {
          const other = way.endsWith("tab") ? await W.Workspace.open(nm) : b;
          W.SINCE.between = async () => {
            if (++between !== 2) return;
            // (one noted already, and one not yet)
            for (const p of ["/f0.txt", "/f4.txt"]) await other.write(p, (mine[p] = "mine, later " + p));
          };
        }
        if (way.endsWith("renewed")) {
          const l = await W.renewLease(b, ns, (await metaGet(b.ws, "sync:epoch")) ?? 0);
          check(l.ns === ns, `${what}: (renewed)`);
        }
        if (way === "it may only read") await ctl("set", { set: { rewriteWelcome: { state: "readonly" } } });
        cb = on(b, pb);
        check(await until(async () => (await read()) >= head, 30_000), `${what}: (its log read to the end, nothing sent yet) ` + J(cb.status));
        await sleep(300);
        const now = await filesHere(b);
        check(paths.every((p) => now[p] === mine[p]), `${what}: the log read: what was changed here is as it was: ` + J(now));
        if (way.startsWith("changed again")) check(between >= 2, `${what}: (changed between pages) ` + between);
        if (way === "it may only read") {
          check(cb.status.state === "paused" && cb.status.reason === "read-only", `${what}: says so: ` + J(cb.status));
          await ctl("closeAll");
        }
      } finally {
        W.OUTBOX.maxRecords = max;
      }
      await b.create("/kick.txt", { content: "kick" });
      const want = [...Object.values(mine), ...paths.map((p) => "theirs " + p)], lacks = async (w) => { const t = new Set(Object.values(await filesHere(w))); return want.filter((x) => !t.has(x)); };
      const ok = await until(async () => (await settled(b, cb)) && (await settled(a, ca)) && !(await lacks(a)).length && !(await lacks(b)).length, 40_000);
      check(ok, `${what}: both texts of every file are there, on both devices: ` + J([await lacks(a), await lacks(b), ca.status.state, cb.status]));
    } finally {
      Date.now = realNow;
      W.SINCE.between = undefined;
      Object.assign(W.SINCE, was);
      await ctl("set", { set: { serverNotices: false, rewriteWelcome: null } });
      if (ca) await stop(ca);
      if (cb) await stop(cb);
    }
  }
}
// …and with a large folder's move from the other device under way here, turned off before one of its steps
async function offThenOnMove(phase) {
  const what = `off before a move's step "${phase}", changed, on again`, was = { ...W.D11 }, f = await sealedFixture(await account());
  W.configureD11({ ...W.D11, chunk: 10, page: 10, planPage: 100, validatePage: 10 });
  await ctl("set", { set: { serverNotices: true } });
  const a = await fresh(), b = await fresh(), on = (w, keys) => viewClient(w, { e2e: { keys, kit: f.kit } }), pb = await f.device();
  let ca = on(a, f.provider), cb = on(b, pb), at = null;
  try {
    await a.mkdir("/big");
    for (let i = 0; i < 25; i++) await a.create(`/big/${i}.txt`, { content: "f" + i });
    check(await until(async () => (await settled(a, ca)) && (await settled(b, cb)) && Object.values(await filesHere(b)).filter((t) => /^f\d+$/.test(t ?? "")).length === 25, 30_000), `${what}: (on both)`);
    // (the move and an edit in the folder come here: the move is read and not applied yet, the edit follows it.  The other
    // device's client is stopped: the steps are then this browser's alone)
    const key = `sync:${nsOf(cb)}:cursor`;
    await stop(cb);
    await a.rename("/big", "/moved");
    await a.write("/moved/3.txt", "theirs");
    await until(() => settled(a, ca), 30_000);
    await stop(ca);
    const move = (await serverOps(a)).all.at(-2).seq;
    W.setConfirmedCut(() => { throw new Error("held (test)"); });
    cb = on(b, pb);
    check(await until(async () => (await metaGet(b.ws, key)) >= move, 30_000), `${what}: (the move read)`);
    await stop(cb);
    W.REPLAY.before = async (p) => {
      if (p !== phase) return;
      W.REPLAY.before = null;
      await W.syncOffIf(b);
      // (a page's client doesn't take sync up again once it is off (renewLease); one made here by itself would)
      cb.stop().catch(() => {});
      const e = (await b.list("/", { recursive: true })).find((x) => x.path.endsWith("/3.txt"));
      // (refused while the move is being planned: another file, then)
      try { await b.write(e.path, "mine"); at = e.path; return; } catch (err) { if (err?.code !== "busy") throw err; }
      await b.create("/other.txt", { content: "mine" });
      at = "/other.txt";
    };
    W.setConfirmedCut(null);
    cb = on(b, pb);
    // (turned off as it connects: its client ends, as the page's owner has it)
    cb.run = cb.run.catch((e) => { if (!(e instanceof W.Fenced)) throw e; });
    check(await until(() => at, 30_000), `${what}: (turned off, and changed) ` + J([at, cb.status]));
    await stop(cb);
    check((await filesHere(b))[at] === "mine", `${what}: here as it was changed: ` + J(at));
    // (the rest of the log read before anything here is sent: the move's steps to their end, and the edit after it)
    const max = W.OUTBOX.maxRecords;
    W.OUTBOX.maxRecords = 0;
    try {
      cb = on(b, pb);
      check(await until(async () => (await metaGet(b.ws, key)) > move && !(await W.replayOf(b, nsOf(cb))), 30_000), `${what}: (the rest read, nothing sent yet) ` + J(cb.status));
      // (…and what it had to download)
      await sleep(500);
      const now = await filesHere(b);
      check(Object.values(now).includes("mine") && Object.keys(now).filter((p) => p.startsWith("/moved/")).length >= 24, `${what}: the rest read: what was changed here is as it was: ` + J([at, Object.entries(now).filter(([, t]) => !/^f\d+$/.test(t ?? ""))]));
    } finally {
      W.OUTBOX.maxRecords = max;
    }
    await b.create("/kick.txt", { content: "kick" });
    ca = on(a, f.provider);
    const texts = async (w) => Object.entries(await filesHere(w)).filter(([, t]) => t === "mine" || t === "theirs").map(([p, t]) => p + ": " + t).sort();
    const whole = async (w) => (await texts(w)).length === 2 && Object.keys(await filesHere(w)).filter((p) => p.startsWith("/moved/")).length >= 25;
    const ok = await until(async () => (await settled(b, cb)) && (await settled(a, ca)) && (await whole(a)) && (await whole(b)) && J(await texts(a)) === J(await texts(b)), 40_000);
    check(ok, `${what}: both texts there, on both devices, the folder whole: ` + J([at, await texts(a), await texts(b), Object.keys(await filesHere(b)).length, ca.status.state, cb.status]));
  } finally {
    W.REPLAY.before = null;
    W.setConfirmedCut(null);
    W.configureD11(was);
    await ctl("set", { set: { serverNotices: false } });
    await stop(ca);
    await stop(cb);
  }
}
async function offMovePass() { await offThenOnMove("pass"); }
async function offMoveClose() { await offThenOnMove("close"); }
async function offMoveValidate() { await offThenOnMove("validate"); }
async function offMoveSweep() { await offThenOnMove("sweep"); }
async function offMovePlace() { await offThenOnMove("place"); }
// Two browsers read the same file; then, apart, one changes it and the other puts back an earlier text of it. Started over,
// by itself or by the person's own reset, both texts are kept, whichever comes first: that the one was here once says nothing.
// (The control: one only changed on one of them is one file, with no copy.)
async function keysOverPlainPutBack() {
  for (const [how, back, firstB] of [["by itself", true, true], ["reset by hand", true, true], ["by itself", true, false], ["by itself", false, true], ["reset by hand", false, true]]) {
    const what = `keys over plain, ${back ? "an earlier text put back on one" : "(control) changed on one only"}, ${how}, ${firstB ? "it" : "the other"} first`, id = await account(null);
    await ctl("set", { set: { serverNotices: true } });
    const a = await fresh(), b = await fresh();
    const ca = viewClient(a), cb = viewClient(b);
    await a.create("/f.txt", { content: "initial" });
    check(await until(async () => (await settled(a, ca)) && (await filesHere(b))["/f.txt"] === "initial", 15_000), `${what}: (on both)`);
    await a.write("/f.txt", "shared");
    check(await until(async () => (await settled(a, ca)) && (await filesHere(b))["/f.txt"] === "shared", 15_000), `${what}: (changed, on both)`);
    await stop(ca);
    await stop(cb);
    await a.write("/f.txt", "new edit, first");
    await a.write("/f.txt", "new edit");
    if (back) await b.write("/f.txt", "initial");
    for (const w of [a, b]) {
      if (how === "by itself") { await metaPutRaw(w.ws, W.PROTO_KEY, W.PROTO_UNSEALED); await clearedBy(w); }
      else await W.resetSyncHere(w);
    }
    const f = await sealedFixture(id), on = (w, keys) => viewClient(w, { e2e: { keys, kit: f.kit } }), pb = await f.device(), c = await fresh(), cs = [];
    for (const w of [...(firstB ? [b, a] : [a, b]), c]) { cs.push(on(w, w === a ? f.provider : w === b ? pb : await f.device())); const x = cs.at(-1); await until(() => settled(w, x), 15_000); }
    const all = async () => Promise.all([a, b, c].map((w) => filesHere(w))), want = J(back ? ["initial", "new edit"] : ["new edit"]);
    const ok = await until(async () => (await all()).every((x) => J(Object.values(x).sort()) === want), 15_000), got = await all();
    check(ok && got.every((x) => J(Object.entries(x).sort()) === J(Object.entries(got[0]).sort())), `${what}: ${back ? "both texts" : "the change alone"}, the same on three devices: ` + J(got));
    await ctl("set", { set: { serverNotices: false } });
    for (const x of cs) await stop(x);
  }
}
// (started over with a change that still waits here, the other device's newer text of the file read already: the change was
// made from the text before that, so both are kept, wherever the change waits and whichever browser is first; with no newer
// text there is one file)
async function keysOverPlainWaiting() {
  const want2 = ["mine", "sent", "theirs"];
  for (const [how, by, theirs, firstB] of [
    ["may only read", "by itself", true, false], ["may only read", "reset by hand", true, false], ["may only read", "by itself", true, true],
    ["nothing looked at yet", "by itself", true, false], ["waits to be sent", "by itself", true, false], ["waits to be sent, changed again", "reset by hand", true, false],
    ["waits to be sent, changed again", "by itself", false, false], ["may only read", "reset by hand", false, false],
  ]) {
    const what = `keys over plain, a change that waits (${how})${theirs ? ", a newer text read" : ", (control) nothing newer"}, ${by}, ${firstB ? "it" : "the other"} first`, id = await account(null), max = W.OUTBOX.maxRecords;
    const a = await fresh(), b = await fresh();
    await ctl("set", { set: { serverNotices: true } });
    const ca = viewClient(a), cs = [];
    let cb = viewClient(b);
    try {
      await a.create("/f.txt", { content: "shared" });
      check(await until(async () => (await settled(a, ca)) && (await filesHere(b))["/f.txt"] === "shared" && (await settled(b, cb)), 15_000), `${what}: (on both)`);
      await b.create("/sent.txt", { content: "sent" });
      check(await until(async () => (await settled(b, cb)) && (await filesHere(a))["/sent.txt"] === "sent", 15_000), `${what}: (this one has sent, too)`);
      const ns = nsOf(cb);
      await stop(cb);
      const twice = how.endsWith("changed again");
      await b.write("/f.txt", twice ? "mine, first" : "mine");
      if (theirs) await a.write("/f.txt", "theirs");
      await until(() => settled(a, ca), 15_000);
      const head = (await serverOps(a)).all.at(-1).seq, put = (status) => ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status, body: { error: "busy", retry_after: 1000 }, times: 1000 }] } });
      if (how === "may only read") await ctl("set", { set: { rewriteWelcome: { state: "readonly" } } });
      else if (how === "nothing looked at yet") W.OUTBOX.maxRecords = 0;
      else await put(503);
      cb = viewClient(b);
      check(await until(async () => ((await metaGet(b.ws, `sync:${ns}:cursor`)) ?? 0) >= head && (how.startsWith("waits") ? (await outbox(b)) === 1 : true), 15_000), `${what}: (the log read, the change here as said) ` + J([cb.status, await outbox(b)]));
      await sleep(300);
      if (twice) await b.write("/f.txt", "mine");
      await stop(cb);
      check((await filesHere(b))["/f.txt"] === "mine", `${what}: (its text still here) ` + J(await filesHere(b)));
      await stop(ca);
      W.OUTBOX.maxRecords = max;
      await ctl("set", { set: { rewriteWelcome: null, fakeHttp: [], fakeOps: [] } });
      for (const w of [a, b]) {
        if (by === "by itself") { await metaPutRaw(w.ws, W.PROTO_KEY, W.PROTO_UNSEALED); await clearedBy(w); }
        else await W.resetSyncHere(w);
      }
      const f = await sealedFixture(id), on = (w, keys) => viewClient(w, { e2e: { keys, kit: f.kit } }), pb = await f.device(), c = await fresh();
      for (const w of [...(firstB ? [b, a] : [a, b]), c]) { cs.push(on(w, w === a ? f.provider : w === b ? pb : await f.device())); const x = cs.at(-1); await until(() => settled(w, x), 15_000); }
      const got = async () => Promise.all([a, b, c].map((w) => filesHere(w))), want = J(theirs ? want2 : ["mine", "sent"]);
      const ok = await until(async () => { const x = await got(); return x.every((y) => J(Object.values(y).sort()) === want && J(Object.entries(y).sort()) === J(Object.entries(x[0]).sort())); }, 15_000);
      check(ok, `${what}: ${theirs ? "both texts" : "one file, its last text"}, the same on three devices: ` + J(await got()));
    } finally {
      W.OUTBOX.maxRecords = max;
      await ctl("set", { set: { serverNotices: false, rewriteWelcome: null, fakeHttp: [], fakeOps: [] } });
      for (const x of [ca, cb, ...cs]) await stop(x).catch(() => {});
    }
  }
}
// (the same once encrypted, one browser reset by the person's hand and turned on again: a change that waits or stays here was
// made from the text before the other device's, read since)
async function sealedResetWaiting() {
  for (const [how, theirs] of [["may only read", true], ["waits to be sent", true], ["too large", true], ["too large, changed again", true], ["refused", true], ["too large", false], ["waits to be sent, changed again", false]]) {
    const what = `encrypted, reset with a change that stays (${how})${theirs ? ", a newer text read" : ", (control) nothing newer"}`, f = await sealedFixture(await account()), pb = await f.device(), on = (w, keys) => viewClient(w, { e2e: { keys, kit: f.kit } });
    await f.provider.chain(true);
    const a = await fresh(), b = await fresh(), off = { rewriteWelcome: null, fakeHttp: [] };
    await ctl("set", { set: { serverNotices: true } });
    const ca = on(a, f.provider), cs = [];
    let cb = on(b, pb);
    try {
      await a.create("/f.txt", { content: "shared" });
      check(await until(async () => (await settled(a, ca)) && (await filesHere(b))["/f.txt"] === "shared" && (await settled(b, cb)), 15_000), `${what}: (on both)`);
      // (one that never sent a thing sends its files before it reads the log, and keeps both)
      await b.create("/sent.txt", { content: "sent" });
      check(await until(async () => (await settled(b, cb)) && (await filesHere(a))["/sent.txt"] === "sent", 15_000), `${what}: (this one has sent, too)`);
      const ns = nsOf(cb), twice = how.endsWith("changed again"), stays = how.startsWith("too large") || how === "refused";
      await stop(cb);
      await b.write("/f.txt", twice ? "mine, first" : "mine");
      if (theirs) await a.write("/f.txt", "theirs");
      await until(() => settled(a, ca), 15_000);
      const head = (await serverOps(a)).all.at(-1).seq;
      if (how === "refused") await ctl("refuseSealed", { dseq: (await metaGet(b.ws, `sync:${ns}:dseq`)) ?? 1, code: "invalid" });
      if (how === "may only read") await ctl("set", { set: { rewriteWelcome: { state: "readonly" } } });
      else if (!stays) await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 503, body: { error: "busy", retry_after: 1000 }, times: 1000 }] } });
      else if (how !== "refused") await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 413, body: { error: "too_large" }, times: 1000 }] } });
      cb = on(b, pb);
      const st = async () => (await all(b.ws, "pending")).map((p) => p.byNs?.[ns]).find((x) => x?.stays)?.stays;
      check(await until(async () => ((await metaGet(b.ws, `sync:${ns}:cursor`)) ?? 0) >= head && (stays ? !!(await st()) : how === "may only read" || (await outbox(b)) === 1), 15_000), `${what}: (the log read, the change here as said) ` + J([cb.status, await outbox(b), await st()]));
      await sleep(300);
      if (twice) await b.write("/f.txt", "mine");
      await stop(cb);
      check((await filesHere(b))["/f.txt"] === "mine", `${what}: (its text still here) ` + J(await filesHere(b)));
      await ctl("set", { set: off });
      await W.resetSyncHere(b);
      const c = await fresh();
      cs.push(on(b, pb));
      await until(async () => (await settled(b, cs[0])) && (await settled(a, ca)), 15_000);
      cs.push(on(c, await f.device()));
      const got = async () => Promise.all([a, b, c].map((w) => filesHere(w))), want = J(theirs ? ["mine", "sent", "theirs"] : ["mine", "sent"]);
      const ok = await until(async () => { const x = await got(); return x.every((y) => J(Object.values(y).sort()) === want && J(Object.entries(y).sort()) === J(Object.entries(x[0]).sort())); }, 15_000);
      check(ok, `${what}: ${theirs ? "both texts" : "one file, its last text"}, the same on three devices: ` + J([await got(), cs[0].status]));
    } finally {
      await ctl("set", { set: { serverNotices: false, ...off } });
      for (const x of [ca, cb, ...cs]) await stop(x).catch(() => {});
    }
  }
}
// (started over, and then a change is refused: the index is rebuilt from the log, and every file is there once)
async function keysOverPlainRefused() {
  const what = "keys over plain, a refused change", { f, ws: [{ w, dseq }], e2e } = await plainThenKeys(1, async (w) => {
    await w.mkdir("/d"); await w.create("/d/a.txt", { content: "a" }); await w.create("/b.txt", { content: "b" }); await w.create("/c.txt", { content: "c" });
  }, async (w) => { await w.write("/b.txt", "b, edited"); });
  const want = { "/b.txt": "b, edited", "/c.txt": "c", "/d/a.txt": "a" };
  await clearedBy(w);
  await ctl("set", { set: { serverNotices: true } });
  await ctl("refuseSealed", { dseq: dseq + 1, code: "missing" });
  const c = viewClient(w, e2e(f.provider));
  check(await until(async () => c.stats.rebuildPasses >= 1 && (await settled(w, c)), 25_000), `${what}: rebuilt and synced: ` + J([c.stats.rebuildPasses, c.stats.rebuildError, c.status]));
  const here = await filesHere(w), w2 = await fresh(), c2 = viewClient(w2, e2e(await f.device()));
  check(J(Object.entries(here).sort()) === J(Object.entries(want).sort()), `${what}: this browser's files, each once: ` + J(here));
  await until(async () => (await settled(w2, c2)) && Object.keys(await filesHere(w2)).length >= 3, 8000);
  const there = await filesHere(w2), missing = Object.keys(want).filter((p) => !(p in there)), said = await refusalsSaid(w, nsOf(c), missing.length ? new RegExp(missing[0].slice(1)) : /./);
  // (a file whose own op was refused stays here and is named; saved again, it goes)
  for (const p of missing) await w.write(p, want[p] + "!");
  for (const p of missing) want[p] += "!";
  check(missing.length <= 1 && (missing.length === 0 || said.rows.some((r) => r.startsWith(missing[0]))), `${what}: at most the refused one is missing there, and is named here: ` + J([missing, said]));
  check(await until(async () => J(Object.entries(await filesHere(w2)).sort()) === J(Object.entries(want).sort()), 15_000), `${what}: another device has every file once: ` + J(await filesHere(w2)));
  await stop(c); await stop(c2);
}
// (a file that synced in the clear in pieces and is over the largest encrypted upload: named, held back, the rest goes)
async function keysOverPlainLarge() {
  const what = "keys over plain, too large", big = bytes(9000, 7), keep = { ...W.CLIENT };
  const { f, ws: [{ w }], e2e } = await plainThenKeys(1, async (w) => { await w.create("/big.bin", { content: big }); await w.create("/b.txt", { content: "b" }); await w.create("/z.txt", { content: "z" }); });
  try {
    W.CLIENT.maxPut = 6000;
    await clearedBy(w);
    const c = viewClient(w, e2e(f.provider)), done = await until(() => settled(w, c), 15_000);
    const w2 = await fresh(), c2 = viewClient(w2, e2e(await f.device()));
    const rest = await until(async () => { const x = await filesHere(w2); return x["/b.txt"] === "b" && x["/z.txt"] === "z"; }, 15_000);
    check(done && rest && !(await w2.stat("/big.bin")), `${what}: the rest is on another device: ` + J([c.status, c.stats.rebuildPasses]));
    const said = await refusalsSaid(w, nsOf(c), /big\.bin/);
    check(/1 change couldn't sync/.test(said.foot) && said.rows.some((r) => /^\/big\.bin: too large to sync yet/.test(r)) && (await isBytes(w, "/big.bin", big)), `${what}: named, and the foot isn't plain Synced; it is whole here: ` + J(said));
    await stop(c); await stop(c2);
  } finally { Object.assign(W.CLIENT, keep); }
}
// (one the server says is too large, by its own word for the size or for the plan's limit: the same)
async function keysOverPlain413() {
  for (const error of ["too_large", "limit"]) {
    const what = `keys over plain, 413 ${error}`, want = { "/a.txt": "a", "/b.txt": "b", "/c.txt": "c", "/d.txt": "d" };
    const { f, ws: [{ w }], e2e } = await plainThenKeys(1, async (w) => { for (const p of Object.keys(want)) await w.create(p, { content: want[p] }); });
    await clearedBy(w);
    await ctl("set", { set: { serverNotices: true, fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 413, body: { error }, times: 1 }] } });
    const c = viewClient(w, e2e(f.provider)), done = await until(() => settled(w, c), 25_000);
    const w2 = await fresh(), c2 = viewClient(w2, e2e(await f.device()));
    // (their contents too, which come after their names)
    await until(async () => { const l = Object.values(await filesHere(w2)); return (await settled(w2, c2)) && l.length >= 3 && !l.includes("(not here)"); }, 15_000);
    const there = await filesHere(w2), missing = Object.keys(want).filter((p) => !(p in there)), said = await refusalsSaid(w, nsOf(c), missing.length ? new RegExp(missing[0].slice(1)) : /./);
    check(done && Object.keys(there).length === 3 && missing.length === 1 && Object.entries(there).every(([p, t]) => want[p] === t), `${what}: every other file is on another device, once: ` + J([c.status, there]));
    check(J(Object.entries(await filesHere(w)).sort()) === J(Object.entries(want).sort()) && said.rows.length === 1 && said.rows[0].startsWith(`${missing[0]}: too large to sync yet`) && !/^Synced$/.test(said.foot), `${what}: the one refused is whole here, and named: ` + J([await filesHere(w), said]));
    // (saved again, and taken now: it goes)
    await w.write(missing[0], "smaller");
    check(await until(async () => (await filesHere(w2))[missing[0]] === "smaller" && (await settled(w, c)), 15_000), `${what}: saved again it goes: ` + J([c.status, await filesHere(w2)]));
    await stop(c);
    await stop(c2);
  }
}
// A clearing cut short by a reload is finished by the next page; two tabs at once clear it once.
async function keysOverPlainCut() {
  const what = "keys over plain, cut short";
  const { f, ws: [{ w, ns }], e2e } = await plainThenKeys(1, async (w) => { await w.create("/a.txt", { content: "a" }); });
  let resets = 0;
  W.SYNC_RESET_HOOK.fault = (s) => { if (s === "forget-before") throw new Error("cut (a test's)"); };
  const d = await clearedBy(w);
  W.SYNC_RESET_HOOK.fault = (s) => { if (s === "off") resets++; };
  check(d.old === true && (await metaGet(w.ws, W.PROTO_KEY)) === W.PROTO_UNSEALED, `${what}: still to be cleared: ` + J(d));
  const both = await Promise.all([clearedBy(w), clearedBy(w)]);
  W.SYNC_RESET_HOOK.fault = undefined;
  check(both.every((x) => !x.old) && resets === 1, `${what}: two pages at once: cleared by one: ` + J([both, resets]));
  const c = viewClient(w, e2e(f.provider));
  await until(() => settled(w, c), 15_000);
  const w2 = await fresh(), c2 = viewClient(w2, e2e(await f.device()));
  check((await until(async () => (await filesHere(w2))["/a.txt"] === "a", 15_000)) && nsOf(c) === ns, `${what}: then the file reaches another device: ` + J([await filesHere(w2), c.status]));
  await stop(c);
  await stop(c2);
}
// What another device put in Trash, read here before the keys and not applied to its end (a large folder's move is
// applied in steps): applied before this browser starts over, so nothing of it is live again.
const keysOverPlainTrash = () => trashReadBefore(false);
const keysOverPlainTrashOff = () => trashReadBefore(true);
// …and changed between any two of the steps: the text is here after, whole, wherever the file is then
const keysOverPlainTrashPass = () => trashReadBefore(true, "pass"), keysOverPlainTrashClose = () => trashReadBefore(true, "close"), keysOverPlainTrashValidate = () => trashReadBefore(true, "validate"),
  keysOverPlainTrashSweep = () => trashReadBefore(true, "sweep"), keysOverPlainTrashPlace = () => trashReadBefore(true, "place");
// (`off`: sync was then turned off here, and a file of the folder changed, which sync has not looked at: it stays as it is)
async function trashReadBefore(off, phase, tries = 5) {
  const what = "keys over plain, a deletion read before" + (off ? ", and sync turned off" : "") + (phase ? `, before its step "${phase}"` : ""), was = { ...W.D11 };
  await account(null);
  W.configureD11({ ...W.D11, chunk: 10, page: 10, planPage: 100, validatePage: 10 });
  try {
    const a = await fresh(), ca = viewClient(a), b = await fresh(), cb = viewClient(b);
    await a.mkdir("/big");
    for (let i = 0; i < 25; i++) await a.create(`/big/${i}.txt`, { content: "f" + i });
    check(await until(() => settled(a, ca), 15_000), `${what}: sent`);
    await seen(b, cb, "/big/24.txt");
    check(await until(async () => (await b.list("/", { recursive: true })).filter((e) => e.path.startsWith("/big/") && !e.remote).length === 25, 15_000), `${what}: on the other browser`);
    W.setConfirmedCut(() => { throw new Error("held (test)"); });
    const cursor = await metaGet(b.ws, `sync:${nsOf(cb)}:cursor`);
    await a.remove("/big");
    await until(() => settled(a, ca), 15_000);
    await ctl("notice", { head: (await serverOps(a)).all.at(-1).seq });
    check(await until(async () => (await metaGet(b.ws, `sync:${nsOf(cb)}:cursor`)) > cursor, 15_000), `${what}: the deletion read`);
    await stop(cb);
    await stop(ca);
    // (the move's steps may go on by themselves as soon as nothing holds them: what is to happen before one is set first)
    let at = null;
    const turnOff = async () => {
      W.REPLAY.before = null;
      await metaPutRaw(b.ws, "sync:current", { ...(await metaGet(b.ws, "sync:current")), off: true });
      const e = (await b.list("/", { recursive: true })).find((x) => x.path.endsWith("/3.txt") && !x.path.startsWith("/Trash/"));
      // (in Trash already, or refused while the move is being planned: another file, then)
      if (e) try { await b.write(e.path, "mine, since"); at = e.path; return; } catch (err) { if (err?.code !== "busy") throw err; }
      await b.create("/other.txt", { content: "mine, since" });
      at = "/other.txt";
    };
    if (phase) W.REPLAY.before = async (p) => { if (p === phase) await turnOff(); };
    W.setConfirmedCut(null);
    const live = () => b.list("/", { recursive: true }).then((l) => l.filter((e) => e.path === "/big" || e.path.startsWith("/big/")).length);
    const before = await live();
    await metaPutRaw(b.ws, W.PROTO_KEY, W.PROTO_UNSEALED);
    // (the move's steps may still be going on here: refused, as a person is, until they are done)
    const free = async (f, n = 100) => { for (;;) try { return await f(); } catch (e) { if (e?.code !== "busy" || !n--) throw e; await sleep(100); } };
    if (phase) {
      await clearedBy(b);
      // (nothing changed: the move was past that step before it could be set.  Once more, then)
      if (at === null && tries > 1) return await trashReadBefore(off, phase, tries - 1);
      const now = await filesHere(b);
      // (step "pass" is about a file of the folder.  It was in Trash already, or refused: the other one is there, and once more)
      if (phase === "pass" && at === "/other.txt" && now[at] === "mine, since" && tries > 1) return await trashReadBefore(off, phase, tries - 1);
      check(at !== null && (phase !== "pass" || at === "/big/3.txt") && now[at] === "mine, since", `${what}: what was changed since is where it was: ` + J([at, now[at], await live()]));
      // (nothing of the move is left behind: another large one is made)
      await b.mkdir("/other folder");
      for (let i = 0; i < 25; i++) await b.create(`/other folder/${i}.txt`, { content: "o" + i });
      const moved = await until(() => b.rename("/other folder", "/moved").then(() => true, (e) => { if (e?.code !== "busy") throw e; return false; }), 10_000);
      check(moved && (await until(async () => (await b.list("/moved")).length === 25, 10_000)), `${what}: another large folder can be moved after it`);
      return;
    }
    if (off) {
      await metaPutRaw(b.ws, "sync:current", { ...(await metaGet(b.ws, "sync:current")), off: true });
      await free(() => b.write("/big/3.txt", "mine, since"));
      await free(() => b.create("/big/new.txt", { content: "new, since" }));
    }
    const d = await clearedBy(b);
    if (off) {
      const now = await filesHere(b);
      check(!d.old && now["/big/3.txt"] === "mine, since" && now["/big/new.txt"] === "new, since", `${what}: what was changed since is where it was: ` + J([await live(), d]));
      return;
    }
    check(before === 26 && !d.old && (await live()) === 0, `${what}: applied before the start over: in Trash, none of it live: ` + J([before, await live(), d]));
  } finally {
    W.REPLAY.before = null;
    W.setConfirmedCut(null);
    W.configureD11(was);
  }
}
// Two pages open while the account has no keys yet: sync turned on in one moves the other to the same encrypted sync, with
// no click there and nothing it changed lost; and one closed with sync on and no keys, opened again, has no client
// and sends nothing until the account is set up.
async function keysOverPlainTabs() {
  const nm = names(), what = "keys over plain, two pages";
  localStorage.clear();
  const id = await account(null), first = await W.Workspace.open(nm), c0 = viewClient(first);
  await first.create("/a.txt", { content: "a" });
  check(await until(() => settled(first, c0), 15_000), `${what}: (sent in the clear before)`);
  await stop(c0);
  const ns = nsOf(c0);
  await metaPutRaw(first.ws, W.PROTO_KEY, W.PROTO_UNSEALED);
  first.close();
  const f = await sealedFixture(id);
  f.none = true;
  await ctl("log", { reset: true });
  // (sync on here, the account not set up: closed so, then opened again)
  const z = await pageOver(nm, f, 0);
  await z.old;
  z.o.start();
  await z.turnOn(ns);
  await until(() => /not set up/.test(z.status().reason ?? ""), 5000);
  z.close();
  const a = await pageOver(nm, f, 3), b = await pageOver(nm, f, 3);
  for (const p of [a, b]) { await p.old; p.o.start(); }
  const waits = await until(() => [a, b].every((p) => /not set up/.test(p.status().reason ?? "")), 5000);
  await a.w.create("/in-a.txt", { content: "typed in one" });
  await b.w.create("/in-b.txt", { content: "typed in the other" });
  await sleep(500);
  const log = await ctl("log");
  check(waits && !a.o.client && !b.o.client && log.sent.length === 0, `${what}: no keys: no client, nothing sent, what to do said: ` + J([a.status(), b.status(), log.sent.length]));
  f.none = false;
  await a.turnOn(ns);
  const on = await until(() => a.status().state === "synced" && b.status().state === "synced", 15_000);
  check(on && (await sealedCount()) === 3 && (await ctl("log")).sent.every((m) => m.t !== "ops"), `${what}: turned on in one: both say synced, every file sent, sealed: ` + J([a.status(), b.status(), await sealedCount()]));
  await b.w.create("/later.txt", { content: "later" });
  check(await until(async () => (await sealedCount()) === 4, 10_000), `${what}: an edit in the other goes too: ` + J([await sealedCount(), b.status()]));
  check(a.resets + b.resets === 0, `${what}: (started over once, before)`);
  a.close();
  check(await until(async () => { if (!b.o.client) return false; await b.w.create("/x" + Math.random() + ".txt", { content: "x" }); return true; }, 10_000) && (await until(async () => (await sealedCount()) === 5 && b.status().state === "synced", 15_000)), `${what}: the first one closed: the other goes on: ` + J([await sealedCount(), b.status()]));
  b.close();
}
// An account with nothing but what was in the clear (the server's log has a head, and serves none of it): a new browser
// says "synced", and so does one whose place in the log is from before; again on the next connection, whose marks are the
// log's from its new start; nothing is rebuilt, and nothing says the server went back.
async function keysOverPlainEmpty() {
  const { f, ws: [{ w }], e2e } = await plainThenKeys(1, async (w) => { await w.create("/a.txt", { content: "a" }); await w.mkdir("/d"); });
  await metaPutRaw(w.ws, W.PROTO_KEY, W.PROTO);
  const p2 = await f.device();
  for (const [what, b, keys] of [["a new browser", await fresh(), p2], ["one whose place is from before", w, f.provider]]) {
    for (const turn of ["first", "again", "with a file since"]) {
      if (turn === "with a file since") await b.create("/new.txt", { content: "new" }).catch(() => b.write("/new.txt", "newer"));
      const c = viewClient(b, e2e(keys)), ok = await until(() => settled(b, c), 12_000), ns = nsOf(c);
      check(ok && !c.debug().halted && (await metaGet(b.ws, `sync:${ns}:ahead`)) === undefined && (await metaGet(b.ws, `sync:${ns}:rebuild`)) === undefined, `only entries in the clear, ${what}, ${turn}: synced, no rebuild: ` + J([c.status, c.debug().cursor, (await ctl("probe")).index.length]));
      await stop(c);
    }
  }
}
const rowOf = async (w, fid) => (await all(w.ws, "entries")).find((e) => e.fid === fid);
/** The files of `w`, in Trash too, each path with its text (null: not here). */
const allHere = async (w) => J(Object.fromEntries(await Promise.all((await all(w.ws, "entries")).filter((e) => e.kind === "file").map(async (e) => [e.path, e.remote ? null : await contentOf(w, e.path)]).sort())));
// A file listed here from the server and never downloaded, as this browser starts over: it says so, and nothing that names
// its bytes goes up; the rest does. Once a device that has it sends it, it is downloaded, one file on every device, with no
// conflict copy. In either order of the two; the file moved here, or put in Trash here, before the start over.
async function keysOverPlainAway(how, aFirst) {
  const what = `keys over plain, a file never downloaded${how ? `, ${how} here` : ""}, ${aFirst ? "this browser first" : "the one that has it first"}`;
  const id = await account(null), a = await fresh(), b = await fresh(), real = fetch.bind(globalThis);
  const ca = viewClient(a, { fetch: async (u, i) => ((i?.method ?? "GET") === "GET" && String(u).includes("/api/sync/v1/blob/") ? Response.json({ error: "busy" }, { status: 503 }) : real(u, i)) }), cb = viewClient(b);
  await ctl("set", { set: { serverNotices: true } });
  await b.mkdir("/d");
  await b.create("/d/away.txt", { content: "only there" });
  check(await until(async () => (await settled(b, cb)) && (await settled(a, ca)) && (await a.stat("/d/away.txt"))?.remote === true, 15_000), `${what}: (listed here)`);
  await stop(ca);
  await stop(cb);
  if (how === "moved") await a.rename("/d/away.txt", "/moved.txt");
  if (how === "in Trash") await a.remove("/d/away.txt");
  await a.create("/mine.txt", { content: "mine" });
  const fid = (await all(a.ws, "entries")).find((e) => /away|moved/.test(e.path)).fid, sha = (await rowOf(a, fid)).sha256;
  for (const w of [a, b]) { await metaPutRaw(w.ws, W.PROTO_KEY, W.PROTO_UNSEALED); await clearedBy(w); }
  const f = await sealedFixture(id), on = (w, keys) => viewClient(w, { e2e: { keys, kit: f.kit } }), pb = await f.device(), pc = await f.device(), c = await fresh();
  let da, db, dc;
  try {
    if (aFirst) {
      da = on(a, f.provider);
      check(await until(async () => (await settled(a, da)) && (await rowOf(a, fid))?.fetchFailed?.away === true, 15_000), `${what}: synced, and the file says it isn't here: ` + J([da.status, await rowOf(a, fid)]));
      check(W.fileRowMeta(await rowOf(a, fid), await a.contentIds()) === W.AWAY && !(await W.rowIcons(a, [fid], [])).tooLarge.size, `${what}: its row, and it isn't said to be too large: ` + W.fileRowMeta(await rowOf(a, fid), await a.contentIds()));
      dc = on(c, pc);
      check(await until(async () => (await settled(c, dc)) && (await allHere(c)) === J({ "/mine.txt": "mine" }), 15_000), `${what}: another device has what this one has, and nothing of the file: ` + (await allHere(c)));
      // (renamed since: the account has never heard of it, so nothing is refused)
      if (!how) {
        await a.rename("/d/away.txt", "/d/later.txt");
        await a.create("/after.txt", { content: "after" });
        check(await until(async () => (await settled(a, da)) && (await contentOf(c, "/after.txt")) === "after", 15_000), `${what}: renamed since, sync goes on: ` + J(da.status));
      }
      db = on(b, pb);
    } else {
      db = on(b, pb);
      check(await until(() => settled(b, db), 15_000), `${what}: the one that has it, synced`);
      da = on(a, f.provider);
      dc = on(c, pc);
    }
    // (where it is: on this browser's word if it knew the file was up, else on that of the one that sent it)
    const at = aFirst || !how ? "/d/away.txt" : how === "moved" ? "/moved.txt" : "/Trash/away.txt", want = J(Object.fromEntries([...(aFirst && !how ? [["/after.txt", "after"]] : []), ["/mine.txt", "mine"], [at, "only there"]].sort()));
    const same = await until(async () => (await Promise.all([a, b, c].map(allHere))).every((x) => x === want), 20_000);
    check(same, `${what}: then every device has it, once: ` + J([want, await allHere(a), await allHere(b), await allHere(c), (await rowOf(a, fid))?.fetchFailed]));
    check((await rowOf(a, fid))?.sha256 === sha && (await rowOf(a, fid)).fetchFailed === undefined && (await until(() => settled(a, da), 15_000)), `${what}: the same file, and synced: ` + J(da.status));
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    for (const x of [da, db, dc]) if (x) await stop(x);
  }
}
async function awayFirst() { for (const how of ["", "moved", "in Trash"]) await keysOverPlainAway(how, true); }
async function awaySecond() { for (const how of ["", "moved", "in Trash"]) await keysOverPlainAway(how, false); }
// A notebook whose contents document sync stopped, in the tab with the connection: every tab says so, one opened later too,
// and when that tab closes, the next one says what its own document sync finds.
async function stoppedEverywhere() {
  const nm = names(), what = "a stopped notebook, in every tab", id = await account(), f = await sealedFixture(id);
  localStorage.clear();
  const first = await W.Workspace.open(nm), c0 = viewClient(first, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(first, c0), 15_000), `${what}: (synced here before)`);
  await stop(c0);
  const ns = nsOf(c0);
  first.close();
  const open = async (code) => {
    const p = await pageOver(nm, f, 0), ds = (p.ds = new p.P.DocSync({ keys: { ...keys, account: f.provider.account } }));
    if (code) ds["stop"]("n0", code);
    p.o.setDocs(ds);
    p.o.start();
    return p;
  };
  const a = await open("plain_doc");
  await a.turnOn(ns);
  check(await until(() => a.status().state === "synced", 15_000), `${what}: (the first tab connected): ` + J(a.status()));
  const b = await open(), said = async (p) => J([p.o.stoppedDocs(), p.o.stoppedOf("n0"), p.P.foot(p.status(), Date.now(), 0, await p.P.readNotebooks(p.o, async () => ({ ids: [], over: false })))]);
  const has = (n, more) => new RegExp(`${n} notebooks? can't sync`).test(more);
  check(await until(async () => has(1, await said(b)) && b.o.stoppedOf("n0")?.code === "plain_doc", 5000) && !b.ds.stopped.size, `${what}: a tab opened after says it, and why: ` + J([await said(a), await said(b)]));
  a.ds["stop"]("n1", "invalid");
  check(await until(async () => has(2, await said(b)) && has(2, await said(a)) && b.o.stoppedOf("n1")?.code === "invalid", 5000), `${what}: one more stopped: both say it, at once: ` + J([await said(a), await said(b)]));
  for (let i = 2; i < 1201; i++) a.ds["stop"]("n" + i, i % 2 ? "invalid" : "plain_doc");
  check(await until(() => a.o.stoppedDocs().length === 1201 && b.o.stoppedDocs().length === 1201, 5000) && b.o.stoppedOf("n1200")?.code === "plain_doc" && b.o.stoppedOf("n1199")?.code === "invalid", `${what}: 1,201 of them: both name every one, and why: ` + J([a.o.stoppedDocs().length, b.o.stoppedDocs().length, b.o.stoppedOf("n1200")]));
  a.close();
  check(await until(async () => b.o.isHolder() && !has("\\d+", await said(b)), 15_000), `${what}: the first closed, the other has the connection: what its own finds: ` + (await said(b)));
  b.close();
}
/** A page of its own over the browser's stored data: a frame with its own copy of every module, which closing takes away
 * as closing a tab does (its transactions under way aborted, its connection cut). It starts as the site's page does: what
 * an earlier sync left is looked at first, then the owner. `set(P)`, given its modules, before anything else. Every
 * status it shows is sampled: `early` lists each "synced" shown while the server lacked some of `total` entries. */
async function pageOver(nm, f, total, set = () => {}) {
  const frame = document.createElement("iframe");
  frame.src = "/";
  document.body.append(frame);
  if (!(await until(() => frame.contentWindow.ready === true))) throw new Error("the page's frame didn't load");
  const P = await frame.contentWindow.eval(`import("/ws.js")`), e2e = await f.inFrame(f.provider, frame.contentWindow), p = { P, resets: 0, early: [], samples: 0, closed: false };
  P.SYNC_RESET_HOOK.fault = (s) => { if (s === "off") p.resets++; p.at?.(s); };
  set(P);
  const w = (p.w = await P.Workspace.open(nm));
  const o = (p.o = new P.SyncOwner(w, { origin: location.origin, fetch: encryptsHere, e2eStart: async () => (f.none ? { kind: "setup" } : { kind: "sealed", recoveryUnconfirmed: false, e2e }) }));
  p.old = o.checkOld().catch((e) => ({ threw: String(e) }));
  const look = () => {
    if (p.closed) return;
    p.samples++;
    if (o.view().s.state !== "synced") return;
    void sealedCount().then((n) => { if (n < total) p.early.push(n); });
  };
  o.onChange(look);
  const timer = setInterval(look, 25);
  p.status = () => o.view().s;
  // ("Turn on sync…", as the panel does it once the server has said yes)
  p.turnOn = async (ns) => { await P.switchToIf(w, ns); o.nudge("on"); };
  p.close = () => { if (!p.closed) { p.closed = true; clearInterval(timer); frame.remove(); } };
  return p;
}
const sealedCount = async () => (await ctl("probe")).index.length;
// The browser is closed in the middle of sending everything again, at each place, and opened again: it goes on from
// there (nothing the server has goes twice, nothing starts over again), and at no moment, before or after, does it say
// "synced" with a file still to go. The last: what sync kept here is reset meanwhile, by a tab of the build before this one
// (its marker, the counters and the lease turned off are left): it goes on too, each file once.
// (Files only. Notebooks' contents go up again under a new document id, which is still to come: until then a notebook
// synced in the clear stays here, whole, and can't sync (test-doc-sync.mjs case V). Closing in the middle of the
// notebooks, each under one new id, belongs here, after "before the last answer".)
async function keysOverPlainClosed(place) {
  const what = `closed ${place}`, nm = names();
  localStorage.clear();
  const id = await account(null), first = await W.Workspace.open(nm), c0 = viewClient(first);
  await first.mkdir("/d");
  for (let i = 0; i < 12; i++) await first.create(`${i % 2 ? "/d" : ""}/f${i}.txt`, { content: "file " + i });
  check(await until(() => settled(first, c0), 15_000), `${what}: (sent in the clear before)`);
  await stop(c0);
  const ns = nsOf(c0), device = first.device;
  await first.write("/f0.txt", "file 0, edited offline");
  await first.create("/f12.txt", { content: "made offline" });
  await metaPutRaw(first.ws, W.PROTO_KEY, W.PROTO_UNSEALED);
  first.close();
  const f = await sealedFixture(id), total = 14;
  // (few records at a time, so that some of the files aren't made into records yet when it closes)
  const few = (P) => { P.CLIENT.opsPerMessage = 2; P.OUTBOX.maxRecords = 5; };
  await ctl("log", { reset: true });
  let p = await pageOver(nm, f, total, few), sentBefore = 0;
  if (place === "before the start over") {
    const there = new Promise((r) => { p.at = (s) => { if (s === "forget") { r(); throw new Error("closed (a test's)"); } }; });
    await there;
    p.close();
  } else {
    await p.old;
    if (place !== "after the start over") {
      const middle = !place.startsWith("before the last");
      p.o.start();
      await p.turnOn(ns);
      check(await until(async () => (sentBefore = await sealedCount()) >= (middle ? 4 : total - 4), 15_000), `${what}: some are accepted (${sentBefore})`);
      if (middle) await ctl("set", { set: { holdPut: true } });
      else await ctl("set", { set: { dropAcks: 1000 } });
      const outboxOf = () => all(p.w.ws, "outbox");
      const there = await until(async () => {
        const o = await outboxOf(), left = await all(p.w.ws, "adoptJournal"), now = await sealedCount(), forms = (await keys(p.w.ws, "meta")).filter((k) => String(k).startsWith(`sync:${ns}:sealed:`));
        // (how much goes up with the answers held back is the client's own; what counts is that nothing is left to number)
        if (!middle) return now === sentBefore ? o.length > 0 && !left.some((r) => !r.sent) : ((sentBefore = now), false);
        return now === sentBefore ? forms.length > 0 && left.some((r) => !r.sent) : ((sentBefore = now), false);
      }, 10_000);
      const state = { accepted: await sealedCount(), records: (await outboxOf()).length, left: (await all(p.w.ws, "adoptJournal")).filter((r) => !r.sent).length, status: p.status().state };
      check(there && state.status === "syncing", `${what}: it is there, and says it isn't done: ` + J(state));
      await sleep(600);
      sentBefore = await sealedCount();
    }
    p.close();
  }
  const samples = p.samples, early = p.early, resets = p.resets;
  await ctl("set", { set: { holdPut: false, dropAcks: 0 } });
  await ctl("release");
  await sleep(200);
  const wasServer = (await ctl("probe")).index, putBefore = (await ctl("log")).http.filter((x) => x.method === "PUT").map((x) => x.path);
  const reset = place.includes("reset");
  if (reset) { const w = await W.Workspace.open(nm); await W.resetSyncHere(w); await metaPutRaw(w.ws, W.PROTO_KEY, W.PROTO_UNSEALED); w.close(); }
  await ctl("log", { reset: true });
  p = await pageOver(nm, f, total, few);
  const d = await p.old;
  p.o.start();
  if ((await p.o.durable()) === null) await p.turnOn(ns);
  const done = await until(() => p.status().state === "synced", 20_000);
  await sleep(300);
  const server = (await ctl("probe")).index, dseqs = server.map((o) => o.dseq), adds = new Set(wasServer.flatMap((o) => o.adds ?? [])), puts = (await ctl("log")).http.filter((x) => x.method === "PUT").map((x) => decodeURIComponent(x.path).split("/").pop());
  // (after a reset the files whose record the server has are found there, by the log it reads first: none goes again)
  const goesOn = done && server.length === total && new Set(dseqs).size === total && !puts.some((a) => adds.has(a)) && J(server.slice(0, wasServer.length)) === J(wasServer);
  const seen = { accepted: wasServer.length, server: server.length, putsBefore: putBefore.length, putAgain: puts.filter((a) => adds.has(a)).length, resets: [resets, p.resets], old: d, status: p.status(), early: [early, p.early], samples: [samples, p.samples] };
  {
    check(goesOn && p.resets === (place === "before the start over" ? 1 : 0), `${what}: opened again, it goes on: each entry accepted once, no file's bytes sent twice, nothing started over again: ` + J(seen));
    const w2 = await fresh(), c2 = viewClient(w2, { e2e: { keys: await f.device(), kit: f.kit } });
    const want = Object.fromEntries([...Array(12).keys()].map((i) => [`${i % 2 ? "/d" : ""}/f${i}.txt`, i ? "file " + i : "file 0, edited offline"]).concat([["/f12.txt", "made offline"]]).sort());
    const got = await until(async () => J(await filesHere(w2)) === J(want), 15_000);
    check(got, `${what}: another device has each file once: ` + J(await filesHere(w2)));
    await stop(c2);
  }
  check(early.length === 0 && p.early.length === 0 && (!sentBefore || samples > 0) && p.samples > 0, `${what}: "synced" never shown with a file still to go: ` + J([early, p.early, samples, p.samples]));
  check(p.w.device === device, `${what}: (the same browser)`);
  p.close();
}
async function closedBefore() { await keysOverPlainClosed("before the start over"); }
async function closedAfter() { await keysOverPlainClosed("after the start over"); }
async function closedMiddle() { await keysOverPlainClosed("in the middle"); }
async function closedLast() { await keysOverPlainClosed("before the last answer"); }
async function closedAgain() { await keysOverPlainClosed("in the middle, and reset"); }
async function sealedSend() {
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  const c0 = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c0)), "sealed send: synced");
  await stop(c0);
  // (made while not connected, so they go up together: one message chains its ops, each after the one before it)
  await w.mkdir("/s");
  await w.create("/s/a.txt", { content: "sealed a" });
  await w.mkdir("/s/b");
  await ctl("log", { reset: true });
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c), 15_000), "sealed send: the changes settled: " + J(c.status));
  const log = await ctl("log");
  const sends = sealedSends(log), items = itemsOf(sends);
  check(sends.length >= 1 && log.sent.every((m) => m.t !== "ops") && sends.some((m) => m.dseqs.length >= 3), "sealed send: every op went as sops, none as plaintext, the three in one message: " + J(sends.map((m) => m.dseqs)));
  check(items.length >= 2 && items.every((o) => o.env && o.sig && o.signer === f.provider.device.id && o.head === f.server.head && o.chain_gen === f.server.generation && o.path === undefined && o.op === undefined),
    "sealed send: each op sealed and signed under the chain's head and generation, nothing readable beside it");
  const file = items.find((o) => o.adds?.length === 1);
  check(file && (await ctl("sealedRefs", { account: id, address: file.adds[0] })).refs === 1, "sealed send: the file's blob counted once, by its visible add");
  check((await outbox(w)) === 0 && c.debug().halted === undefined, "sealed send: every record confirmed by its echo (matched by the envelope's hash)");
  // (the per-device envelope chain: each envelope, opened, names the previous one's hash, the first none; the outbox's
  // last link is the newest accepted envelope)
  const hashOf = async (env) => b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(atob(env), (ch) => ch.charCodeAt(0)))));
  const keys = await f.provider.epochKeys(1);
  const fromB64u = (x) => Uint8Array.from(atob(x.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
  let prev = null, chained = true;
  for (const o of items.sort((x, y) => x.dseq - y.dseq)) {
    try {
      await f.kit.openIndexOp(keys, { device: w.device, dseq: o.dseq }, Uint8Array.from(atob(o.env), (ch) => ch.charCodeAt(0)), { prev: prev === null ? null : fromB64u(prev), adds: o.adds, releases: o.releases });
    } catch (e) {
      chained = false;
    }
    prev = await hashOf(o.env);
  }
  check(chained, "sealed send: each envelope opens naming the previous envelope's hash (the first, none), and its visible references");
  const last = await metaGet(w.ws, `sync:${nsOf(c)}:sealedPrev`);
  check(last?.hash === prev && last.dseq === items[items.length - 1].dseq, "sealed send: the outbox's last link is the newest accepted envelope: " + J(last));
  await stop(c);
}

async function sealedEchoFirst() {
  // (the ack lost, then the echo comes first: it confirms the record and makes its envelope the chain's last link, so the
  // next envelope is sealed after it, on the same connection or after a reload)
  for (const reload of [false, true]) {
    const tag = reload ? "after a reload" : "same client";
    const id = await account();
    const f = await sealedFixture(id);
    const w = await fresh();
    const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
    check(await until(() => settled(w, c)), `sealed echo first (${tag}): synced`);
    await ctl("log", { reset: true });
    await ctl("set", { set: { dropAcks: 1, closeAfterDrop: true } });
    await w.create("/echo-a.txt", { content: "A, its ack lost" });
    check(await until(() => settled(w, c), 15_000), `sealed echo first (${tag}): A settled: ` + J(c.status));
    const aItems = itemsOf(sealedSends(await ctl("log")));
    const a = aItems[0];
    check(a && aItems.filter((o) => o.dseq === a.dseq).length === 1, `sealed echo first (${tag}): A was sent once: its echo, not a resend, decided it: ` + J(aItems.map((o) => o.dseq)));
    const hashOf = async (env) => b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(atob(env), (ch) => ch.charCodeAt(0)))));
    const last = await metaGet(w.ws, `sync:${nsOf(c)}:sealedPrev`);
    check(a && last?.hash === (await hashOf(a.env)) && last.dseq === a.dseq, `sealed echo first (${tag}): A's envelope is the chain's last link: ` + J(last));
    let c2 = c;
    if (reload) {
      await stop(c);
      c2 = client(w, { e2e: { keys: f.provider, kit: f.kit } });
    }
    await ctl("log", { reset: true });
    await w.create("/echo-b.txt", { content: "B, after A" });
    check(await until(() => settled(w, c2), 15_000), `sealed echo first (${tag}): B settled: ` + J({ status: c2.status, rebuild: await metaGet(w.ws, `sync:${nsOf(c2)}:rebuild`), halted: c2.debug().halted }));
    const b = itemsOf(sealedSends(await ctl("log"))).find((o) => o.adds?.length === 1);
    const keys = await f.provider.epochKeys(1);
    const fromB64u = (x) => Uint8Array.from(atob(x.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
    let opened = false;
    try {
      await f.kit.openIndexOp(keys, { device: w.device, dseq: b.dseq }, Uint8Array.from(atob(b.env), (ch) => ch.charCodeAt(0)), { prev: fromB64u(await hashOf(a.env)), adds: b.adds, releases: b.releases });
      opened = true;
    } catch {}
    check(b && opened, `sealed echo first (${tag}): B opens naming A's hash as the envelope before it`);
    await stop(c2);
  }
}

async function sealedEchoOther() {
  // (this device's own sealed op, confirmed, but its page never applied: read again, it is taken only if it is the envelope
  // confirmed here, the chain's last link; any other, though it opens, is not this device's: halted, and the log with it in never put in place)
  for (const other of [false, true]) {
    const tag = other ? "another envelope" : "the same envelope";
    const f = await sealedFixture(await account()), w = await fresh(), e2e = { keys: f.provider, kit: f.kit }, base = W.confirmedIndex(w);
    let failed = 0;
    const c = viewClient(w, { e2e, onIndex: async (page) => {
      if (!page.ops.some((o) => o.path === "/again")) return base(page);
      failed++;
      throw new Error("the page isn't kept (a test's)");
    } });
    check(await until(() => settled(w, c)), `sealed echo again (${tag}): synced`);
    await w.mkdir("/again");
    const { fid } = await w.stat("/again"), entry = () => W.confirmedEntry(w, nsOf(c), fid);
    check(await until(async () => failed > 0 && (await outbox(w)) === 0, 15_000), `sealed echo again (${tag}): confirmed, its page not applied: ` + J([failed, c.status]));
    check((await entry()) === undefined, `sealed echo again (${tag}): (the folder isn't in the confirmed index)`);
    await stop(c);
    const ns = nsOf(c), k = `sync:${ns}:sealedPrev`, last = await metaGet(w.ws, k), cursor0 = await metaGet(w.ws, `sync:${ns}:cursor`);
    check(last?.dseq >= 1 && typeof last.hash === "string", `sealed echo again (${tag}): (the chain's last link is kept): ` + J(last));
    if (other) await metaPutRaw(w.ws, k, { ...last, hash: (last.hash[0] === "A" ? "B" : "A") + last.hash.slice(1) });
    const c2 = viewClient(w, { e2e });
    if (other) {
      check(await until(() => c2.debug().halted === "sealed-halt", 15_000) && /another change of this device's than the one it accepted/.test(c2.stats.sealedHalt), `sealed echo again (${tag}): halted, saying so: ` + J([c2.debug().halted, c2.stats.sealedHalt, c2.status]));
      check((await entry()) === undefined && (await metaGet(w.ws, `sync:${ns}:cursor`)) === cursor0 && !!(await w.stat("/again")), `sealed echo again (${tag}): nothing of that log in place, the folder still here`);
      await stop(c2);
      await metaPutRaw(w.ws, k, last);
      const c3 = viewClient(w, { e2e });
      check(await until(async () => (await settled(w, c3)) && (await entry())?.path === "/again", 15_000) && J([(await metaGet(w.ws, k)).dseq, (await metaGet(w.ws, k)).hash]) === J([last.dseq, last.hash]), `sealed echo again (${tag}): the one it accepted there again, rebuilt, synced: ` + J([c3.debug().halted, c3.status, await metaGet(w.ws, k)]));
      await stop(c3);
    } else {
      check(await until(async () => (await settled(w, c2)) && (await metaGet(w.ws, `sync:${ns}:cursor`)) > (cursor0 ?? 0), 15_000), `sealed echo again (${tag}): read: ` + J([c2.debug().halted, c2.status]));
      const e = await entry(), op = (await serverOps(w)).mine.find((o) => o.dseq === last.dseq);
      check(e?.path === "/again" && op && e.seq === op.seq, `sealed echo again (${tag}): and applied: the folder in the confirmed index, at its op's seq: ` + J([e, op?.seq]));
    }
    await stop(c2);
  }
}

async function sealedEchoNoKit() {
  // (this device's own sealed op, read back by a client given no sealing module: not read, halted, said)
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c)), "sealed echo, no kit: synced");
  await w.mkdir("/nokit");
  check(await until(() => settled(w, c), 15_000), "sealed echo, no kit: sent sealed and settled");
  await stop(c);
  const c2 = client(w);
  check(await until(() => c2.debug().halted === "sealed-unverified", 15_000), "sealed echo, no kit: a client without the module halts at its own sealed op: " + J(c2.status));
  await stop(c2);
}

async function sealedEchoMalformed() {
  // (this device's own sealed op served back as an envelope that isn't base64: halted, diverged; the record kept and the
  // cursor where it was)
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c)), "sealed echo, malformed: synced");
  const cursor0 = c.debug().cursor;
  await ctl("set", { set: { tamperIndexEnvBad: 1 } });
  await w.mkdir("/malformed");
  check(await until(() => c.debug().halted === "sealed-halt", 15_000), "sealed echo, malformed: halted (it doesn't verify): " + J(c.status));
  check((await outbox(w)) >= 1 && c.debug().cursor === cursor0, "sealed echo, malformed: the record kept, the cursor where it was: " + J({ cursor0, cursor: c.debug().cursor }));
  await stop(c);
}

async function sealedTamper() {
  // (the server names other bytes than this device sealed: in an ack, or in the echo it serves: halted, diverged)
  for (const via of ["ack", "echo"]) {
    const id = await account();
    const f = await sealedFixture(id);
    const w = await fresh();
    const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
    check(await until(() => settled(w, c)), `sealed tamper (${via}): synced`);
    await ctl("set", { set: via === "ack" ? { tamperAckHash: 1 } : { tamperIndexEnv: 1 } });
    await w.mkdir(`/t-${via}`);
    // (an ack naming another hash: diverged; an echo serving another envelope: it doesn't verify (pull checks every sealed
    // op, this device's own too, before matching it): halted at it)
    const want = via === "ack" ? "diverged" : "sealed-halt";
    check(await until(() => c.debug().halted === want, 15_000), `sealed tamper (${via}): another envelope's hash named: halted, ${want}: ` + J(c.status));
    await stop(c);
  }
}

async function sealedLostAck() {
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c)), "sealed lost ack: synced");
  await ctl("log", { reset: true });
  // (the ack lost, and the next connection's first index too, so the record is resent rather than confirmed by its echo)
  await ctl("set", { set: { dropAcks: 1, dropIndex: 1 } });
  await w.create("/lost.txt", { content: "sealed, its answer lost" });
  check(await until(async () => (await ctl("log")).got.some((g) => g.dropped && g.t === "ack")), "sealed lost ack: the answer was dropped");
  await stop(c);
  // (a reload: the outbox holds the record and its sealed form; the new client sends those exact bytes again)
  const c2 = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c2), 15_000), "sealed lost ack: after a reload, settled: " + J(c2.status));
  const sends = sealedSends(await ctl("log"));
  const first = sends[0]?.json?.[0], again = sends.slice(1).flatMap((m) => m.json).filter((j) => JSON.parse(j).dseq === JSON.parse(first ?? "{}").dseq);
  check(first && again.length >= 1 && again.every((j) => j === first), "sealed lost ack: the resend after the reload carried the very same sealed bytes: " + J(sends.map((m) => m.dseqs)));
  check((await outbox(w)) === 0 && c2.debug().halted === undefined, "sealed lost ack: decided once, confirmed, no divergence");
  await stop(c2);
}

async function sealedRefusal() {
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  const c0 = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c0)), "sealed refusal: synced");
  await stop(c0);
  // (three changes made offline go in one message: the server refuses the second; the third is undecided)
  for (const p of ["/r1", "/r2", "/r3"]) await w.mkdir(p);
  await ctl("log", { reset: true });
  await ctl("refuseSealed", { dseq: 2, code: "invalid" });
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  // (settled: scanned past the three, every record decided, nothing in flight)
  check(await until(() => settled(w, c), 15_000), "sealed refusal: every record decided: " + J(c.status));
  const sends = sealedSends(await ctl("log"));
  const firstMsg = sends.find((m) => m.dseqs.length === 3);
  const third0 = firstMsg && JSON.parse(firstMsg.json[2]);
  const third1 = sends.filter((m) => m !== firstMsg).flatMap((m) => m.json.map((j) => JSON.parse(j))).find((o) => o.dseq === 3);
  check(firstMsg && third1 && third1.env !== third0.env, "sealed refusal: the undecided third was sealed again (other bytes) and sent again: " + J(sends.map((m) => m.dseqs)));
  const refusals = await metaGet(w.ws, `sync:${nsOf(c)}:refused`);
  check(Array.isArray(refusals) && refusals.some((r) => r.dseq === 2 && r.code === "invalid"), "sealed refusal: the second's refusal kept: " + J(refusals));
  await stop(c);
}

async function sealedStale() {
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  const c0 = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c0)), "sealed stale: synced");
  await stop(c0);
  await w.mkdir("/st");
  const oldHead = f.server.head;
  await f.move();
  await ctl("log", { reset: true });
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c), 15_000), "sealed stale: settled after the chain moved: " + J(c.status));
  const sends = sealedSends(await ctl("log")), heads = itemsOf(sends).map((o) => o.head);
  check(heads[0] === oldHead && heads[heads.length - 1] === f.server.head && f.refreshes.n >= 1,
    "sealed stale: sealed under the old head, refused stale_head, the chain read again, sealed again under the new head and accepted, the same dseq: " + J({ n: heads.length, refreshes: f.refreshes.n }));
  await stop(c);
}

// Two changes, the first accepted with its answer lost (and the next connection's first index too, so both are sent again
// before its echo), the second not decided, when the server asks for new ones to be sealed again: the first is sent as it
// was and gets its seq, the second is sealed again after it, and another device reads both.
async function sealedStaleAfterLost() {
  const what = "sealed again after a lost answer";
  const id = await account();
  const f = await sealedFixture(id);
  const other = await f.device();
  await f.provider.chain(true); // (read after the other device was added: the first change goes under the head as it is)
  const w = await fresh();
  const c0 = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c0)), what + ": synced");
  await ctl("log", { reset: true });
  await ctl("set", { set: { dropAcks: 1 } });
  await w.mkdir("/one");
  check(await until(async () => (await ctl("log")).got.some((g) => g.dropped && g.t === "ack")), what + ": the first accepted, its answer lost");
  // (one message at a time: the next change waits for that answer)
  await w.mkdir("/two");
  check(await until(async () => (await outbox(w)) === 2), what + ": the second waits");
  await sleep(500);
  await stop(c0);
  const kept = itemsOf(sealedSends(await ctl("log")));
  check(kept.every((o) => J(o) === J(kept[0])), what + ": the first alone went, sealed once");
  await f.move();
  await ctl("set", { set: { fakeOps: [], dropIndex: 1 } });
  await ctl("log", { reset: true });
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c) || c.debug().halted !== undefined, 25_000) && c.debug().halted === undefined, what + ": settled: " + J({ status: c.status, halted: c.debug().halted }));
  const sent = itemsOf(sealedSends(await ctl("log"))), one = sent.filter((o) => o.dseq === kept[0].dseq), two = sent.filter((o) => o.dseq === kept[0].dseq + 1);
  check(one.length >= 1 && one.every((o) => J(o) === J(kept[0])), what + ": the accepted one sent again as it was, each time: " + J(one.map((o) => o.env === kept[0].env)));
  const last = two.at(-1);
  // (its head had moved: refused once, and sealed again)
  check(two.length >= 2 && last.env !== two[0].env && last.head === f.server.head && last.after === (await f.kit.envHashOf(kept[0].env)), what + ": the other sealed under the head as it is, after the accepted one: " + J(two.map((o) => ({ head: o.head, after: o.after }))));
  check((await outbox(w)) === 0, what + ": each decided once, nothing left");
  const w2 = await fresh();
  const c2 = viewClient(w2, { e2e: { keys: other, kit: f.kit } });
  check(await until(async () => !!(await w2.stat("/one")) && !!(await w2.stat("/two")) && settled(w2, c2), 15_000), what + ": another device reads both: " + J(c2.status));
  await stop(c);
  await stop(c2);
}

async function sealedBusy() {
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c)), "sealed busy: synced");
  await ctl("log", { reset: true });
  await ctl("set", { set: { fakeOps: [{ code: "busy", detail: { retry_after: 200 } }] } });
  await w.mkdir("/busy");
  check(await until(() => settled(w, c), 15_000), "sealed busy: settled: " + J(c.status));
  const sends = sealedSends(await ctl("log"));
  check(sends.length >= 2 && sends[1].json[0] === sends[0].json[0], "sealed busy: sent again with the identical bytes (nothing was decided, the head didn't move)");
  await stop(c);
}

// The key chain, read again, has something this version doesn't know (a newer client wrote it): the client ends, saying to
// update, whether it met the new head while sending or while reading. It doesn't connect again and again, and it lets the
// lock go: an updated tab of the same browser, waiting for it, syncs.
async function sealedNewer() {
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  let reads = 0, newer = false;
  const older = { ...f.provider, chain: async (refresh) => { if (refresh && newer) { reads++; throw Object.assign(new Error("newer"), { code: "unsupported_op" }); } return f.provider.chain(refresh); } };
  const c = client(w, { e2e: { keys: older, kit: f.kit } });
  check(await until(() => settled(w, c)), "sealed newer: synced");
  // (the updated tab, waiting for the lock)
  const c2 = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  await sleep(300);
  check(c2.stats.connects === 0, "sealed newer: the other tab waits for the lock");
  const said = (x) => x.status.state === "paused" && /update Sagebrush/.test(x.status.reason ?? "");
  // (sending: the server is past the head this device seals under)
  newer = true;
  await f.move();
  await w.mkdir("/newer");
  check(await until(() => said(c), 15_000), "sealed newer: sending, ended, saying to update: " + J(c.status));
  check(await until(() => settled(w, c2), 15_000), "sealed newer: the updated tab takes the lock and sends the kept record: " + J(c2.status));
  const n = c.stats.connects;
  await sleep(1500);
  check(reads === 1 && c.stats.connects === n && c.stats.ends.outdated === 1 && said(c), "sealed newer: it doesn't connect again, and still says why: " + J({ reads, n, now: c.stats.connects, ends: c.stats.ends, s: c.status }));
  await stop(c); await stop(c2);
  // (reading: another device's op, under a head this one hasn't read yet)
  const w3 = await fresh(), other = client(w3, { e2e: { keys: await f.device(), kit: f.kit } });
  check(await until(() => settled(w3, other), 15_000), "sealed newer: another device synced: " + J(other.status));
  await ctl("log", { reset: true });
  await w3.mkdir("/theirs");
  check(await until(async () => sealedSends(await ctl("log")).length > 0 && settled(w3, other), 15_000), "sealed newer: its op in the log: " + J(other.status));
  const c4 = viewClient(w, { e2e: { keys: older, kit: f.kit } });
  check(await until(() => said(c4), 15_000) && !(await w.stat("/theirs")), "sealed newer: reading, ended, saying to update, nothing of the op applied: " + J({ s: c4.status, reads }));
  await stop(c4); await stop(other);
}

async function sealedLogFull() {
  const id = await account();
  const f = await sealedFixture(id);
  const w = await fresh();
  const c = client(w, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(w, c)), "sealed log full: synced");
  await ctl("sealedCap", { n: 0 });
  await ctl("log", { reset: true });
  await w.mkdir("/full");
  check(await until(() => c.debug().halted === "sealed-log-full" && /log is full/.test(c.status.reason ?? ""), 15_000), "sealed log full: halted, saying why: " + J(c.status));
  await senderTurn(c);
  check(sealedSends(await ctl("log")).length === 1 && (await outbox(w)) >= 1, "sealed log full: tried once, no retry loop; the record kept");
  await ctl("sealedCap", { n: 1_000_000 });
  await stop(c);
}

async function sealedForeign() {
  // (another device's sealed ops, read by a device with no sealing module: not read, the pull stops there, said)
  const id = await account();
  const f = await sealedFixture(id);
  const wa = await fresh(), wb = await fresh();
  const a = client(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "sealed foreign: A synced");
  await wa.mkdir("/from-a");
  check(await until(() => settled(wa, a), 15_000), "sealed foreign: A's op in the log");
  const b = client(wb);
  check(await until(() => b.debug().halted === "sealed-unverified" && /can't verify/.test(b.status.reason ?? ""), 15_000), "sealed foreign: B, without the module, halts at A's sealed op, saying why: " + J(b.status));
  check(!(await wb.stat("/from-a")), "sealed foreign: nothing of it applied on B");
  await stop(a);
  await stop(b);
}

async function sealedPull() {
  // (e2e PR 5c, its pull half: B verifies and opens A's sealed ops, in the log's order, and applies them; its pull's
  // state is kept with its cursor, so after a reload A's next op still verifies, chained after the last B verified)
  const id = await account();
  const f = await sealedFixture(id);
  const h0 = f.server.head;
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = client(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "sealed pull: A synced");
  await wa.mkdir("/pa");
  await wa.create("/pa/one.txt", { content: "one" });
  check(await until(() => settled(wa, a), 15_000), "sealed pull: A's ops in the log: " + J(a.status));
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => !!(await wb.stat("/pa/one.txt")) && settled(wb, b), 15_000), "sealed pull: B verified, opened and applied A's sealed ops: " + J({ status: b.status, halted: b.debug().halted, why: b.stats.sealedHalt }));
  const ns = nsOf(b);
  const kept = await metaGet(wb.ws, `sync:${ns}:sealedPull`);
  const cursor = await metaGet(wb.ws, `sync:${ns}:cursor`);
  check(kept && kept.seq === cursor && Object.keys(kept.devices).length >= 1, "sealed pull: what B verified is kept with its cursor (the same seq): " + J({ kept: kept && { seq: kept.seq, floor: kept.floor }, cursor }));
  await stop(b);
  await wa.create("/pa/two.txt", { content: "two" });
  check(await until(() => settled(wa, a), 15_000), "sealed pull: A's next op in the log");
  const b2 = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => !!(await wb.stat("/pa/two.txt")), 15_000) && b2.debug().halted === undefined, "sealed pull: after a reload, A's next op verifies (chained after the last B kept) and applies: " + J({ halted: b2.debug().halted, why: b2.stats.sealedHalt }));
  // (the floor, kept too: A's next op served at a head from before the ones B has verified halts by the floor, before
  // any other check, so a reload can't lower it)
  await ctl("set", { set: { tamperIndexHead: h0, tamperFor: wb.device, serverNotices: true } });
  await wa.create("/pa/three.txt", { content: "three" });
  check(await until(() => b2.debug().halted === "sealed-halt", 15_000) && /already passed/.test(b2.stats.sealedHalt), "sealed pull: after the reload, an op served at an earlier head halts by the floor B kept: " + J({ why: b2.stats.sealedHalt }));
  await stop(a);
  await stop(b2);
}

// (e2e PR 3b-2) Files between two devices of one end-to-end account: sealed at their keyed address, under the epoch of
// the op that names them, and nothing of a file (its bytes, its SHA-256) in any request; downloaded, opened and checked
// against the index; tampered or misaddressed downloads refused; one blob for one file in one epoch; an older epoch's
// file still opened after the account moves on; the guard; a file that grows past the largest PUT never sent.
async function sealedBlobs() {
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const binOf = async (w, p) => { const r = (await w.read(p).catch(() => null))?.content; return r instanceof Uint8Array ? r : typeof r === "string" ? new TextEncoder().encode(r) : null; };
  const hexOf = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
  const has = (hay, needle) => { outer: for (let i = 0; hay && i + needle.length <= hay.length; i++) { for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer; return true; } return false; };
  // (each device's requests to the sync API, recorded: method, path, headers, body, status; `alter` may change an answer)
  const recording = (rec, alter) => async (input, init = {}) => {
    const url = String(input), body = init.body;
    const e = { method: init.method ?? "GET", url, headers: { ...(init.headers ?? {}) }, body: body instanceof Uint8Array ? body.slice() : typeof body === "string" ? new TextEncoder().encode(body) : null };
    rec.push(e);
    const res = await fetch(input, init);
    e.status = res.status;
    return alter ? alter(url, res) : res;
  };
  const recA = [], recB = [];
  let alterB = null;
  const clock = fakeClock();
  const keep = { ...W.CLIENT };
  const wa = await fresh(), wb = await fresh();
  // (the server tells each device when the log moves: B's clock is a fake one, so it never asks by itself)
  await ctl("set", { set: { serverNotices: true } });
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit }, fetch: recording(recA) });
  let b = null;
  try {
    check(await until(() => settled(wa, a)), "sealed blobs: A synced");
    const files = { "/sb/empty.bin": new Uint8Array(0), "/sb/one.bin": bytes(1, 9), "/sb/pattern.bin": Uint8Array.from({ length: 5000 }, (_, i) => (i * 131 + 7) & 0xff), "/sb/big.bin": bytes((1 << 20) + 1, 3) };
    await wa.mkdir("/sb");
    for (const [p, c] of Object.entries(files)) await wa.create(p, { content: c });
    check(await until(() => settled(wa, a), 20_000), "sealed blobs: A's files up");
    const shas = await Promise.all(Object.values(files).map(hexOf));
    // ---- the wire: nothing of a file in any request of A's
    const blobPaths = recA.filter((e) => e.url.includes("/api/sync/v1/blob/"));
    const puts = recA.filter((e) => e.method === "PUT");
    const leaks = recA.filter((e) => shas.some((h) => e.url.includes(h) || JSON.stringify(e.headers).includes(h) || has(e.body, new TextEncoder().encode(h))) || has(e.body, files["/sb/pattern.bin"].subarray(0, 64)) || has(e.body, files["/sb/big.bin"].subarray(1000, 1064)));
    check(puts.length === 4 && blobPaths.every((e) => /\/blob\/a1:[0-9a-f]{64}$/.test(e.url)) && puts.every((e) => e.body && new TextDecoder().decode(e.body.subarray(0, 4)) === "SBB1") && leaks.length === 0 && !recA.some((e) => e.url.includes("/blobs/check")),
      "sealed blobs: A's four PUTs are sealed frames at a1: addresses; no request names a file's SHA-256 or holds its bytes, and nothing is checked by them: " + J({ puts: puts.length, leaks: leaks.map((e) => e.method + " " + e.url.slice(-70)) }));
    // ---- B, another device of the account: every file downloaded, opened, checked and installed
    W.CLIENT.downloadsAtOnce = 1;
    b = viewClient(wb, { e2e: { keys: pb, kit: f.kit }, fetch: recording(recB, (url, res) => (alterB ? alterB(url, res) : res)), clock });
    const same = async (p) => { const e = await wb.stat(p); if (!e || e.remote) return false; const got = await binOf(wb, p); const want = files[p]; return got instanceof Uint8Array ? got.length === want.length && got.every((x, i) => x === want[i]) : false; };
    check(await until(async () => { for (const p of Object.keys(files)) if (!(await same(p))) return false; return true; }, 30_000), "sealed blobs: B has every file, byte for byte (empty, one byte, a pattern, one past a chunk): opened from its sealed frame");
    check(recB.filter((e) => e.url.includes("/api/sync/v1/blob/")).every((e) => /\/blob\/a1:[0-9a-f]{64}$/.test(e.url)), "sealed blobs: B asked for each by its a1: address only");
    // ---- dedup: the same file again, from B: one blob (the PUT answered have)
    await wb.create("/sb/again.bin", { content: files["/sb/pattern.bin"] });
    check(await until(() => settled(wb, b), 15_000), "sealed blobs: B's copy up");
    const aPut = puts.find((e) => e.body.length === f.kit.sealedSize(5000)), bPut = recB.filter((e) => e.method === "PUT").at(-1);
    check(aPut && bPut && aPut.url === bPut.url && bPut.status === 200, "sealed blobs: the same file in the same epoch from another device: the same address, and the server already holds it (have): " + J({ a: aPut?.url.slice(-20), b: bPut?.url.slice(-20), status: bPut?.status }));
    // ---- tampering, served to B: a flipped byte, then another file's frame of the same length: refused, nothing kept;
    // then, served as it is, the file opens and is installed
    const nsB = nsOf(b);
    const decoy = bytes(4000, 200);
    const nPut = recA.filter((e) => e.method === "PUT").length;
    await wa.create("/sb/decoy.bin", { content: decoy });
    check(await until(() => recA.filter((e) => e.method === "PUT").length > nPut, 15_000), "sealed blobs: (a decoy of the same size up)");
    const decoyFrame = recA.filter((e) => e.method === "PUT").at(-1).body;
    check(await until(async () => (await binOf(wb, "/sb/decoy.bin"))?.length === 4000, 20_000), "sealed blobs: (B has the decoy)");
    for (const [what, make] of [
      ["a flipped byte", async (res) => { const u = new Uint8Array(await res.arrayBuffer()); u[u.length - 3] ^= 1; return u; }],
      ["another file's frame", async (res) => { await res.arrayBuffer(); return decoyFrame.slice(); }],
    ]) {
      const p = `/sb/t-${what.length}.bin`, content = bytes(4000, what.length);
      let served = 0;
      alterB = async (url, res) => {
        if (!url.includes("/blob/a1:") || served) return res;
        served++;
        const body = await make(res);
        return new Response(body, { status: 200, headers: { "content-length": String(body.length) } });
      };
      const failed = b.stats.fetchFailed;
      await wa.create(p, { content });
      check(await until(() => b.stats.fetchFailed > failed, 20_000), `sealed blobs: ${what} served to B: refused`);
      // (the note on its entry is written just after the failure is counted: waited for)
      check(await until(async () => { const e = await wb.stat(p); return e?.remote === true && /didn't open/.test(e.fetchFailed?.why ?? ""); }), `sealed blobs: …nothing installed, and why said on its entry: ` + J((await wb.stat(p))?.fetchFailed));
      alterB = null;
      await armed(b, "fetch");
      await clock.advance(3_600_000);
      check(await until(async () => { const g = await binOf(wb, p); return g?.length === 4000 && g.every((x, i) => x === content[i]); }, 20_000), `sealed blobs: …and served as it is, on its next try, the file is opened and installed`);
    }
    // ---- an address altered where B keeps it: the download refused (it isn't the file's address under its epoch)
    {
      await ctl("set", { set: { fakeHttp: [{ method: "GET", path: "/api/sync/v1/blob/", status: 429, body: { error: "rate", retry_after: 600_000 }, times: 1 }] } });
      const content = bytes(3000, 77), sha = await hexOf(content);
      await wa.create("/sb/moved.bin", { content });
      check(await until(async () => (await metaGet(wb.ws, `sync:${nsB}:fetchPause`))?.until > clock.now(), 20_000), "sealed blobs: (B's downloads paused)");
      const at = await metaGet(wb.ws, `sync:${W.genPrefix(nsB, 0)}:addr:${sha}`);
      const other = aPut.url.slice(aPut.url.lastIndexOf("/") + 1);
      check(at && /^a1:/.test(at.address) && at.address !== other, "sealed blobs: B keeps the file's address and epoch, from its verified op: " + J(at));
      await rawPut(wb.ws, "meta", { ...at, address: other }, `sync:${W.genPrefix(nsB, 0)}:addr:${sha}`);
      const failed = b.stats.fetchFailed;
      if (!(await until(() => !b.fetching))) throw new Error("download queue still running");
      await clock.advance(600_001);
      check(await until(() => b.stats.fetchFailed > failed, 20_000) && (await wb.stat("/sb/moved.bin"))?.remote === true, "sealed blobs: the address B keeps altered (another file's): the download refused, nothing installed");
      await rawPut(wb.ws, "meta", at, `sync:${W.genPrefix(nsB, 0)}:addr:${sha}`);
      await armed(b, "fetch");
      await clock.advance(3_600_000);
      check(await until(async () => (await binOf(wb, "/sb/moved.bin"))?.length === 3000, 20_000), "sealed blobs: …its own address back, the next try opens and installs it");
    }
    // ---- a file of an older epoch, after the account moves on: still opened under its own epoch's keys; a new one is
    // sealed under the new epoch, at that epoch's address
    {
      const old = bytes(2000, 41), oldSha = await hexOf(old);
      await wa.create("/sb/old.bin", { content: old });
      check(await until(() => settled(wa, a), 15_000), "sealed blobs: a file up under the first epoch");
      const n = await f.epoch();
      const neu = bytes(2000, 42), neuSha = await hexOf(neu);
      const before = recA.length;
      await wa.create("/sb/new.bin", { content: neu });
      check(await until(() => settled(wa, a), 15_000), "sealed blobs: a file up after the epoch moved");
      const k1 = await f.provider.epochKeys(1), kn = await f.provider.epochKeys(n);
      const hexB = (h) => Uint8Array.from({ length: 32 }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16));
      // (A may seal it first under the head it last knew, be told that head is stale, and seal it again under the new one:
      // its blob then goes up again, at the new epoch's address; the op the log keeps names that one)
      const put = recA.slice(before).filter((e) => e.method === "PUT").at(-1);
      const want = (await f.kit.sealFile(kn, hexB(neuSha), neu)).address, notOld = (await f.kit.sealFile(k1, hexB(neuSha), neu)).address;
      check(put && put.url.endsWith(want) && want !== notOld, "sealed blobs: a file made after the epoch moved is sealed at the new epoch's address: " + J({ puts: recA.slice(before).filter((e) => e.method === "PUT").map((e) => e.url.slice(-12)), want: want.slice(-12), old: notOld.slice(-12) }));
      const wc = await fresh();
      const c3 = viewClient(wc, { e2e: { keys: await f.device(), kit: f.kit } });
      const got = async (p, b2) => { const g = await binOf(wc, p); return g instanceof Uint8Array && g.length === b2.length && g.every((x, i) => x === b2[i]); };
      check(await until(async () => (await got("/sb/old.bin", old)) && (await got("/sb/new.bin", neu)), 30_000), "sealed blobs: a device added after: the older epoch's file opened under that epoch's keys, the newer under its own");
      const at = await metaGet(wc.ws, `sync:${W.genPrefix(nsOf(c3), 0)}:addr:${oldSha}`);
      check(at?.epoch === 1, "sealed blobs: …the older file's address kept with its epoch (1): " + J(at));
      await stop(c3);
    }
    // ---- the guard: with e2e, a request naming a file by its SHA-256, or a plain body, throws before it is made
    {
      const n0 = recA.length, sha = shas[2];
      const tries = [
        await a.http("PUT", `/api/sync/v1/blob/${sha}`, files["/sb/pattern.bin"], { "x-sb-ct-sha256": sha }).then(() => "sent", () => "thrown"),
        await a.http("PUT", `/api/sync/v1/blob/a1:${sha}`, files["/sb/pattern.bin"], { "x-sb-ct-sha256": sha }).then(() => "sent", () => "thrown"),
        await a.http("POST", "/api/sync/v1/blobs/check", { blobs: [{ address: sha, ct_sha256: sha, size: 5000 }] }).then(() => "sent", () => "thrown"),
        await a.http("GET", "/api/sync/v1/manifest/" + sha).then(() => "sent", () => "thrown"),
      ];
      check(J(tries) === J(["thrown", "thrown", "thrown", "thrown"]) && recA.length === n0, "sealed blobs: the guard: a blob named by its SHA-256, a plain body at an a1: address, a check by SHA-256, a manifest: each throws, and no request is made: " + J(tries));
      // (paths as fetch would resolve them: each form below would reach a guarded route with a file's SHA-256 or bytes;
      // each throws, before any request; and the guard's own path check, apart from the body's: a frame-bodied PUT at a
      // SHA-256, and a GET at one)
      const a1 = puts[0].url.slice(puts[0].url.indexOf("/blob/") + 6), frame = puts[0].body;
      const plainBody = files["/sb/pattern.bin"];
      const forms = [
        ["PUT", `/api/sync/v1/blob/${sha}?`, plainBody],
        ["PUT", `/api/sync/v1/x/../blob/${sha}`, plainBody],
        ["GET", `/api/sync/v1/./blob/${sha}`],
        ["POST", "/api/sync/v1/blobs/check?", { blobs: [{ address: sha, ct_sha256: sha, size: 5000 }] }],
        ["PUT", `/api/sync/v1/x/../manifest/${sha}`, plainBody],
        ["PUT", `/api/sync/v1/blob/${a1}/../${sha}`, plainBody],
        ["GET", `/api/sync/v1/blob/${sha}#x`],
        ["POST", "/api/sync/v1/./blobs/check", { blobs: [{ address: sha, ct_sha256: sha, size: 5000 }] }],
        ["PUT", `/api/sync/v1/blob/${sha}`, frame],
        ["GET", `/api/sync/v1/blob/${sha}`],
      ];
      const n1 = recA.length, out = [];
      for (const [m, p, body] of forms) out.push(await a.http(m, p, body, {}).then(() => "sent", (e) => (/end-to-end client never sends/.test(e?.message) ? "guarded" : "other: " + e?.message)));
      check(out.every((x) => x === "guarded") && recA.length === n1, "sealed blobs: the guard on the path as fetch resolves it: a query, a fragment, a \"..\" or \".\" segment, each before any request; and its path check alone (a frame at a SHA-256, a GET at one): " + J(out));
    }
    // ---- a file that grows past the largest PUT: its new version never sent, nor any piece of it; B keeps the old
    {
      W.CLIENT.maxPut = 6000;
      const small = bytes(3000, 5), grown = bytes(5990, 6);
      await wa.create("/sb/grow.bin", { content: small });
      check(await until(async () => { const g = await binOf(wb, "/sb/grow.bin"); return g instanceof Uint8Array && g.length === 3000; }, 20_000), "sealed blobs: a file under the largest PUT, synced");
      const n0 = recA.filter((e) => e.method === "PUT" || e.url.includes("/manifest")).length;
      await wa.write("/sb/grow.bin", grown);
      // (its op scanned into A's outbox (it stays there, undecided: never sent), then a whole turn of A's sender, which is
      // where any upload of it would be made)
      check(await until(async () => (await metaGet(wa.ws, `sync:${nsOf(a)}:scanned`)) >= (await wa.lastSeq()), 15_000), "sealed blobs: the grown version scanned");
      await senderTurn(a);
      const after = recA.filter((e) => e.method === "PUT" || e.url.includes("/manifest")).length;
      const g = await binOf(wb, "/sb/grow.bin");
      check(after === n0 && g instanceof Uint8Array && g.length === 3000, "sealed blobs: grown past the largest PUT (its sealed frame larger still): no PUT, no manifest, nothing of it sent; B keeps the version it had: " + J({ puts: after - n0, b: g?.length }));
    }
  } finally {
    Object.assign(W.CLIENT, keep);
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    if (b) await stop(b);
  }
}
// (M2b) A sealed op that doesn't verify halts the index, but not notebooks: their requests still go on the same
// connection (every document key they use is the ledger's, verified before the halt and frozen by it). Any other halt,
// a rebuild's here, still stops them.
async function docsUnderSealedHalt() {
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = client(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "docs under a sealed halt: A synced");
  // (B's notebooks' sync, keyed, its link to the connection kept)
  const keys = { account: f.provider.account, current: async () => { throw new Error("no patch is sealed in this case"); }, find: async () => null };
  const ds = new W.DocSync({ keys });
  const was = ds.connected.bind(ds);
  let link = null;
  ds.connected = (l) => { link = l; return was(l); };
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit }, docs: ds });
  check(await until(async () => (await settled(wb, b)) && link !== null), "docs under a sealed halt: B synced, its notebooks' sync connected");
  const ask = () => link.ask(link.reserve(), { t: "pull", owner: link.owner, doc: "d0c5d0c5d0c5", epoch: 1, after: 0 });
  const before = await ask();
  await ctl("set", { set: { tamperIndexEnv: 1, tamperFor: wb.device, serverNotices: true } });
  await wa.mkdir("/halts-b");
  check(await until(() => b.debug().halted === "sealed-halt", 15_000), "docs under a sealed halt: B's index halted at the op that doesn't verify: " + J(b.debug().halted));
  const under = await ask();
  const busy = (r) => r?.t === "error" && r.code === "busy" && /not connected/.test(r.detail?.message ?? "");
  const bare = (r) => { const { req, ...rest } = r ?? {}; return J(rest); };
  check(!busy(before) && !busy(under) && bare(under) === bare(before), "docs under a sealed halt: a notebook's request still reaches the server, answered as before the halt: " + J({ before, under }));
  await ctl("set", { set: { tamperIndexEnv: 0, serverNotices: false } });
  await stop(b);
  await stop(a);
  // (the sealed log full: the index halts at its next send, and notebooks still go on)
  const wf = await fresh();
  const dsf = new W.DocSync({ keys });
  const wasf = dsf.connected.bind(dsf);
  let linkf = null;
  dsf.connected = (l) => { linkf = l; return wasf(l); };
  const cf = client(wf, { e2e: { keys: f.provider, kit: f.kit }, docs: dsf });
  check(await until(async () => (await settled(wf, cf)) && linkf !== null), "docs under a full sealed log: synced, its notebooks' sync connected");
  const askf = () => linkf.ask(linkf.reserve(), { t: "pull", owner: linkf.owner, doc: "d0c5d0c5d0c7", epoch: 1, after: 0 });
  const beforeF = await askf();
  await ctl("sealedCap", { n: 0 });
  await wf.mkdir("/fills");
  check(await until(() => cf.debug().halted === "sealed-log-full", 15_000), "docs under a full sealed log: the index halted (sealed-log-full): " + J(cf.debug().halted));
  const underF = await askf();
  check(!busy(beforeF) && !busy(underF) && bare(underF) === bare(beforeF), "docs under a full sealed log: a notebook's request still reaches the server, answered as before: " + J({ beforeF, underF }));
  await ctl("sealedCap", { n: 1_000_000 });
  await stop(cf);
  // (the control: a rebuild's halt (invalid) stops notebooks as before; on an account of its own, so the halt is the
  // rebuild's and nothing else's)
  await account();
  const wc = await fresh();
  const ds2 = new W.DocSync({ keys });
  const was2 = ds2.connected.bind(ds2);
  let link2 = null;
  ds2.connected = (l) => { link2 = l; return was2(l); };
  const c0 = client(wc);
  check(await until(() => c0.status.state === "synced"), "docs under a halt, control: synced");
  await stop(c0);
  await wc.mkdir("/r1");
  await ctl("set", { set: { fakeOps: [{ code: "invalid", detail: { message: "too many refused ops: rebuild from the server's log" } }] } });
  const c = client(wc, { docs: ds2 });
  check(await until(() => c.debug().halted === "invalid" && link2 !== null), "docs under a halt, control: a rebuild's halt (invalid): " + J(c.debug().halted));
  const r = await link2.ask(link2.reserve(), { t: "pull", owner: link2.owner, doc: "d0c5d0c5d0c6", epoch: 1, after: 0 });
  check(busy(r), "docs under a halt, control: under any other halt notebooks still get busy, nothing sent: " + J(r));
  await stop(c);
}
// (M2b) A halt freezes the index where it stopped: nothing past its cursor is asked for or applied, so the document
// keys notebooks read under it are the ones verified before it. (1) B halts at an op that doesn't verify; the server
// then serves valid envelopes again, and A declares a new document's key: a live notice, the idle pull and a liveness
// check ask B for nothing, its cursor stays, and neither current nor exact gives the new key (exact: "halted"). (2) A
// page asked for before a halt and answered after it (the sealed log full meanwhile): nothing of it applied.
async function docKeysFrozenAtHalt() {
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "frozen at a halt: A synced");
  const clock = fakeClock(), net = fakeNet(true);
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit }, clock, net });
  check(await until(() => settled(wb, b)), "frozen at a halt: B synced");
  await ctl("set", { set: { tamperIndexEnv: 1, tamperFor: wb.device, serverNotices: true } });
  await wa.mkdir("/frozen-b");
  check(await until(() => b.debug().halted === "sealed-halt", 15_000), "frozen at a halt: B halted at the op that doesn't verify: " + J(b.debug().halted));
  const haltCursor = b.debug().cursor, pulls = b.stats.pulls;
  await ctl("set", { set: { tamperIndexEnv: 0, serverNotices: true } });
  const doc = crypto.randomUUID(), D = await declFor(f, f.provider, doc, 1);
  const declared = await outcome(a.docDeclarations().declare(D), 15_000);
  check(declared.ok?.cekId === D.cekId, "frozen at a halt: A's new document key confirmed, after B's halt");
  // (a live notice past B's cursor, the idle pull's wake, and a liveness check (the network back))
  // (a notice waited for until B's socket of the moment has it (its index_changed at `head`) and B's message chain has
  // handled it: B's handler wrapped for that one frame)
  const noticeHandled = async (head) => {
    const ws = b.conn.ws, h = ws.onmessage;
    let got = false;
    ws.onmessage = (ev) => { try { const m = JSON.parse(ev.data); if (m.t === "index_changed" && m.head === head) got = true; } catch {} h.call(ws, ev); };
    try {
      await ctl("notice", { head });
      check(await until(() => got, 5000), "frozen at a halt: B heard the notice at " + head);
      await b.conn.chain;
    } finally { if (ws.onmessage !== h) ws.onmessage = h; }
  };
  await noticeHandled(haltCursor + 10);
  const afterNotice = b.stats.pulls;
  await clock.advance(W.CLIENT.idlePullMs + 1000);
  await b.conn.chain;
  const afterIdle = b.stats.pulls;
  net.back();
  await b.conn.chain;
  const db = b.docDeclarations();
  const cur = await db.current(doc, f.server.head);
  const ex = await outcome(db.exact(doc, D.cekId, 1), 1_000);
  const seen = { haltCursor, cursor: b.debug().cursor, halted: b.debug().halted, pulls: { notice: afterNotice - pulls, idle: afterIdle - afterNotice, live: b.stats.pulls - afterIdle }, current: cur?.cekId === D.cekId, exact: ex.ok ? ex.ok.cekId === D.cekId : ex.code ?? "pending" };
  check(afterNotice === pulls && afterIdle === pulls && b.stats.pulls === pulls, "frozen at a halt: a live notice, the idle pull and a liveness check send no pull_index: " + J(seen));
  check(b.debug().cursor === haltCursor && b.debug().halted === "sealed-halt", "frozen at a halt: B's cursor where it halted, the halt kept: " + J(seen));
  check(cur === null && ex.code === "halted", "frozen at a halt: no key declared after the halt readable (current none, exact \"halted\"): " + J(seen));
  // (a rebuild's log read is the freeze's one exception, and never under a sealed halt: a log mode set under one (no
  // path sets one today) still asks for nothing)
  b.conn.logMode = true;
  await noticeHandled(haltCursor + 20);
  check(b.stats.pulls === pulls && b.debug().cursor === haltCursor, "frozen at a halt: a log mode under a sealed halt asks for no page: " + J({ pulls: b.stats.pulls - pulls, cursor: b.debug().cursor }));
  await ctl("set", { set: { serverNotices: false } });
  await stop(b);
  // (2) a page in flight at a halt
  const pc = await f.device();
  const wc = await fresh();
  const c = viewClient(wc, { e2e: { keys: pc, kit: f.kit } });
  check(await until(() => settled(wc, c)), "frozen at a halt, in flight: C synced");
  await ctl("set", { set: { holdPulled: 1, holdPulledFor: wc.device, serverNotices: true } });
  const doc2 = crypto.randomUUID(), D2 = await declFor(f, f.provider, doc2, 1);
  const declared2 = await outcome(a.docDeclarations().declare(D2), 15_000);
  check(declared2.ok?.cekId === D2.cekId, "frozen at a halt, in flight: A's new document key confirmed");
  check(await until(async () => (await ctl("log")).got.some((g) => g.held), 10_000), "frozen at a halt, in flight: C's pull answered, the answer held on its way");
  const before = c.debug().cursor;
  await ctl("sealedCap", { n: 0 });
  await wc.mkdir("/frozen-c");
  check(await until(() => c.debug().halted === "sealed-log-full", 15_000), "frozen at a halt, in flight: C halted (the sealed log full) with the page out: " + J(c.debug().halted));
  await ctl("release");
  if (!(await until(() => !c.conn.pulling))) throw new Error("held pull not answered");
  await c.conn.chain;
  const cur2 = await c.docDeclarations().current(doc2, f.server.head);
  const ex2 = await outcome(c.docDeclarations().exact(doc2, D2.cekId, 1), 1_000);
  const seen2 = { before, cursor: c.debug().cursor, halted: c.debug().halted, current: cur2?.cekId === D2.cekId, exact: ex2.ok ? ex2.ok.cekId === D2.cekId : ex2.code ?? "pending" };
  check(c.debug().cursor === before && cur2 === null && ex2.code === "halted", "frozen at a halt, in flight: the page answered after the halt applied nothing (the cursor kept, the new key unreadable): " + J(seen2));
  await ctl("sealedCap", { n: 1_000_000 });
  await ctl("set", { set: { serverNotices: false } });
  await stop(c);
  await stop(a);
}
async function sealedPullHalt() {
  // (a sealed op served altered: B halts at it, deterministically, nothing of it applied, the cursor where it was; for
  // every kind of change, the reference lists' form included (never another error, which would end the connection and
  // read the op again, untouched))
  const many = Array.from({ length: 65 }, (_, i) => i.toString(16).padStart(64, "0"));
  const kinds = [
    ["envelope", { tamperIndexEnv: 1 }],
    ["an add twice", { tamperIndexField: { field: "adds", value: ["3".repeat(64), "3".repeat(64)], sticky: true } }],
    ["65 adds", { tamperIndexField: { field: "adds", value: many, sticky: true } }],
    ["a release twice", { tamperIndexField: { field: "releases", value: [{ address: "4".repeat(64), add: 1 }, { address: "4".repeat(64), add: 1 }], sticky: true } }],
    ["65 releases", { tamperIndexField: { field: "releases", value: many.map((address) => ({ address, add: 1 })), sticky: true } }],
    ["a release in the old form", { tamperIndexField: { field: "releases", value: ["4".repeat(64)], sticky: true } }],
  ];
  for (const [kind, set] of kinds) {
    const id = await account();
    const f = await sealedFixture(id);
    const pb = await f.device();
    const wa = await fresh(), wb = await fresh();
    const a = client(wa, { e2e: { keys: f.provider, kit: f.kit } });
    check(await until(() => settled(wa, a)), `sealed pull halt (${kind}): A synced`);
    const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
    check(await until(() => settled(wb, b)), `sealed pull halt (${kind}): B synced`);
    const cursor0 = await metaGet(wb.ws, `sync:${nsOf(b)}:cursor`);
    await ctl("set", { set: { ...set, tamperFor: wb.device, serverNotices: true } });
    await wa.mkdir("/tampered");
    check(await until(() => b.debug().halted === "sealed-halt" && /doesn't verify/.test(b.status.reason ?? ""), 15_000), `sealed pull halt (${kind}): B halted, saying the log doesn't verify: ` + J({ status: b.status, why: b.stats.sealedHalt }));
    await senderTurn(b);
    const ns = nsOf(b);
    const pull0 = J(await metaGet(wb.ws, `sync:${ns}:sealedPull`) ?? null);
    check(b.debug().halted === "sealed-halt" && !(await wb.stat("/tampered")) && (await metaGet(wb.ws, `sync:${ns}:cursor`)) === cursor0, `sealed pull halt (${kind}): still halted, nothing of it applied, B's cursor where it was`);
    await stop(b);
    if (set.tamperIndexField?.sticky) {
      // (a server that keeps serving it: after a reload B halts again at the same op, nothing applied, its cursor and
      // what it had verified unchanged)
      const b2 = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
      check(await until(() => b2.debug().halted === "sealed-halt", 15_000), `sealed pull halt (${kind}): after a reload, halted again at it: ` + J({ why: b2.stats.sealedHalt }));
      await senderTurn(b2);
      check(!(await wb.stat("/tampered")) && (await metaGet(wb.ws, `sync:${ns}:cursor`)) === cursor0 && J(await metaGet(wb.ws, `sync:${ns}:sealedPull`) ?? null) === pull0,
        `sealed pull halt (${kind}): after the reload, nothing applied, the cursor and what B verified unchanged`);
      await stop(b2);
      await ctl("set", { set: { tamperIndexField: null } });
    }
    await stop(a);
  }
}

// ---- e2e PR 5d: the index's references released, and every device's check of a release

/** The reference server's index references for an account: [address, add seq, the seq that released it or null]. */
const refRows = async (id) => (await ctl("indexRefs", { account: id })).rows.map(([k, rel]) => [k.slice(0, k.lastIndexOf(":")), Number(k.slice(k.lastIndexOf(":") + 1)), rel]);
/** A data file's content as text, or null if it isn't there. */
const contentOf = async (w, p) => {
  const c = (await w.read(p).catch(() => null))?.content;
  return c instanceof Uint8Array ? new TextDecoder().decode(c) : c ?? null;
};
/** A device's ledger (its meta's index references, without the sweep's own stamps and place). */
const ledgerOf = (ws) => new Promise((ok, no) => {
  const tx = ws.transaction("meta", "readonly"), st = tx.objectStore("meta"), range = IDBKeyRange.bound("sync:", "sync;");
  const ks = st.getAllKeys(range), vs = st.getAll(range);
  tx.oncomplete = () => ok(J(ks.result.map((k, i) => [k, vs.result[i]]).filter(([k]) => k.includes(":refs:") && !k.includes(":refs:d:") && !k.endsWith(":refs:scan"))));
  tx.onerror = () => no(tx.error);
});
/** Sweeps every time the log is read to its end, an add due at once after its first sight (on), or as shipped (off). */
const sweepNow = (on) => {
  Object.assign(W.REFS, { dueMs: on ? 0 : 24 * 3600_000 });
  Object.assign(W.SWEEP, on ? { everyMs: 0, jitterMs: 0 } : { everyMs: 10 * 60_000, jitterMs: 60_000 });
};
/** A file made and written twice by `w`: its three index adds on the server, oldest first. */
async function threeAdds(id, w, c, path) {
  await w.create(path, { content: "one" });
  await w.write(path, "two");
  await w.write(path, "three");
  check(await until(() => settled(w, c), 15_000), `(${path}: three writes in the log)`);
  return (await refRows(id)).filter(([, , rel]) => rel === null).sort((x, y) => x[1] - y[1]).slice(-3).map(([address, add]) => ({ address, add }));
}

async function releaseSweep() {
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  sweepNow(true);
  try {
    const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
    check(await until(() => settled(wa, a)), "release sweep: A synced");
    const adds = await threeAdds(id, wa, a, "/r.txt");
    check(adds.length === 3, "release sweep: three live index adds on the server: " + J(adds));
    await wa.remove("/r.txt");
    await wa.emptyTrash();
    check(await until(() => settled(wa, a), 15_000), "release sweep: the file forgotten");
    // (the first sweep after it only stamps what it sees due; a later read of the log to its end releases)
    for (let i = 0; i < 3 && !(await refRows(id)).every(([, , rel]) => rel !== null); i++) {
      await wa.mkdir("/tick" + i);
      await until(() => settled(wa, a), 15_000);
    }
    const rows = await refRows(id);
    // (its three writes' adds, and no other: a removal names no bytes)
    check(rows.length === 3 && rows.every(([, , rel]) => rel !== null) && a.debug().halted === undefined, "release sweep: every add the forgotten file held released, and none made by its removal, by A's sweeps: " + J(rows));
    // (B told of each new op, so it reads the log to its end)
    await ctl("set", { set: { serverNotices: true } });
    const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
    // (each device's keys are under its own namespace's index generation: compared without it)
    const bare = async (w) => (await ledgerOf(w.ws)).replace(/sync:[^"]*?#\d+:refs:/g, "refs:");
    const same = async () => (await bare(wa)) === (await bare(wb));
    check(await until(async () => (await settled(wb, b)) && b.debug().cursor === a.debug().cursor && (await same()), 15_000) && b.debug().halted === undefined, "release sweep: B reads the release ops, checks each against what it verified before it, and goes on: " + J({ b: b.debug(), a: a.debug().cursor, why: b.stats.sealedHalt }));
    check((await ledgerOf(wa.ws)).length > 2 && (await same()), "release sweep: A's ledger and B's are the same");
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  } finally {
    sweepNow(false);
  }
}

async function releaseHistory() {
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "release history: A synced");
  const adds = await threeAdds(id, wa, a, "/h.txt");
  await wa.dropVersions("/h.txt");
  const done = await until(async () => (await refRows(id)).filter(([, , rel]) => rel !== null).length === 2, 15_000);
  const rows = await refRows(id), live = rows.filter(([, , rel]) => rel === null);
  check(done && live.length === 1 && live[0][1] === adds[2].add, "release history: delete old versions released the file's two older adds at once, its current bytes' add live: " + J(rows));
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => (await settled(wb, b)) && (await contentOf(wb, "/h.txt")) === "three", 15_000) && b.debug().halted === undefined, "release history: B accepts the release (history of a live file) and has the file as it is: " + J({ halted: b.debug().halted, why: b.stats.sealedHalt }));
  await stop(a);
  await stop(b);
}

async function releaseHistoryEarly() {
  // (delete old versions asked at once after the writes, before the verified index has them: the request waits in the
  // scan until it has, so the history released is the history the person saw, never an older ledger's (nothing lost))
  const id = await account();
  const f = await sealedFixture(id);
  const wa = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "release history early: A synced");
  await wa.create("/e.txt", { content: "one" });
  await wa.write("/e.txt", "two");
  await wa.write("/e.txt", "three");
  await wa.dropVersions("/e.txt");
  const done = await until(async () => (await refRows(id)).filter(([, , rel]) => rel !== null).length === 2 && settled(wa, a), 20_000);
  const rows = (await refRows(id)).sort((x, y) => x[1] - y[1]);
  check(done && rows.length === 3 && rows[0][2] !== null && rows[1][2] !== null && rows[2][2] === null,
    "release history early: asked before its writes were confirmed, it still released the two older adds once the index had them, the current one live: " + J(rows));
  await stop(a);
}

async function releaseHistoryView() {
  // (delete old versions releases what the person saw, never more: A asks when its third version is current; before A's
  // request is made into releases (held behind A's own outstanding op), B writes a fourth and A verifies it. Only the
  // first two go: the third, current in A's view, stays held, as history now)
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  let holdSops = false;
  const held = [];
  class Holding extends WebSocket {
    send(data) {
      if (holdSops && typeof data === "string" && data.includes('"t":"sops"')) { held.push(() => super.send(data)); return; }
      super.send(data);
    }
  }
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit }, WebSocket: Holding });
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), "release history view: A and B synced");
  await ctl("set", { set: { serverNotices: true } });
  const adds = await threeAdds(id, wa, a, "/v.txt");
  check(await until(async () => (await settled(wb, b)) && (await contentOf(wb, "/v.txt")) === "three", 15_000), "release history view: B has the third version");
  holdSops = true;
  await wa.mkdir("/v-held");
  await wa.dropVersions("/v.txt");
  await wb.write("/v.txt", "four");
  check(await until(async () => (await settled(wb, b)) && (await contentOf(wa, "/v.txt")) === "four", 15_000), "release history view: B's fourth version written, and verified by A, while A's request waits");
  holdSops = false;
  for (const go of held.splice(0)) go();
  check(await until(async () => (await refRows(id)).filter(([x, sq, rel]) => adds.some((p) => p.address === x && p.add === sq) && rel !== null).length >= 2 && settled(wa, a), 20_000), "release history view: A's request made into releases");
  await sleep(500);
  const mine = (await refRows(id)).filter(([x, sq]) => adds.some((p) => p.address === x && p.add === sq)).sort((x, y) => x[1] - y[1]);
  check(mine.length === 3 && mine[0][2] !== null && mine[1][2] !== null && mine[2][2] === null && a.debug().halted === undefined && b.debug().halted === undefined,
    "release history view: only the two versions A saw as old went; the third (current when A asked) stays held: " + J(mine));
  await ctl("set", { set: { serverNotices: false } });
  await stop(a);
  await stop(b);
}

async function releaseBacklog() {
  // (a backlog queued while A was stopped, read a page of two ops at a time: a create, two writes, "delete old versions",
  // then a mkdir. The scan waits at the request until A's own writes are in the index, and yields meanwhile, so they are
  // sent; the request then goes, in order, and the mkdir after it; across a reload in the middle too)
  const id = await account();
  const f = await sealedFixture(id);
  const wa = await fresh();
  const a0 = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a0)), "release backlog: A synced");
  await stop(a0);
  const page = W.OUTBOX.page;
  W.OUTBOX.page = 2;
  try {
    await wa.create("/k.txt", { content: "one" });
    await wa.write("/k.txt", "two");
    await wa.write("/k.txt", "three");
    await wa.dropVersions("/k.txt");
    const folder = await wa.mkdir("/k-after");
    // (let the writes reach the server but drop their acks, even if sent separately: the scan must
    // still be waiting at the request when the first client stops)
    await ctl("set", { set: { dropAcks: 3 } });
    const a1 = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
    check(await until(ackDropped), "release backlog: a write reached the server before the reload");
    await stop(a1);
    await ctl("set", { set: { dropAcks: 0 } });
    const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
    const done = await until(async () => (await settled(wa, a)) && (await refRows(id)).filter(([, , rel]) => rel !== null).length === 2, 20_000);
    const rows = (await refRows(id)).sort((x, y) => x[1] - y[1]);
    check(done && rows.length === 3 && rows[0][2] !== null && rows[1][2] !== null && rows[2][2] === null && a.debug().halted === undefined,
      "release backlog: two ops a page, a reload in the middle: the writes sent, then the request's two older adds released, the current one live: " + J(rows));
    // (the mkdir after the request went too, after it)
    const log = (await ctl("indexRefs", { account: id })).rows.length;
    const stat = await wa.stat("/k-after");
    const records = await all(wa.ws, "outbox");
    check(log === 3, "release backlog: reference count: " + log);
    check(!!stat, "release backlog: /k-after: " + J(stat));
    check(records.length === 0, "release backlog: remaining outbox records: " + J({ count: records.length, records }));
    // (the echo clears the outbox before its page is applied to the confirmed index)
    let confirmed;
    const sent = await until(async () => {
      confirmed = await W.confirmedEntry(wa, nsOf(a), folder.fid);
      return confirmed?.path === "/k-after" && confirmed.seq > rows[0]?.[2] && confirmed.seq > rows[1]?.[2];
    });
    check(sent, "release backlog: mkdir confirmed after both releases: " + J({ confirmed, rows }));
    await stop(a);
  } finally {
    W.OUTBOX.page = page;
  }
}

async function releaseGeneration() {
  // (a request's view is its namespace's: after "Delete my synced data" and sync on again (a new server generation, seqs
  // from 1 again), a request asked in the old one releases nothing in the new one, though the new one's adds have seqs
  // within its old view; a request asked in the new one releases its own history as usual)
  const id = await account();
  const f = await sealedFixture(id);
  const wa = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "release generation: A synced");
  await threeAdds(id, wa, a, "/g.txt");
  const ns1 = nsOf(a), view1 = await metaGet(wa.ws, `sync:${ns1}:cursor`), gen1 = Number(ns1.split(":")[1]);
  await stop(a);
  const del = await post("/api/sync/v1/delete", { confirm: "delete", generation: gen1 });
  check(del.status === 202, "(release generation: the synced data deleted)");
  check((await post("/api/sync/v1/enable", {})).ok, "(release generation: sync on again)");
  const a2 = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(async () => (await settled(wa, a2)) && nsOf(a2) !== ns1, 20_000), "release generation: A synced in the new generation: " + J({ ns: nsOf(a2), status: a2.status }));
  // (the file adopted into the new generation first, then two writes, each settled)
  check(await until(async () => (await settled(wa, a2)) && (await refRows(id)).length >= 1, 15_000), "(release generation: the file adopted into the new generation)");
  await wa.write("/g.txt", "four");
  check(await until(async () => (await settled(wa, a2)) && (await refRows(id)).length >= 2, 15_000), "(release generation: a write in the new generation)");
  await wa.write("/g.txt", "five");
  check(await until(async () => (await settled(wa, a2)) && (await refRows(id)).length >= 3, 15_000), "(release generation: another)");
  const rows0 = await refRows(id);
  check(rows0.length >= 2 && rows0.some(([, sq]) => sq <= view1), "(release generation: the new generation's adds have seqs within the old view): " + J({ rows0, view1, refused: await metaGet(wa.ws, `sync:${nsOf(a2)}:refused`), debug: a2.debug(), stats: { opsSent: a2.stats.opsSent, puts: a2.stats.puts }, entry: await wa.stat("/g.txt") }));
  // (the old generation's request, as it would be if asked before the switch and scanned after it)
  await new Promise((ok, no) => {
    const tx = wa.ws.transaction("ops", "readwrite");
    tx.objectStore("ops").add({ t: Date.now(), device: wa.device, by: "person", op: "dropVersions", path: "/g.txt", kind: "file", view: view1, viewNs: ns1 });
    tx.oncomplete = ok;
    tx.onerror = () => no(tx.error);
  });
  await wa.mkdir("/g-after");
  check(await until(async () => (await settled(wa, a2)) && !!(await wa.stat("/g-after")), 15_000), "(release generation: the op after it sent)");
  await sleep(500);
  check((await refRows(id)).every(([, , rel]) => rel === null), "release generation: the old generation's request released nothing in the new one: " + J(await refRows(id)));
  // (and one asked now releases this generation's history)
  await wa.dropVersions("/g.txt");
  check(await until(async () => (await refRows(id)).some(([, , rel]) => rel !== null), 15_000) && a2.debug().halted === undefined, "release generation: a request asked in the new generation releases its history: " + J(await refRows(id)));
  await stop(a2);
}

async function releaseGenerationMid() {
  // (the public request, switched under while it runs: "delete old versions" asked while A's namespace is current, held
  // after its deletion and before its log; meanwhile sync's data is deleted and sync turned on again, a new namespace B.
  // The request is logged naming A and A's view, as asked, never B: it releases nothing in B, whose adds have seqs
  // within A's view)
  const id = await account();
  const f = await sealedFixture(id);
  const wa = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "release generation mid: A synced");
  await threeAdds(id, wa, a, "/m.txt");
  const ns1 = nsOf(a), gen1 = Number(ns1.split(":")[1]);
  // (A's view as the request is asked: its cursor can still move while the request starts (its own echoes are still
  // being applied), so the request's view is bounded by A's cursor just before the call and A's cursor at the hold,
  // both A's namespace's, never read again after the switch)
  let reached, go, a2 = null, viewBefore = null, viewAtHold = null;
  const atLog = new Promise((r) => { reached = r; }), gate = new Promise((r) => { go = r; });
  W.DROP_HOOK.beforeLog = async () => { viewAtHold = await metaGet(wa.ws, `sync:${ns1}:cursor`); reached(); await gate; };
  try {
    viewBefore = await metaGet(wa.ws, `sync:${ns1}:cursor`);
    const drop = wa.dropVersions("/m.txt");
    check(await Promise.race([atLog.then(() => true), sleep(15_000).then(() => false)]), "(release generation mid: the request held before its log, its deletion done)");
    await stop(a);
    const del = await post("/api/sync/v1/delete", { confirm: "delete", generation: gen1 });
    check(del.status === 202, "(release generation mid: the synced data deleted)");
    check((await post("/api/sync/v1/enable", {})).ok, "(release generation mid: sync on again)");
    a2 = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
    check(await until(async () => nsOf(a2) !== undefined && nsOf(a2) !== ns1 && (await metaGet(wa.ws, "sync:current"))?.ns === nsOf(a2), 20_000),
      "release generation mid: sync:current switched to the new namespace while the request was held: " + J({ ns: nsOf(a2), current: await metaGet(wa.ws, "sync:current") }));
    go();
    await drop;
  } finally {
    W.DROP_HOOK.beforeLog = undefined;
    go();
  }
  const ops = await new Promise((ok, no) => { const r = wa.ws.transaction("ops").objectStore("ops").getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const logged = ops.filter((o) => o.op === "dropVersions").at(-1);
  check(logged?.viewNs === ns1 && Number.isInteger(logged?.view) && logged.view >= viewBefore && logged.view <= viewAtHold, "release generation mid: the request names the namespace and view it was asked in (A's: its view between A's cursor just before it and at its hold), not the one current when it was logged: " + J({ logged, ns1, viewBefore, viewAtHold, ns2: nsOf(a2) }));
  // (B's history made after: adopted, then two writes, each settled; then an op after the request, and nothing released)
  check(await until(async () => (await settled(wa, a2)) && (await refRows(id)).length >= 1, 15_000), "(release generation mid: the file adopted into the new generation)");
  await wa.write("/m.txt", "four");
  check(await until(async () => (await settled(wa, a2)) && (await refRows(id)).length >= 2, 15_000), "(release generation mid: a write in the new generation)");
  await wa.write("/m.txt", "five");
  check(await until(async () => (await settled(wa, a2)) && (await refRows(id)).length >= 3, 15_000), "(release generation mid: another)");
  await wa.mkdir("/m-after");
  check(await until(async () => (await settled(wa, a2)) && !!(await wa.stat("/m-after")), 15_000), "(release generation mid: the op after it sent)");
  await sleep(500);
  check((await refRows(id)).every(([, , rel]) => rel === null), "release generation mid: the request asked in A released nothing in B: " + J(await refRows(id)));
  await stop(a2);
}

async function releaseCurrent() {
  // (a current device signs a release of a live file's current bytes: the server takes it (it can't see which bytes
  // are current); every device's check of that release stops there, nothing of it kept, after a reload too)
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "release current: A synced");
  const adds = await threeAdds(id, wa, a, "/c.txt");
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => (await settled(wb, b)) && (await contentOf(wb, "/c.txt")) === "three", 15_000), "release current: B has the file");
  const ns = nsOf(b), cursor0 = await metaGet(wb.ws, `sync:${ns}:cursor`), ledger0 = await ledgerOf(wb.ws);
  await ctl("set", { set: { serverNotices: true } });
  await a.testRelease([adds[0], adds[2]]);
  check(await until(async () => (await refRows(id)).filter(([, , rel]) => rel !== null).length === 2, 15_000), "release current: the server accepted the release (history and the current bytes' add)");
  await wa.mkdir("/after");
  check(await until(() => b.debug().halted === "sealed-halt", 15_000) && /current bytes/.test(b.stats.sealedHalt ?? ""), "release current: B stops at it, saying it would end a live file's current bytes: " + J({ halted: b.debug().halted, why: b.stats.sealedHalt }));
  await sleep(300);
  check((await metaGet(wb.ws, `sync:${ns}:cursor`)) === cursor0 && (await ledgerOf(wb.ws)) === ledger0 && !(await wb.stat("/after")) && (await contentOf(wb, "/c.txt")) === "three",
    "release current: nothing of it kept on B (its cursor and ledger as they were; nothing after it applied; the file as it was)");
  check(await until(() => a.debug().halted === "sealed-halt", 15_000), "release current: A, reading its own release back, stops there too");
  await stop(b);
  const b2 = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(() => b2.debug().halted === "sealed-halt", 15_000) && (await metaGet(wb.ws, `sync:${ns}:cursor`)) === cursor0 && (await ledgerOf(wb.ws)) === ledger0, "release current: after a reload, B stops at it again, nothing kept");
  await ctl("set", { set: { serverNotices: false } });
  await stop(b2);
  await stop(a);
}

async function releaseRace() {
  // (B releases one add of a forgotten file; A, before it has read that, releases three including it: refused. A's
  // next read of the log to its end finds that one ended by B: a race. The other two, still live and eligible, go again
  // once, and are accepted)
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "release race: A synced");
  const adds = await threeAdds(id, wa, a, "/x.txt");
  await wa.remove("/x.txt");
  await wa.emptyTrash();
  check(await until(() => settled(wa, a), 15_000), "release race: the file forgotten");
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => (await settled(wb, b)) && !(await wb.stat("/x.txt")), 15_000), "release race: B has read it all");
  const dB = await b.testRelease([adds[1]]);
  check(await until(async () => (await refRows(id)).some(([address, add, rel]) => address === adds[1].address && add === adds[1].add && rel !== null), 15_000), "release race: B's release of the middle add accepted: " + J({ dB, adds, rows: await refRows(id) }));
  await ctl("log", { reset: true });
  await a.testRelease(adds);
  const mine = (rows) => rows.filter(([address, add]) => adds.some((p) => p.address === address && p.add === add));
  const ended = await until(async () => mine(await refRows(id)).every(([, , rel]) => rel !== null), 15_000);
  const sends = itemsOf(sealedSends(await ctl("log"))).length;
  check(ended && a.debug().halted === undefined, "release race: A's three refused, then the two still live sent again and accepted; A goes on: " + J({ rows: await refRows(id), debug: a.debug(), why: a.stats.sealedHalt, sent: itemsOf(sealedSends(await ctl("log"))).map((o) => ({ dseq: o.dseq, releases: o.releases })), acks: (await ctl("log")).got?.slice?.(-5) }));
  await sleep(500);
  check(itemsOf(sealedSends(await ctl("log"))).length === sends && sends === 2, "release race: exactly the refused release and its one resend: " + J({ sends }));
  await stop(a);
  await stop(b);
}

async function releaseUnexplained() {
  // (a release refused when not one pair it named was ended meanwhile: the log isn't what this device verified; it stops)
  const id = await account();
  const f = await sealedFixture(id);
  const wa = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "release unexplained: A synced");
  const adds = await threeAdds(id, wa, a, "/u.txt");
  await a.testRelease([{ address: adds[0].address, add: adds[2].add + 1000 }]);
  check(await until(() => a.debug().halted === "sealed-halt", 15_000) && /doesn't say why/.test(a.stats.sealedHalt ?? "") && (await refRows(id)).every(([, , rel]) => rel === null),
    "release unexplained: refused, and no pair it named ended since: A stops, saying so; nothing released: " + J({ debug: a.debug(), why: a.stats.sealedHalt, rows: await refRows(id) }));
  await stop(a);
}

async function releasePlaintext() {
  // (a plaintext write after sealed ones, alone in the page a device reads it in, as an older client of the account might
  // send one up: no device applies it.  B stops at it, says so, and keeps the file and its sealed adds as they were)
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  let plain = false;
  const recordOf = (w, ns, dseq) => new Promise((ok, no) => {
    const tx = w.ws.transaction("outbox", "readonly"), r = tx.objectStore("outbox").get([ns, dseq]);
    tx.oncomplete = () => ok(r.result);
    tx.onerror = () => no(tx.error);
  });
  class PlainOnce extends WebSocket {
    send(data) {
      if (plain && typeof data === "string" && data.includes('"t":"sops"')) {
        plain = false;
        const m = JSON.parse(data), dseq = JSON.parse(m.json?.[0] ?? "null")?.dseq ?? m.ops?.[0]?.dseq;
        // (and its bytes as such a client puts them, at their own SHA-256: an end-to-end client never does, e2e PR 3b-2)
        recordOf(wa, nsOf(a), dseq).then(async (r) => {
          const bytes = new TextEncoder().encode("four");
          await fetch(`/api/sync/v1/blob/${r.op.sha256}`, { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/octet-stream", "x-sb-ct-sha256": r.op.sha256 }, body: bytes });
          super.send(JSON.stringify({ t: "ops", req: m.req, ops: [r.op] }));
        });
        return;
      }
      super.send(data);
    }
  }
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit }, WebSocket: PlainOnce });
  check(await until(() => settled(wa, a)), "release plaintext: A synced");
  await threeAdds(id, wa, a, "/p.txt");
  await ctl("set", { set: { serverNotices: true } });
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => (await settled(wb, b)) && (await contentOf(wb, "/p.txt")) === "three", 15_000), "release plaintext: B has the file");
  const nsB = nsOf(b), fid = (await wb.stat("/p.txt")).fid, gen = `${nsB}#${(await metaGet(wb.ws, `sync:${nsB}:indexGen`)) ?? 0}`;
  check(typeof (await metaGet(wb.ws, `sync:${gen}:refs:c:${fid}`)) === "number" && (await metaGet(wb.ws, `sync:${gen}:refs:c:${fid}`)) > 0, "release plaintext: B's ledger: the file's current bytes held by its last sealed add");
  // (as a server that still took such a write would have it: this one, as the real one, refuses it once there are keys)
  await ctl("takePlain", { on: true });
  plain = true;
  await wa.write("/p.txt", "four");
  const at = await metaGet(wb.ws, `sync:${nsB}:cursor`), held = await metaGet(wb.ws, `sync:${gen}:refs:c:${fid}`);
  check(await until(() => b.debug().halted === "sealed-halt" && b.status.state === "paused", 15_000) && /isn't sealed/.test(b.stats.sealedHalt), "release plaintext: B stops at the plaintext write, said: " + J([b.status, b.debug().halted, b.stats.sealedHalt]));
  await senderTurn(b);
  check((await contentOf(wb, "/p.txt")) === "three" && (await metaGet(wb.ws, `sync:${nsB}:cursor`)) === at && (await metaGet(wb.ws, `sync:${gen}:refs:c:${fid}`)) === held, "release plaintext: …its file, its place in the log and its ledger as they were: " + J([await contentOf(wb, "/p.txt"), at, held]));
  await ctl("takePlain", { on: false });
  await ctl("set", { set: { serverNotices: false } });
  await stop(a);
  await stop(b);
}

/** A forgotten file of `w`'s with three adds, read by both devices: its three adds. */
async function forgottenThree(id, wa, a, wb, b, path) {
  const adds = await threeAdds(id, wa, a, path);
  await wa.remove(path);
  await wa.emptyTrash();
  check(await until(() => settled(wa, a), 15_000), `(${path} forgotten)`);
  check(await until(async () => (await settled(wb, b)) && !(await wb.stat(path)), 15_000), `(${path}: B has read it all)`);
  return adds;
}
const refusedOf = (w, c) => metaGet(w.ws, `sync:${nsOf(c)}:releaseRefused`);

async function releaseRetry() {
  // (two successive partial races, across a reload: A's release of three adds is refused (B ended one first); A is
  // reloaded before its check; then its one resend is refused too (B ended another meanwhile). That resend is never sent
  // a third time: its pair still live is dropped, for a later sweep; nothing stops)
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  let holdSops = false;
  const held = [];
  class Holding extends WebSocket {
    send(data) {
      if (holdSops && typeof data === "string" && data.includes('"t":"sops"')) { held.push(() => super.send(data)); return; }
      super.send(data);
    }
  }
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), "release retry: A and B synced");
  const adds = await forgottenThree(id, wa, a, wb, b, "/y.txt");
  await b.testRelease([adds[1]]);
  check(await until(async () => (await refRows(id)).some(([x, s, rel]) => x === adds[1].address && s === adds[1].add && rel !== null), 15_000), "release retry: B ended the middle add");
  W.SWEEP.hold = true;
  try {
    const d0 = await a.testRelease(adds);
    check(await until(async () => (await refusedOf(wa, a))?.length === 1, 15_000), "release retry: A's release of all three refused, its refusal kept for its check: " + J(await refusedOf(wa, a)));
    await stop(a);
    // (reloaded: the check runs at its first read of the log to its end; its resend held at the socket while B ends another)
    W.SWEEP.hold = false;
    holdSops = true;
    const a2 = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit }, WebSocket: Holding });
    check(await until(async () => held.length >= 1 && !(await refusedOf(wa, a2))?.length, 15_000), "release retry: after the reload, the check made one resend (the two pairs B hadn't ended): " + J({ held: held.length, refused: await refusedOf(wa, a2) }));
    await b.testRelease([adds[2]]);
    check(await until(async () => (await refRows(id)).some(([x, s, rel]) => x === adds[2].address && s === adds[2].add && rel !== null), 15_000), "release retry: B ended the last add meanwhile");
    holdSops = false;
    for (const go of held.splice(0)) go();
    await ctl("set", { set: { serverNotices: true } });
    await wb.mkdir("/nudge");
    check(await until(async () => (await settled(wa, a2)) && (await refusedOf(wa, a2)) === undefined && a2.stats.releasesDropped === 1, 15_000),
      "release retry: the resend refused (a second race): never sent a third time, its pair still live dropped, nothing stopped: " + J({ debug: a2.debug(), dropped: a2.stats.releasesDropped, why: a2.stats.sealedHalt, refused: await refusedOf(wa, a2) }));
    await sleep(500);
    const rows = await refRows(id), first = rows.find(([x, s]) => x === adds[0].address && s === adds[0].add);
    check(a2.debug().next === d0 + 2 && a2.debug().halted === undefined && first && first[2] === null,
      "release retry: exactly the release and its one resend (no third dseq); the first add still live, for a later sweep: " + J({ next: a2.debug().next, d0, first }));
    await ctl("set", { set: { serverNotices: false } });
    await stop(a2);
  } finally {
    W.SWEEP.hold = false;
  }
  await stop(b);
}

async function releaseRoom() {
  // (a refusal's resends admitted only as the outbox's bounds allow, the rest kept, checked, in their place: a crash in
  // the middle keeps everything as it was; no room (records, or bytes) keeps all of it; room for one record makes one,
  // the rest kept; and as room comes back it all goes. Each check is run by a read of the log to its end, which B's ops
  // cause (A's own would use the room under test))
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  let holdSops = false;
  const held = [];
  class Holding extends WebSocket {
    send(data) {
      if (holdSops && typeof data === "string" && data.includes('"t":"sops"')) { held.push(() => super.send(data)); return; }
      super.send(data);
    }
  }
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit }, WebSocket: Holding });
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), "release room: A and B synced");
  const adds = await forgottenThree(id, wa, a, wb, b, "/z.txt");
  await b.testRelease([adds[0]]);
  check(await until(async () => (await refRows(id)).some(([x, s, rel]) => x === adds[0].address && s === adds[0].add && rel !== null), 15_000), "release room: B ended the first add");
  const bounds = { ...W.OUTBOX };
  let n = 0;
  // (A told the log moved on: it reads to the log's end, and its check of its refusal runs once more (stats.releaseChecks),
  // whatever it decides; a notice, not an op, so the room under test is nobody's to use: the bounds are the page's, both
  // clients')
  const nudge = async () => {
    const k = a.stats.releaseChecks;
    n++;
    await ctl("notice", { head: (a.debug().cursor ?? 0) + 1 });
    check(await until(() => a.stats.releaseChecks > k, 20_000), `(release room: A's check ran again, nudge ${n})`);
  };
  const totals = async () => (await metaGet(wa.ws, `sync:${nsOf(a)}:outbox`)) ?? { count: 0, charged: 0 };
  const releaseRecords = async () => (await outbox(wa));
  W.SWEEP.hold = true;
  try {
    await a.testRelease(adds);
    check(await until(async () => (await refusedOf(wa, a))?.length === 1 && (await refusedOf(wa, a))[0].pairs.length === 3, 15_000), "release room: A's release of three refused, kept for its check");
    await ctl("set", { set: { serverNotices: true } });
    // (one add a release record from here: its two pairs to send again need two)
    Object.assign(W.REFS, { page: 1 });
    const before = J(await refusedOf(wa, a));
    // (a crash in the middle of the check's transaction: nothing of it kept)
    W.OUTBOX.cut = (k) => { if (k === 300) throw new Error("cut (test)"); };
    W.SWEEP.hold = false;
    await nudge();
    check(J(await refusedOf(wa, a)) === before && (await releaseRecords()) === 0 && a.stats.releaseCheckFailures >= 1 && a.debug().halted === undefined, "release room: a crash in the middle: the refusal as it was, no record made, nothing stopped: " + J({ refused: await refusedOf(wa, a), before, rows: await refRows(id), adds, dropped: a.stats.releasesDropped, why: a.stats.sealedHalt, records: await releaseRecords() }));
    W.OUTBOX.cut = null;
    // (no room by bytes)
    W.OUTBOX.maxBytes = 0;
    await nudge();
    const kept = await refusedOf(wa, a);
    check(kept?.length === 1 && kept[0].checked === true && kept[0].pairs.length === 2 && (await releaseRecords()) === 0 && (await totals()).charged <= W.OUTBOX.maxBytes,
      "release room: no room by bytes: no record, the two pairs to send again kept, checked: " + J(kept));
    W.OUTBOX.maxBytes = bounds.maxBytes;
    // (no room by records)
    W.OUTBOX.maxRecords = 0;
    await nudge();
    check(J(await refusedOf(wa, a)) === J(kept) && (await releaseRecords()) === 0 && (await totals()).count <= W.OUTBOX.maxRecords, "release room: no room by records: as it was");
    // (room for one record: one pair sent again (held at the socket, so its record stays), the other kept; another check
    // makes nothing more; then, as room comes back, the rest)
    W.OUTBOX.maxRecords = 1;
    holdSops = true;
    await nudge();
    await nudge();
    const part = await refusedOf(wa, a);
    check(part?.length === 1 && part[0].checked === true && part[0].pairs.length === 1 && part[0].pairs[0].add === adds[2].add && (await releaseRecords()) === 1 && (await totals()).count <= 1,
      "release room: room for one: the second add's record made, the third kept, checked; a second check makes nothing more: " + J({ part, records: await releaseRecords(), totals: await totals() }));
    holdSops = false;
    for (const go of held.splice(0)) go();
    check(await until(async () => (await refRows(id)).some(([x, s, rel]) => x === adds[1].address && s === adds[1].add && rel !== null), 15_000), "release room: …and accepted");
    await nudge();
    check(await until(async () => (await refRows(id)).filter(([x, s]) => adds.some((p) => p.address === x && p.add === s)).every(([, , rel]) => rel !== null) && (await refusedOf(wa, a)) === undefined, 15_000) && a.debug().halted === undefined,
      "release room: room again: the rest sent and accepted, nothing kept, nothing stopped: " + J({ rows: await refRows(id), refused: await refusedOf(wa, a) }));
  } finally {
    Object.assign(W.OUTBOX, bounds, { cut: null });
    Object.assign(W.REFS, { page: 64 });
    W.SWEEP.hold = false;
    await ctl("set", { set: { serverNotices: false } });
  }
  await stop(a);
  await stop(b);
}

// ---- document key declarations (sync-dockeys.ts; design notes e2e-doc-key-declarations r2)

const hex32 = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
/** A declaration as a device's document keys make one: a fresh CEK for `doc` in `epoch`, wrapped under that epoch's keys. */
async function declFor(f, P, doc, epoch, head) {
  const cekId = hex32();
  const { wrapped } = await f.kit.mintDocCek(await P.epochKeys(epoch), { account: P.account, document: doc, cekId, keyEpoch: epoch });
  return { document: doc, cekId, keyEpoch: epoch, wrappedCek: wrapped, head: head ?? (await P.chain(true)).head };
}
/** How a promise has ended within `ms`: its value, its code, or still pending. */
const outcome = (p, ms) => Promise.race([p.then((v) => ({ ok: v }), (e) => ({ code: e?.code ?? String(e) })), sleep(ms).then(() => ({ pending: true }))]);

async function docKeyDeclare() {
  // (A declares a document's key: confirmed, it answers its own; current and exact read it on A; B, started only now,
  // reads it from the log it verifies then (its verdict computed on that pull, never stored); two declares of one
  // (document, epoch) while the first is pending join it: one record)
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "doc key declare: A synced");
  const doc = crypto.randomUUID(), D = await declFor(f, f.provider, doc, 1);
  const da = a.docDeclarations();
  const r = await outcome(da.declare(D), 15_000);
  check(r.ok?.cekId === D.cekId && r.ok.keyEpoch === 1 && sameBytes(r.ok.wrappedCek, D.wrappedCek) && r.ok.head === f.server.head, "doc key declare: confirmed, it answers its own declaration, with its envelope's head: " + J({ r: r.ok ? { ...r.ok, wrappedCek: r.ok.wrappedCek.length } : r }));
  const cur = await da.current(doc, f.server.head);
  check(cur?.cekId === D.cekId && sameBytes(cur.wrappedCek, D.wrappedCek), "doc key declare: current on A is it");
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(() => settled(wb, b), 15_000), "doc key declare: B synced, after");
  const db = b.docDeclarations();
  const curB = await db.current(doc, f.server.head), exB = await db.exact(doc, D.cekId, 1);
  check(curB?.cekId === D.cekId && sameBytes(exB?.wrappedCek, D.wrappedCek), "doc key declare: B, reading the log afresh, has it current and exactly");
  // (join: a second declare for the same (document, epoch) while the first waits is the same promise; one record)
  const doc2 = crypto.randomUUID(), X = await declFor(f, f.provider, doc2, 1), Y = await declFor(f, f.provider, doc2, 1);
  await ctl("log", { reset: true });
  const p1 = da.declare(X), p2 = da.declare(Y);
  const r2 = await outcome(p2, 15_000);
  const items = itemsOf(sealedSends(await ctl("log")));
  check(p1 === p2 && r2.ok?.cekId === X.cekId && items.length === 1, "doc key declare: a second declare of a (document, epoch) already waiting joins it: one record, the first's answer: " + J({ same: p1 === p2, cek: r2.ok?.cekId === X.cekId, items: items.length }));
  // (a declaration the server refuses: its declare rejects "refused", nothing to rebuild, sync goes on)
  const next = await metaGet(wa.ws, `sync:${nsOf(a)}:dseq`);
  await ctl("refuseSealed", { dseq: next, code: "invalid" });
  const doc3 = crypto.randomUUID(), Z = await declFor(f, f.provider, doc3, 1);
  const rz = await outcome(da.declare(Z), 15_000);
  await wa.mkdir("/dk-after-refusal");
  check(rz.code === "refused" && (await da.current(doc3, f.server.head)) === null && await until(() => settled(wa, a), 15_000) && a.debug().halted === undefined,
    "doc key declare: a declaration the server refuses: its declare rejects \"refused\", it declares nothing, and sync goes on: " + J({ rz, halted: a.debug().halted }));
  // (the op's own head: a declare answers for the head and epoch its op was sealed under; once the chain begins
  // another epoch, current at the new head is none, until one is declared there)
  const headBefore = f.server.head;
  await f.epoch();
  const after = (await f.provider.chain(true)).head;
  check(r.ok?.head === headBefore && (await da.current(doc, after)) === null && (await da.current(doc, headBefore))?.cekId === D.cekId,
    "doc key declare: the declare answered for its op's own head and epoch; at a head of the next epoch, none is current (its provider declares anew)");
  check(a.debug().halted === undefined && b.debug().halted === undefined, "doc key declare: neither device halted");
  await stop(a);
  await stop(b);
}

async function docKeyRace() {
  // (A and B declare one document in one epoch at once: both answer the same generation, the log's first; each device
  // finds both exactly)
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } }), b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), "doc key race: A and B synced");
  await ctl("set", { set: { serverNotices: true } });
  const doc = crypto.randomUUID(), DA = await declFor(f, f.provider, doc, 1), DB = await declFor(f, pb, doc, 1);
  const [ra, rb] = await Promise.all([outcome(a.docDeclarations().declare(DA), 20_000), outcome(b.docDeclarations().declare(DB), 20_000)]);
  check(ra.ok && rb.ok && ra.ok.cekId === rb.ok.cekId && [DA.cekId, DB.cekId].includes(ra.ok.cekId), "doc key race: both declares answer the same generation (one of the two): " + J({ a: ra.ok?.cekId ?? ra, b: rb.ok?.cekId ?? rb, DA: DA.cekId, DB: DB.cekId }));
  check(await until(async () => !!(await a.docDeclarations().exact(doc, DA.cekId, 1)) && !!(await a.docDeclarations().exact(doc, DB.cekId, 1)) && !!(await b.docDeclarations().exact(doc, DA.cekId, 1)), 15_000), "doc key race: both declarations found exactly on each device");
  await ctl("set", { set: { serverNotices: false } });
  await stop(a);
  await stop(b);
}

async function docKeyEpoch() {
  // (offline: an epoch-1 declare waits, never rejected; the chain begins epoch 2; an epoch-2 declare of the same
  // document isn't joined to it. Back online: the epoch-1 one goes up sealed under an epoch-2 head, is void everywhere,
  // and its declare rejects "stale"; the epoch-2 one answers itself; no device halts)
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } });
  check(await until(() => settled(wa, a)), "doc key epoch: A synced");
  const da = a.docDeclarations(), doc = crypto.randomUUID();
  await ctl("set", { set: { closeOnOpen: 1000 } });
  await ctl("closeAll");
  check(await until(() => a.status.state !== "synced", 10_000), "(doc key epoch: A offline)");
  const D1 = await declFor(f, f.provider, doc, 1);
  const p1 = da.declare(D1);
  check((await outcome(p1, 1500)).pending === true, "doc key epoch: offline, a declare waits (neither answered nor rejected)");
  await f.epoch();
  const D2 = await declFor(f, f.provider, doc, 2);
  const p2 = da.declare(D2);
  check(p2 !== p1, "doc key epoch: a declare of the same document under another epoch isn't joined to the waiting one");
  await ctl("set", { set: { closeOnOpen: 0 } });
  const [r1, r2] = await Promise.all([outcome(p1, 20_000), outcome(p2, 20_000)]);
  check(r1.code === "stale" && r2.ok?.cekId === D2.cekId && r2.ok.keyEpoch === 2, "doc key epoch: back online, the epoch-1 declare rejects \"stale\" and the epoch-2 one answers itself: " + J({ r1, r2: r2.ok?.cekId ?? r2 }));
  const now = (await f.provider.chain(true)).head;
  check((await da.current(doc, now))?.cekId === D2.cekId && (await da.exact(doc, D1.cekId, 1)) === null, "doc key epoch: current at the new head is the epoch-2 one; the stale declaration declared nothing");
  const b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(() => settled(wb, b), 15_000) && (await b.docDeclarations().current(doc, now))?.cekId === D2.cekId && (await b.docDeclarations().exact(doc, D1.cekId, 1)) === null, "doc key epoch: B reads the same: the void declaration nothing, the epoch-2 one current");
  check(a.debug().halted === undefined && b.debug().halted === undefined, "doc key epoch: no device halted on the void declaration");
  await stop(a);
  await stop(b);
}

async function docKeyExact() {
  // (B hasn't read A's declaration yet: exact catches up once and finds it; two misses at once share one catch-up; a
  // true miss is null after one catch-up. Offline, a miss waits; sync stopped, it rejects "ended". At a halt, "halted")
  const id = await account();
  const f = await sealedFixture(id);
  const pb = await f.device();
  const wa = await fresh(), wb = await fresh();
  const a = viewClient(wa, { e2e: { keys: f.provider, kit: f.kit } }), b = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), "doc key exact: A and B synced");
  const doc = crypto.randomUUID(), D = await declFor(f, f.provider, doc, 1);
  check((await outcome(a.docDeclarations().declare(D), 15_000)).ok?.cekId === D.cekId, "(doc key exact: A declared)");
  const db = b.docDeclarations(), n0 = b.stats.dkCatchUps;
  const [hit, miss] = await Promise.all([db.exact(doc, D.cekId, 1), db.exact(doc, hex32(), 1)]);
  check(sameBytes(hit?.wrappedCek, D.wrappedCek) && miss === null && b.stats.dkCatchUps === n0 + 1, "doc key exact: a miss catches up once and finds it; a true miss at the same time shares that catch-up and is null after it: " + J({ hit: !!hit, miss, catchUps: b.stats.dkCatchUps - n0 }));
  // (offline: waits, never null)
  await ctl("set", { set: { closeOnOpen: 1000 } });
  await ctl("closeAll");
  check(await until(() => b.status.state !== "synced", 10_000), "(doc key exact: B offline)");
  const pending = db.exact(doc, hex32(), 1);
  check((await outcome(pending, 1500)).pending === true, "doc key exact: offline, a miss waits (no null on a transport failure)");
  await stop(b);
  check((await outcome(pending, 3000)).code === "ended", "doc key exact: sync stopped while it waits: rejected \"ended\"");
  await ctl("set", { set: { closeOnOpen: 0 } });
  // (a halt: B stops at a tampered op, and a waiting miss rejects "halted")
  const b2 = viewClient(wb, { e2e: { keys: pb, kit: f.kit } });
  check(await until(() => settled(wb, b2), 15_000), "(doc key exact: B again)");
  // (A's op up first, with no notice to B: B's catch-up is what reads it, and halts at it while the miss waits)
  await ctl("set", { set: { tamperIndexEnv: 1, tamperFor: wb.device, serverNotices: false } });
  await wa.mkdir("/dk-tampered");
  check(await until(() => settled(wa, a), 15_000) && b2.debug().halted === undefined, "(doc key exact: A's op up; B not halted yet)");
  const halted = b2.docDeclarations().exact(doc, hex32(), 1);
  const ho = await outcome(halted, 15_000);
  check(ho.code === "halted" && b2.debug().halted === "sealed-halt", "doc key exact: a miss waiting when the client halts rejects \"halted\": " + J({ ho, halted: b2.debug().halted, why: b2.stats.sealedHalt }));
  await stop(a);
  await stop(b2);
}

// ---- the rebuild of an end-to-end client: the server's log read back, every op of it verified and opened

const sealedWith = (f, keys = f.provider) => ({ e2e: { keys, kit: f.kit } });
/** A socket whose answers to pull_index come at most `n` ops at a time (the server's own page is 1,000); after `stop`
 * of them none comes. */
const pagedSocket = (n, stop = Infinity) => {
  let given = 0;
  return class extends WebSocket {
    set onmessage(f) {
      super.onmessage = (e) => {
        const m = typeof e.data === "string" ? JSON.parse(e.data) : {};
        if (m.t !== "index" || m.req === undefined) return f(e);
        if (given++ >= stop) return;
        f(m.ops.length > n ? { data: JSON.stringify({ ...m, ops: m.ops.slice(0, n), more: true }) } : e);
      };
    }
  };
};
/** A socket whose log pages come only once a rebuild has begun (`begun`), so that what was accepted isn't read back before it. */
const pagesAfter = (begun) => class extends WebSocket {
  set onmessage(g) { super.onmessage = async (e) => { if (typeof e.data === "string" && JSON.parse(e.data).t === "index") await until(begun); g(e); }; }
};
const obligeRebuild = (w, ns, why = "refused") => new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, why).then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
/** A device's index references, key declarations and blob addresses, without the namespace and generation they are under. */
const besideOf = async (w, ns) => {
  const at = `sync:${W.genPrefix(ns, (await metaGet(w.ws, `sync:${ns}:indexGen`)) ?? 0)}:`, out = [];
  for (const k of await keys(w.ws, "meta")) if (typeof k === "string" && k.startsWith(at) && /^(refs:[aho]:|dk:|addr:)/.test(k.slice(at.length))) out.push([k.slice(at.length), await metaGet(w.ws, k)]);
  return J(out);
};
/** B has read everything A sent, each op verified against the one before it: no halt, both the same, and the chain A goes
 * on with is the one B verified. */
async function sameLog(what, wa, a, wb, b) {
  const ok = await until(async () => (await settled(wa, a)) && (await settled(wb, b)) && a.debug().cursor === b.debug().cursor, 20_000);
  check(ok && !b.debug().halted, `${what}: the other device reads the whole log, every op after the one before it: ` + J({ a: [a.status, a.debug().cursor], b: [b.status, b.debug().halted, b.stats.sealedHalt, b.debug().cursor] }));
  const link = await metaGet(wa.ws, `sync:${nsOf(a)}:sealedPrev`), seenLink = (await metaGet(wb.ws, `sync:${nsOf(b)}:sealedPull`))?.devices[wa.device];
  check(link && J([link.dseq, link.hash]) === J([seenLink?.dseq, seenLink?.hash]), `${what}: this device's envelope chain goes on from its newest op in the log: ` + J([link, seenLink]));
  const here = await besideOf(wa, nsOf(a)), there = await besideOf(wb, nsOf(b));
  check(here.length > 2 && here === there, `${what}: its index's references, declarations and addresses are the other device's: ` + J([here.length, there.length]));
}

async function sealedRebuild() {
  // (a refused op: rebuilt from the log and resumed, as a readable client is; what was refused stays here (a refusal is
  // final), what was sent with it and later edits go up, another device reads it all; a file named before the switch is downloaded after it, a key declared before it is
  // read after it and another declared; and the next rebuild leaves nothing of the generation it replaced)
  const id = await account(), f = await sealedFixture(id), pb = await f.device();
  const wa = await fresh(), wb = await fresh(), doc = crypto.randomUUID();
  await ctl("set", { set: { serverNotices: true } });
  let a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb));
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), "sealed rebuild: both synced");
    await wa.create("/keep.txt", { content: "one" });
    await wa.write("/keep.txt", "two");
    const D1 = await declFor(f, f.provider, doc, 1);
    check((await outcome(a.docDeclarations().declare(D1), 15_000)).ok?.cekId === D1.cekId && (await until(() => settled(wa, a))), "sealed rebuild: (a file, and a key declared)");
    const ns = nsOf(a);
    await stop(a);
    await wb.create("/from-b.txt", { content: "B's own bytes" });
    check(await until(() => settled(wb, b)), "sealed rebuild: (the other device's file up)");
    // (read before anything is changed: a send run the stopped client was in may still number the first of them)
    const next = await metaGet(wa.ws, `sync:${ns}:dseq`);
    await wa.mkdir("/r1");
    await wa.create("/r2.txt", { content: "refused once" });
    await wa.mkdir("/r3");
    await ctl("refuseSealed", { dseq: next + 1, code: "invalid" });
    await ctl("log", { reset: true });
    // (its download asked for before the rebuild, and put off until after it)
    await ctl("set", { set: { fakeHttp: [{ method: "GET", path: "/api/sync/v1/blob/", status: 429, body: { error: "rate", retry_after: 3000 }, times: 1 }] } });
    let paused = null;
    W.REBUILD.before = async (phase) => { if (phase === "log" && !paused) { await until(async () => (await metaGet(wa.ws, `sync:${ns}:fetchPause`))?.until > 0); paused = [(await wa.stat("/from-b.txt"))?.remote, (await metaGet(wa.ws, `sync:${ns}:fetchPause`))?.until > 0]; } };
    a = viewClient(wa, sealedWith(f));
    check(await until(async () => a.stats.rebuildPasses >= 1 && (await settled(wa, a)), 25_000), "sealed rebuild: refused, rebuilt and resumed: " + J({ passes: a.stats.rebuildPasses, phase: a.stats.rebuildPhase, error: a.stats.rebuildError, halted: a.debug().halted, status: a.status }));
    W.REBUILD.before = null;
    const lg = await ctl("log");
    check(a.stats.rebuildPasses === 1 && lg.rebuilt.length === 1 && !(await metaGet(wa.ws, `sync:${ns}:rebuild`)) && (await metaGet(wa.ws, `sync:${ns}:indexGen`)) >= 1, "sealed rebuild: one pass, announced once, the new generation in use: " + J([a.stats.rebuildPasses, lg.rebuilt]));
    check(J(paused) === "[true,true]" && (await until(async () => (await contentOf(wa, "/from-b.txt")) === "B's own bytes", 15_000)), "sealed rebuild: a file whose download began before the switch is there after it: " + J([paused, await wa.stat("/from-b.txt")]));
    check(await until(async () => !!(await wb.stat("/r1")) && !!(await wb.stat("/r3")), 15_000) && (await contentOf(wa, "/r2.txt")) === "refused once" && !(await wb.stat("/r2.txt")), "sealed rebuild: the refused file kept here, what was sent with it on the other device: " + J([b.debug().halted, b.stats.sealedHalt, (await wb.list("/")).map((e) => e.path)]));
    const da = a.docDeclarations(), D2 = await declFor(f, f.provider, crypto.randomUUID(), 1);
    check((await outcome(da.current(doc, f.server.head), 5000)).ok?.cekId === D1.cekId && (await outcome(da.exact(doc, D1.cekId, 1), 5000)).ok?.cekId === D1.cekId, "sealed rebuild: the key declared before it is read after it");
    check((await outcome(da.declare(D2), 15_000)).ok?.cekId === D2.cekId, "sealed rebuild: …and another declared after it");
    await wa.write("/keep.txt", "three");
    check(await until(async () => (await contentOf(wb, "/keep.txt")) === "three", 15_000), "sealed rebuild: a later edit goes up");
    await wb.write("/from-b.txt", "B's later bytes");
    check(await until(async () => (await contentOf(wa, "/from-b.txt")) === "B's later bytes", 15_000), "sealed rebuild: …and the other device's later edit comes");
    await sameLog("sealed rebuild", wa, a, wb, b);
    const gen = await metaGet(wa.ws, `sync:${ns}:indexGen`), old = async (g) => (await keys(wa.ws, "meta")).filter((k) => typeof k === "string" && k.startsWith(`sync:${W.genPrefix(ns, g)}:`)).length;
    check((await old(gen)) > 0, "sealed rebuild: (the generation's own keys)");
    await obligeRebuild(wa, ns);
    a.kick();
    check(await until(async () => a.stats.rebuildPasses >= 2 && (await settled(wa, a)), 15_000), "sealed rebuild: (another)");
    await obligeRebuild(wa, ns);
    a.kick();
    check(await until(async () => a.stats.rebuildPasses >= 3 && (await settled(wa, a)), 15_000), "sealed rebuild: (and another)");
    check((await old(0)) === 0 && (await old(gen)) === 0, "sealed rebuild: nothing left of the generations replaced: " + J([await old(0), await old(gen)]));
    await sameLog("sealed rebuild, thrice", wa, a, wb, b);
  } finally {
    W.REBUILD.before = null;
    await ctl("set", { set: { serverNotices: false, fakeHttp: [] } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRebuildPlainBefore() {
  // (an account that synced unencrypted before its key chain: the server serves the log only after those entries, while
  // its head counts them.  A rebuild with nothing after them, and one with, each ends; another device too)
  const id = await account(null), wa = await fresh(), wb = await fresh(), t = "sealed rebuild, an earlier log not served";
  const a0 = viewClient(wa);
  let a = null, b = null;
  try {
    check(await until(() => settled(wa, a0)), `${t}: (synced unencrypted)`);
    for (const p of ["/p1", "/p2", "/p3"]) await wa.mkdir(p);
    await wa.create("/p.txt", { content: "before" });
    check(await until(() => settled(wa, a0)), `${t}: (four entries)`);
    const ns = nsOf(a0), head = a0.debug().cursor;
    await stop(a0);
    await ctl("set", { set: { plainSeq: head, serverNotices: true } });
    const f = await sealedFixture(id), pb = await f.device();
    const kept = async () => (await Promise.all(["/p1", "/p2", "/p3", "/p.txt"].map((p) => wa.stat(p)))).every(Boolean) && (await contentOf(wa, "/p.txt")) === "before";
    const rebuilt = async (n, what) => {
      await obligeRebuild(wa, ns);
      const pulls = a.stats.pulls;
      a.kick();
      check(await until(async () => a.stats.rebuildPasses >= n && (await settled(wa, a)) && a.status.state === "synced", 15_000), `${t}: ${what}: ` + J([a.stats.rebuildPasses, a.stats.rebuildPhase, a.debug().halted, a.debug().cursor, a.status, a.stats.rebuildError]));
      await sleep(500);
      check(a.stats.rebuildPasses === n && a.stats.pulls - pulls < 8, `${t}: …once, and no page asked for over and over: ` + J([a.stats.rebuildPasses, a.stats.pulls - pulls]));
      check(await kept(), `${t}: …what was here stays here`);
    };
    a = viewClient(wa, sealedWith(f));
    check(await until(async () => (await settled(wa, a)) && a.status.state === "synced", 15_000), `${t}: goes on, encrypted: ` + J([head, a.status, a.debug()]));
    await rebuilt(1, "nothing after them, rebuilt");
    b = viewClient(wb, sealedWith(f, pb));
    check(await until(async () => (await settled(wb, b)) && b.status.state === "synced", 15_000) && !(await wb.stat("/p1")), `${t}: a new device: synced, with nothing of them: ` + J([b.status, b.debug()]));
    await wa.create("/s.txt", { content: "sealed" });
    check(await until(async () => (await contentOf(wb, "/s.txt")) === "sealed", 15_000), `${t}: a new file goes up`);
    await rebuilt(2, "with one after them, rebuilt");
    await wa.write("/s.txt", "sealed, later");
    check(await until(async () => (await contentOf(wb, "/s.txt")) === "sealed, later", 15_000) && !a.debug().halted && !b.debug().halted, `${t}: …and a later edit goes up`);
    await stop(a);
    a = viewClient(wa, sealedWith(f));
    check(await until(async () => (await settled(wa, a)) && a.status.state === "synced", 15_000) && a.stats.rebuildPasses === 0 && (await kept()), `${t}: a reload goes on: ` + J([a.status, a.debug()]));
  } finally {
    await ctl("set", { set: { plainSeq: 0, serverNotices: false } });
    if (a) await stop(a);
    if (b) await stop(b);
  }
}

// ---- a file that can't go up: held back or refused, it never stops the rest

const BYTES = async (w, p) => { const r = (await w.read(p).catch(() => null))?.content; return r instanceof Uint8Array ? r : typeof r === "string" ? new TextEncoder().encode(r) : null; };
const shaOf = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
const isBytes = async (w, p, want) => { const g = await BYTES(w, p); return !!g && g.length === want.length && g.every((x, i) => x === want[i]); };
/** What the Storage panel says of the changes that didn't sync, in `w`. */
async function refusalsSaid(w, ns, want = /./) {
  const owner = W.SyncOwner.of(w), view = owner.view, el = document.body.appendChild(document.createElement("div"));
  owner.view = () => ({ from: "own", s: { state: "synced" } });
  const srv = fakeServer({ available: true, state: "active", generation: 2 });
  const s = W.syncSection(w, el, hostOf(w), { fetch: srv.fetch });
  try {
    await until(() => want.test(text(el)), 3000);
    return { foot: el.querySelector(".sync-foot")?.textContent ?? "", list: el.querySelector("details.sync-refused > summary")?.textContent ?? "", rows: [...el.querySelectorAll(".sync-refused-rows > div")].map((x) => x.textContent) };
  } finally {
    s.dispose();
    el.remove();
    owner.view = view;
  }
}

async function sealedTooLarge() {
  // (files over the largest PUT, one new and one that had synced: neither is sent, both say so here, and the device
  // goes on, both ways, across a rebuild and a reload; the other device keeps the version it had; one made smaller syncs)
  const id = await account(), f = await sealedFixture(id), pb = await f.device(), wa = await fresh(), wb = await fresh(), keep = { ...W.CLIENT };
  await ctl("set", { set: { serverNotices: true } });
  let a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb)), t = "sealed too large";
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    W.CLIENT.maxPut = 6000;
    const small = bytes(3000, 5), grown = bytes(5990, 6), big = bytes(9000, 7), ns = nsOf(a);
    await wa.create("/grow.bin", { content: small });
    check(await until(() => isBytes(wb, "/grow.bin", small)), `${t}: (a file synced)`);
    const grow = (await wa.stat("/grow.bin")).ident;
    await wa.write("/grow.bin", grown);
    await wa.create("/big.bin", { content: big });
    const bigSeq = await wa.lastSeq(), bigId = (await wa.stat("/big.bin")).ident;
    await wa.create("/after.txt", { content: "after" });
    const passes = () => a.stats.rebuildPasses;
    check(await until(async () => (await contentOf(wb, "/after.txt")) === "after", 15_000), `${t}: a later change of another file goes up: ` + J([a.status, a.debug().halted]));
    await wb.create("/from-b.txt", { content: "from B" });
    check(await until(async () => (await contentOf(wa, "/from-b.txt")) === "from B", 15_000), `${t}: a change of the other device's comes`);
    check(passes() === 0 && !(await metaGet(wa.ws, `sync:${ns}:rebuild`)), `${t}: no rebuild for it: ` + passes());
    check(await isBytes(wb, "/grow.bin", small) && !(await wb.stat("/big.bin")), `${t}: the other device keeps the version that synced, and has nothing of the new one`);
    const marks = async () => { const r = await W.rowIcons(wa, [grow, bigId], []); return [r.tooLarge.has(grow), r.tooLarge.has(bigId), r.up.size]; };
    check(await until(async () => J(await marks()) === "[true,true,0]", 3000), `${t}: both marked too large on the device that has them, not waiting: ` + J(await marks()));
    const said = await refusalsSaid(wa, ns, /big\.bin/);
    check(/2 changes couldn't sync/.test(said.foot) && said.rows.length === 2 && /^\/grow\.bin: too large to sync yet/.test(said.rows[0]) && /^\/big\.bin: too large to sync yet/.test(said.rows[1]) && said.rows.every((r) => /\(files of up to 5\.8 KB sync\)/.test(r) && !/missing/.test(r)), `${t}: the panel names both, with the limit: ` + J(said));
    const row = (await all(wa.ws, "syncLedger")).find((r) => r.lseq === bigSeq);
    check(row?.s === "refused" && row.d === 1 && row.code === "too_large", `${t}: who waits for that change to sync is told it was refused: ` + J(row));
    // (saved again, still too large: no second line)
    await wa.write("/big.bin", bytes(9000, 8));
    const big2 = bytes(9001, 9);
    await wa.write("/big.bin", big2);
    await wa.mkdir("/dir");
    // (moved here, and by the other device: its bytes here stay)
    await wa.rename("/big.bin", "/dir/big.bin");
    check(await until(async () => !!(await wb.stat("/dir")) && (await settled(wa, a)) && (await settled(wb, b))), `${t}: (moved)`);
    await wb.rename("/grow.bin", "/grown.bin");
    check(await until(async () => !!(await wa.stat("/grown.bin"))), `${t}: a move by the other device is made here: ` + J([a.status, b.status, a.debug().halted]));
    check((await isBytes(wa, "/grown.bin", grown)) && (await isBytes(wa, "/dir/big.bin", big2)) && (await isBytes(wb, "/grown.bin", small)) && !(await wb.stat("/dir/big.bin")), `${t}: the bytes here stay as they are, moved here or there`);
    check(J((await metaGet(wa.ws, `sync:${ns}:refused`)).map((r) => r.path)) === '["/grow.bin","/dir/big.bin"]' && passes() === 0, `${t}: one line a file, however often it is saved, by its name now; none of its moves refused: ` + J([passes(), await metaGet(wa.ws, `sync:${ns}:refused`)]));
    // (a rebuild for another reason, with one of them changed while it is offline, then two reloads)
    await stop(a);
    const grown2 = bytes(5991, 11);
    await wa.write("/grown.bin", grown2);
    await wa.create("/dir/new.bin", { content: big });
    await wa.create("/off.txt", { content: "offline" });
    await obligeRebuild(wa, ns);
    for (const n of [1, 0, 0]) {
      await ctl("log", { reset: true });
      a = viewClient(wa, sealedWith(f));
      check(await until(async () => passes() >= n && (await settled(wa, a)), 20_000) && passes() === n, `${t}: ${n ? "one rebuild" : "a reload, no rebuild"}, and synced: ` + J([passes(), a.status, a.debug().halted]));
      await senderTurn(a);
      check(passes() === n && (await isBytes(wa, "/grown.bin", grown2)) && (await isBytes(wa, "/dir/big.bin", big2)) && (await isBytes(wa, "/dir/new.bin", big)), `${t}: …the large bytes still here, not sent and rebuilt again: ` + J(passes()));
      check(J(await marks()) === "[true,true,0]", `${t}: …still marked: ` + J(await marks()));
      await stop(a);
    }
    a = viewClient(wa, sealedWith(f));
    check(await until(async () => (await contentOf(wb, "/off.txt")) === "offline", 15_000), `${t}: what was made with it while offline is up`);
    // (made smaller: they sync, on the version the other device has, no copy made)
    const s1 = bytes(2000, 12), s2 = bytes(2100, 13);
    await wa.write("/grown.bin", s1);
    await wa.write("/dir/big.bin", s2);
    check(await until(async () => (await isBytes(wb, "/grown.bin", s1)) && (await isBytes(wb, "/dir/big.bin", s2)), 20_000), `${t}: made smaller, both sync: ` + J([a.status, (await wb.list("/", { recursive: true }).catch(() => [])).map((e) => e.path)]));
    check(await until(async () => J(await marks()) === "[false,false,0]", 5000), `${t}: …and are no longer marked: ` + J(await marks()));
    check(J((await metaGet(wa.ws, `sync:${ns}:refused`)).map((r) => r.path)) === '["/dir/new.bin"]', `${t}: …nor in the panel's list: ` + J(await metaGet(wa.ws, `sync:${ns}:refused`)));
    const names = async (w) => J((await w.list("/", { recursive: true })).map((e) => e.path).filter((p) => p !== "/dir/new.bin").sort());
    check((await names(wa)) === (await names(wb)), `${t}: no conflict copy: ` + J([await names(wa), await names(wb)]));
    // (saved small and at once too large: the first goes up, and one made smaller after is made from it)
    const quick = async (want) => (await isBytes(wa, "/quick.bin", want)) && J((await metaGet(wa.ws, `sync:${ns}:refused`)).map((r) => r.path)) === '["/dir/new.bin","/quick.bin"]';
    await wa.create("/quick.bin", { content: small });
    await wa.write("/quick.bin", big);
    check(await until(async () => (await isBytes(wb, "/quick.bin", small)) && (await settled(wa, a)) && (await quick(big)), 15_000), `${t}: saved small, then too large: the first goes up, the second stays here: ` + J(await metaGet(wa.ws, `sync:${ns}:refused`)));
    await wa.write("/quick.bin", s1);
    check(await until(() => isBytes(wb, "/quick.bin", s1), 15_000) && (await names(wa)) === (await names(wb)), `${t}: …and made smaller, it goes up, no conflict copy: ` + J([await names(wa), await names(wb)]));
    // (put in Trash and deleted for good by the other device while it is too large here: the version here, which nobody else
    // has, stays in Trash here; brought back and made smaller, it syncs)
    await wa.write("/quick.bin", big2);
    check(await until(() => quick(big2), 5000), `${t}: (too large again)`);
    await wb.remove("/quick.bin");
    await wb.emptyTrash();
    check(await until(async () => (await settled(wb, b)) && b.debug().cursor === a.debug().cursor && (await settled(wa, a)), 15_000), `${t}: (deleted for good on the other device)`);
    await senderTurn(a);
    check((await isBytes(wa, "/Trash/quick.bin", big2)) && !a.debug().halted, `${t}: deleted for good there, the version here is in Trash here: ` + J([(await wa.list("/Trash")).map((e) => e.path), a.debug().halted]));
    await wa.restore("/Trash/quick.bin");
    check(await until(async () => (await settled(wa, a)) && (await isBytes(wa, "/quick.bin", big2)), 15_000) && !a.debug().halted, `${t}: …and can be brought back: ` + J([a.status, a.stats.rebuildPasses]));
    await wa.write("/quick.bin", s2);
    // (as any write of a file deleted for good meanwhile: under a name of its own)
    const back = async (w) => { const p = (await w.list("/")).find((e) => /^\/quick/.test(e.path))?.path; return !!p && isBytes(w, p, s2); };
    check(await until(async () => (await back(wa)) && (await back(wb)) && (await names(wa)) === (await names(wb)), 15_000), `${t}: …and is there again, once made smaller: ` + J([await names(wa), await names(wb), a.status, a.debug().halted]));
    // (moved while too large, the answer lost, changed again, and the log read back: the move is in it; the version here,
    // still on the one it was made from, isn't sent by the rebuild either)
    await ctl("log", { reset: true });
    await wa.write("/grown.bin", grown);
    check(await until(async () => J(await marks()) === "[true,false,0]", 5000), `${t}: (too large again)`);
    await ctl("set", { set: { dropAcks: 1, closeAfterDrop: true, dropIndex: 1 } });
    await wa.rename("/grown.bin", "/moved.bin");
    check(await until(async () => (await ctl("log")).got.some((g) => g.dropped && g.t === "ack")), `${t}: (its move's answer lost)`);
    await stop(a);
    await ctl("set", { set: { dropAcks: 0, closeAfterDrop: false, dropIndex: 0 } });
    // (no page before the rebuild has begun: the record would be confirmed by it)
    class Later extends WebSocket {
      set onmessage(g) { super.onmessage = async (e) => { if (typeof e.data === "string" && JSON.parse(e.data).t === "index") await until(() => a.conn?.rebuilding || passes() > 0); g(e); }; }
    }
    const again = async (n, what) => {
      check((await outbox(wa)) > 0, `${t}: (its record still waits)`);
      await obligeRebuild(wa, ns);
      a = viewClient(wa, { ...sealedWith(f), WebSocket: Later });
      check(await until(async () => passes() >= 1 && (await settled(wa, a)), 20_000), `${t}: ${what}: ` + J([passes(), a.status]));
      await senderTurn(a);
      check(passes() === 1 && (await isBytes(wa, "/moved.bin", n)), `${t}: …once, the version here as it was: ` + passes());
    };
    await again(grown, "its move answered by the log");
    await wa.write("/moved.bin", s2);
    check(await until(() => isBytes(wb, "/moved.bin", s2), 15_000) && (await names(wa)) === (await names(wb)), `${t}: …made smaller, it goes up, no conflict copy: ` + J([await names(wa), await names(wb)]));
    await ctl("log", { reset: true });
    await ctl("set", { set: { dropAcks: 1, closeAfterDrop: true, dropIndex: 1 } });
    await wa.rename("/moved.bin", "/moved2.bin");
    await wa.rename("/moved2.bin", "/moved.bin");
    check(await until(async () => (await ctl("log")).got.some((g) => g.dropped && g.t === "ack")), `${t}: (another answer lost)`);
    await stop(a);
    await ctl("set", { set: { dropAcks: 0, closeAfterDrop: false, dropIndex: 0 } });
    await wa.write("/moved.bin", grown2);
    await again(grown2, "too large only since: not sent by the rebuild");
    // (one in Trash and deleted for good: as any)
    await wa.remove("/moved.bin");
    check(await until(async () => !(await wb.stat("/moved.bin")) && (await settled(wa, a)), 15_000), `${t}: one moved to Trash goes there on the other device: ` + J([a.status, passes(), (await metaGet(wa.ws, `sync:${ns}:refused`)), await outbox(wa), !!(await wb.stat("/grown.bin"))]));
    await wa.emptyTrash();
    check(await until(async () => (await settled(wa, a)) && J((await metaGet(wa.ws, `sync:${ns}:refused`)).map((r) => r.path)) === '["/dir/new.bin"]', 5000), `${t}: …and one deleted for good is no longer listed: ` + J(await metaGet(wa.ws, `sync:${ns}:refused`)));
    await sameLog(t, wa, a, wb, b);
    check(passes() === 1, `${t}: never rebuilt again`);
  } finally {
    Object.assign(W.CLIENT, keep);
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}

async function sealedBytesGone() {
  // (a version whose bytes this browser no longer has when they are to be sent: refused once, and the device goes on.  Of a
  // file saved again since, the newer goes up; else the file stays as it is here, named in the panel, not sent again on a
  // rebuild or a reload, until it is saved again, the same bytes or others)
  const id = await account(), f = await sealedFixture(id), pb = await f.device(), wa = await fresh(), wb = await fresh(), cap = W.PINS.capBytes, keep = { ...W.CLIENT };
  await ctl("set", { set: { serverNotices: true } });
  let a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb)), t = "sealed bytes gone";
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    const ns = nsOf(a), one = bytes(3000, 1), two = bytes(3000, 2), three = bytes(3100, 3), lost = bytes(3000, 4), lost2 = bytes(3000, 16);
    for (const p of ["/twice.bin", "/lost.bin", "/again.bin", "/grew.bin"]) await wa.create(p, { content: one });
    check(await until(async () => (await isBytes(wb, "/twice.bin", one)) && (await isBytes(wb, "/lost.bin", one)) && (await isBytes(wb, "/again.bin", one)) && (await isBytes(wb, "/grew.bin", one))), `${t}: (four files synced)`);
    // (one the server finds too large when it is sent: as one this device knows to be, once it has been refused)
    await wa.create("/early.bin", { content: one });
    check(await until(() => isBytes(wb, "/early.bin", one)), `${t}: (another)`);
    await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 413, body: { error: "too_large" }, times: 1 }] } });
    const early = bytes(3300, 9), ident = (await wa.stat("/early.bin")).ident;
    await wa.write("/early.bin", early);
    check(await until(async () => a.stats.rebuildPasses === 1 && (await settled(wa, a)), 20_000), `${t}: refused as too large, rebuilt: ` + J([a.stats.rebuildPasses, a.status]));
    await wa.write("/early.bin", early);
    await obligeRebuild(wa, ns);
    a.kick();
    check(await until(async () => a.stats.rebuildPasses === 2 && (await settled(wa, a)), 20_000), `${t}: (another rebuild)`);
    await senderTurn(a);
    check(a.stats.rebuildPasses === 2 && (await isBytes(wa, "/early.bin", early)) && (await isBytes(wb, "/early.bin", one)) && (await W.rowIcons(wa, [ident], [])).tooLarge.has(ident) && /^\/early\.bin: too large to sync yet\. It stays/.test((await refusalsSaid(wa, ns, /early\.bin/)).rows[0]), `${t}: …kept here and marked, not sent again as it is: ` + J([a.stats.rebuildPasses, await metaGet(wa.ws, `sync:${ns}:refused`)]));
    const fits = bytes(3000, 14);
    await wa.write("/early.bin", fits);
    check(await until(async () => (await isBytes(wb, "/early.bin", fits)) && !(await W.rowIcons(wa, [ident], [])).tooLarge.size, 15_000), `${t}: …until it is changed`);
    // (their next versions have their records, and wait: no upload is taken; then the bytes of each go)
    await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 503, body: { error: "unavailable" }, times: 1000 }] } });
    W.PINS.capBytes = 0;
    await wa.write("/twice.bin", two);
    await wa.write("/lost.bin", lost);
    await wa.write("/again.bin", lost2);
    await wa.write("/grew.bin", bytes(3000, 15));
    check(await until(async () => (await outbox(wa)) === 4 && (await metaGet(wa.ws, `sync:${ns}:scanned`)) >= (await wa.lastSeq()), 10_000), `${t}: (four records wait): ` + (await outbox(wa)));
    await stop(a);
    await wa.write("/twice.bin", three);
    // (a newer version while the older one's record waits: held for its answer)
    W.CLIENT.maxPut = 6000;
    const grew = bytes(7000, 8);
    await wa.write("/grew.bin", grew);
    const grewSeq = await wa.lastSeq();
    const wreck = async (p) => { const e = await wa.stat(p); await rawPut(wa.ws, "fileBytes", bytes(3000, 99), e.fid); };
    await wreck("/lost.bin");
    await wreck("/again.bin");
    await wa.create("/later.txt", { content: "later" });
    await ctl("set", { set: { fakeHttp: [] } });
    a = viewClient(wa, sealedWith(f));
    check(await until(async () => (await isBytes(wb, "/twice.bin", three)) && (await contentOf(wb, "/later.txt")) === "later", 40_000), `${t}: the newer version goes up, and what was made after: ` + J([a.status, a.debug().halted, a.stats.rebuildPasses, await outbox(wa)]));
    check(await until(() => settled(wa, a), 20_000) && a.stats.rebuildPasses >= 1, `${t}: refused, rebuilt, synced: ` + J([a.stats.rebuildPasses, a.status]));
    await wb.create("/from-b.txt", { content: "from B" });
    check(await until(async () => (await contentOf(wa, "/from-b.txt")) === "from B", 15_000), `${t}: a change of the other device's comes`);
    check((await isBytes(wa, "/twice.bin", three)) && (await wa.stat("/lost.bin")).sha256 === (await shaOf(lost)) && (await isBytes(wb, "/lost.bin", one)), `${t}: the file stays as it is here, and the version before it there`);
    const said = await refusalsSaid(wa, ns, /lost\.bin/);
    check((await isBytes(wa, "/grew.bin", grew)) && (await isBytes(wb, "/grew.bin", one)) && said.rows.filter((r) => /^\/grew\.bin: too large to sync yet/.test(r)).length === 1, `${t}: one whose newer version is too large stays, said so: ` + J([(await BYTES(wa, "/grew.bin"))?.slice(0, 2), (await BYTES(wb, "/grew.bin"))?.slice(0, 2), (await wa.stat("/grew.bin")).size, (await wa.list("/")).map((e) => e.path), said.rows]));
    check(said.rows.filter((r) => /^\/(lost|again)\.bin: this version's contents couldn't be read here, or the server didn't take them/.test(r)).length === 2 && !said.rows.some((r) => /^\/(lost|again)\.bin: missing/.test(r)), `${t}: the panel says so of both: ` + J(said.rows));
    const row = (await all(wa.ws, "syncLedger")).find((r) => r.lseq === grewSeq);
    check(row?.s === "refused" && row.code === "too_large", `${t}: …never sent itself: ` + J(row));
    await wa.write("/again.bin", lost2);
    check(await until(() => isBytes(wb, "/again.bin", lost2), 20_000), `${t}: saved again with the same bytes, it goes up: ` + J([a.status, await metaGet(wa.ws, `sync:${ns}:refused`)]));
    await stop(a);
    await obligeRebuild(wa, ns);
    for (const n of [1, 0]) {
      a = viewClient(wa, sealedWith(f));
      check(await until(async () => a.stats.rebuildPasses >= n && (await settled(wa, a)), 20_000), `${t}: ${n ? "a rebuild" : "a reload"}: ` + J([a.stats.rebuildPasses, a.status]));
      await senderTurn(a);
      check(a.stats.rebuildPasses === n && (await wa.stat("/lost.bin")).sha256 === (await shaOf(lost)), `${t}: …not sent and refused again, the file as it was here: ` + a.stats.rebuildPasses);
      if (n) await stop(a);
    }
    const four = bytes(3200, 5);
    await wa.write("/lost.bin", four);
    check(await until(() => isBytes(wb, "/lost.bin", four), 20_000), `${t}: saved again, it syncs: ` + J([a.status, await outbox(wa), a.stats.rebuildPasses]));
    check(a.stats.rebuildPasses === 0 && J((await metaGet(wa.ws, `sync:${ns}:refused`)).filter((r) => r.id).map((r) => r.path)) === '["/grew.bin"]' && (await until(async () => J((await wa.list("/")).map((e) => e.path)) === J((await wb.list("/")).map((e) => e.path)), 5000)), `${t}: …no copy made, nothing of them left in the panel: ` + J([a.stats.rebuildPasses, await metaGet(wa.ws, `sync:${ns}:refused`), (await wa.list("/")).map((e) => e.path)]));
    await sameLog(t, wa, a, wb, b);
  } finally {
    W.PINS.capBytes = cap;
    Object.assign(W.CLIENT, keep);
    await ctl("set", { set: { serverNotices: false, fakeHttp: [] } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRebuildInvalid() {
  // (the server asks for a rebuild: the undecided record goes up after it, once, sealed again)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh();
  const a0 = viewClient(wa, sealedWith(f));
  check(await until(() => settled(wa, a0)), "sealed rebuild, invalid: synced");
  await wa.create("/first.txt", { content: "first" });
  await until(() => settled(wa, a0));
  await stop(a0);
  await wa.mkdir("/k1");
  await ctl("log", { reset: true });
  await ctl("set", { set: { serverNotices: true, fakeOps: [{ code: "invalid", detail: { message: "too many refused ops: rebuild from the server's log" } }] } });
  const a = viewClient(wa, sealedWith(f)), b = viewClient(wb, sealedWith(f, pb));
  try {
    check(await until(async () => a.stats.rebuildPasses >= 1 && (await settled(wa, a)), 20_000), "sealed rebuild, invalid: rebuilt and resumed: " + J([a.stats.rebuildPhase, a.stats.rebuildError, a.debug().halted, a.status]));
    const sent = (await ctl("log")).sent.map((m) => m.t).filter((t) => t === "sops" || t === "rebuilt");
    check(J(sent) === J(["sops", "rebuilt", "sops"]), "sealed rebuild, invalid: announced before anything more is sent, then the record once: " + J(sent));
    await wa.mkdir("/after");
    check(await until(async () => !!(await wb.stat("/k1")) && !!(await wb.stat("/after")), 15_000), "sealed rebuild, invalid: it and a later edit are on the other device");
    await sameLog("sealed rebuild, invalid", wa, a, wb, b);
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRebuildBehind() {
  // (an older copy of the workspace, its own edits at dseqs the server decided for other ops, its envelope chain ending
  // earlier: rebuilt, its edits sent anew after the server's; the releases the person asked for, one in its outbox and one
  // the scan hadn't come to, are made again, once, and a waiting key declaration goes, neither taken for a file or folder)
  const id = await account(), f = await sealedFixture(id), pb = await f.device();
  const w1 = await fresh(), wb = await fresh();
  const c1 = viewClient(w1, sealedWith(f));
  check(await until(() => settled(w1, c1)), "sealed rebuild, behind: the first copy synced");
  // (its chain's first link, which the older copy goes on from)
  await w1.mkdir("/a0");
  check(await until(() => settled(w1, c1)), "sealed rebuild, behind: (its first change up)");
  const first = await metaGet(w1.ws, `sync:${nsOf(c1)}:sealedPrev`);
  const adds = await threeAdds(id, w1, c1, "/v.txt"), more = await threeAdds(id, w1, c1, "/u.txt");
  await w1.mkdir("/a1");
  await w1.mkdir("/a2");
  check(await until(() => settled(w1, c1)), "sealed rebuild, behind: its changes up");
  const ns = nsOf(c1), last = await metaGet(w1.ws, `sync:${ns}:sealedPrev`), view = c1.debug().cursor;
  await stop(c1);
  const nm = names();
  let w2 = await W.Workspace.open(nm);
  w2.close();
  await new Promise((ok, no) => { const r = indexedDB.open(nm.name); r.onsuccess = () => { const db = r.result, tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put(w1.device, "device"); tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => no(tx.error); }; r.onerror = () => no(r.error); });
  w2 = await W.Workspace.open(nm);
  used.push(w2);
  const ob = new W.Outbox(w2, await W.switchTo(w2, ns));
  await ob.begin(await w2.lastSeq());
  await w2.create("/mine.txt", { content: "mine" });
  await w2.mkdir("/mine-d");
  await ob.scan();
  await ob.addReleases(adds.slice(0, 2), { person: true });
  await ob.addDocKey((dseq) => ({ dseq, t: Date.now(), by: "person", op: "doc-key", path: "/", kind: "folder", document: crypto.randomUUID(), cekId: "0".repeat(32), keyEpoch: 1, wrappedCek: "A".repeat(80) }));
  await metaPutRaw(w2.ws, `sync:${ns}:sealedPrev`, first);
  // (and a "delete old versions" its scan hasn't come to: the capture goes past it, and the page dies just after)
  await rawTx(w2.ws, ["ops"], (tx) => { tx.objectStore("ops").add({ t: Date.now(), device: w2.device, by: "person", op: "dropVersions", path: "/u.txt", kind: "file", view, viewNs: ns }); });
  let died = 0;
  W.REBUILD.before = async (phase) => { if (phase === "done" && !died++) throw new Error("the page dies (test)"); };
  check((await ob.records()).map((r) => r.op.op).join() === "create,mkdir,release,doc-key", "sealed rebuild, behind: (its own records at the first dseqs): " + J((await ob.records()).map((r) => [r.dseq, r.op.op])));
  await ctl("log", { reset: true });
  await ctl("set", { set: { serverNotices: true } });
  const read = [], index = W.confirmedIndex(wb);
  const c2 = viewClient(w2, sealedWith(f)), b = viewClient(wb, { ...sealedWith(f, pb), onIndex: async (page) => { read.push(...page.ops); return index(page); } });
  try {
    check(await until(async () => c2.stats.rebuildPasses >= 1 && (await settled(w2, c2)), 30_000), "sealed rebuild, behind: halted, rebuilt, resumed: " + J([c2.stats.rebuildPasses, c2.stats.rebuildPhase, c2.stats.rebuildError, c2.debug().halted, c2.status]));
    const sent = itemsOf(sealedSends(await ctl("log"))).map((o) => o.dseq);
    check(sent.length >= 3 && sent.every((d) => d > last.dseq) && new Set(sent).size === sent.length, "sealed rebuild, behind: nothing sent at a dseq the server decided, none twice: " + J([last, sent]));
    check(await until(async () => (await contentOf(wb, "/mine.txt")) === "mine" && !!(await wb.stat("/mine-d")) && !!(await wb.stat("/a2")), 15_000), "sealed rebuild, behind: its edits on the other device, with the server's: " + J([b.debug().halted, b.stats.sealedHalt]));
    const here = (await w2.list("/")).map((e) => e.path).sort();
    check(["/a1", "/a2", "/mine-d", "/mine.txt", "/v.txt"].every((p) => here.includes(p)) && !here.some((p) => / \(2\)/.test(p)), "sealed rebuild, behind: all of it here, no copies: " + J(here));
    check(await until(async () => (await refRows(id)).filter(([, , rel]) => rel !== null).map(([, add]) => add).sort((x, y) => x - y).join() === [...adds.slice(0, 2), ...more.slice(0, 2)].map((p) => p.add).join(), 15_000), "sealed rebuild, behind: the releases the person asked for are made again, of the same older versions: " + J([adds, more, await refRows(id)]));
    await sameLog("sealed rebuild, behind", w2, c2, wb, b);
    const ops = read.filter((o) => o.device === w2.device && o.dseq > last.dseq);
    check(died > 1 && ops.length === 4 && ops.filter((o) => o.op === "release").length === 2 && !ops.some((o) => o.op === "forget" || o.op === "doc-key"), "sealed rebuild, behind: the file, the folder and the two releases sent anew, nothing else: " + J([died, ops.map((o) => [o.dseq, o.op, o.path, o.ref ?? o.fid])]));
  } finally {
    W.REBUILD.before = null;
    await ctl("set", { set: { serverNotices: false } });
    await stop(c2);
    await stop(b);
  }
}

async function sealedRebuildReload() {
  // (the page reloaded with the log half read back, then with the capture begun: each goes on from where it was, what the
  // pass had verified kept with its cursor, never the live index's)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh();
  let a = viewClient(wa, sealedWith(f));
  check(await until(() => settled(wa, a)), "sealed rebuild, reloads: synced");
  for (let i = 0; i < 9; i++) await (i % 3 ? wa.mkdir(`/d${i}`) : wa.create(`/f${i}.txt`, { content: `file ${i}` }));
  check(await until(() => settled(wa, a)), "sealed rebuild, reloads: nine changes up");
  const ns = nsOf(a), head = a.debug().cursor, live = async () => J([await metaGet(wa.ws, `sync:${ns}:sealedPull`), await metaGet(wa.ws, `sync:${ns}:cursor`), (await metaGet(wa.ws, `sync:${ns}:indexGen`)) ?? 0]);
  await stop(a);
  const was = await live(), next = await metaGet(wa.ws, `sync:${ns}:dseq`);
  await wa.create("/waits.txt", { content: "kept" });
  await obligeRebuild(wa, ns);
  a = viewClient(wa, { ...sealedWith(f), WebSocket: pagedSocket(2, 2) });
  const cursorKey = `sync:${ns}:pass:cursor`, stateKey = `sync:${ns}:pass:sealedPull`;
  check(await until(async () => (await metaGet(wa.ws, cursorKey)) >= 4), "sealed rebuild, reloads: (the log half read): " + J([a.status, a.stats.pages, await metaGet(wa.ws, cursorKey)]));
  await stop(a);
  const mid = await metaGet(wa.ws, cursorKey), state = await metaGet(wa.ws, stateKey);
  check(mid > 0 && mid < head && state?.seq === mid && (await live()) === was, "sealed rebuild, reloads: what it verified is kept with the pass's cursor, the live index as it was: " + J([mid, head, state?.seq]));
  await ctl("log", { reset: true });
  let cut = 0;
  W.REBUILD.before = async (phase) => { if (phase === "capture" && !cut++) throw new Error("the page dies (test)"); };
  const front = viewClient(wa, { ...sealedWith(f), WebSocket: pagedSocket(2) });
  try {
    check(await until(() => cut > 0, 15_000), "sealed rebuild, reloads: (the capture begun): " + J([front.status, front.stats.rebuildPhase]));
  } finally {
    await stop(front);
    W.REBUILD.before = null;
  }
  const pulls = (await ctl("log")).sent.filter((m) => m.t === "pull_index").map((m) => m.after);
  check(pulls.length > 0 && pulls[0] === mid && pulls.every((p) => p >= mid), "sealed rebuild, reloads: read on from where it was: " + J([mid, pulls]));
  check((await live()) === was && (await metaGet(wa.ws, `sync:${ns}:pass`))?.phase === "capture", "sealed rebuild, reloads: the live index still as it was");
  await ctl("set", { set: { serverNotices: true } });
  a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb));
  try {
    check(await until(async () => (await settled(wa, a)) && !(await metaGet(wa.ws, `sync:${ns}:rebuild`)), 15_000), "sealed rebuild, reloads: finished: " + J([a.status, a.stats.rebuildPhase, a.stats.rebuildError, a.debug().halted]));
    check((await metaGet(wa.ws, stateKey)) === undefined && (await metaGet(wa.ws, `sync:${ns}:indexGen`)) >= 1, "sealed rebuild, reloads: its own state gone with the pass");
    check(await until(async () => (await contentOf(wb, "/waits.txt")) === "kept", 15_000) && (await metaGet(wa.ws, `sync:${ns}:dseq`)) >= next + 1, "sealed rebuild, reloads: what waited went up");
    await sameLog("sealed rebuild, reloads", wa, a, wb, b);
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRebuildHalt() {
  // (an op of the log read back that doesn't verify: halted as in the pull, the index in use untouched, asked for no more
  // on this connection whatever kicks it, the same after a reload; served right again, the rebuild ends)
  const f = await sealedFixture(await account()), w = await fresh();
  let c = viewClient(w, sealedWith(f));
  check(await until(() => settled(w, c)), "sealed rebuild, a bad op: synced");
  for (const p of ["/h1", "/h2", "/h3"]) await w.mkdir(p);
  await until(() => settled(w, c));
  const ns = nsOf(c), live = async () => J([await metaGet(w.ws, `sync:${ns}:sealedPull`), await metaGet(w.ws, `sync:${ns}:cursor`), await metaGet(w.ws, `sync:${ns}:indexGen`) ?? 0, await metaGet(w.ws, `sync:${ns}:sealedPrev`)]), was = await live();
  await ctl("set", { set: { tamperIndexField: { field: "sig", value: "A".repeat(86), sticky: true }, tamperFor: w.device } });
  try {
    for (const tag of ["", ", after a reload"]) {
      if (tag) {
        await stop(c);
        c = viewClient(w, sealedWith(f));
      } else {
        await obligeRebuild(w, ns);
        c.kick();
      }
      check(await until(() => c.debug().halted === "sealed-halt" && /doesn't verify/.test(c.status.reason ?? ""), 15_000), `sealed rebuild, a bad op${tag}: halted, saying the log doesn't verify: ` + J([c.debug().halted, c.status, c.stats.sealedHalt]));
      const pulls = c.stats.pulls;
      await w.mkdir(`/more${tag.length}`);
      for (let i = 0; i < 5; i++) { c.kick(); await sleep(50); }
      check(c.stats.pulls === pulls && c.debug().halted === "sealed-halt" && (await live()) === was && !!(await metaGet(w.ws, `sync:${ns}:rebuild`)), `sealed rebuild, a bad op${tag}: nothing more asked for, the index, its place and the chain as they were, the rebuild still due: ` + J([c.stats.pulls - pulls, c.debug().halted]));
    }
  } finally {
    await ctl("set", { set: { tamperIndexField: null, tamperFor: null } });
    await stop(c);
  }
  c = viewClient(w, sealedWith(f));
  check(await until(async () => (await settled(w, c)) && !(await metaGet(w.ws, `sync:${ns}:rebuild`)), 15_000) && (await metaGet(w.ws, `sync:${ns}:indexGen`)) >= 1, "sealed rebuild, a bad op: served right again, rebuilt and synced: " + J([c.status, c.debug().halted]));
  await stop(c);
}

async function sealedRebuildBadRelease() {
  // (a release of a file's current bytes, which verifies as an op and can't be accepted: a rebuild stops at it as the pull)
  const id = await account(), f = await sealedFixture(id), pb = await f.device(), wa = await fresh(), wb = await fresh();
  let a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb));
  check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), "sealed rebuild, a bad release: synced");
  const adds = await threeAdds(id, wa, a, "/cur.txt"), ns = nsOf(a);
  await stop(a);
  await b.testRelease([adds[2]]);
  check(await until(async () => (await refRows(id)).some(([, add, rel]) => add === adds[2].add && rel !== null)), "sealed rebuild, a bad release: (another device released the file's current bytes)");
  const was = J([await metaGet(wa.ws, `sync:${ns}:cursor`), await metaGet(wa.ws, `sync:${ns}:indexGen`) ?? 0]);
  await obligeRebuild(wa, ns);
  // (no page before the rebuild has begun: the pull would stop at it first)
  class Later extends WebSocket {
    set onmessage(g) { super.onmessage = async (e) => { if (typeof e.data === "string" && JSON.parse(e.data).t === "index") await until(() => a.conn?.rebuilding); g(e); }; }
  }
  a = viewClient(wa, { ...sealedWith(f), WebSocket: Later });
  check(await until(() => a.debug().halted === "sealed-halt", 15_000), "sealed rebuild, a bad release: halted at it: " + J([a.status, a.debug(), a.stats.rebuildPhase]));
  check(a.stats.rebuildPhase === "log" && /can't be accepted/.test(a.stats.sealedHalt) && a.stats.connects === 1 && J([await metaGet(wa.ws, `sync:${ns}:cursor`), await metaGet(wa.ws, `sync:${ns}:indexGen`) ?? 0]) === was && (await contentOf(wa, "/cur.txt")) === "three", "sealed rebuild, a bad release: …while reading the log back, the index in use as it was: " + J([a.stats.rebuildPhase, a.stats.sealedHalt, a.stats.connects]));
  await stop(a);
  await stop(b);
}

async function sealedRebuildInFlight() {
  // (a rebuild asked for while an op is unanswered: it waits for the answer, so the log it reads has the op, which is taken
  // as sent, once; and a key declared so is answered from the new index)
  for (const kind of ["folder", "key"]) {
    const tag = `sealed rebuild, a ${kind} unanswered`;
    const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh();
    let hold = false;
    const held = [];
    class Holding extends WebSocket {
      set onmessage(g) { super.onmessage = (e) => { const m = typeof e.data === "string" ? JSON.parse(e.data) : {}; if (hold && m.t === "ack" && m.ops) held.push(() => g(e)); else g(e); }; }
    }
    const open = () => { hold = false; for (const g of held.splice(0)) g(); };
    const a = viewClient(wa, { ...sealedWith(f), WebSocket: Holding }), b = viewClient(wb, sealedWith(f, pb));
    try {
      check(await until(() => settled(wa, a)), `${tag}: synced`);
      await wa.create("/x.txt", { content: "x" });
      await until(() => settled(wa, a));
      const ns = nsOf(a);
      await ctl("log", { reset: true });
      await ctl("set", { set: { serverNotices: true } });
      hold = true;
      const D1 = await declFor(f, f.provider, crypto.randomUUID(), 1);
      const declared = kind === "key" ? outcome(a.docDeclarations().declare(D1), 20_000) : null;
      if (!declared) await wa.mkdir("/p1");
      check(await until(() => held.length > 0), `${tag}: (its answer on its way)`);
      // (come at last once the rebuild has switched, if it went on without it)
      W.REBUILD.before = async (phase) => { if (phase === "view-page" && held.length) { open(); await sleep(200); } };
      await obligeRebuild(wa, ns);
      a.kick();
      await sleep(500);
      open();
      check(await until(async () => a.stats.rebuildPasses >= 1 && (await settled(wa, a)), 20_000), `${tag}: rebuilt and resumed: ` + J([a.stats.rebuildPasses, a.debug().halted, a.status]));
      const sent = itemsOf(sealedSends(await ctl("log"))).map((o) => o.dseq);
      check(a.stats.rebuildPasses === 1 && sent.length === 1, `${tag}: one pass, and the op sent once: ` + J([a.stats.rebuildPasses, sent]));
      if (declared) check((await declared).ok?.cekId === D1.cekId, `${tag}: the declaration answered: ` + J(await declared));
      else {
        const seq = (await all(wa.ws, "ops")).find((o) => o.op === "mkdir" && o.path === "/p1").seq, row = (await all(wa.ws, "syncLedger")).find((r) => r.lseq === seq);
        check(!!(await wa.stat("/p1")) && (await until(async () => !!(await wb.stat("/p1")))), `${tag}: the folder here and on the other device`);
        check(row?.s === "confirmed", `${tag}: …found in the log as this device's own: confirmed: ` + J(row));
      }
      check(await until(() => settled(wb, b)), `${tag}: (the other device up)`);
    } finally {
      W.REBUILD.before = null;
      open();
      await ctl("set", { set: { serverNotices: false } });
      await stop(a);
      await stop(b);
    }
  }
}

async function sealedRebuildChain() {
  // (a refused op's envelope is never in the log, so nothing is ever sent that names it: neither what follows it in the
  // message sent again after its answer was lost, nor an op made while it is in flight.  The server can't read the name
  // and takes such an op; every device would stop at it for good)
  for (const how of ["its answer lost", "in flight"]) {
    const tag = `sealed rebuild, a refused op ${how}`, lost = how !== "in flight";
    const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh();
    let hold = false;
    const held = [];
    class Holding extends WebSocket {
      set onmessage(g) { super.onmessage = (e) => { const m = typeof e.data === "string" ? JSON.parse(e.data) : {}; if (hold && m.t === "ack") held.push(() => g(e)); else g(e); }; }
    }
    let a = viewClient(wa, sealedWith(f));
    check(await until(() => settled(wa, a)), `${tag}: synced`);
    await wa.create("/c0.txt", { content: "zero" });
    await until(() => settled(wa, a));
    const ns = nsOf(a);
    await stop(a);
    const next = await metaGet(wa.ws, `sync:${ns}:dseq`);
    await wa.mkdir("/c1");
    if (lost) for (const p of ["/c2", "/c3"]) await wa.mkdir(p);
    await ctl("refuseSealed", { dseq: lost ? next + 1 : next, code: "invalid" });
    await ctl("log", { reset: true });
    await ctl("set", { set: { serverNotices: true, ...(lost ? { dropAcks: 1, closeAfterDrop: true } : {}) } });
    hold = !lost;
    a = viewClient(wa, { ...sealedWith(f), WebSocket: Holding });
    const b = viewClient(wb, sealedWith(f, pb));
    try {
      if (!lost) {
        check(await until(() => held.length > 0), `${tag}: (its answer on its way)`);
        await wa.mkdir("/c2");
        await wa.mkdir("/c3");
        check(await until(async () => (await outbox(wa)) >= 3), `${tag}: (two more waiting)`);
        await sleep(300);
        const n = sealedSends(await ctl("log")).length;
        check(n === 1, `${tag}: nothing sent after it before its answer: ` + J(n));
        hold = false;
        for (const g of held.splice(0)) g();
      }
      check(await until(async () => a.stats.rebuildPasses >= 1 && (await settled(wa, a)), 20_000), `${tag}: rebuilt and resumed: ` + J([a.stats.rebuildPasses, a.debug().halted, a.status]));
      const sent = lost ? ["/c1", "/c3"] : ["/c2", "/c3"];
      check(await until(async () => (await Promise.all(sent.map((p) => wb.stat(p)))).every(Boolean), 15_000), `${tag}: all but it on the other device: ` + J([b.debug().halted, b.stats.sealedHalt]));
      await sameLog(tag, wa, a, wb, b);
    } finally {
      hold = false;
      for (const g of held.splice(0)) g();
      await ctl("set", { set: { serverNotices: false } });
      await stop(a);
      await stop(b);
    }
  }
}

async function sealedRebuildVersions() {
  // (a "delete old versions" the scan hadn't come to when a rebuild took its place: what it releases is released)
  const id = await account(), f = await sealedFixture(id), pb = await f.device(), wa = await fresh(), wb = await fresh();
  let a = viewClient(wa, sealedWith(f));
  check(await until(() => settled(wa, a)), "sealed rebuild, old versions: synced");
  const adds = await threeAdds(id, wa, a, "/h.txt"), ns = nsOf(a);
  await stop(a);
  // (read before anything is changed: a send run the stopped client was in may still number the first of them)
  const next = await metaGet(wa.ws, `sync:${ns}:dseq`);
  // (one accepted before the refusal: with none, the rebuild leaves what was logged since to the scan)
  await wa.mkdir("/accepted");
  await wa.mkdir("/refused");
  await wa.dropVersions("/h.txt");
  await ctl("refuseSealed", { dseq: next + 1, code: "invalid" });
  let kept;
  W.REBUILD.before = async (phase) => { if (phase === "done") kept ??= (await metaGet(wa.ws, `sync:${ns}:pass:releases`))?.length ?? 0; };
  a = viewClient(wa, { ...sealedWith(f), WebSocket: pagesAfter(() => a.conn?.rebuilding || a.stats.rebuildPasses > 0) });
  const released = async () => (await refRows(id)).filter(([, , rel]) => rel !== null).map(([, add]) => add).sort((x, y) => x - y).join();
  check(await until(async () => a.stats.rebuildPasses >= 1 && (await settled(wa, a)) && (await released()) !== "", 20_000) && (await released()) === adds.slice(0, 2).map((p) => p.add).join(), "sealed rebuild, old versions: the two older versions released after it, the present one not: " + J([a.stats.rebuildPasses, adds, await refRows(id), a.status]));
  W.REBUILD.before = null;
  check(kept === 1, "sealed rebuild, old versions: (found by the rebuild, in the scan's place): " + kept);
  const b = viewClient(wb, sealedWith(f, pb));
  check(await until(async () => (await contentOf(wb, "/h.txt")) === "three", 15_000), "sealed rebuild, old versions: the other device has the file as it is");
  await until(() => settled(wa, a));
  await sameLog("sealed rebuild, old versions", wa, a, wb, b);
  await stop(a);
  await stop(b);
}

async function requestsAtTheirCap(kitOf) {
  // (a page with many notebooks asks for all of them at once as it connects: as many requests are out as this client sends.
  // The change made meanwhile goes up, and its echo is read, as soon as those are answered, with nothing else happening)
  // (`kitOf`: the sealing kit's fixture: the same with encryption)
  for (const when of ["before a change", "as it goes up"]) {
    const id = await account(), f = kitOf ? await kitOf(id) : null, w = await fresh(), t = `the requests at their cap ${when}${kitOf ? ", encrypted" : ""}`;
    let link, held = null, asks = null;
    class Slow extends WebSocket {
      send(x) {
        super.send(x);
        const m = JSON.parse(x);
        if (m.t === "pull") held?.reqs.add(m.req);
        if ((m.t === "ops" || m.t === "sops") && asks) { const go = asks; asks = null; go(); }
      }
      set onmessage(g) { super.onmessage = (e) => { if (held?.reqs.has(JSON.parse(e.data).req)) held.answers.push(() => g(e)); else g(e); }; }
    }
    const docs = { sealed: true, connected: async (l) => { link = l; }, disconnected() {}, changed() {}, kick() {} };
    const c = viewClient(w, { WebSocket: Slow, docs, ...(f ? sealedWith(f) : {}) });
    try {
      check(await until(async () => link && (await settled(w, c))), `${t}: (synced)`);
      let answered = 0;
      const all10 = () => { for (let i = 0; i < 10; i++) void link.ask(link.reserve(), { t: "pull", owner: link.owner, doc: crypto.randomUUID(), epoch: 1, after: 0, limit: 100 }).then(() => answered++); };
      held = { reqs: new Set(), answers: [] };
      if (when.startsWith("before")) all10(); else asks = all10;
      const was = c.debug().cursor;
      await w.mkdir("/d");
      check(await until(() => held.answers.length === 10, 5000), `${t}: (ten requests answered, the answers held)`);
      await sleep(300);
      check(c.status.state !== "synced" && c.debug().cursor === was, `${t}: (its change isn't through): ` + J([c.status, c.debug()]));
      const { answers } = held;
      held = null;
      for (const go of answers) go();
      check(await until(() => settled(w, c), 5000), `${t}: through once they are answered: ` + J([answered, c.status, c.debug()]));
      check(answered === 10 && c.debug().cursor > was, `${t}: and its echo read: ` + J([answered, was, c.debug().cursor]));
    } finally {
      await stop(c);
    }
  }
}

async function sealedRequestsAtTheirCap() { await requestsAtTheirCap(sealedFixture); }

async function sealedRebuildLess() {
  // (a log read back that lost some of what this device had verified, or has it in another order, each op verifying after the
  // one before: halted before it is put in place, nothing older over the newer, the same after a reload; served whole, it ends)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh();
  let edit = null, a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb));
  class Edited extends WebSocket {
    set onmessage(g) {
      super.onmessage = (e) => {
        const m = typeof e.data === "string" ? JSON.parse(e.data) : {};
        g(edit && m.t === "index" ? { data: JSON.stringify({ ...m, ops: edit(m.ops) }) } : e);
      };
    }
  }
  const tag = "sealed rebuild, less than before";
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${tag}: both synced`);
    await wa.create("/s.txt", { content: "old" });
    check(await until(async () => (await contentOf(wb, "/s.txt")) === "old", 15_000), `${tag}: (its first contents there)`);
    await wa.write("/s.txt", "new");
    check(await until(async () => (await settled(wa, a)) && (await contentOf(wb, "/s.txt")) === "new" && a.debug().cursor === b.debug().cursor, 15_000), `${tag}: (its newer ones, and both have read them)`);
    const ns = nsOf(a), pull = `sync:${ns}:sealedPull`, prev = `sync:${ns}:sealedPrev`;
    const gen = async () => (await metaGet(wa.ws, `sync:${ns}:indexGen`)) ?? 0;
    const both = async () => (await settled(wa, a)) && (await settled(wb, b)) && a.debug().cursor === b.debug().cursor;
    for (const [what, why, prep] of [
      ["the newest gone", /ends at \d+, before \d+, which this device had verified/, async (n) => (ops) => ops.filter((o) => o.seq < n)],
      // (one of each device's, their places exchanged: neither is signed for its place in the log)
      ["two exchanged", /has other changes than those this device had verified/, async () => {
        await wa.mkdir("/x1");
        check(await until(async () => !!(await wb.stat("/x1")) && (await both()), 15_000), `${tag}: (one more of its own)`);
        await wb.mkdir("/x2");
        check(await until(async () => !!(await wa.stat("/x2")) && (await both()), 15_000), `${tag}: (one of the other's)`);
        const n = a.debug().cursor;
        return (ops) => {
          const i = ops.findIndex((o) => o.seq === n - 1), k = ops.findIndex((o) => o.seq === n);
          if (i < 0 || k < 0) return ops;
          const out = [...ops];
          out[i] = { ...ops[k], seq: n - 1 };
          out[k] = { ...ops[i], seq: n };
          return out;
        };
      }],
      // (two earlier ones, with more after them)
      ["two earlier exchanged", /has other changes than those this device had verified/, async () => {
        const pair = async (p, q) => {
          await wa.mkdir(p);
          check(await until(async () => !!(await wb.stat(p)) && (await both()), 15_000), `${tag}: (one more of its own, ${p})`);
          await wb.mkdir(q);
          check(await until(async () => !!(await wa.stat(q)) && (await both()), 15_000), `${tag}: (one of the other's, ${q})`);
          return a.debug().cursor;
        };
        const n = await pair("/x3", "/x4");
        await pair("/x5", "/x6");
        return (ops) => {
          const i = ops.findIndex((o) => o.seq === n - 1), k = ops.findIndex((o) => o.seq === n);
          if (i < 0 || k < 0) return ops;
          const out = [...ops];
          out[i] = { ...ops[k], seq: n - 1 };
          out[k] = { ...ops[i], seq: n };
          return out;
        };
      }],
      ["its own accepted one missing", /lacks this device's change \d+, which it had accepted/, async () => {
        const p = await metaGet(wa.ws, prev);
        await metaPutRaw(wa.ws, prev, { dseq: p.dseq + 1, hash: p.hash });
        return (ops) => ops;
      }, prev],
      ["its own accepted one another", /another change of this device's than the one it accepted/, async () => {
        const p = await metaGet(wa.ws, prev);
        await metaPutRaw(wa.ws, prev, { dseq: p.dseq, hash: "A".repeat(43) });
        return (ops) => ops;
      }, prev],
      ["another device's newest held back", /before its own newest change/, async (n) => {
        await wb.mkdir("/later");
        check(await until(async () => (await outbox(wb)) === 0 && (await settled(wb, b)) && b.debug().cursor > n, 15_000), `${tag}: (one more of the other's)`);
        return (ops) => ops.filter((o) => o.seq <= n);
      }],
    ]) {
      if (/exchanged/.test(what)) edit = await prep(), await stop(a);
      else {
        const n = a.debug().cursor;
        await stop(a);
        edit = await prep(n);
      }
      const forged = /accepted/.test(what), was = J([await gen(), await metaGet(wa.ws, pull), await metaGet(wa.ws, `sync:${ns}:cursor`)]);
      await obligeRebuild(wa, ns);
      for (const again of ["", ", after a reload"]) {
        a = viewClient(wa, { ...sealedWith(f), WebSocket: Edited });
        check(await until(() => a.debug().halted === "sealed-halt", 15_000) && why.test(a.stats.sealedHalt), `${tag}, ${what}${again}: halted, saying so: ` + J([a.status, a.stats.sealedHalt, a.stats.rebuildPhase]));
        await senderTurn(a);
        check((await contentOf(wa, "/s.txt")) === "new" && J([await gen(), await metaGet(wa.ws, pull), await metaGet(wa.ws, `sync:${ns}:cursor`)]) === was && a.status.state === "paused", `${tag}, ${what}${again}: the index and the file as they were, never "synced": ` + J([a.status, await contentOf(wa, "/s.txt")]));
        await stop(a);
      }
      edit = null;
      if (forged) await metaPutRaw(wa.ws, prev, { dseq: JSON.parse(was)[1].devices[wa.device].dseq, hash: JSON.parse(was)[1].devices[wa.device].hash });
      a = viewClient(wa, sealedWith(f));
      check(await until(async () => (await settled(wa, a)) && !(await metaGet(wa.ws, `sync:${ns}:rebuild`)) && (await both()), 20_000) && (await contentOf(wa, "/s.txt")) === "new", `${tag}, ${what}: served whole, rebuilt: ` + J([a.status, a.debug().halted, a.stats.sealedHalt]));
    }
    await sameLog(tag, wa, a, wb, b);
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRebuildReleased() {
  // (the person's "delete old versions" taken from the outbox by a rebuild, or passed over in the scan's place, and another
  // device releases the same ones before this device goes on: what is done is done, what is left is released; never a halt)
  for (const [from, n] of [["passed over", 2], ["passed over", 1], ["from its outbox", 2], ["from its outbox", 1]]) {
    const tag = `sealed rebuild, old versions ${from}, ${n} of 2 released meanwhile`;
    const id = await account(), f = await sealedFixture(id), pb = await f.device(), wa = await fresh(), wb = await fresh();
    let a = viewClient(wa, sealedWith(f)), kept = 0, sent = 0;
    const b = viewClient(wb, sealedWith(f, pb));
    await ctl("set", { set: { serverNotices: true } });
    const rels = async () => (await refRows(id)).filter(([, , rel]) => rel !== null).map(([, add]) => add).sort((x, y) => x - y).join();
    try {
      check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${tag}: both synced`);
      const adds = await threeAdds(id, wa, a, "/h.txt"), ns = nsOf(a);
      check(await until(async () => (await contentOf(wb, "/h.txt")) === "three" && (await settled(wb, b)) && (await settled(wa, a)), 15_000), `${tag}: (three versions on both)`);
      await stop(a);
      if (from === "passed over") {
        // (one accepted before the refusal: the rebuild then goes past what was logged since)
        const next = await metaGet(wa.ws, `sync:${ns}:dseq`);
        await wa.mkdir("/accepted");
        await wa.mkdir("/refused");
        await wa.dropVersions("/h.txt");
        await ctl("refuseSealed", { dseq: next + 1, code: "invalid" });
      } else {
        const ob = new W.Outbox(wa, await W.switchTo(wa, ns));
        // (an older copy of the workspace: at a dseq the server decided for another change)
        await metaPutRaw(wa.ws, `sync:${ns}:dseq`, 1);
        check((await ob.addReleases(adds.slice(0, 2), { person: true })) === 1, `${tag}: (its record)`);
      }
      W.REBUILD.before = async (phase) => {
        if (phase !== "announce" || sent) return;
        sent = 1;
        kept = (await metaGet(wa.ws, `sync:${ns}:releaseRefused`))?.length ?? 0;
        await b.testRelease(adds.slice(0, n));
        check(await until(async () => (await rels()) === adds.slice(0, n).map((p) => p.add).join(), 15_000), `${tag}: (the other device's release): ` + J(await rels()));
      };
      a = viewClient(wa, { ...sealedWith(f), WebSocket: pagesAfter(() => a.conn?.rebuilding || a.stats.rebuildPasses > 0) });
      check(await until(async () => a.debug().halted === "sealed-halt" || (sent && (await settled(wa, a)) && (await rels()) === adds.slice(0, 2).map((p) => p.add).join() && !(await metaGet(wa.ws, `sync:${ns}:releaseRefused`))), 25_000) && !a.debug().halted, `${tag}: both released once, sync goes on: ` + J([await rels(), a.status, a.stats.sealedHalt]));
      check(kept === 1, `${tag}: (the rebuild had kept them): ` + kept);
      W.REBUILD.before = null;
      await stop(a);
      a = viewClient(wa, sealedWith(f));
      await wa.mkdir("/on");
      check(await until(async () => !!(await wb.stat("/on")) && (await settled(wa, a)), 15_000) && !a.debug().halted, `${tag}: and after a reload: ` + J([a.status, a.stats.sealedHalt]));
      await sameLog(tag, wa, a, wb, b);
    } finally {
      W.REBUILD.before = null;
      await ctl("set", { set: { serverNotices: false } });
      await stop(a);
      await stop(b);
    }
  }
}

async function sealedMoveUnread() {
  // (files whose bytes this device hasn't got yet, moved, put in Trash and brought back after the account's epoch changed:
  // the op names no blob, the server being without one under the new epoch; done on both, the file read where it was sealed)
  const id = await account(), f = await sealedFixture(id), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = "sealed moves of what isn't here";
  const a = viewClient(wa, sealedWith(f)), one = bytes(3000, 21), two = bytes(3000, 22), three = bytes(3000, 23);
  let b = viewClient(wb, sealedWith(f, pb));
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    await ctl("set", { set: { fakeHttp: [{ method: "GET", path: "/api/sync/v1/blob/", status: 503, body: { error: "unavailable" }, times: 1000 }] } });
    await wa.create("/m.bin", { content: one });
    await wa.create("/t.bin", { content: two });
    await wa.create("/r.bin", { content: three });
    check(await until(async () => !!(await wb.stat("/m.bin")) && !!(await wb.stat("/t.bin")) && !!(await wb.stat("/r.bin")), 15_000) && !(await isBytes(wb, "/m.bin", one)), `${t}: (three files there, their bytes not)`);
    const refs = (await refRows(id)).length;
    await f.epoch();
    await wb.rename("/m.bin", "/m2.bin");
    await wb.remove("/t.bin");
    await wb.remove("/r.bin");
    check(await until(async () => !!(await wa.stat("/m2.bin")) && !(await wa.stat("/m.bin")) && !(await wa.stat("/t.bin")) && !(await wa.stat("/r.bin")), 15_000), `${t}: moved and in Trash on the other device: ` + J([(await wa.list("/")).map((e) => e.path), b.status, b.stats.rebuildPasses]));
    const inTrash = (await wb.list("/Trash")).map((e) => e.path).find((p) => /r\.bin/.test(p));
    await wb.restore(inTrash);
    check(await until(() => isBytes(wa, "/r.bin", three), 15_000), `${t}: brought back there`);
    const names = (await wb.list("/")).map((e) => e.path).filter((p) => /bin$/.test(p)).sort().join();
    check(names === "/m2.bin,/r.bin" && b.stats.rebuildPasses === 0 && !(await metaGet(wb.ws, `sync:${nsOf(b)}:refused`))?.length, `${t}: nothing undone here, no refusal, no rebuild: ` + J([names, b.stats.rebuildPasses, await metaGet(wb.ws, `sync:${nsOf(b)}:refused`)]));
    check((await refRows(id)).length === refs, `${t}: no reference made for them: ` + J([(await refRows(id)).length, refs]));
    await ctl("set", { set: { fakeHttp: [] } });
    // (its downloads, tried again)
    await stop(b);
    await rawDelRetries(wb, nsOf(a).replace(wa.device, wb.device));
    b = viewClient(wb, sealedWith(f, pb));
    check(await until(async () => (await isBytes(wb, "/m2.bin", one)) && (await isBytes(wb, "/r.bin", three)), 30_000), `${t}: their bytes come, from where they were sealed: ` + J([b.status, b.stats.fetches]));
    await sameLog(t, wa, a, wb, b);
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    await ctl("set", { set: { fakeHttp: [] } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRefusedMoved() {
  // (a version saved, then moved or put in Trash, before the server says it is too large, or its bytes are found gone: the
  // version stays here, the move and the Trash go up; one rebuild)
  const id = await account(), f = await sealedFixture(id), pb = await f.device(), wa = await fresh(), wb = await fresh(), cap = W.PINS.capBytes, t = "sealed, refused after it moved";
  let a = viewClient(wa, sealedWith(f)), k = 30;
  const b = viewClient(wb, sealedWith(f, pb));
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    for (const why of ["too large", "gone"]) for (const act of ["moved", "in Trash"]) {
      const tag = `${t}, ${why}, ${act}`, p = `/f${k}.bin`, q = act === "moved" ? `/g${k}.bin` : `/Trash/f${k}.bin`, v1 = bytes(3000, k++), v2 = bytes(3000, k++);
      await wa.create(p, { content: v1 });
      check(await until(async () => (await isBytes(wb, p, v1)) && (await settled(wa, a)), 15_000), `${tag}: (its first version on both)`);
      await stop(a);
      if (why === "gone") W.PINS.capBytes = 0;
      await wa.write(p, v2);
      if (act === "moved") await wa.rename(p, q);
      else await wa.remove(p);
      if (why === "gone") await rawPut(wa.ws, "fileBytes", bytes(3000, 99), (await wa.stat(q)).fid);
      else await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 413, body: { error: "limit" }, times: 1 }] } });
      a = viewClient(wa, sealedWith(f));
      check(await until(async () => (await settled(wa, a)) && (await settled(wb, b)) && !(await wb.stat(p)) && a.debug().cursor === b.debug().cursor, 25_000), `${tag}: done on the other device: ` + J([a.status, a.stats.rebuildPasses, (await wb.list("/")).map((e) => e.path)]));
      await senderTurn(a);
      check(a.stats.rebuildPasses === 1, `${tag}: one rebuild: ` + a.stats.rebuildPasses);
      const here = await wa.stat(q), there = await wb.stat(q);
      check(here?.sha256 === (await shaOf(v2)) && !(await wa.stat(p)), `${tag}: here it is where it was put, the version as it was: ` + J([here?.path, (await wa.list("/")).map((e) => e.path), (await wa.list("/Trash")).map((e) => e.path)]));
      check(there?.sha256 === (await shaOf(v1)), `${tag}: there with the version that had synced: ` + J(there?.path));
      const said = ((await metaGet(wa.ws, `sync:${nsOf(a)}:refused`)) ?? []).filter((r) => r.id === here.ident);
      check(said.length === 1 && said[0].code === (why === "gone" ? "not_sent" : "too_large"), `${tag}: said once: ` + J(said));
      W.PINS.capBytes = cap;
      await ctl("set", { set: { fakeHttp: [] } });
    }
    await sameLog(t, wa, a, wb, b);
  } finally {
    W.PINS.capBytes = cap;
    await ctl("set", { set: { serverNotices: false, fakeHttp: [] } });
    await stop(a);
    await stop(b);
  }
}

async function sealedOldAddresses() {
  // (blob addresses kept by the build before, under the namespace alone: a download that waited for the update finds its own)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), one = bytes(3000, 41), t = "sealed, addresses of the build before";
  const a = viewClient(wa, sealedWith(f));
  let b = viewClient(wb, sealedWith(f, pb));
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    await ctl("set", { set: { fakeHttp: [{ method: "GET", path: "/api/sync/v1/blob/", status: 503, body: { error: "unavailable" }, times: 1000 }] } });
    await wa.create("/o.bin", { content: one });
    check(await until(async () => !!(await wb.stat("/o.bin")), 15_000), `${t}: (its file there, its bytes not)`);
    const ns = nsOf(b), at = `sync:${W.genPrefix(ns, (await metaGet(wb.ws, `sync:${ns}:indexGen`)) ?? 0)}:addr:`;
    await stop(b);
    let n = 0;
    for (const k of await keys(wb.ws, "meta")) if (typeof k === "string" && k.startsWith(at)) {
      await metaPutRaw(wb.ws, `sync:${ns}:addr:${k.slice(at.length)}`, await metaGet(wb.ws, k));
      await rawTx(wb.ws, ["meta"], (tx) => { tx.objectStore("meta").delete(k); });
      n++;
    }
    await ctl("set", { set: { fakeHttp: [] } });
    await rawDelRetries(wb, ns);
    b = viewClient(wb, sealedWith(f, pb));
    check(n === 1 && (await until(() => isBytes(wb, "/o.bin", one), 30_000)), `${t}: found: ` + J([n, b.status, b.stats.fetches]));
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    await ctl("set", { set: { fakeHttp: [] } });
    await stop(a);
    await stop(b);
  }
}

async function sealedLargeSaved() {
  // (a file too large, saved small several times while no more versions are kept: the newest goes up, and it is no longer said)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), cap = W.PINS.capBytes, keep = { ...W.CLIENT }, t = "sealed, too large then saved";
  let a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb));
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    W.CLIENT.maxPut = 6000;
    const ns = nsOf(a), said = async () => ((await metaGet(wa.ws, `sync:${ns}:refused`)) ?? []).map((r) => r.path).join();
    await wa.create("/s.bin", { content: bytes(9000, 50) });
    check(await until(async () => (await said()) === "/s.bin", 10_000), `${t}: (said)`);
    await stop(a);
    W.PINS.capBytes = 1;
    const v = [51, 52, 53].map((n) => bytes(3000, n));
    for (const x of v) await wa.write("/s.bin", x);
    a = viewClient(wa, sealedWith(f));
    check(await until(async () => (await isBytes(wb, "/s.bin", v[2])) && (await settled(wa, a)), 20_000), `${t}: the newest goes up: ` + J([a.status, a.stats.rebuildPasses]));
    const mark = await W.rowIcons(wa, [(await wa.stat("/s.bin")).ident], []);
    check((await said()) === "" && !mark.tooLarge.size, `${t}: no longer said: ` + J([await said(), mark.tooLarge.size]));
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    W.PINS.capBytes = cap;
    Object.assign(W.CLIENT, keep);
    await stop(a);
    await stop(b);
  }
}
/** The waits a device's failed requests left, gone: they are tried at once. */
const rawDelRetries = async (w, ns) => {
  const ks = (await keys(w.ws, "meta")).filter((k) => typeof k === "string" && k.startsWith(`sync:${ns}:retry:`));
  await rawTx(w.ws, ["meta"], (tx) => { for (const k of ks) tx.objectStore("meta").delete(k); });
};

async function sealedNothingAfterRefused() {
  // (a refused change is never followed by one sealed after it: neither one made while its answer is on its way, nor one
  // sealed with it that waited for a file's bytes; a new device reads the whole log)
  const id = await account(), f = await sealedFixture(id), wa = await fresh(), wr = await fresh(), pr = await f.device(), t = "sealed, after a refused change";
  await f.provider.chain(true);
  const read = async (tag) => {
    const w = await fresh(), c = viewClient(w, sealedWith(f, await f.device()));
    await f.provider.chain(true); // (the head this moved read before anything is sealed again)
    const ok = await until(() => settled(w, c), 15_000);
    check(ok && c.debug().halted === undefined, `${tag}: a new device reads the whole log: ` + J([ok, c.debug().halted, c.stats.sealedHalt, c.status]));
    const names = (await w.list("/")).map((e) => e.path);
    await stop(c);
    return names;
  };
  let late = 0;
  class Late extends WebSocket {
    set onmessage(g) {
      super.onmessage = (e) => {
        const m = typeof e.data === "string" ? JSON.parse(e.data) : {};
        if (m.t === "ack" && m.ops?.some((o) => "code" in o)) { late++; setTimeout(() => g(e), 1500); } else g(e);
      };
    }
  }
  const dseqs = async () => sealedSends(await ctl("log")).map((m) => itemsOf([m]).map((o) => o.dseq));
  let a = viewClient(wa, sealedWith(f));
  try {
    check(await until(() => settled(wa, a)), `${t}: synced`);
    const ns = nsOf(a), next = () => metaGet(wa.ws, `sync:${ns}:dseq`);
    await stop(a);
    // (its answer on its way)
    const n1 = await next();
    for (const p of ["/r1", "/r2"]) await wa.mkdir(p);
    await ctl("log", { reset: true });
    await ctl("refuseSealed", { dseq: n1 + 1, code: "invalid" });
    a = viewClient(wa, { ...sealedWith(f), WebSocket: Late });
    check(await until(async () => (await dseqs()).length >= 1, 10_000), `${t}, its answer late: (sent)`);
    await sleep(200);
    await wa.mkdir("/r3");
    await sleep(700);
    check(J(await dseqs()) === J([[n1, n1 + 1]]) && late === 1, `${t}, its answer late: nothing else sent before it: ` + J([await dseqs(), late]));
    check(await until(async () => (await settled(wa, a)) && (await outbox(wa)) === 0, 20_000) && !a.debug().halted, `${t}, its answer late: sync goes on: ` + J([a.status, a.debug().halted]));
    const names = await read(`${t}, its answer late`);
    check(["/r1", "/r3"].every((p) => names.includes(p)), `${t}, its answer late: …with what was made after it: ` + J(names));
    // (one sealed with it, waiting for its file's bytes)
    const r = viewClient(wr, sealedWith(f, pr));
    check(await until(() => settled(wr, r)), `${t}: (another device)`);
    for (const kind of ["a folder", "a release", "a key declaration"]) {
      const tag = `${t}, ${kind}, one waiting for its bytes`, k = kind.at(-1) + kind.length;
      const adds = kind === "a release" ? await threeAdds(id, wa, a, "/v.txt") : [];
      check(await until(async () => (await settled(wa, a)) && (await outbox(wa)) === 0, 15_000), `${tag}: (all sent)`);
      await stop(a);
      const n = await next(), ob = new W.Outbox(wa, await W.switchTo(wa, ns));
      if (kind === "a folder") await wa.mkdir(`/refused-${k}`);
      // (another device's came first: refused by the server itself, and explained by its log)
      if (kind === "a release") {
        check((await ob.addReleases(adds.slice(0, 1), { person: true })) === n, `${tag}: (its record)`);
        await r.testRelease(adds.slice(0, 1));
        check(await until(async () => (await refRows(id)).some(([, add, rel]) => add === adds[0].add && rel !== null), 15_000), `${tag}: (released by the other)`);
      } else await ctl("refuseSealed", { dseq: n, code: "invalid" });
      if (kind === "a key declaration") check((await ob.addDocKey((dseq) => ({ dseq, t: Date.now(), by: "person", op: "doc-key", path: "/", kind: "folder", document: crypto.randomUUID(), cekId: "0".repeat(32), keyEpoch: 1, wrappedCek: "A".repeat(80) }))) === n, `${tag}: (its record)`);
      const body = bytes(3000, 60 + kind.length);
      await wa.create(`/w-${k}.bin`, { content: body });
      await wa.mkdir(`/z-${k}`);
      await ctl("log", { reset: true });
      await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 503, body: { error: "unavailable" }, times: 1 }] } });
      a = viewClient(wa, sealedWith(f));
      check(await until(async () => (await dseqs()).length >= 1, 10_000) && J((await dseqs())[0]) === J([n]), `${tag}: only it is sent at first: ` + J(await dseqs()));
      check(await until(async () => (await settled(wa, a)) && (await outbox(wa)) === 0, 25_000) && !a.debug().halted, `${tag}: refused, sync goes on: ` + J([a.status, a.debug().halted, a.stats.sealedHalt, await dseqs()]));
      const there = await read(tag);
      check(there.includes(`/w-${k}.bin`) && there.includes(`/z-${k}`), `${tag}: …with what came after it: ` + J(there));
    }
    await stop(r);
  } finally {
    await ctl("set", { set: { fakeHttp: [] } });
    await stop(a);
  }
}

async function sealedHaltedGoOn() {
  // (stopped at a change that doesn't verify: the panel says so and what to do, Delete my synced data is there and works,
  // and sync turned on again after it goes on in this browser and in another, every file still here; a log that only answers
  // with less than was read says something else, and to reload)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = "sealed halt, going on";
  let a = viewClient(wa, sealedWith(f)), b = viewClient(wb, sealedWith(f, pb));
  await f.provider.chain(true);
  // (the page's own owner starts nothing here: the clients are the test's)
  const owner = W.SyncOwner.of(wa), { view, nudge } = owner, el = document.body.appendChild(document.createElement("div"));
  owner.nudge = () => {};
  owner.view = () => ({ from: "own", s: a.status });
  let s = null;
  // (the server's own answers; its status with the plan's storage, as the account's server gives it)
  const asked = async (url, init) => {
    const r = await fetch(url, init);
    return r.ok && /\/api\/sync\/v1\/status$/.test(String(url)) ? Response.json({ limit_bytes: 2 ** 30, used_bytes: 0, ...(await r.json()) }) : r;
  };
  const panel = async (want) => {
    s?.dispose();
    el.textContent = "";
    s = W.syncSection(wa, el, hostOf(wa), { fetch: asked });
    await until(() => want.test(text(el)) && /Delete my synced data…/.test(buttons(el).join()), 8000);
    return text(el);
  };
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    await wa.create("/keep.txt", { content: "kept" });
    await wb.create("/bad.txt", { content: "from B" });
    check(await until(async () => (await contentOf(wb, "/keep.txt")) === "kept" && (await contentOf(wa, "/bad.txt")) === "from B" && (await settled(wa, a)) && (await settled(wb, b)), 15_000), `${t}: (a file of each, on both)`);
    const ns = nsOf(a);
    await stop(b);
    // (a shorter answer first: nothing to delete for)
    await until(async () => (await outbox(wa)) === 0 && (await settled(wa, a)));
    const n = (await metaGet(wa.ws, `sync:${ns}:sealedPull`)).seq;
    await stop(a);
    class Short extends WebSocket {
      set onmessage(g) { super.onmessage = (e) => { const m = typeof e.data === "string" ? JSON.parse(e.data) : {}; g(m.t === "index" ? { data: JSON.stringify({ ...m, ops: m.ops.filter((o) => o.seq < n) }) } : e); }; }
    }
    await obligeRebuild(wa, ns);
    a = viewClient(wa, { ...sealedWith(f), WebSocket: Short });
    check(await until(() => a.debug().halted === "sealed-halt", 15_000), `${t}: (the log answered short): ` + J(a.status));
    const less = await panel(/Paused/);
    check(/less of this account's change log than it had before\. Your files here are safe\. Reload the page to try again/.test(less) && !/choose Delete my synced data/.test(less), `${t}: a shorter log: said so, and to reload: ` + J(less.slice(0, 400)));
    await stop(a);
    await ctl("set", { set: { tamperIndexField: { field: "sig", value: "A".repeat(86), sticky: true }, tamperFor: wa.device } });
    a = viewClient(wa, sealedWith(f));
    check(await until(() => a.debug().halted === "sealed-halt", 15_000), `${t}: stopped at a change that doesn't verify: ` + J(a.status));
    const said = await panel(/doesn't verify/);
    check(/this account's change log doesn't verify\. Your files here are safe\. To go on, choose Delete my synced data on one device, then turn sync on again/.test(said), `${t}: the panel says what to do: ` + J(said.slice(0, 400)));
    const del = [...el.querySelectorAll("button")].find((x) => /^Delete my synced data…$/.test(x.textContent));
    check(!!del && !del.disabled, `${t}: with its button there: ` + J(buttons(el)));
    del.click();
    check(await until(async () => (await metaGet(wa.ws, "sync:current"))?.off === true, 10_000), `${t}: deleted, sync off here: ` + J(text(el).slice(0, 300)));
    await stop(a);
    await ctl("set", { set: { tamperIndexField: null, tamperFor: null } });
    owner.view = () => ({ from: "own", s: { state: "off" } });
    check(await until(async () => { if (/\bTurn on sync…/.test(buttons(el).join()) && !/\[x\] Turn on/.test(buttons(el).join())) return true; s.refresh(); await sleep(300); return false; }, 15_000), `${t}: it can be turned on again: ` + J(buttons(el)));
    [...el.querySelectorAll("button")].find((x) => /^Turn on sync…$/.test(x.textContent)).click();
    check(await until(async () => { const l = await metaGet(wa.ws, "sync:current"); return !!l && !l.off && l.ns !== ns; }, 10_000), `${t}: turned on, in a new generation: ` + J([await metaGet(wa.ws, "sync:current"), text(el).slice(0, 300)]));
    a = viewClient(wa, sealedWith(f));
    b = viewClient(wb, sealedWith(f, pb));
    check(await until(async () => (await settled(wa, a)) && nsOf(a) !== ns && (await settled(wb, b)), 25_000) && !a.debug().halted && !b.debug().halted, `${t}: it syncs again in both browsers: ` + J([a.status, b.status]));
    await wa.create("/after.txt", { content: "after" });
    check(await until(async () => (await contentOf(wb, "/after.txt")) === "after" && (await contentOf(wb, "/keep.txt")) === "kept" && (await contentOf(wa, "/keep.txt")) === "kept" && (await contentOf(wa, "/bad.txt")) === "from B", 20_000), `${t}: every file on both: ` + J([(await wa.list("/")).map((e) => e.path), (await wb.list("/")).map((e) => e.path)]));
  } finally {
    await ctl("set", { set: { serverNotices: false, tamperIndexField: null, tamperFor: null } });
    s?.dispose();
    el.remove();
    Object.assign(owner, { view, nudge });
    await stop(a);
    await stop(b);
  }
}

async function sealedPutAnswers() {
  // (a blob the server said it has and then lacks: put there again, nothing said; a PUT it doesn't take as it came (400): sent
  // again after a wait, and after three the file is said not to have been sent, never too large; what stays here is said
  // beside "Synced")
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = "sealed, what a PUT answers", was = W.CLIENT.backoff;
  await f.provider.chain(true);
  W.CLIENT.backoff = { ...was, min: 50 };
  const a = viewClient(wa, sealedWith(f)), b = viewClient(wb, sealedWith(f, pb)), put = (o) => ctl("set", { set: { fakeHttp: o ? [{ method: "PUT", path: "/api/sync/v1/blob/", ...o }] : [] } });
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    const said = async () => ((await metaGet(wa.ws, `sync:${nsOf(a)}:refused`)) ?? []).map((r) => [r.path, r.code]);
    const one = bytes(3000, 71), two = bytes(3000, 72), three = bytes(3000, 73);
    await put({ status: 200, body: { have: true }, times: 1 });
    await wa.create("/lacks.bin", { content: one });
    check(await until(() => isBytes(wb, "/lacks.bin", one), 15_000) && a.stats.rebuildPasses === 1 && J(await said()) === "[]", `${t}, lacking it after all: put again, and synced: ` + J([a.stats.rebuildPasses, await said(), a.status]));
    await until(() => settled(wa, a));
    // (and lacking it again: said not to have been sent, never "Synced" alone)
    await put({ status: 200, body: { have: true }, times: 2 });
    await wa.create("/still.bin", { content: bytes(3000, 75) });
    check(await until(async () => J(await said()) === '[["/still.bin","not_sent"]]' && (await settled(wa, a)) && /^Synced, 1 file not \(not sent\)/.test(W.foot(a.status)), 15_000), `${t}, lacking it twice: named: ` + J([await said(), W.foot(a.status)]));
    await put(null);
    await wa.write("/still.bin", bytes(3000, 76));
    check(await until(() => isBytes(wb, "/still.bin", bytes(3000, 76)), 15_000) && (await until(async () => J(await said()) === "[]" && (await settled(wa, a)), 5000)), `${t}, lacking it twice: saved again, it goes up: ` + J(await said()));
    const passes = a.stats.rebuildPasses;
    await put({ status: 400, body: { error: "invalid" }, times: 2 });
    await wa.create("/twice.bin", { content: two });
    check(await until(() => isBytes(wb, "/twice.bin", two), 15_000) && a.stats.rebuildPasses === passes && J(await said()) === "[]", `${t}, 400 twice: sent again: ` + J([a.stats.rebuildPasses, await said(), a.status]));
    await until(() => settled(wa, a));
    await put({ status: 400, body: { error: "invalid" }, times: 3 });
    await wa.create("/never.bin", { content: three });
    check(await until(async () => J(await said()) === '[["/never.bin","not_sent"]]' && (await settled(wa, a)), 15_000), `${t}, 400 each time: said not to have been sent: ` + J([await said(), a.status]));
    check(J(a.status.stays) === '{"n":1,"large":0}' && /^Synced, 1 file not \(not sent\)/.test(W.foot(a.status)), `${t}: not plainly "Synced": ` + J([a.status, W.foot(a.status)]));
    check(W.foot({ state: "synced", stays: { n: 1, large: 1 } }) === "Synced, 1 file not (too large)" && W.foot({ state: "synced", stays: { n: 2, large: 1 } }) === "Synced, 2 files not" && W.foot({ state: "synced" }) === "Synced", `${t}: …nor with one too large`);
    await put(null);
    await wa.write("/never.bin", bytes(3000, 74));
    check(await until(async () => J(await said()) === "[]" && (await settled(wa, a)) && a.status.stays === undefined, 15_000), `${t}: …and plainly, once it is saved again: ` + J([await said(), a.status]));
  } finally {
    W.CLIENT.backoff = was;
    await ctl("set", { set: { serverNotices: false, fakeHttp: [] } });
    await stop(a);
    await stop(b);
  }
}

/** Whatever one change the server refuses, once: at the end both devices hold the same names and texts, each once, or what
 * isn't there is named.  `began`: with everything made before sync first ran, or while this browser was offline. */
async function refusedEach(began) {
  const t = `sealed, one change refused, ${began}`, offline = began === "made offline";
  const make = async (w) => {
    await w.mkdir("/d");
    await w.create("/d/a.txt", { content: "a" });
    await w.create("/d/n.ipynb");
    await w.create("/b.txt", { content: "b" });
    await w.create("/m.ipynb");
    await w.mkdir("/e");
    await w.mkdir("/e/in");
    await w.create("/e/in/f.txt", { content: "f" });
    if (!offline) { await w.create("/gone.txt", { content: "gone" }); await w.create("/was.txt", { content: "was" }); }
    await w.remove("/gone.txt");
    await w.rename("/was.txt", "/d/is.txt");
    if (offline) { await w.write("/edit.txt", "edited"); await w.remove("/out"); }
  };
  const names = async (w) => J(await Promise.all((await Promise.all(["/", "/Trash"].map((d) => w.list(d, { recursive: true }).catch(() => [])))).flat().filter((e) => e.path !== "/Trash").map(async (e) => [e.path, e.kind, ...(e.kind === "file" ? [e.remote ? "(not here)" : new TextDecoder().decode(await w.contents(e))] : [])])).then((l) => l.sort((x, y) => (x[0] < y[0] ? -1 : 1))));
  const diff = (x, y) => { const p = JSON.parse(x).map(J), q = JSON.parse(y).map(J); return { less: p.filter((e) => !q.includes(e)), more: q.filter((e) => !p.includes(e)) }; };
  const bad = [];
  let last = 1, ran = 0, was = 0;
  for (let i = 0; i < last; i++) {
    const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh();
    await f.provider.chain(true);
    await ctl("set", { set: { serverNotices: true } });
    let a;
    if (offline) {
      await wa.create("/gone.txt", { content: "gone" });
      await wa.create("/was.txt", { content: "was" });
      await wa.create("/edit.txt", { content: "as it was" });
      await wa.mkdir("/out");
      await wa.create("/out/o.txt", { content: "o" });
      a = viewClient(wa, sealedWith(f));
      if (!(await until(() => settled(wa, a)))) bad.push([i, "not synced first", a.status]);
      was = (await metaGet(wa.ws, `sync:${nsOf(a)}:dseq`)) - 1;
      await stop(a);
    }
    await make(wa);
    const want = await names(wa);
    // (one the server never refuses, first: how many changes there are)
    if (i > 0) await ctl("refuseSealed", { dseq: was + i, code: "missing" });
    a = viewClient(wa, sealedWith(f));
    const b = viewClient(wb, sealedWith(f, pb));
    try {
      const op = i > 0 && (await until(async () => (await all(wa.ws, "outbox")).find((r) => r.dseq === was + i), 5000));
      const what = [i, op?.op?.op, op?.op?.path];
      await until(async () => a.stats.rebuildPasses >= (i > 0 ? 1 : 0) && (await settled(wa, a)), 15_000);
      if (i === 0) last = (await metaGet(wa.ws, `sync:${nsOf(a)}:dseq`)) - was;
      const said = ((await metaGet(wa.ws, `sync:${nsOf(a)}:refused`)) ?? []).map((r) => [r.path, r.code]);
      const ok = await until(async () => (await settled(wa, a)) && (await settled(wb, b)) && (await names(wa)) === want && (await names(wb)) === want, 4000);
      // (nothing kept for a number no longer its own: no pin, and each change here decided)
      const ns = nsOf(a), pins = (await all(wa.ws, "pins")).filter((p) => p.owner?.ns === ns).length, open = (await all(wa.ws, "syncLedger")).filter((x) => x.ns === ns && x.d !== 1).map((x) => [x.lseq, x.s]);
      if (pins || open.length || a.stats.rebuildPasses !== (i > 0 ? 1 : 0)) bad.push([what, "left over", pins, open, a.stats.rebuildPasses]);
      if (!ok || said.length || a.debug().halted || b.debug().halted) bad.push([what, said, a.status.state, a.debug().halted, b.debug().halted, { here: diff(want, await names(wa)) }, { there: diff(want, await names(wb)) }]);
      ran++;
    } finally {
      await stop(a);
      await stop(b);
    }
  }
  await ctl("set", { set: { serverNotices: false } });
  check(ran === last && last > 10, `${t}: each of them, and none: ` + J([ran, last]));
  for (const x of bad) check(false, `${t}: ` + J(x));
  check(!bad.length, `${t}: the same names and texts on both, each once`);
}
async function sealedAgainBefore() {
  // (a refused change goes once more before what was made after it, each under its next number: a release's and a key
  // declaration's answers are still told to whoever waits for them; refused again, it is named, and the rest goes on)
  const id = await account(), f = await sealedFixture(id), pb = await f.device(), w = await fresh(), wb = await fresh(), t = "sealed, refused, then sent once more";
  await f.provider.chain(true);
  await ctl("set", { set: { serverNotices: true } });
  // (one change a message, so each is confirmed by itself)
  const per = W.CLIENT.opsPerMessage;
  let held = null;
  class Late extends WebSocket {
    // (what goes after the refusal: a while later, so the numbers are seen as they were given)
    send(x) { if (held && JSON.parse(x).t === "sops") setTimeout(() => this.readyState === 1 && super.send(x), 700); else super.send(x); }
    set onmessage(g) {
      super.onmessage = (e) => {
        const m = typeof e.data === "string" ? JSON.parse(e.data) : {};
        if (m.t === "ack" && m.ops?.some((o) => "code" in o) && held === null) held = () => g(e); else g(e);
      };
    }
  }
  const a = viewClient(w, { ...sealedWith(f), WebSocket: Late }), b = viewClient(wb, sealedWith(f, pb));
  try {
    check(await until(async () => (await settled(w, a)) && (await settled(wb, b))), `${t}: both synced`);
    const adds = await threeAdds(id, w, a, "/n.txt"), ns = nsOf(a);
    check(await until(async () => (await settled(w, a)) && (await outbox(w)) === 0), `${t}: (all sent)`);
    const n = await metaGet(w.ws, `sync:${ns}:dseq`);
    await ctl("log", { reset: true });
    await ctl("refuseSealed", { dseq: n, code: "missing" });
    await w.mkdir("/x");
    check(await until(() => held !== null, 10_000), `${t}: (refused, its answer on its way)`);
    await w.create("/x/in.txt", { content: "in" });
    check(await until(async () => (await outbox(w)) === 2, 5000), `${t}: (the file's change made)`);
    const told = outcome(a.docDeclarations().declare(await declFor(f, f.provider, crypto.randomUUID(), 1)), 20_000), released = a.testRelease(adds.slice(0, 1));
    check(await until(async () => (await outbox(w)) === 4, 5000), `${t}: (made after it: ${await outbox(w)})`);
    const last = (await metaGet(w.ws, `sync:${ns}:dseq`)) - 1, mark = (d) => `sync:${ns}:mismatch:${String(d).padStart(16, "0")}`;
    await metaPutRaw(w.ws, mark(last), 1);
    W.CLIENT.opsPerMessage = 1;
    held();
    const key = async () => (await all(w.ws, "outbox")).find((x) => x.op.op === "doc-key")?.dseq, waits = () => [...a.dk.values()].map((x) => x.dseq);
    check(await until(async () => (await metaGet(w.ws, `sync:${ns}:dseq`)) === last + 2, 5000) && (await until(async () => J(waits()) === J([await key()]), 500)), `${t}: who declared waits for that change's own number: ` + J([waits(), await key()]));
    check((await told).ok, `${t}: the declaration answered: ` + J(await told));
    await released;
    check(await until(async () => (await settled(w, a)) && (await outbox(w)) === 0, 15_000) && (await metaGet(w.ws, `sync:${ns}:releaseOut`)) === undefined, `${t}: the release done with: ` + J([a.status, await metaGet(w.ws, `sync:${ns}:releaseOut`)]));
    check((await metaGet(w.ws, mark(last))) === undefined && (await metaGet(w.ws, mark(last + 1))) === 1, `${t}: what was found of a record's bytes is still said of that one`);
    const order = itemsOf(sealedSends(await ctl("log"))).map((o) => o.dseq);
    check(order[0] === n && order[1] === n + 1 && new Set(order).size === order.length, `${t}: each number once: ` + J([n, order]));
    check((await until(async () => !!(await wb.stat("/x/in.txt")), 10_000)) && J((await wb.list("/")).map((e) => e.path).sort()) === J((await w.list("/")).map((e) => e.path).sort()) && !(await w.stat("/x (2)")), `${t}: the folder once, what is in it in it: ` + J([(await w.list("/")).map((e) => e.path), (await wb.list("/", { recursive: true })).map((e) => e.path)]));
    await w.mkdir("/next");
    check(await until(async () => !!(await wb.stat("/next")), 10_000), `${t}: a change made after all that goes up: ` + J(a.status));
    await sameLog(t, w, a, wb, b);
  } finally {
    W.CLIENT.opsPerMessage = per;
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}
const sealedRefusedEach = () => refusedEach("made offline");
const sealedRefusedEachNew = () => refusedEach("made before sync");

async function sealedOtherAnswers() {
  // (a server that keeps answering for another envelope than the one sent: rebuilt at once, then after longer waits, then
  // no more that day, said; its answers right again, nothing waits)
  const f = await sealedFixture(await account()), w = await fresh(), was = W.CLIENT.backoff, other = { ...W.OTHER_OP }, t = "sealed, answered for another op";
  W.CLIENT.backoff = { ...was, min: 200, jitter: 0 };
  W.OTHER_OP.most = 4;
  let c = viewClient(w, sealedWith(f));
  try {
    check(await until(() => settled(w, c)), `${t}: synced`);
    await ctl("set", { set: { tamperAckHash: 1000 } });
    const at = [];
    for (let i = 1; i <= 4; i++) {
      const t0 = Date.now();
      await w.mkdir(`/o${i}`);
      if (i < 4) {
        check(await until(async () => c.stats.rebuildPasses === i && (await settled(w, c)), 15_000), `${t}, ${i}: rebuilt: ` + J([c.stats.rebuildPasses, c.status]));
        at.push(Date.now() - t0);
      }
    }
    check(at[1] >= 400 && at[2] >= 800, `${t}: after longer and longer waits: ` + J(at));
    check(await until(() => /tries again tomorrow/.test(c.status.reason ?? ""), 5000), `${t}: then said, and left: ` + J(c.status));
    await sleep(1500);
    check(c.stats.rebuildPasses === 3 && c.status.state === "paused", `${t}: …no rebuild after another: ` + J([c.stats.rebuildPasses, c.status]));
    await stop(c);
    await ctl("set", { set: { tamperAckHash: 0 } });
    await rawDelRetries(w, nsOf(c) ?? (await metaGet(w.ws, "sync:current")).ns);
    c = viewClient(w, sealedWith(f));
    await w.mkdir("/fine");
    check(await until(async () => (await settled(w, c)) && (await metaGet(w.ws, `sync:${nsOf(c)}:retry:diverged`)) === undefined, 15_000), `${t}: its answers right again: ` + J(c.status));
  } finally {
    W.CLIENT.backoff = was;
    Object.assign(W.OTHER_OP, other);
    await ctl("set", { set: { tamperAckHash: 0 } });
    await stop(c);
  }
}

async function sealedOtherLog() {
  // (this browser as an older copy of it left the account: the log has another change under the number of the one waiting here.
  // Found in a page read after the sender's last run, with nothing changed here and no new connection: the rebuild starts by
  // itself, and what waited goes up as new)
  const t = "sealed, another change in the log under this device's number", f = await sealedFixture(await account()), w = await fresh(), nm = names();
  let c = viewClient(w, sealedWith(f)), c2, w2;
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(() => settled(w, c)), `${t}: synced`);
    await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 503, body: { error: "busy", retry_after: 1000 }, times: 1000 }] } });
    await w.create("/mine.txt", { content: "mine" });
    check(await until(async () => (await outbox(w)) === 1 && c.stats.puts > 0, 10_000), `${t}: (a change waits here)`);
    await stop(c);
    await ctl("set", { set: { fakeHttp: [] } });
    // (the copy: a second browser with this one's device)
    (await W.Workspace.open(nm)).close();
    await new Promise((ok, no) => { const q = indexedDB.open(nm.name); q.onsuccess = () => { const db = q.result, tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put(w.device, "device"); tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => no(tx.error); }; q.onerror = () => no(q.error); });
    w2 = await W.Workspace.open(nm);
    c2 = viewClient(w2, sealedWith(f));
    await w2.mkdir("/other");
    check(await until(async () => (await settled(w2, c2)) && (await outbox(w2)) === 0, 15_000), `${t}: (the copy's change is up)`);
    await stop(c2);
    // (the server takes bytes again: the wait it asked for is over)
    await rawDelRetries(w, (await metaGet(w.ws, "sync:current")).ns);
    // (the log's first page comes a second after the welcome, the sender's run and what the welcome began long over; what
    // follows it as late, in its order)
    let late = false;
    c = viewClient(w, { ...sealedWith(f), WebSocket: class extends WebSocket {
      set onmessage(g) {
        super.onmessage = (e) => {
          late ||= typeof e.data === "string" && JSON.parse(e.data).t === "index";
          if (late) setTimeout(() => g(e), 1000);
          else g(e);
        };
      }
    } });
    check(await until(() => c.stats.rebuildPasses > 0, 10_000), `${t}: rebuilt by itself: ` + J([c.status, c.debug()]));
    check(await until(async () => (await settled(w, c)) && (await outbox(w)) === 0, 20_000), `${t}: synced after it: ` + J(c.status));
    check((await contentOf(w, "/mine.txt")) === "mine" && !!(await w.stat("/other")), `${t}: both changes here: ` + J((await w.list("/")).map((e) => e.path)));
  } finally {
    await ctl("set", { set: { fakeHttp: [], serverNotices: false } });
    await stop(c);
    if (c2) await stop(c2);
    w2?.close();
  }
}

async function sealedFollowsNewest() {
  // (the first change after a rebuild follows this device's newest accepted envelope, whatever that was: a folder, a release
  // or a key declaration; named so where the change names it, and another device's own check of the log agrees)
  const id = await account(), f = await sealedFixture(id), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = "sealed, the first change after a rebuild";
  await f.provider.chain(true);
  const a = viewClient(wa, sealedWith(f)), b = viewClient(wb, sealedWith(f, pb));
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    const ns = nsOf(a), link = () => metaGet(wa.ws, `sync:${ns}:sealedPrev`);
    const adds = await threeAdds(id, wa, a, "/n.txt");
    let i = 0;
    for (const newest of ["a folder", "a release", "a key declaration"]) {
      const was = (await link()).dseq;
      if (newest === "a folder") await wa.mkdir("/n0");
      else if (newest === "a release") await a.testRelease(adds.slice(0, 1));
      else check((await outcome(a.docDeclarations().declare(await declFor(f, f.provider, crypto.randomUUID(), 1)), 15_000)).ok, `${t}, ${newest}: (declared)`);
      check(await until(async () => (await settled(wa, a)) && (await outbox(wa)) === 0 && (await link()).dseq === was + 1, 15_000), `${t}, ${newest}: (accepted)`);
      const top = await link(), passes = a.stats.rebuildPasses;
      await ctl("log", { reset: true });
      await obligeRebuild(wa, ns);
      a.kick();
      check(await until(async () => a.stats.rebuildPasses === passes + 1 && (await settled(wa, a)), 15_000) && J([(await link()).dseq, (await link()).hash]) === J([top.dseq, top.hash]), `${t}, ${newest}: rebuilt, that one still the newest: ` + J([top, await link()]));
      await wa.mkdir(`/first${++i}`);
      check(await until(async () => !!(await wb.stat(`/first${i}`)), 15_000), `${t}, ${newest}: it goes up: ` + J([a.status, a.debug().halted]));
      const sent = itemsOf(sealedSends(await ctl("log")));
      check(sent.length === 1 && sent[0].dseq === top.dseq + 1 && (sent[0].after === undefined || sent[0].after === top.hash), `${t}, ${newest}: sent once, after it: ` + J(sent.map((o) => [o.dseq, o.after])));
    }
    await sameLog(t, wa, a, wb, b);
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}

/** A page's socket whose `index` answers `edit` may change (its ops; null: as they are), and whose sends `sent` sees: true, not sent on. */
const editedSocket = (o) => class extends WebSocket {
  set onmessage(g) {
    this.g = g;
    super.onmessage = (e) => {
      const m = typeof e.data === "string" ? JSON.parse(e.data) : {};
      const ops = o.edit && m.t === "index" ? o.edit(m.ops, m) : null;
      g(ops ? { data: JSON.stringify({ ...m, ops }) } : e);
    };
  }
  send(x) { if (!o.sent?.(JSON.parse(x), (m) => setTimeout(() => this.g({ data: JSON.stringify(m) }), 5))) super.send(x); }
};

async function sealedGoesOnFromAll() {
  // (a change of this device's the server accepted has to be in the log before the next goes after it: when the server doesn't
  // decide the next one, and the log, read to its end, lacks an accepted one, this device stops, says so and sends nothing
  // more; the log whole again, it goes on, and both devices have both)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = "sealed, goes on only from all of its own";
  await f.provider.chain(true);
  await ctl("set", { set: { serverNotices: true } });
  let without = null, none = 0, sends = 0;
  const edit = (ops) => (without ? ops.filter((o) => !(o.device === wa.device && o.dseq === without)) : null);
  const sent = (m, answer) => {
    if (m.t !== "sops") return false;
    sends++;
    if (none-- <= 0) return false;
    answer({ t: "ack", req: m.req, ops: m.ops.map((o) => ({ dseq: o.dseq, undecided: true })) });
    return true;
  };
  const a = viewClient(wa, { ...sealedWith(f), WebSocket: editedSocket({ edit, sent }) }), b = viewClient(wb, { ...sealedWith(f, pb), WebSocket: editedSocket({ edit }) });
  try {
    await wa.create("/one.txt", { content: "one" });
    check(await until(async () => (await settled(wa, a)) && (await contentOf(wb, "/one.txt")) === "one", 15_000), `${t}: (both synced)`);
    const ns = nsOf(a), prev = `sync:${ns}:sealedPrev`;
    without = await metaGet(wa.ws, `sync:${ns}:dseq`);
    await wa.mkdir("/left");
    check(await until(async () => (await metaGet(wa.ws, prev))?.dseq === without, 10_000), `${t}: (one accepted, not in the log it reads)`);
    const kept = await metaGet(wa.ws, prev);
    none = 1; sends = 0;
    await wa.mkdir("/next");
    check(await until(() => a.debug().halted === "sealed-halt" && a.status.state === "paused", 10_000) && /lacks this device's change \d+, which it had accepted/.test(a.stats.sealedHalt), `${t}: stopped, said: ` + J([a.status, a.debug().halted, a.stats.sealedHalt]));
    check(sends === 1 && J(await metaGet(wa.ws, prev)) === J(kept) && !!(await wa.stat("/left")) && !!(await wa.stat("/next")), `${t}: …nothing sent after it, what is here kept: ` + J([sends, await metaGet(wa.ws, prev), kept]));
    // (another connection, the same log: the same, before anything is sent)
    const n = a.stats.connects;
    await ctl("closeAll");
    check(await until(() => a.stats.connects > n && a.debug().halted === "sealed-halt", 15_000) && sends === 1 && !(await wb.stat("/next")), `${t}: …the same on the next connection: ` + J([sends, a.status, a.debug().halted]));
    without = null;
    await ctl("closeAll");
    check(await until(async () => (await settled(wa, a)) && (await outbox(wa)) === 0 && !!(await wb.stat("/left")) && !!(await wb.stat("/next")), 20_000) && !a.debug().halted && !b.debug().halted, `${t}: the log whole again: both go on, with both: ` + J([a.status, a.debug().halted, b.status, b.debug().halted, b.stats.sealedHalt]));
    await sameLog(t, wa, a, wb, b);
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}

async function sealedOnlySealed() {
  // (every op of an encrypted account's log is sealed: one that isn't is never applied, nor anything of its page, in the pull
  // and in a rebuild's reading back; the device stops there, says so, and goes on once the log is as it should be)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = "sealed, only sealed ops";
  await f.provider.chain(true);
  await ctl("set", { set: { serverNotices: true } });
  let put = null;
  const a = viewClient(wa, sealedWith(f)), open = () => viewClient(wb, { ...sealedWith(f, pb), WebSocket: editedSocket({ edit: (ops) => (put ? put(ops) : null) }) });
  let b = open(), i = 0;
  try {
    await wa.create("/keep.txt", { content: "kept" });
    check(await until(async () => (await settled(wa, a)) && (await contentOf(wb, "/keep.txt")) === "kept", 15_000), `${t}: (both synced)`);
    const ns = nsOf(b), id = (await wb.stat("/keep.txt")).fid, by = e2eId(), other = crypto.randomUUID();
    const plain = {
      "a removal": { op: "remove", path: "/keep.txt", kind: "file", fid: id, to: "/Trash/keep.txt" },
      "a deletion for good": { op: "forget", path: "/keep.txt", kind: "file", fid: id },
      "a folder": { op: "mkdir", path: "/plain", kind: "folder", fid: other },
      "one said to be this device's": { op: "mkdir", path: "/plain", kind: "folder", fid: other, device: wb.device },
    };
    const live = async () => J([await metaGet(wb.ws, `sync:${ns}:indexGen`), await metaGet(wb.ws, `sync:${ns}:cursor`), await metaGet(wb.ws, `sync:${ns}:sealedPull`)]);
    for (const [what, op] of Object.entries(plain)) for (const how of ["pull", "rebuild"]) for (const place of ["last", "alone"]) {
      const tag = `${t}, ${what}, ${how}, ${place}`, row = (seq) => ({ dseq: 1, t: 1, by: "person", device: by, ...op, seq });
      await stop(b);
      const was = await live();
      await wa.mkdir(`/more${++i}`);
      check(await until(async () => (await outbox(wa)) === 0 && (await settled(wa, a)), 10_000), `${tag}: (one more sealed one)`);
      const head = a.debug().cursor;
      // (alone: in the place of a page's first; last: a page's own ops, then it)
      put = (ops) => (!ops.length ? null : place === "alone" ? [row(ops[0].seq)] : ops.at(-1).seq === head ? [...ops, row(head + 1)] : null);
      if (how === "rebuild") await obligeRebuild(wb, ns);
      b = open();
      check(await until(() => b.debug().halted === "sealed-halt" && b.status.state === "paused", 10_000) && /isn't sealed/.test(b.stats.sealedHalt), `${tag}: stopped, said: ` + J([b.status, b.debug().halted, b.stats.sealedHalt]));
      await senderTurn(b);
      check((await contentOf(wb, "/keep.txt")) === "kept" && !(await wb.stat("/plain")) && !(await wb.stat(`/more${i}`)) && (await live()) === was, `${tag}: …nothing of its page applied: ` + J([(await wb.list("/")).map((e) => e.path), was, await live()]));
      put = null;
      await ctl("closeAll");
      check(await until(async () => (await settled(wb, b)) && !!(await wb.stat(`/more${i}`)) && !(await metaGet(wb.ws, `sync:${ns}:rebuild`)), 20_000) && (await contentOf(wb, "/keep.txt")) === "kept", `${tag}: …and goes on after: ` + J([b.status, b.debug().halted, b.stats.sealedHalt]));
    }
    await sameLog(t, wa, a, wb, b);
  } finally {
    put = null;
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRebuildArrived() {
  // (a rebuild has read the log, and the page is closed; files of the other device come into the index it is to replace, by the
  // next connection, and wait to be downloaded.  Once its index is in place, which hasn't their addresses yet, they wait for the
  // log to be read on; none is set apart for good)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), before = W.REBUILD.before, t = "sealed rebuild, files arriving meanwhile";
  await f.provider.chain(true);
  let a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb)), names = ["/n1.txt", "/n2.txt", "/n3.txt"];
  const waiting = async () => (await Promise.all(names.map((p) => wa.stat(p)))).every((e) => e?.remote && !e.fetchFailed?.final);
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
    const ns = nsOf(a), flag = `sync:${ns}:rebuild`;
    await stop(a);
    await obligeRebuild(wa, ns);
    let read = false;
    W.REBUILD.before = async (phase) => { if (phase === "capture" && !read) { read = true; void a.stop(); } };
    a = viewClient(wa, sealedWith(f));
    check(await until(() => read && a.status.state === "off", 20_000), `${t}: (the log read, and the page closed)`);
    await a.run;
    const why = await metaGet(wa.ws, flag);
    await rawTx(wa.ws, ["meta"], (tx) => tx.objectStore("meta").delete(flag));
    await ctl("set", { set: { fakeHttp: [{ method: "GET", path: "/api/sync/v1/blob/", status: 503, body: { error: "busy", retry_after: 3000 }, times: 1 }] } });
    for (const p of names) await wb.create(p, { content: "of " + p });
    a = viewClient(wa, sealedWith(f));
    check(await until(waiting, 15_000), `${t}: (they come into the index it had)`);
    await stop(a);
    await metaPutRaw(wa.ws, flag, why);
    let after = null;
    W.REBUILD.before = async (phase) => { if (phase === "announce" && after === null) { after = 0; await sleep(4000); after = [await waiting(), ...(await Promise.all(names.map((p) => wa.stat(p)))).map((e) => e?.fetchFailed?.why)]; } };
    a = viewClient(wa, sealedWith(f));
    check(await until(() => after, 20_000) && after[0], `${t}: (its index in place, their addresses not yet there): they wait: ` + J(after));
    check(await until(async () => (await settled(wa, a)) && (await Promise.all(names.map((p) => contentOf(wa, p)))).join() === names.map((p) => "of " + p).join(), 15_000), `${t}: all here: ` + J([a.status, await Promise.all(names.map((p) => wa.stat(p)))]));
  } finally {
    W.REBUILD.before = before;
    await ctl("set", { set: { serverNotices: false, fakeHttp: [] } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRebuildRoot() {
  // (the one hash over the log's ops, kept with the cursor: the same read a page at a time or by the live pull; a state kept
  // without one, by an earlier build, goes on without and is compared as it was then, and the next rebuild gives it one)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = "sealed rebuild, the log's hash";
  let a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb)), both = async () => (await settled(wa, a)) && (await settled(wb, b)) && a.debug().cursor === b.debug().cursor;
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(both), `${t}: both synced`);
    const ns = nsOf(a), pull = `sync:${ns}:sealedPull`, state = (w = wa, c = a) => metaGet(w.ws, `sync:${nsOf(c)}:sealedPull`);
    const one = async (w, p) => { await w.mkdir(p); check(await until(async () => !!(await wa.stat(p)) && !!(await wb.stat(p)) && (await both()), 15_000), `${t}: (${p} on both)`); };
    const rebuilt = async (what) => {
      await stop(a);
      await obligeRebuild(wa, ns);
      a = viewClient(wa, { ...sealedWith(f), WebSocket: pagesAfter(() => true) });
      check(await until(async () => a.stats.rebuildPasses >= 1 && (await both()), 20_000) && !a.debug().halted, `${t}, ${what}: rebuilt, not halted: ` + J([a.stats.rebuildPasses, a.debug().halted, a.stats.sealedHalt, a.status]));
    };
    for (const [w, p] of [[wa, "/a1"], [wb, "/b1"], [wa, "/a2"], [wb, "/b2"]]) await one(w, p);
    const live = await state();
    check(typeof live.log === "string" && live.log.length === 43 && live.log === (await state(wb, b)).log, `${t}: both devices have the same: ` + J([live.log, (await state(wb, b)).log]));
    await rebuilt("a page at a time");
    check((await state()).log === live.log, `${t}, a page at a time: the same again: ` + J([(await state()).log, live.log]));
    await stop(a);
    const { log: _l, ...without } = await state();
    await metaPutRaw(wa.ws, pull, without);
    a = viewClient(wa, sealedWith(f));
    await one(wb, "/b3");
    check((await state()).seq > live.seq && !("log" in (await state())), `${t}, kept without one: none begun in the middle: ` + J(await state()));
    await rebuilt("kept without one");
    check((await state()).log === (await state(wb, b)).log && (await state()).log !== live.log, `${t}, kept without one: the rebuild gives it: ` + J([(await state()).log, (await state(wb, b)).log]));
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRefusedEdit() {
  // (a file's version the server refuses, whatever for: it stays in the file here, named, until a later one goes up; a later
  // edit, waiting already or not, is made from the version before it, so it replaces that one everywhere, with no copy)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = "sealed, a refused edit";
  await f.provider.chain(true);
  let a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb)), names = async (w) => (await w.list("/")).map((e) => e.path).sort().join();
  const said = async () => (await W.refusalsOf(wa.ws, nsOf(a))).filter((r) => r.id !== undefined).map((r) => [r.path, r.code]);
  const both = async () => (await settled(wa, a)) && (await settled(wb, b)) && a.debug().cursor === b.debug().cursor;
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(both), `${t}: both synced`);
    let all = "";
    for (const [how, p, refuse] of [
      ["too large (413), a second waiting", "/large.txt", () => ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 413, body: { error: "too_large" }, times: 1 }] } })],
      ["invalid, a second waiting", "/invalid.txt", (n) => ctl("refuseSealed", { dseq: n, code: "invalid" })],
      ["invalid, its answer lost, then a second", "/lost.txt", async (n) => { await ctl("set", { set: { dropAcks: 1, closeAfterDrop: true } }); await ctl("refuseSealed", { dseq: n, code: "invalid" }); }],
    ]) {
      await wa.create(p, { content: "original" });
      check(await until(async () => (await contentOf(wb, p)) === "original" && (await both()), 15_000), `${t}, ${how}: (there on both)`);
      const n = await metaGet(wa.ws, `sync:${nsOf(a)}:dseq`), lost = /lost/.test(how);
      await stop(a);
      await wa.write(p, "x".repeat(9000));
      if (!lost) await wa.write(p, "second offline");
      await refuse(n);
      if (lost) {
        let gone = 0;
        class Once extends WebSocket { constructor(...x) { super(...x); this.addEventListener("close", () => gone++); } }
        a = viewClient(wa, { ...sealedWith(f), WebSocket: Once });
        check(await until(() => gone > 0, 15_000), `${t}, ${how}: (refused, the answer lost)`);
        await stop(a);
        check((await outbox(wa)) === 1, `${t}, ${how}: (it still waits here): ` + (await outbox(wa)));
        await wa.write(p, "second offline");
      }
      a = viewClient(wa, sealedWith(f));
      all += (all && ",") + p;
      const want = all.split(",").sort().join();
      check(await until(async () => (await contentOf(wb, p)) === "second offline" && (await both()), 20_000), `${t}, ${how}: the second on the other device: ` + J([await contentOf(wb, p), a.status]));
      check((await contentOf(wa, p)) === "second offline" && (await names(wa)) === want && (await names(wb)) === want, `${t}, ${how}: one file on both, no copy: ` + J([await names(wa), await names(wb)]));
      check(J(await said()) === "[]" && !a.status.stays, `${t}, ${how}: nothing said of the first: ` + J([await said(), a.status]));
    }
    // (alone: it stays in the file)
    const p = "/invalid.txt", n = await metaGet(wa.ws, `sync:${nsOf(a)}:dseq`);
    await ctl("refuseSealed", { dseq: n, code: "invalid" });
    await wa.write(p, "only here");
    check(await until(async () => (await said()).length === 1 && (await settled(wa, a)), 15_000), `${t}, alone: said: ` + J([await said(), a.status]));
    check((await contentOf(wa, p)) === "only here" && (await contentOf(wb, p)) === "second offline" && a.status.stays?.n === 1 && J(await said()) === J([[p, "invalid"]]), `${t}, alone: in the file here, the version before it there, counted beside "Synced": ` + J([await contentOf(wa, p), await contentOf(wb, p), a.status, await said()]));
    await stop(a);
    a = viewClient(wa, sealedWith(f));
    check(await until(() => settled(wa, a), 15_000) && (await contentOf(wa, p)) === "only here" && a.status.stays?.n === 1, `${t}, alone: the same after a reload: ` + J([await contentOf(wa, p), a.status]));
    // (saved again as it is: tried once more)
    await wa.write(p, "only here");
    check(await until(async () => (await contentOf(wb, p)) === "only here" && (await both()), 15_000) && J(await said()) === "[]", `${t}, alone: saved again, it goes up: ` + J([await contentOf(wb, p), await said()]));
    // (put back to what was refused, with another version between)
    await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 413, body: { error: "too_large" }, times: 1 }] } });
    await wa.write(p, "updated");
    check(await until(async () => (await said()).length === 1 && (await settled(wa, a)), 15_000), `${t}, tried again later: (refused once)`);
    await wa.write(p, "ok");
    check(await until(async () => (await contentOf(wb, p)) === "ok" && (await both()), 15_000), `${t}, tried again later: (another one goes up)`);
    await wa.write(p, "updated");
    check(await until(async () => (await contentOf(wb, p)) === "updated" && (await both()), 15_000) && !a.status.stays, `${t}, tried again later: the same connection sends it: ` + J([await contentOf(wb, p), a.status]));
  } finally {
    await ctl("set", { set: { serverNotices: false, fakeHttp: [], dropAcks: 0, closeAfterDrop: false } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRefusedHeld() {
  // (edits past the bound for versions kept here: the newest waits for the one before it, and what each was made from is known
  // when one before it is refused, so the last one is the file on both devices, with no copy)
  const cap = W.PINS.capBytes;
  for (const [how, saves, nth, last] of [
    // (the third has the text the refused first had, and goes up: the last one is made from it)
    ["the same text saved again", ["x", "two", "x", "last"], 0, "last"],
    // (the last is the first again, which is up: the third is made from that one, not from the last)
    ["back to the version before", ["first", "two", "three", "first"], 1, "first"],
  ]) {
    const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = `sealed, a refused edit, the newest one held, ${how}`, p = "/f.txt";
    await f.provider.chain(true);
    let a = viewClient(wa, sealedWith(f));
    const b = viewClient(wb, sealedWith(f, pb)), both = async () => (await settled(wa, a)) && (await settled(wb, b)) && a.debug().cursor === b.debug().cursor;
    await ctl("set", { set: { serverNotices: true } });
    try {
      await wa.create(p, { content: "original" });
      // (the third's text is up already, in a file of its own, for no version of it is kept here)
      await wa.create("/k.txt", { content: saves[2] });
      check(await until(async () => (await contentOf(wb, p)) === "original" && (await contentOf(wb, "/k.txt")) === saves[2] && (await both()), 15_000), `${t}: (there on both)`);
      const ns = nsOf(a), n = await metaGet(wa.ws, `sync:${ns}:dseq`);
      await stop(a);
      const ob = new W.Outbox(wa, await W.switchTo(wa, ns));
      for (const [i, text] of saves.entries()) {
        if (i === saves.length - 1) W.PINS.capBytes = 0;
        await wa.write(p, text);
        await ob.scan();
      }
      W.PINS.capBytes = cap;
      const recs = await ob.records(), st = (await all(wa.ws, "pending")).find((x) => x.id === recs[0].id)?.byNs?.[ns];
      check(recs.length === 3 && st?.held === true, `${t}: (three to go up, the last held): ` + J([recs.map((r) => r.op.op), st]));
      await ctl("refuseSealed", { dseq: n + nth, code: "invalid" });
      a = viewClient(wa, sealedWith(f));
      check(await until(async () => (await contentOf(wb, p)) === last && (await contentOf(wa, p)) === last && (await outbox(wa)) === 0 && (await both()), 20_000), `${t}: the last on both: ` + J([await contentOf(wa, p), await contentOf(wb, p), a.status]));
      const names = await Promise.all([wa, wb].map(async (w) => (await w.list("/")).map((e) => e.path).sort().join()));
      check(names.every((x) => x === "/f.txt,/k.txt"), `${t}: no copy: ` + J(names));
      const up = (await serverOps(wa)).mine.filter((o) => o.dseq >= n).map((o) => o.dseq - n);
      check(up.length === 3 && !up.includes(nth), `${t}: (all but the refused one went up): ` + J(up));
    } finally {
      W.PINS.capBytes = cap;
      await ctl("refuseSealed", { dseq: -1, code: "invalid" });
      await ctl("set", { set: { serverNotices: false } });
      await stop(a);
      await stop(b);
    }
  }
}

async function sealedAddressLate() {
  // (where a file's contents are comes with the log's page, which may be kept just between a download's look for it and its
  // look whether the log is read: looked for once more, and downloaded)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = "sealed, a download as its page is kept";
  await f.provider.chain(true);
  const a = viewClient(wa, sealedWith(f)), b = viewClient(wb, sealedWith(f, pb)), get = b.metaGet;
  let looked = 0, there = false, between = 0;
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(async () => (await settled(wa, a)) && (await settled(wb, b)), 15_000), `${t}: (both synced)`);
    b.metaGet = async function (k) {
      if (/:addr:/.test(k) && !there) { looked++; return undefined; }
      const v = await get.call(this, k), c = this.conn;
      // (all of the log read, and no rebuild: from here on it is there)
      if (/:rebuild$/.test(k) && looked && !there && c && !v && !c.rebuilding && !c.discover && !this.unread(c) && this.cursor >= c.target) { there = true; between++; }
      return v;
    };
    await wa.create("/f.txt", { content: "its text" });
    check(await until(async () => (await contentOf(wb, "/f.txt").catch(() => undefined)) === "its text" && (await settled(wb, b)), 15_000), `${t}: downloaded: ` + J([looked, between, b.status, await refusedOf(wb, b)]));
    check(looked > 0 && between === 1, `${t}: (it came between the two looks): ` + J([looked, between]));
  } finally {
    delete b.metaGet;
    await ctl("set", { set: { serverNotices: false } });
    await stop(a);
    await stop(b);
  }
}

async function sealedRefusedTwice() {
  // (the same content saved twice with another between, as an undo does, and some of it refused: each later edit is made from
  // the one before it, so the last one is the file on both devices, with no copy)
  const big = "x".repeat(9000), many = 1000;
  for (const [how, saves, fake, last] of [
    ["both refused", [big, "two", big, "last"], { over: 1000, times: many }, "last"],
    ["both refused, one more between", [big, "two", big, "three", big, "last"], { over: 1000, times: many }, "last"],
    ["both refused, two edits after", [big, "two", big, "three", "last"], { over: 1000, times: many }, "last"],
    ["the first version saved again between", [big, "original", big, "last"], { over: 1000, times: many }, "last"],
    ["the second accepted", [big, "two", big, "last"], { over: 1000, times: 1 }, "last"],
    ["the second accepted and the last", [big, "two", big], { over: 1000, times: 1 }, big],
    ["the last refused too", [big, "two", big], { over: 1000, times: many }, null],
  ]) for (const later of [false, true]) {
    const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = `sealed, the same content twice, ${how}${later ? ", the last saved while connected" : ""}`;
    await f.provider.chain(true);
    let a = viewClient(wa, sealedWith(f));
    const b = viewClient(wb, sealedWith(f, pb)), p = "/f.txt", short = async (w) => (await contentOf(w, p))?.slice(0, 20);
    const both = async () => (await settled(wa, a)) && (await settled(wb, b)) && a.debug().cursor === b.debug().cursor;
    await ctl("set", { set: { serverNotices: true } });
    try {
      await wa.create(p, { content: "original" });
      check(await until(async () => (await contentOf(wb, p)) === "original" && (await both()), 15_000), `${t}: (there on both)`);
      await stop(a);
      for (const x of later ? saves.slice(0, -1) : saves) await wa.write(p, x);
      await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 413, body: { error: "too_large" }, ...fake }] } });
      a = viewClient(wa, sealedWith(f));
      if (later) {
        await until(async () => { const n = await outbox(wa); return n > 0 && n < saves.length - 1; }, 2000);
        await wa.write(p, saves.at(-1));
      }
      const there = last ?? "two", here = last ?? big;
      check(await until(async () => (await contentOf(wb, p)) === there && (await contentOf(wa, p)) === here && (await both()), 20_000), `${t}: the last on both: ` + J([await short(wa), await short(wb), a.status]));
      const names = await Promise.all([wa, wb].map(async (w) => (await w.list("/")).map((e) => e.path).sort().join()));
      check(names.every((n) => n === p), `${t}: no copy: ` + J(names));
      check((a.status.stays?.n ?? 0) === (last === null ? 1 : 0), `${t}: what stays here is said, else nothing: ` + J(a.status));
      if (!later) {
        await stop(a);
        a = viewClient(wa, sealedWith(f));
        check((await until(both, 15_000)) && (await contentOf(wa, p)) === here && (await contentOf(wb, p)) === there, `${t}: the same after a reload`);
      }
    } finally {
      await ctl("set", { set: { serverNotices: false, fakeHttp: [] } });
      await stop(a);
      await stop(b);
    }
  }
}

/** …and more of them than the list keeps of other refusals. */
async function saidOfMany(wa, a, paths, t) {
  W.CLIENT.maxPut = 1000;
  for (let i = 0; i < 101; i++) await wa.create(`/m${i}.bin`, { content: bytes(1500, i) });
  check(await until(async () => (await settled(wa, a)) && a.status.stays?.n === 101, 20_000), `${t}: every one counted: ` + J(a.status));
  // (one message at a time: on a busy machine a hundred took over 30 s)
  for (let i = 1; i < 101; i++) await wa.write(`/m${i}.bin`, bytes(20, i));
  check(await until(async () => (await settled(wa, a)) && a.status.stays?.n === 1 && (await paths()) === "/m0.bin", 90_000), `${t}: the hundred others smaller now: the first still counted: ` + J([a.status, await paths()]));
}
async function sealedRefusedSaid(many = false) {
  // (what is said of the files that stay here is what is so: kept with the refusal itself, every file counted, under its present
  // name, no longer once the server has the version or the file is gone, a new one never taken for seen, the limit a file's own)
  const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), keep = { ...W.CLIENT }, t = "sealed, what is said";
  await f.provider.chain(true);
  let a = viewClient(wa, sealedWith(f));
  const b = viewClient(wb, sealedWith(f, pb)), ns = await until(() => nsOf(a)) && nsOf(a), list = () => W.refusalsOf(wa.ws, ns), paths = async () => (await list()).map((r) => r.path).sort().join();
  const both = async () => (await settled(wa, a)) && (await settled(wb, b)) && a.debug().cursor === b.debug().cursor;
  const once413 = () => ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 413, body: { error: "too_large" }, times: 1 }] } });
  await ctl("set", { set: { serverNotices: true } });
  try {
    check(await until(both), `${t}: both synced`);
    if (many) return await saidOfMany(wa, a, paths, t);
    // (the page closed right after the answer was kept)
    await wa.create("/kept.txt", { content: "before" });
    check(await until(async () => (await contentOf(wb, "/kept.txt")) === "before" && (await both()), 15_000), `${t}: (there on both)`);
    await once413();
    const ob = a.conn.ob, acked = ob.acked.bind(ob);
    let cut = false;
    ob.acked = async (...x) => { await acked(...x); cut = true; await new Promise(() => {}); };
    await wa.write("/kept.txt", "only here");
    check(await until(() => cut, 15_000), `${t}: (refused, and the page closed there)`);
    // (its run never ends, as its answer's handling doesn't: stopped, and not waited for longer than a step's time)
    await (D ? stopD(a) : Promise.race([stop(a), sleep(5000)])).catch(() => {});
    a = viewClient(wa, sealedWith(f));
    check(await until(async () => (await settled(wa, a)) && a.status.stays?.n === 1, 15_000) && (await paths()) === "/kept.txt" && (await contentOf(wa, "/kept.txt")) === "only here", `${t}, the page closed right after the refusal: named and counted: ` + J([a.status, await list()]));
    // (the other device renames it, then has the same contents)
    await wb.rename("/kept.txt", "/renamed.txt");
    check(await until(async () => (await paths()) === "/renamed.txt" && (await both()), 15_000), `${t}: under its present name: ` + J(await list()));
    await wb.write("/renamed.txt", "only here");
    check(await until(async () => (await both()) && !a.status.stays, 15_000) && (await paths()) === "", `${t}: the server has it after all: no longer said: ` + J([a.status, await list()]));
    // (seen, taken back, and another: new)
    W.CLIENT.maxPut = 1000;
    const kit = f.kit, most = (() => { let n = 1000; while (kit.sealedSize(n) > 1000) n--; return n; })();
    await wa.create("/fits.bin", { content: bytes(most, 1) });
    await wa.create("/over.bin", { content: bytes(most + 1, 2) });
    check(await until(async () => (await both()) && (await isBytes(wb, "/fits.bin", bytes(most, 1))), 15_000) && (await paths()) === "/over.bin" && (await list())[0].limit === most, `${t}: the limit said is the largest file that goes up: ` + J([most, await list()]));
    await W.raiseSeen(wa.ws, ns, (await list())[0].n);
    await wa.write("/over.bin", bytes(10, 3));
    check(await until(async () => (await both()) && (await paths()) === "", 15_000), `${t}: (smaller: it goes up)`);
    await wa.create("/over2.bin", { content: bytes(2000, 4) });
    check(await until(async () => (await settled(wa, a)) && (await paths()) === "/over2.bin", 15_000) && W.unseenRefusals(await list(), await metaGet(wa.ws, `sync:${ns}:refusedSeen`)) === 1, `${t}: another one after the seen one is new: ` + J(await list()));
    // (deleted for good, with its folder)
    await wa.mkdir("/dir");
    await wa.rename("/over2.bin", "/dir/over2.bin");
    check(await until(async () => (await settled(wa, a)) && (await paths()) === "/dir/over2.bin", 15_000), `${t}: (moved into a folder: under its name there): ` + J(await list()));
    await wa.remove("/dir");
    await wa.emptyTrash();
    check(await until(async () => (await settled(wa, a)) && !a.status.stays, 15_000) && (await list()).length === 0 && !((await metaGet(wa.ws, `sync:${ns}:refused`)) ?? []).length, `${t}: deleted for good with its folder: no longer said: ` + J([a.status, await list()]));
    // (deleted for good before its answer)
    W.CLIENT.maxPut = keep.maxPut;
    await once413();
    let hold = true, waits = 0;
    const real = a.conn.ob.acked.bind(a.conn.ob);
    a.conn.ob.acked = async (...x) => { if (x[0].some((d) => "code" in d)) { waits++; await until(() => !hold, 20_000); } return real(...x); };
    await wa.create("/early.bin", { content: bytes(50, 5) });
    check(await until(() => waits > 0, 15_000), `${t}: (its answer on its way)`);
    await wa.remove("/early.bin");
    await wa.emptyTrash();
    hold = false;
    check(await until(async () => (await settled(wa, a)) && (await outbox(wa)) === 0, 20_000) && !a.status.stays && (await list()).length === 0, `${t}: deleted for good before its answer: nothing said: ` + J([a.status, await list()]));
  } finally {
    await ctl("set", { set: { serverNotices: false, fakeHttp: [] } });
    Object.assign(W.CLIENT, keep);
    await stop(a);
    await stop(b);
  }
}
const sealedRefusedSaidMany = () => sealedRefusedSaid(true);

async function sealedAgainRoom() {
  // (a full outbox whose first record goes once more, each after it under the next number: within its bounds all the same,
  // which are as large as a number of its records exactly)
  const f = await sealedFixture(await account()), wa = await fresh(), t = "sealed, a full outbox and one sent again", was = W.OUTBOX.maxBytes, acked = W.Outbox.prototype.acked;
  await f.provider.chain(true);
  let a = viewClient(wa, sealedWith(f)), one = 0, top = 0, again = 0, full = 0;
  W.Outbox.prototype.acked = async function (...x) {
    if (!one) one = Math.max(...(await all(wa.ws, "outbox")).map(W.chargeOf));
    const r = await acked.apply(this, x), s = await this.status();
    if ([...r.values()].includes("again")) again++;
    if (s.full) full++;
    top = Math.max(top, s.charged);
    return r;
  };
  try {
    check(await until(() => settled(wa, a)), `${t}: synced`);
    const ns = nsOf(a);
    await stop(a);
    // (every number of three digits from here on)
    for (let i = 100; i < 210; i++) await wa.mkdir(`/d${i}`);
    a = viewClient(wa, sealedWith(f));
    check(await until(async () => (await settled(wa, a)) && (await outbox(wa)) === 0, 30_000) && one > 0, `${t}: (a record's charge): ` + J([one, a.status]));
    await stop(a);
    W.OUTBOX.maxBytes = 40 * one;
    top = full = 0;
    for (let i = 100; i < 160; i++) await wa.mkdir(`/e${i}`);
    await ctl("refuseSealed", { dseq: await metaGet(wa.ws, `sync:${ns}:dseq`), code: "missing" });
    a = viewClient(wa, sealedWith(f));
    check(await until(async () => (await settled(wa, a)) && (await outbox(wa)) === 0, 30_000), `${t}: all of it goes up: ` + J(a.status));
    check(again === 1 && top > 30 * one && top <= W.OUTBOX.maxBytes && full > 0, `${t}: never past its bound: ` + J([again, top, W.OUTBOX.maxBytes, full]));
  } finally {
    W.Outbox.prototype.acked = acked;
    W.OUTBOX.maxBytes = was;
    await stop(a);
  }
}

async function sealedOneCopy() {
  // (an edit that another device's overtook is in the log as a copy beside the file.  A change made after it refused, the
  // device goes on from the log, and doesn't send that edit once more: one copy, on both, the file as the other device has it;
  // the refused file stays here.  At a path that leaves no room for a copy's name, where the edit in the log did nothing, its
  // text is still on both, under a name that fits)
  const was = W.CLIENT.backoff;
  W.CLIENT.backoff = [50, 100, 200];
  try {
    const deep = ("/" + "d".repeat(246)).repeat(4);
    for (const [after, p, how] of [[1, "/f.txt", ""], [2, "/f.txt", ""], [1, deep + "/abcdefghijklmnopqrstuv.txt", ", a long path"], [1, deep + "/" + "a".repeat(30) + ".txt", ", a path with no room at all"]]) {
      const f = await sealedFixture(await account()), pb = await f.device(), wa = await fresh(), wb = await fresh(), t = `sealed, one copy, the change ${after} after it refused${how}`;
      await f.provider.chain(true);
      await ctl("set", { set: { serverNotices: true } });
      const a = viewClient(wa, sealedWith(f));
      let b = viewClient(wb, sealedWith(f, pb));
      try {
        for (let i = 1, up = p.split("/").slice(1, -1); i <= up.length; i++) await wa.mkdir("/" + up.slice(0, i).join("/"));
        await wa.create(p, { content: "first" });
        check(await until(async () => (await settled(wa, a)) && (await settled(wb, b)) && (await contentOf(wb, p)) === "first", 15_000), `${t}: (both synced)`);
        const d0 = await metaGet(wb.ws, `sync:${nsOf(b)}:dseq`);
        await stop(b);
        await wb.write(p, "B's");
        await wb.create("/g.txt", { content: "g" });
        await wb.create("/h.txt", { content: "h" });
        await wa.write(p, "A's");
        check(await until(async () => (await settled(wa, a)) && (await outbox(wa)) === 0, 10_000), `${t}: (the other's edit is first)`);
        await ctl("refuseSealed", { dseq: d0 + after, code: "invalid" });
        b = viewClient(wb, sealedWith(f, pb));
        const texts = (o) => J(Object.values(o).sort()), all4 = J(["A's", "B's", "g", "h"]), sent3 = J(["A's", "B's", after === 1 ? "h" : "g"]);
        let fa = {}, fb = {};
        const each = async () => { fa = await filesOf(wa); fb = await filesOf(wb); return texts(fa) === sent3 && texts(fb) === all4 && fa[p] === "A's" && fb[p] === "A's"; };
        check(await until(async () => b.stats.rebuildPasses >= 1 && (await outbox(wb)) === 0 && (await settled(wa, a)) && (await settled(wb, b)) && (await each()), 15_000), `${t}: rebuilt, each text once on both: ` + J([b.stats.rebuildPasses, b.debug().halted, fa, fb]));
        await sleep(300);
        check(await each(), `${t}: …and it stays so: ` + J([fa, fb]));
        // (and an edit made after that goes up on the file as it now is)
        await wb.write(p, "B's, later");
        check(await until(async () => (await contentOf(wa, p)) === "B's, later" && Object.keys(await filesOf(wa)).length === 3, 15_000), `${t}: a later edit goes up: ` + J(await filesOf(wa)));
        await sameLog(t, wa, a, wb, b);
      } finally {
        await ctl("refuseSealed", { dseq: -1, code: "invalid" });
        await ctl("set", { set: { serverNotices: false } });
        await stop(a);
        await stop(b);
      }
    }
  } finally {
    W.CLIENT.backoff = was;
  }
}

async function sealedNothingDecided() {
  // (a first change the server doesn't decide: the log is read to its end, this device's newest change there is the one the
  // next follows, and all of it goes once more; the same again: sync stops, says so, keeps what isn't sent, and tries again
  // only after a reload)
  const f = await sealedFixture(await account()), pb = await f.device(), w = await fresh(), wb = await fresh(), t = "sealed, nothing decided";
  await f.provider.chain(true);
  let none = 0, sends = 0, pulls = [], drop = false;
  class Deaf extends WebSocket {
    set onmessage(g) { this.g = g; super.onmessage = g; }
    send(x) {
      const m = JSON.parse(x);
      if (m.t === "pull_index") pulls.push(sends);
      if (m.t === "pull_index" && drop && sends === 1) { drop = false; return this.close(); }
      if (m.t !== "sops") return super.send(x);
      sends++;
      if (none <= 0) return super.send(x);
      none--;
      setTimeout(() => this.g({ data: JSON.stringify({ t: "ack", req: m.req, ops: m.ops.map((o) => ({ dseq: o.dseq, undecided: true })) }) }), 5);
    }
  }
  const start = () => viewClient(w, { ...sealedWith(f), WebSocket: Deaf }), b = viewClient(wb, sealedWith(f, pb));
  await ctl("set", { set: { serverNotices: true } });
  let c = start();
  try {
    check(await until(() => settled(w, c)), `${t}: synced`);
    for (const p of ["/one.txt", "/two.txt"]) { await w.create(p, { content: p }); await until(async () => (await settled(w, c)) && (await outbox(w)) === 0); }
    const ns = nsOf(c), k = `sync:${ns}:sealedPrev`;
    const forget = () => rawTx(w.ws, ["meta"], (tx) => { tx.objectStore("meta").delete(k); });
    for (const how of ["as it is", "none"]) {
      if (how === "none") await forget();
      none = 1; sends = 0; pulls = [];
      await w.mkdir("/" + how);
      check(await until(async () => (await settled(w, c)) && (await outbox(w)) === 0, 10_000) && sends === 2 && !c.debug().halted && c.stats.rebuildPasses === 0, `${t}, its newest change taken to be ${how}: sent again, once: ` + J([sends, c.status, c.debug().halted, c.stats.rebuildPasses]));
      check(pulls.includes(1), `${t}, ${how}: …the log read on before that: ` + J(pulls));
      await sameLog(`${t}, ${how}`, w, c, wb, b);
    }
    // (the log has another change in the place of the one the server accepted: stopped, said, nothing sent after it)
    const last = await metaGet(w.ws, k), other = { dseq: last.dseq, hash: "A".repeat(43) };
    await metaPutRaw(w.ws, k, other);
    none = 1; sends = 0;
    await w.mkdir("/another");
    check(await until(() => c.debug().halted === "sealed-halt", 10_000) && /another change of this device's than the one it accepted/.test(c.stats.sealedHalt) && sends === 1 && (await outbox(w)) === 1 && J(await metaGet(w.ws, k)) === J(other), `${t}, another change in its newest's place: stopped, nothing more sent, the change kept: ` + J([sends, c.status, c.stats.sealedHalt, await outbox(w)]));
    await metaPutRaw(w.ws, k, last);
    await ctl("closeAll");
    check(await until(async () => (await settled(w, c)) && (await outbox(w)) === 0, 15_000) && sends === 2 && !c.debug().halted, `${t}, …the right one there, on the next connection: sent, once: ` + J([sends, c.status, c.debug().halted]));
    await sameLog(`${t}, another`, w, c, wb, b);
    // (the connection ends before the log is read on: read on the next one, before anything is sent)
    await forget();
    none = 1; sends = 0; pulls = []; drop = true;
    await w.mkdir("/dropped");
    check(await until(async () => (await settled(w, c)) && (await outbox(w)) === 0, 15_000) && sends === 2 && !drop, `${t}, the connection ending then: sent again, once: ` + J([sends, drop, c.status, c.debug().halted]));
    await sameLog(`${t}, the connection ending then`, w, c, wb, b);
    none = Infinity; sends = 0;
    await w.mkdir("/kept");
    const said = () => c.status.state === "paused" && /doesn't take this device's changes as the next ones.*Reload the page to try again/.test(c.status.reason ?? "");
    check(await until(said, 10_000) && sends === 2 && c.debug().halted === "unplaced" && (await outbox(w)) === 1, `${t}, each time: two sends, then stopped, said, the change kept: ` + J([sends, c.status, await outbox(w)]));
    await w.mkdir("/more");
    const had = c.stats.connects;
    await ctl("closeAll");
    await until(() => c.stats.connects > had && c.debug().halted === "unplaced" && said(), 20_000);
    await sleep(1000);
    check(sends === 2 && c.stats.connects > had && said(), `${t}, each time: …nothing more, on another connection either: ` + J([sends, c.stats.connects, c.status]));
    await stop(c);
    none = 0;
    c = start();
    check(await until(async () => (await settled(w, c)) && (await outbox(w)) === 0, 15_000), `${t}: reloaded, all of it goes up: ` + J([c.status, c.debug().halted]));
    await sameLog(`${t}, reloaded`, w, c, wb, b);
  } finally {
    await ctl("set", { set: { serverNotices: false } });
    await stop(c);
    await stop(b);
  }
}

/** (#22928) "synced" is said only once the log is read up to the head the welcome named; and then it is, whatever that was */
async function syncedWhileOn() {
  // (a look at what is left to send, still under way when its connection ends or sync is stopped, says nothing over "offline" or
  // "off", with an edit to send or not; nor does a connection's end, over "off")
  await account();
  const w = await fresh(), last = w.lastSeq, said = [];
  let c = null, open = null, n = 0;
  const connect = async () => {
    c = viewClient(w);
    c.onStatus((s) => said.push(s.state));
    return until(() => settled(w, c), 20_000);
  };
  const hold = () => new Promise((ok) => { open = ok; });
  // (with an edit, the look that counted it; with none, the last one, of what is logged)
  const held = async (edit) => {
    let asked = false;
    const gate = hold(), ob = c.conn.ob, status = ob.status;
    said.length = 0;
    if (edit) {
      ob.status = async function () {
        const st = await status.call(this);
        if (st.count > 0) { asked = true; await gate; }
        return st;
      };
      await w.mkdir("/m" + n++);
    } else {
      w.lastSeq = async function () { asked = true; await gate; return last.call(this); };
      c.kick();
    }
    return until(() => asked);
  };
  const after = async () => { delete w.lastSeq; open(); await sleep(200); };
  try {
    check(await connect(), "synced while on: synced");
    for (const edit of [false, true]) {
      const tag = `synced while on${edit ? ", with an edit to send" : ""}`;
      check(await held(edit), `${tag}: (a look is under way)`);
      await ctl("closeAll");
      check(await until(() => said.includes("offline")), `${tag}: the connection ended: ` + J(said));
      await after();
      const since = said.slice(said.indexOf("offline") + 1);
      check(!since.length || since[0] === "connecting", `${tag}: "offline" stays until the next connection: ` + J(said));
      check(await until(() => settled(w, c), 20_000), `${tag}: synced again on the next: ` + J(said));
      check(await held(edit), `${tag}: (another look is under way)`);
      const over = c.stop();
      check(await until(() => c.status.state === "off"), `${tag}: stopped: ` + J(said));
      await after();
      check(c.status.state === "off" && said.at(-1) === "off", `${tag}: "off" stays: ` + J(said));
      await over;
      check(await connect(), `${tag}: synced again`);
    }
    // (the connection's end, its next try being written down as sync is stopped)
    const fail = c.timerFail, gate = hold();
    let ending = false;
    c.timerFail = async function (...x) { ending = true; await gate; return fail.apply(this, x); };
    await ctl("closeAll");
    check(await until(() => ending), "synced while on: (a connection is ending)");
    const over = c.stop();
    open();
    await sleep(200);
    check(c.status.state === "off", "synced while on: \"off\" stays though the connection was just ending: " + J(said));
    await over;
  } finally {
    delete w.lastSeq;
    open?.();
    if (c) await stop(c);
  }
}
async function syncedAfterRebuildBetween() {
  // (a rebuild that starts between two pages of the log and reads the rest itself: said "synced" when it is done, without
  // waiting for the idle pull)
  const tag = "synced after a rebuild between two pages";
  const { a, b, ca, cb } = await twoDevices(), index = W.confirmedIndex(b), ns = nsOf(cb);
  let c = null, open = null, pages = 0;
  class ByOne extends WebSocket {
    set onmessage(f) {
      super.onmessage = (e) => {
        const m = typeof e.data === "string" ? JSON.parse(e.data) : {};
        f(m.t === "index" && m.ops?.length > 1 ? { data: JSON.stringify({ ...m, ops: m.ops.slice(0, 1), more: true }) } : e);
      };
    }
  }
  try {
    await stop(cb);
    for (const d of ["/b1", "/b2", "/b3"]) await a.mkdir(d);
    await until(() => settled(a, ca));
    const gate = new Promise((ok) => { open = ok; });
    c = viewClient(b, { WebSocket: ByOne, onIndex: async (page) => { if (!pages++) await gate; return index(page); } });
    check(await until(() => pages > 0), `${tag}: (the first page is here, not yet kept)`);
    await new Promise((ok, no) => { const tx = b.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    c.kick();
    check(await until(() => c.conn?.rebuilding), `${tag}: (the rebuild is under way)`);
    open();
    check(await until(async () => c.status.state === "synced" && (await settled(b, c)), 15_000), `${tag}: synced once it is done: ` + J([c.status, c.debug(), pages]));
    check(pages === 1 && c.stats.rebuildPasses === 1, `${tag}: (one page read live, the rest by the rebuild): ` + J([pages, c.stats.rebuildPasses]));
    check((await Promise.all(["/b1", "/b2", "/b3"].map((d) => b.stat(d)))).every(Boolean), `${tag}: with all the other device made`);
    await a.mkdir("/after");
    await until(() => settled(a, ca));
    check(!!(await seen(b, c, "/after")) && (await until(() => c.status.state === "synced")), `${tag}: and what it makes after`);
  } finally {
    open?.();
    await stop(ca);
    if (c) await stop(c);
  }
}
async function rebuildWhilePulling() {
  // (a live page asked for before a rebuild began, its answer come once the rebuild reads the log; or one still being kept
  // for a connection that ended, done once the rebuild reads the log on the next)
  for (const late of ["on its way", "still being kept for the connection before"]) {
    const tag = `a rebuild with a live page ${late}`, { a, b, ca, cb } = await twoDevices(), before = W.REBUILD.before, ns = nsOf(cb), index = W.confirmedIndex(b), way = late === "on its way";
    let c = null, hold = false, begun = false, held = [], keep = false, keeping = false, open = null;
    const gate = new Promise((ok) => { open = ok; });
    class Held extends WebSocket {
      set onmessage(f) {
        super.onmessage = (e) => {
          const m = typeof e.data === "string" ? JSON.parse(e.data) : {};
          if (hold && m.t === "index") held.push(() => f(e)); else f(e);
        };
      }
    }
    try {
      for (const d of ["/o1", "/o2", "/o3"]) await a.mkdir(d);
      await until(() => settled(a, ca));
      for (const d of ["/o1", "/o2", "/o3"]) await seen(b, cb, d);
      await stop(cb);
      c = viewClient(b, { WebSocket: Held, onIndex: async (page) => { if (keep && page.ops.length) { keep = false; keeping = true; await gate; } return index(page); } });
      check(await until(() => settled(b, c)), `${tag}: (synced)`);
      if (way) hold = true;
      else keep = true;
      await a.mkdir("/new");
      await until(() => settled(a, ca));
      const head = (await serverOps(a)).all.at(-1).seq;
      await ctl("notice", { head });
      check(await until(() => (way ? held.length > 0 : keeping)), `${tag}: (the page is held)`);
      W.REBUILD.before = async (phase) => { if (phase === "log") begun = true; };
      await new Promise((ok, no) => { const tx = b.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
      if (way) c.kick();
      else {
        hold = true;
        c.conn.end("closed");
      }
      check(await until(() => begun && held.length > 0, 10_000), `${tag}: (the rebuild is under way)`);
      // (one more after it, which a reading gone on from there would have, and nothing before)
      await a.mkdir("/more");
      await until(() => settled(a, ca));
      open();
      await sleep(200);
      hold = false;
      for (const f of held.splice(0)) f();
      check(await until(async () => c.status.state === "synced" && (await settled(b, c)), 15_000), `${tag}: synced: ` + J([c.status, c.debug()]));
      await seen(b, c, "/more");
      const gen = W.genPrefix(ns, (await metaGet(b.ws, `sync:${ns}:indexGen`)) ?? 0);
      const keys = await new Promise((ok) => { const q = b.ws.transaction("syncIndex").objectStore("syncIndex").getAll(); q.onsuccess = () => ok(q.result.filter((r) => r.ns === gen).map((r) => r.key)); });
      check(["/o1", "/o2", "/o3", "/new", "/more"].every((d) => keys.includes(d)), `${tag}: the new index has all the server has: ` + J(keys));
      // (what it would have passed over still follows the other device)
      await a.rename("/o1", "/renamed");
      await until(() => settled(a, ca));
      check(!!(await seen(b, c, "/renamed")) && !(await b.stat("/o1")), `${tag}: and a folder of before, renamed there, is renamed here`);
    } finally {
      W.REBUILD.before = before;
      hold = false;
      open();
      await stop(ca);
      if (c) await stop(c);
      await stop(cb);
    }
  }
}
async function rebuildBehindLive() {
  // (a rebuild stopped once it had read the log; the live index then read further, and the rebuild, taken up again, replaces it
  // with its own: what came in between is read again)
  const tag = "a rebuild behind the live index", { a, b, ca, cb } = await twoDevices(), before = W.REBUILD.before, ns = nsOf(cb), key = `sync:${ns}:rebuild`;
  let c = null, at = 0;
  try {
    await stop(cb);
    const why = { why: "refused", n: 1, at: Date.now() };
    await rawTx(b.ws, ["meta"], (tx) => { tx.objectStore("meta").put(why, key); tx.objectStore("meta").put(1, `sync:${ns}:rebuildN`); });
    W.REBUILD.before = async (phase) => { if (phase === "capture" && !at++) void c.stop(); };
    c = viewClient(b);
    check(await until(() => at > 0 && c.status.state === "off", 20_000), `${tag}: (stopped once it had read the log)`);
    await c.run;
    // (a page applied by a next connection before it looks at what is to be rebuilt: here a whole connection that doesn't know)
    await rawTx(b.ws, ["meta"], (tx) => tx.objectStore("meta").delete(key));
    await a.mkdir("/between");
    await until(() => settled(a, ca));
    c = viewClient(b);
    check(await until(async () => !!(await b.stat("/between")) && (await settled(b, c)), 20_000), `${tag}: (the live index reads on)`);
    await stop(c);
    const place = await metaGet(b.ws, `sync:${ns}:cursor`), passed = await metaGet(b.ws, `sync:${ns}:pass:cursor`);
    check(passed < place, `${tag}: (further than the rebuild had): ` + J([place, passed]));
    await rawTx(b.ws, ["meta"], (tx) => tx.objectStore("meta").put(why, key));
    c = viewClient(b);
    check(await until(async () => !(await metaGet(b.ws, key)) && c.status.state === "synced" && (await settled(b, c)), 20_000), `${tag}: done: ` + J([c.status, c.debug()]));
    await a.rename("/between", "/moved");
    await until(() => settled(a, ca));
    check(!!(await seen(b, c, "/moved")) && !(await b.stat("/between")), `${tag}: a folder made in between, renamed on the other device, is renamed here`);
  } finally {
    W.REBUILD.before = before;
    await stop(ca);
    if (c) await stop(c);
  }
}
async function rebuildLatePage() {
  // (as there; and a live page still being kept, for a connection that ended, as the rebuild puts its own index in place: it goes
  // on from what that one doesn't have, and isn't written into it)
  const tag = "a rebuild and a late page", { a, b, ca, cb } = await twoDevices(), before = W.REBUILD.before, ns = nsOf(cb), key = `sync:${ns}:rebuild`, index = W.confirmedIndex(b);
  let c = null, at = 0, keeping = false, late = null, open = null;
  const gate = new Promise((ok) => { open = ok; });
  try {
    await stop(cb);
    const why = { why: "refused", n: 1, at: Date.now() };
    await rawTx(b.ws, ["meta"], (tx) => { tx.objectStore("meta").put(why, key); tx.objectStore("meta").put(1, `sync:${ns}:rebuildN`); });
    W.REBUILD.before = async (phase) => { if (phase === "capture" && !at++) void c.stop(); };
    c = viewClient(b);
    check(await until(() => at > 0 && c.status.state === "off", 20_000), `${tag}: (stopped once it had read the log)`);
    await c.run;
    await rawTx(b.ws, ["meta"], (tx) => tx.objectStore("meta").delete(key));
    await a.mkdir("/between");
    await until(() => settled(a, ca));
    c = viewClient(b);
    check(await until(async () => !!(await b.stat("/between")) && (await settled(b, c)), 20_000), `${tag}: (the live index reads on)`);
    await stop(c);
    c = viewClient(b, { onIndex: async (page) => {
      if (keeping || !page.ops.length) return index(page);
      keeping = true;
      await gate;
      return index(page).then(() => (late = "kept"), (e) => { late = String(e); throw e; });
    } });
    check(await until(() => settled(b, c)), `${tag}: (synced)`);
    await a.mkdir("/tail");
    await until(() => settled(a, ca));
    await ctl("notice", { head: (await serverOps(a)).all.at(-1).seq });
    check(await until(() => keeping), `${tag}: (the next page is being kept)`);
    let put = false;
    W.REBUILD.before = async (phase) => { if (phase === "view" && !put) { put = true; open(); await until(() => late); } };
    await rawTx(b.ws, ["meta"], (tx) => tx.objectStore("meta").put(why, key));
    c.conn.end("closed");
    check(await until(async () => put && !(await metaGet(b.ws, key)) && c.status.state === "synced" && (await settled(b, c)), 20_000), `${tag}: done: ` + J([put, late, c.status, c.debug()]));
    await a.rename("/between", "/moved");
    await until(() => settled(a, ca));
    check(!!(await seen(b, c, "/moved")) && !(await b.stat("/between")) && !!(await b.stat("/tail")), `${tag}: a folder made in between, renamed on the other device, is renamed here: ` + J(late));
    const gen = W.genPrefix(ns, (await metaGet(b.ws, `sync:${ns}:indexGen`)) ?? 0);
    const keys = await new Promise((ok) => { const q = b.ws.transaction("syncIndex").objectStore("syncIndex").getAll(); q.onsuccess = () => ok(q.result.filter((r) => r.ns === gen).map((r) => r.key)); });
    check(["/moved", "/tail"].every((d) => keys.includes(d)), `${tag}: and the new index has all the server has: ` + J(keys));
  } finally {
    W.REBUILD.before = before;
    open();
    await stop(ca);
    if (c) await stop(c);
  }
}
async function rebuildOldDriver() {
  // (the rebuild's driver of a connection that ended, held before a page of the view, comes after the next connection's has
  // gone on to the phase after it, in a workspace of more than a page: it leaves the pass as it is)
  const tag = "a rebuild and an ended connection's driver", { a, b, ca, cb } = await twoDevices(), before = W.REBUILD.before, ns = nsOf(cb), key = `sync:${ns}:rebuild`, passAt = `sync:${ns}:pass`;
  const dirs = Array.from({ length: W.REBUILD.page + 30 }, (_, i) => `/d${String(i).padStart(3, "0")}`), n = { view: 0, retire: 0 };
  let c = null, open = null, held = false, after = null, stored = null;
  const gate = new Promise((ok) => { open = ok; });
  try {
    for (const d of dirs) await a.mkdir(d);
    check(await until(() => settled(a, ca), 60_000), `${tag}: (made)`);
    await ctl("notice", { head: (await serverOps(a)).all.at(-1).seq });
    check(await until(async () => !!(await b.stat(dirs.at(-1))) && (await settled(b, cb)), 60_000), `${tag}: (on both devices)`);
    await stop(cb);
    const why = { why: "refused", n: 1, at: Date.now() };
    await rawTx(b.ws, ["meta"], (tx) => { tx.objectStore("meta").put(why, key); tx.objectStore("meta").put(1, `sync:${ns}:rebuildN`); });
    W.REBUILD.before = async (phase) => {
      if (phase === "view-page" && !n.view++) { held = true; await gate; return; }
      if (phase !== "retire" || n.retire++) return;
      const was = await metaGet(b.ws, passAt);
      open();
      await sleep(1000);
      after = await metaGet(b.ws, passAt);
      // (what a build before this one could leave there: retire goes on from its start, where it went round forever)
      stored = { ...was, at: { key: "0" } };
      if (J(after) === J(was)) await rawTx(b.ws, ["meta"], (tx) => tx.objectStore("meta").put(stored, passAt));
      else await rawTx(b.ws, ["meta"], (tx) => tx.objectStore("meta").put(was, passAt));
      after = J(after) === J(was) ? "same" : J([was, after]);
    };
    c = viewClient(b);
    check(await until(() => held, 20_000), `${tag}: (held in the view)`);
    c.conn.end("closed");
    check(await until(async () => !!after && !(await metaGet(b.ws, key)) && c.status.state === "synced" && (await settled(b, c)), 30_000), `${tag}: done: ` + J([n, c.status, c.debug()]));
    check(after === "same", `${tag}: the pass is as the next connection's left it: ` + after);
    check(n.view > 2, `${tag}: (a view of more than a page: ${n.view})`);
    check((await Promise.all(dirs.map((d) => b.stat(d)))).every(Boolean), `${tag}: every folder is still here`);
    const gen = W.genPrefix(ns, await metaGet(b.ws, `sync:${ns}:indexGen`)), clean = (await metaGet(b.ws, `sync:${ns}:clean`)) ?? [];
    check(!clean.includes("i:" + gen), `${tag}: the index in use isn't on the list to clean: ` + J(clean));
    await a.rename(dirs[0], "/moved");
    await until(() => settled(a, ca));
    check(!!(await seen(b, c, "/moved")) && !(await b.stat(dirs[0])), `${tag}: a rename on the other device is made here`);
    // each step by hand, for a phase that is over or another pass: nothing written, nothing done
    await stop(c);
    for (const [phase, g] of [["announce", 7], ["capture", 8], ["done", 8], ["view", 8], ["retire", 8]]) {
      const p = { phase, format: 2, gen: g, n0: 1, serverNext: 1, pages: {} };
      await rawTx(b.ws, ["meta"], (tx) => tx.objectStore("meta").put(p, passAt));
      const said = [await W.captureStep(b, ns, 7), await W.rebuildDone(b, ns, 7), (await W.viewStep(b, ns, 7)).done, await W.retireStep(b, ns, 7)];
      check(J(said) === J([true, "passed", true, true]) && J(await metaGet(b.ws, passAt)) === J(p) && W.genPrefix(ns, await metaGet(b.ws, `sync:${ns}:indexGen`)) === gen, `${tag}: pass 7's steps leave pass ${g} in ${phase} alone: ` + J(said));
    }
    const put = (p) => rawTx(b.ws, ["meta"], (tx) => { tx.objectStore("meta").put({ format: 2, gen: 8, n0: 1, serverNext: 1, pages: {}, ...p }, passAt); tx.objectStore("meta").put(why, key); });
    await put({ phase: "announce" });
    const acked = await W.rebuiltAcked(b, ns, 7, 0);
    check(acked === "again" && (await metaGet(b.ws, passAt))?.gen === 8 && !!(await metaGet(b.ws, key)), `${tag}: pass 7's announce answered late leaves pass 8 and what it is for: ` + acked);
    await put({ phase: "log" });
    // (as the connection of now, its driver said to be running, so that none starts)
    const old = { ns, logMode: 7, rebuildRunning: true }, was = c.conn;
    c.conn = old;
    try { await c.logPage(old, [], false); } finally { c.conn = was; }
    check((await metaGet(b.ws, passAt)).phase === "log" && !old.logMode, `${tag}: pass 7's last page of the log doesn't end pass 8's: ` + J([await metaGet(b.ws, passAt), old.logMode]));
    await put({ phase: "capture", at: { key: "0" } });
    let steps = 0;
    while (steps < 20 && !(await W.captureStep(b, ns, 8))) steps++;
    check(steps < 20 && (await metaGet(b.ws, passAt)).phase === "done", `${tag}: a capture without a step goes on from its start: ` + steps);
    await rawTx(b.ws, ["meta"], (tx) => { tx.objectStore("meta").delete(passAt); tx.objectStore("meta").delete(key); });
  } finally {
    W.REBUILD.before = before;
    open();
    await stop(ca);
    if (c) await stop(c);
  }
}
async function syncedWhenRead() {
  const { a, b, ca, cb } = await twoDevices(), index = W.confirmedIndex(b);
  let c = null, said = [];
  const connect = (opts = {}) => {
    said = [];
    c = viewClient(b, opts);
    c.onStatus((s) => said.push([s.state, c.debug().cursor]));
    return c;
  };
  const synced = () => until(() => c.status.state === "synced", 10_000), headNow = async () => (await serverOps(a)).all.at(-1)?.seq ?? 0;
  const add = async (p) => { await a.create(p, { content: p }); if (!(await until(() => settled(a, ca)))) throw new Error(`${p}: not up`); return headNow(); };
  try {
    await stop(cb);
    // another device's changes to read, and the first page's keeping held up
    let head = await add("/1.txt"), open, asked = false;
    const gate = new Promise((ok) => { open = ok; });
    connect({ onIndex: async (page) => { asked = true; await gate; return index(page); } });
    check(await until(() => asked), "synced when read: (a page is here, not yet kept)");
    c.kick();
    await sleep(500);
    check(c.status.state === "syncing" && !said.some(([x]) => x === "synced"), "synced when read: not synced while a page is still to be kept: " + J(said));
    check(W.foot(c.status) === "Syncing…", "synced when read: said without a count of nothing: " + W.foot(c.status));
    open();
    check((await synced()) && said.filter(([x]) => x === "synced").every(([, at]) => at >= head), `synced when read: synced once it is, up to ${head}: ` + J(said));
    // a page that can't be kept, as when the browser is full: not at any of the connections that try it
    await stop(c);
    head = await add("/2.txt");
    let tries = 0;
    connect({ onIndex: async (page) => { if (page.ops.length && ++tries <= 3) throw new DOMException("the quota (a test's)", "QuotaExceededError"); return index(page); } });
    check((await until(() => tries > 3, 30_000)) && (await synced()) && said.filter(([x]) => x === "synced").every(([, at]) => at >= head), `synced when read: a page refused three times: not synced before it is kept, up to ${head}: ` + J([tries, said]));
    // nothing new: at once, with nothing to pull
    await stop(c);
    await ctl("log", { reset: true });
    connect();
    check((await synced()) && !said.some(([x]) => x === "syncing"), "synced when read: nothing new, no \"syncing\" on the way: " + J(said));
    check(!(await ctl("log")).sent.some((m) => m.t === "pull_index"), "synced when read: …and no page asked for");
    // a server that names no head, or one past its log's end (what it counts there it doesn't send)
    for (const [what, more] of [["no head named", null], ["a head past the log's end", 5]]) for (const fresh1 of [false, true]) {
      await stop(c);
      head = fresh1 ? await add(`/${more}.txt`) : await headNow();
      await ctl("set", { set: { rewriteWelcome: { index_head: more === null ? null : head + more } } });
      connect();
      check(await synced(), `synced when read: ${what}, ${fresh1 ? "a change to read" : "nothing new"}: synced all the same: ` + J([said, c.debug()]));
      check(await until(async () => (await W.cursorOf(b, nsOf(c))) >= head), `synced when read: ${what}: …and the log read`);
    }
  } finally {
    await stop(ca);
    if (c) await stop(c);
  }
}
async function oldSender() {
  // (a sender's run still under way when its connection ends, and going wrong only once the next one is there: that one stays,
  // and sends what waits)
  for (const what of ["its lease taken over", "a read that fails"]) {
    await account();
    const w = await fresh(), c = viewClient(w);
    let open = null;
    try {
      check(await until(() => settled(w, c), 20_000), `an old sender, ${what}: synced`);
      const old = c.conn, gate = new Promise((ok) => { open = ok; });
      let asked = false;
      const held = async () => { asked = true; await gate; };
      if (what === "a read that fails") w.lastSeq = async () => { await held(); throw new DOMException("a read ended (a test's)", "AbortError"); };
      else {
        const status = old.ob.status;
        old.ob.status = async function () { await held(); return status.call(this); };
      }
      c.kick();
      check(await until(() => asked), `an old sender, ${what}: (a run is under way)`);
      await ctl("closeAll");
      check(await until(() => c.conn && c.conn !== old && c.conn.welcomed, 20_000), `an old sender, ${what}: (the next connection is there)`);
      const next = c.conn;
      delete w.lastSeq;
      await w.mkdir("/" + what);
      open();
      check(await until(() => settled(w, c), 10_000), `an old sender, ${what}: what waits is sent: ` + J([c.status, c.stats.ends]));
      check(c.conn === next, `an old sender, ${what}: on the connection that was there: ` + J([c.stats.ends, c.stats.connects]));
      check((await serverOps(w)).all.some((o) => J(o).includes(what)), `an old sender, ${what}: the server has it`);
    } finally {
      delete w.lastSeq;
      open?.();
      await stop(c);
    }
  }
}
async function syncedAfterRebuild() {
  // (a rebuild stopped once it had read the log and taken up again by another connection, which reads none of it: said
  // "synced" when it is done, with what came meanwhile, without waiting for the idle pull)
  for (const later of [false, true]) {
    const tag = `synced after a rebuild taken up again${later ? ", a change since" : ""}`;
    const { a, b, ca, cb } = await twoDevices(), before = W.REBUILD.before;
    let c1 = null, c2 = null, at = 0, open;
    try {
      await stop(cb);
      const ns = nsOf(cb);
      // (asked for with nothing of this device's own to send, whose answer would have it read on)
      await rawTx(b.ws, ["meta"], (tx) => { tx.objectStore("meta").put({ why: "refused", n: 1, at: Date.now() }, `sync:${ns}:rebuild`); tx.objectStore("meta").put(1, `sync:${ns}:rebuildN`); });
      W.REBUILD.before = async (phase) => {
        if (phase === "log" && !(await a.stat("/during"))) { await a.mkdir("/during"); await until(() => settled(a, ca)); }
        if (phase === "capture" && !at++) void c1.stop();
      };
      c1 = viewClient(b);
      check(await until(() => at > 0 && c1.status.state === "off", 20_000), `${tag}: stopped once it had read the log`);
      await c1.run;
      const place = (await metaGet(b.ws, `sync:${ns}:cursor`)) ?? 0, passed = await metaGet(b.ws, `sync:${ns}:pass:cursor`);
      check(passed > place && (await metaGet(b.ws, `sync:${ns}:pass`))?.phase === "capture", `${tag}: (the rebuild has read further than this device had): ` + J([place, passed]));
      if (later) { await a.mkdir("/since"); await until(() => settled(a, ca)); }
      // (the first page comes while the rebuild goes on, and is left; no notice comes after it, which would have it read on)
      const held = { on: true, queue: [] }, gate = new Promise((ok) => { open = ok; });
      let again = false;
      W.REBUILD.before = async (phase) => { if (phase === "capture") { again = true; await gate; } };
      c2 = viewClient(b, { WebSocket: holdingIndexWS(held) });
      check(await until(() => again && held.queue.length > 0), `${tag}: (taken up again, and the first page came)`);
      held.on = false;
      for (const f of held.queue.splice(0)) f();
      await sleep(100);
      check(c2.status.state !== "synced", `${tag}: not synced before it is done: ` + J(c2.status));
      open();
      check(await until(async () => c2.status.state === "synced" && (await settled(b, c2)), 15_000), `${tag}: synced once it is: ` + J([c2.status, c2.debug()]));
      check(!!(await b.stat("/during")) && (!later || !!(await b.stat("/since"))), `${tag}: with what the other device made`);
    } finally {
      W.REBUILD.before = before;
      open?.();
      await stop(ca);
      if (c1) await stop(c1);
      if (c2) await stop(c2);
    }
  }
}
async function firstSyncHeadPast() {
  // (a first sync with something in Trash waits until the log is read: to its end, whatever head the welcome named)
  for (const other of [false, true]) {
    const tag = `first sync, a head past the log's end${other ? ", a change to read" : ""}`;
    await account();
    const w = await fresh(), a = other ? await fresh() : null, ca = a && viewClient(a);
    let c = null;
    try {
      if (a) { await a.mkdir("/theirs"); await until(() => settled(a, ca)); }
      await w.create("/old.txt", { content: "old" });
      await w.remove("/old.txt");
      await w.create("/keep.txt", { content: "keep" });
      await ctl("set", { set: { rewriteWelcome: { index_head: other ? 6 : 5 } } });
      c = viewClient(w);
      check(await until(() => settled(w, c), 10_000), `${tag}: synced: ` + J([c.status, c.debug()]));
      check((await serverOps(w)).mine.some((o) => o.path === "/keep.txt"), `${tag}: this device's files up`);
    } finally {
      await ctl("set", { set: { rewriteWelcome: null } });
      if (ca) await stop(ca);
      if (c) await stop(c);
    }
  }
}

// (one a line: two branches that each add one merge without a conflict)
/** (a large folder renamed twice here before the first rename's echo has come back: what is in it goes with it, and sync ends) */
async function largeRenamedTwice() {
  for (const how of ["an echo at a time", "both echoes in one read", "its rewrite done by another connection", "the next one's record already made"]) {
    const { a, b, ca, cb } = await twoDevices(), chunk = W.D11.chunk, on = { a: ca, b: cb };
    try {
      for (const d of ["/x", "/x/s", "/z"]) await a.mkdir(d);
      for (const f of ["/x/f.txt", "/x/s/1.txt", "/x/s/2.txt", "/x/s/3.txt"]) await a.create(f, { content: f });
      check(await until(() => settled(a, on.a), 20_000), `renamed twice, ${how}: (made, and up)`);
      await stop(on.a);
      W.D11.chunk = 2;
      await a.rename("/x", "/y");
      await a.rename("/y", "/z/z");
      const want = await treeOf(a);
      class ByOne extends WebSocket {
        set onmessage(f) {
          super.onmessage = (e) => {
            const m = typeof e.data === "string" ? JSON.parse(e.data) : {};
            f(m.t === "index" && m.ops?.length > 1 ? { data: JSON.stringify({ ...m, ops: m.ops.slice(0, 1), more: true }) } : e);
          };
        }
      }
      // (as when the page is applied by a connection just closed, and the next one's first look does the rewrite)
      if (how.startsWith("its rewrite")) {
        const locked = a.locked.bind(a);
        a.locked = async (...x) => {
          const r = await locked(...x), l = W.LARGE_LOG.at(-1);
          if (l) await W.drainConfirmed(a, l.gen);
          return r;
        };
      }
      // (as a device has it that stopped so before: the second rename's record, made ahead of the first one's replay)
      if (how.startsWith("the next")) {
        W.REPLAY.before = async (phase, m) => {
          W.REPLAY.before = null;
          const tx = a.ws.transaction("meta", "readwrite");
          tx.objectStore("meta").put({ rid: "0", gen: m.gen, op: { seq: 0, t: 0 }, published: false, cands: [], pre: { ci: 0, max: {}, done: true }, fails: 0, at: 0 }, W.crecordKey(m.gen));
          await new Promise((yes, no) => { tx.oncomplete = yes; tx.onabort = () => no(tx.error); });
        };
      }
      on.a = viewClient(a, how === "an echo at a time" ? { WebSocket: ByOne } : {});
      // (settled says that nothing is waiting to be sent: the log is read to its end, and its view done, too)
      const done = async () => (await settled(a, on.a)) && (await W.cursorOf(a, nsOf(on.a))) >= (await serverOps(a)).all.at(-1).seq && !(await W.replayOf(a, nsOf(on.a)));
      const ok = await until(done, 15_000), moves = (await serverOps(a)).all.filter((o) => o.op === "rename").map((o) => [o.path, o.to]);
      check(J(moves) === J([["/x", "/y"], ["/y", "/z/z"]]), `renamed twice, ${how}: (two renames on the server) ` + J(moves));
      check(ok && J(await treeOf(a)) === J(want), `renamed twice, ${how}: synced, all of it at its last place: ` + J([on.a.status, want, await treeOf(a)]));
      const other = await until(async () => { await ctl("notice", { head: (await serverOps(a)).all.at(-1).seq }); await sleep(100); return J(await treeOf(b)) === J(want) && (await settled(b, on.b)); }, 15_000);
      check(other, `renamed twice, ${how}: the same on the other device: ` + J(await treeOf(b)));
    } finally {
      W.D11.chunk = chunk;
      W.REPLAY.before = null;
      await stop(on.a);
      await stop(on.b);
    }
  }
}

async function editInRemovedFolder() {
  // (another device puts a folder in Trash while an edit of a file in it waits to go up here: the file stays at its place, its
  // folder gone, until the edit is there.  What is done there meanwhile goes up too, and is what both devices have.  A name used there makes a new
  // folder at once, which has a free name beside the one that comes back)
  const WHAT = {
    "saved again": async (w) => { await w.write("/b/c/e.txt", "one two three"); return "/b/c/e.txt"; },
    "saved again, then the page opened again": async (w) => { await w.write("/b/c/e.txt", "one two three"); return "/b/c/e.txt"; },
    "saved again and renamed": async (w) => { await w.write("/b/c/e.txt", "one two three"); await w.rename("/b/c/e.txt", "/b/c/e2.txt"); return "/b (2)/c/e2.txt"; },
    "renamed and saved again": async (w) => { await w.rename("/b/c/e.txt", "/b/c/e2.txt"); await w.write("/b/c/e2.txt", "one two three"); return "/b (2)/c/e2.txt"; },
    "a new file made beside it": async (w) => { await w.write("/b/c/e.txt", "one two three"); await w.create("/b/c/new.txt", { content: "new" }); return "/b/c/e.txt"; },
  };
  for (const [what, act] of Object.entries(WHAT)) for (const sealed of [false, true]) {
    const t = `a folder removed elsewhere, its file ${what}${sealed ? ", sealed" : ""}`, id = await account(), f = sealed ? await sealedFixture(id) : null, pb = f && (await f.device()), wa = await fresh(), nm = names();
    let wb = await fresh(nm);
    if (f) await f.provider.chain(true);
    const e2e = (keys) => (f ? { e2e: { keys, kit: f.kit } } : {});
    const a = viewClient(wa, e2e(f?.provider));
    let b = viewClient(wb, e2e(pb));
    await ctl("set", { set: { serverNotices: true } });
    try {
      check(await until(async () => (await settled(wa, a)) && (await settled(wb, b))), `${t}: both synced`);
      await wb.mkdir("/b");
      await wb.mkdir("/b/c");
      await wb.create("/b/c/e.txt", { content: "one" });
      check(await until(async () => (await contentOf(wa, "/b/c/e.txt")) === "one" && (await settled(wb, b)), 15_000), `${t}: (there on both)`);
      await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 503, body: { error: "busy", retry_after: 2500 }, times: 1 }] } });
      await wb.write("/b/c/e.txt", "one two");
      check(await until(async () => (await outbox(wb)) === 1, 10_000), `${t}: (the edit waits)`);
      await wa.remove("/b");
      check(await until(async () => !(await wb.stat("/b")), 10_000), `${t}: (its folder in Trash here)`);
      check(!!(await wb.stat("/b/c/e.txt")), `${t}: (the file is where it was): ` + J((await wb.list("/", { recursive: true })).map((x) => x.path)));
      const at = await act(wb);
      const texts = (await all(wb.ws, "ops")).filter((o) => o.origin !== "server" && o.op === "write");
      check(texts.length === 2 && texts.every((o) => W.isWire(o)), `${t}: both saves are changes to send: ` + J(texts.map((o) => [o.path, o.after ?? "no after"])));
      // (a rename makes the folders of its new name first: from then on it is in those)
      if (!what.startsWith("renamed")) check(!!texts[0]?.after.parent && texts[1]?.after?.parent === texts[0].after.parent && texts[1].parent === texts[0].parent, `${t}: the later save names the folder the file was in: ` + J(texts.map((o) => [o.parent, o.after?.parent])));
      if (what.endsWith("opened again")) {
        await stop(b);
        wb.close();
        wb = await fresh(nm);
        b = viewClient(wb, e2e(pb));
      }
      const names1 = async (w) => J((await w.list("/", { recursive: true })).map((x) => x.path).filter((p) => !p.startsWith("/Trash")).sort());
      const same = async () => (await contentOf(wa, at)) === "one two three" && (await names1(wa)) === (await names1(wb));
      check(await until(async () => (await outbox(wb)) === 0 && (await settled(wa, a)) && (await settled(wb, b)) && a.debug().cursor === b.debug().cursor && (await same()), 20_000), `${t}: synced: ` + J([a.status, b.status]));
      const both = [await contentOf(wa, at), await contentOf(wb, at)];
      check(J(both) === J(["one two three", "one two three"]), `${t}: the last text on both: ` + J(both));
      if (what.startsWith("a new")) check((await contentOf(wa, "/b (2)/c/new.txt")) === "new" && (await contentOf(wb, "/b (2)/c/new.txt")) === "new", `${t}: and the new one`);
      check((await names1(wa)) === (await names1(wb)), `${t}: the same names on both: ` + J([await names1(wa), await names1(wb)]));
    } finally {
      await ctl("set", { set: { serverNotices: false, fakeHttp: [] } });
      await stop(a);
      await stop(b);
    }
  }
}

// (a folder deleted for good while another device rebuilds: gone there too)
async function goneWhileRebuilding() {
  await account();
  await ctl("set", { set: { serverNotices: true } });
  const a = await fresh(), b = await fresh(), ca = viewClient(a), cb = viewClient(b), ns = () => cb.debug().ns ?? cb.status.ns;
  const both = async () => (await settled(a, ca)) && (await settled(b, cb)) && ca.debug().cursor === cb.debug().cursor;
  const paths = async (w) => J((await w.list("/", { recursive: true })).map((e) => e.path).sort());
  const left = [];
  for (let i = 0; i < 10; i++) {
    await a.mkdir(`/m${i}`);
    await a.create(`/m${i}/i.txt`, { content: "i" + i });
    await until(both, 6000);
    await sleep(100);
    await obligeRebuild(b, ns());
    cb.kick();
    await sleep(i * 6);
    await a.remove(`/m${i}`);
    await a.emptyTrash();
    if (!(await until(async () => (await both()) && !(await paths(b)).includes(`/m${i}"`), 4000))) left.push(i);
  }
  check(!left.length, `a folder deleted for good while another device rebuilds: gone there too: still there in tries ${J(left)}: ` + J([await paths(a), await paths(b), await metaGet(b.ws, `sync:${ns()}:listed`)]));
  await stop(ca);
  await stop(cb);
}
// (two folders moved into each other, one offline: the server has one of the moves; both devices have all that is in them)
async function foldersCrossed() {
  await account();
  await ctl("set", { set: { serverNotices: true } });
  const a = await fresh(), b = await fresh(), cb = viewClient(b);
  let ca = viewClient(a);
  const both = async () => (await settled(a, ca)) && (await settled(b, cb)) && ca.debug().cursor === cb.debug().cursor;
  await b.mkdir("/g");
  await b.mkdir("/x");
  await b.create("/x/b.txt", { content: "first" });
  await until(both, 6000);
  await sleep(300);
  await stop(ca);
  await a.rename("/g", "/x/g");
  await b.rename("/x", "/g/x");
  await until(() => settled(b, cb), 6000);
  ca = viewClient(a);
  await until(both, 6000);
  await sleep(500);
  const p = Object.keys(await filesOf(b)).find((q) => q.endsWith("/b.txt"));
  await b.write(p, "newest");
  await b.create(p.replace("b.txt", "new.txt"), { content: "new" });
  const same = async () => (await both()) && J(Object.entries(await filesOf(a)).sort()) === J(Object.entries(await filesOf(b)).sort());
  check(await until(same, 6000), "two folders moved into each other: both devices have every file, with its newest text: " + J([await filesOf(a), await filesOf(b), await metaGet(a.ws, `sync:${ca.debug().ns ?? ca.status.ns}:listed`)]));
  await stop(ca);
  await stop(cb);
}

async function rebuildDeletes() {
  // (what a rebuild finds deleted for good there goes here too, but for what isn't up yet, and what was in place there as it was
  // deleted (#22856: made again))
  const nsAt = (c) => c.debug().ns ?? c.status.ns;
  const pair = async (t) => {
    await account();
    await ctl("set", { set: { serverNotices: true } });
    const a = await fresh(), b = await fresh(), ca = viewClient(a), cb = viewClient(b);
    await a.mkdir("/m");
    await a.mkdir("/m/n");
    for (const [p, content] of [["/m/i.txt", "i"], ["/m/n/e.txt", "e"], ["/o.txt", "o"]]) await a.create(p, { content });
    const both = async (cb2 = cb) => (await settled(a, ca)) && (await settled(b, cb2)) && ca.debug().cursor === cb2.debug().cursor;
    check(await until(async () => (await both()) && J(await filesOf(b)) === J(await filesOf(a)) && Object.keys(await filesOf(b)).length === 3, 10_000), `${t}: (there on both)`);
    return { a, b, ca, cb, both };
  };
  const tree = async (w) => J(await Promise.all((await w.list("/", { recursive: true })).map(async (e) => [e.path, e.kind === "file" ? await contentOf(w, e.path) : 0])));
  const alike = async (x, cb, t, want) => {
    check(await until(async () => (await x.both(cb)) && (await tree(x.a)) === (await tree(x.b)) && want(await tree(x.b)), 15_000), `${t}: the same on both: ` + J([cb.status, await tree(x.a), await tree(x.b)]));
  };
  {
    const t = "a rebuild, a folder deleted for good meanwhile, an edit in it not up yet", x = await pair(t);
    await stop(x.cb);
    await x.b.write("/m/n/e.txt", "e, edited here");
    await x.a.remove("/m");
    await x.a.emptyTrash();
    check(await until(() => settled(x.a, x.ca), 6000), `${t}: (deleted there)`);
    await obligeRebuild(x.b, nsAt(x.cb));
    const cb = viewClient(x.b);
    await alike(x, cb, t, (s) => s.includes("e, edited here") && !s.includes("i.txt"));
    check(cb.stats.rebuildPasses === 1, `${t}: (rebuilt)`);
    await stop(x.ca); await stop(cb);
  }
  {
    const t = "a rebuild, a folder deleted for good meanwhile though it was in place again", x = await pair(t);
    await x.b.remove("/m");
    check(await until(async () => (await x.both()) && !(await x.a.stat("/m")), 6000), `${t}: (in Trash on both)`);
    await stop(x.ca);
    await x.a.emptyTrash();
    await x.b.restore("/Trash/m");
    check(await until(() => settled(x.b, x.cb), 6000), `${t}: (taken back by one)`);
    await stop(x.cb);
    const ca = viewClient(x.a);
    check(await until(() => settled(x.a, ca), 6000), `${t}: (deleted by the other, which hadn't read that)`);
    await obligeRebuild(x.b, nsAt(x.cb));
    const cb = viewClient(x.b), y = { ...x, both: async () => (await settled(x.a, ca)) && (await settled(x.b, cb)) && ca.debug().cursor === cb.debug().cursor };
    await alike(y, cb, t, (s) => ["/m/i.txt", "/m/n/e.txt"].every((p) => s.includes(J([p, p.at(-5)]))));
    check(cb.stats.rebuildPasses === 1, `${t}: (rebuilt)`);
    await stop(ca); await stop(cb);
  }
  const rows = (w, f) => new Promise((ok, no) => { const tx = w.ws.transaction(["entries", "meta"], "readwrite"); f(tx.objectStore("entries"), tx.objectStore("meta")); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  {
    const t = "a file whose folder isn't here yet", x = await pair(t), ns = nsAt(x.cb), e = await x.b.stat("/m/n/e.txt");
    await stop(x.cb);
    await rows(x.b, (st, meta) => { for (const p of ["/m", "/m/i.txt", "/m/n", "/m/n/e.txt"]) st.delete(p); meta.put(1, `sync:${ns}:unplaced:${e.fid}`); });
    const cb = viewClient(x.b), said = [];
    cb.onStatus((s) => said.push(s.state));
    check(await until(async () => cb.debug().cursor === x.ca.debug().cursor && (await outbox(x.b)) === 0, 6000), `${t}: (the log read to its end)`);
    await sleep(800);
    check(cb.status.state !== "synced" && !said.includes("synced"), `${t}: not "synced" while it has no place: ` + J([cb.status, said]));
    await x.a.rename("/m", "/q");
    check(await until(async () => cb.status.state === "synced" && (await contentOf(x.b, "/q/n/e.txt")) === "e", 10_000), `${t}: at its place once that is there, then synced: ` + J([cb.status, await tree(x.b)]));
    await stop(x.ca); await stop(cb);
  }
  // One device rebuilds while `there` happens elsewhere, then `here` on it: so its rebuild is the first to read that.
  const during = (ns, f, late) => {
    let ran = false, last = !late;
    W.REBUILD.before = async (phase, at) => {
      if (at !== ns) return;
      if (!ran) { ran = true; await f(); }
      if (!last && phase === "capture") { last = true; await late(); }
    };
  };
  const away = async (t, there, here, want, opts = {}) => {
    const x = await pair(t), was = { ...W.REBUILD }, chunk = W.D11.chunk;
    if (opts.before) await opts.before(x);
    check(await until(() => x.both(), 6000), `${t}: (synced before)`);
    await stop(x.cb);
    if (opts.first) await opts.first(x);
    await obligeRebuild(x.b, nsAt(x.cb));
    during(nsAt(x.cb), async () => {
      await there(x);
      check(await until(() => settled(x.a, x.ca), 10_000), `${t}: (done there)`);
      await here?.(x);
    }, opts.late && (() => opts.late(x)));
    if (opts.small) Object.assign(W.REBUILD, { gonePage: 3, goneLook: 7 });
    if (opts.chunk) W.D11.chunk = opts.chunk;
    const cb = viewClient(x.b);
    try {
      await alike(x, cb, t, want);
      check(cb.stats.rebuildPasses === 1, `${t}: (rebuilt) ` + cb.stats.rebuildPasses);
      await opts.after?.(x, cb, t);
    } finally {
      Object.assign(W.REBUILD, was);
      W.D11.chunk = chunk;
      await stop(x.ca); await stop(cb);
    }
  };
  const names2 = (s) => JSON.parse(s).map(([p]) => p);
  // (by then: its record waits; or it is in the rebuild's journal, the log being read to its end)
  for (const when of ["before it", "as it starts", "once it has read the log"]) await away(`a rebuild, a folder in Trash taken back here ${when}, deleted for good there`,
    ({ a }) => a.emptyTrash(), when === "as it starts" ? ({ b }) => b.restore("/Trash/m") : null,
    (s) => ["/m/i.txt", "/m/n/e.txt"].every((p) => s.includes(J([p, p.at(-5)]))) && !s.includes("(2)"),
    { first: when === "before it" && (({ b }) => b.restore("/Trash/m")), late: when.startsWith("once") && (({ b }) => b.restore("/Trash/m")), before: async (x) => { await x.b.remove("/m"); await until(async () => (await x.both()) && !(await x.a.stat("/m")), 6000); } });
  // (a move brings nothing back, as in an ordinary page: it goes, once the server has answered the move)
  for (const when of ["before it", "as it starts", "once it has read the log"]) await away(`a rebuild, a folder renamed here ${when}, deleted for good there`,
    async ({ a }) => { await a.remove("/m"); await a.emptyTrash(); }, when === "as it starts" ? ({ b }) => b.rename("/m", "/q") : null,
    (s) => J(names2(s)) === J(["/o.txt"]),
    { first: when === "before it" && (({ b }) => b.rename("/m", "/q")), late: when.startsWith("once") && (({ b }) => b.rename("/m", "/q")) });
  await away("a rebuild, a file deleted for good there and a new one of its name",
    async ({ a }) => { await a.remove("/o.txt"); await a.emptyTrash(); await a.create("/o.txt", { content: "another" }); }, null,
    (s) => s.includes(J(["/o.txt", "another"])) && !s.includes("o (2)"),
    { after: async ({ b }, cb, t) => {
      const renames = (await all(b.ws, "ops")).filter((o) => o.op === "rename" && o.path === "/o.txt");
      check(!renames.length, `${t}: never beside it under another name: ` + J(renames.map((o) => [o.path, o.to])));
    } });
  await away("a rebuild, many files and folders deleted for good there, a few at a time",
    async ({ a }) => { for (const d of ["/p", "/m"]) await a.remove(d); await a.emptyTrash(); }, null,
    (s) => J(names2(s)) === J(["/o.txt"]),
    { small: true, before: async ({ a }) => { await a.mkdir("/p"); for (let i = 0; i < 20; i++) { if (i % 5 === 0) await a.mkdir(`/p/d${i}`); await a.create(`/p/d${i - (i % 5)}/${i}.txt`, { content: "p" + i }); } } });
  {
    // (a third device holds an older text of a file that was in place there as it was deleted: that isn't made again)
    const t = "a rebuild, an older text of what was deleted for good though in place", x = await pair(t), c = await fresh(), cc = viewClient(c);
    check(await until(async () => (await settled(c, cc)) && (await contentOf(c, "/m/i.txt")) === "i", 10_000), `${t}: (on a third device)`);
    await stop(cc);
    await obligeRebuild(c, nsAt(cc));
    let ca;
    during(nsAt(cc), async () => {
      await x.a.remove("/m");
      check(await until(async () => (await x.both()) && !(await x.b.stat("/m")), 6000), `${t}: (in Trash on both)`);
      await stop(x.ca);
      await x.a.emptyTrash();
      await x.b.restore("/Trash/m");
      await x.b.write("/m/i.txt", "newer");
      check(await until(() => settled(x.b, x.cb), 6000), `${t}: (taken back and changed)`);
      await stop(x.cb);
      ca = viewClient(x.a);
      check(await until(() => settled(x.a, ca), 6000), `${t}: (deleted by one that hadn't read that)`);
    });
    const cc2 = viewClient(c);
    check(await until(() => ca, 20_000), `${t}: (it rebuilds)`);
    check(await until(async () => (await settled(c, cc2)) && cc2.debug().cursor === ca.debug().cursor, 10_000), `${t}: (the third rebuilt)`);
    const cb = viewClient(x.b);
    const done = async () => (await settled(x.a, ca)) && (await settled(x.b, cb)) && (await settled(c, cc2)) && ca.debug().cursor === cb.debug().cursor && cc2.debug().cursor === cb.debug().cursor
      && (await tree(x.a)) === (await tree(x.b)) && (await tree(c)) === (await tree(x.b));
    check(await until(done, 15_000), `${t}: the same on all three: ` + J([await tree(x.a), await tree(x.b), await tree(c)]));
    const got = await tree(x.b);
    check(got.includes(J(["/m/i.txt", "newer"])) && got.includes(J(["/m/n/e.txt", "e"])) && !got.includes(J("i")) && !/\(/.test(got), `${t}: the newer text, once: ` + got);
    W.REBUILD.before = null;
    await stop(ca); await stop(cb); await stop(cc2);
  }
  {
    // (what waits for its place is listed once, however many pulls look at it again)
    const t = "a file waiting for its folder, many pulls", x = await pair(t), ns = nsAt(x.cb), e = await x.b.stat("/m/n/e.txt");
    await stop(x.cb);
    await rows(x.b, (st, meta) => { for (const p of ["/m", "/m/i.txt", "/m/n", "/m/n/e.txt"]) st.delete(p); meta.put(1, `sync:${ns}:unplaced:${e.fid}`); });
    const cb = viewClient(x.b), listed = async () => (await metaGet(x.b.ws, `sync:${ns}:listed`))?.count ?? 0;
    const level = () => until(async () => cb.debug().cursor === x.ca.debug().cursor && x.ca.status.state === "synced", 6000);
    await level();
    const was = await listed();
    for (let i = 0; i < 25; i++) { await x.a.write("/o.txt", "o" + i); await until(() => settled(x.a, x.ca), 6000); await level(); }
    check((await contentOf(x.b, "/o.txt")) === "o24" && (await listed()) === was, `${t}: listed no more often: ` + J([was, await listed()]));
    await stop(x.ca); await stop(cb);
  }
  await ctl("set", { set: { serverNotices: false } });
}

async function editInReusedFolder(kitOf) {
  // (the same, where the folder's path was used by others too: the save goes with its own folder, never with another that was at
  // that path, and costs the same whatever Trash holds)
  // (`kitOf`: the sealing kit's fixture: the same with encryption, only the saves a rebuild finds)
  const t0 = "a save in a folder removed elsewhere" + (kitOf ? ", encrypted" : "");
  let kit, keysB;
  const e2e = (keys) => (kitOf ? { e2e: { keys, kit } } : {});
  const setUp = async (t, before) => {
    const id = await account(), f = await kitOf?.(id);
    if (f) { kit = f.kit; keysB = await f.device(); await f.provider.chain(true); }
    const wa = await fresh(), wb = await fresh(), a = viewClient(wa, e2e(f?.provider)), b = viewClient(wb, e2e(keysB));
    await ctl("set", { set: { serverNotices: true } });
    const both = async () => (await settled(wa, a)) && (await settled(wb, b)) && a.debug().cursor === b.debug().cursor;
    check(await until(both), `${t}: both synced`);
    await before?.(wa);
    await wa.mkdir("/b");
    await wa.mkdir("/b/c");
    await wa.create("/b/c/e.txt", { content: "one" });
    check(await until(async () => (await contentOf(wb, "/b/c/e.txt")) === "one" && (await both()), 15_000), `${t}: (there on both)`);
    const own = { b: (await wa.stat("/b")).fid, c: (await wa.stat("/b/c")).fid, e: (await wa.stat("/b/c/e.txt")).fid };
    await ctl("set", { set: { fakeHttp: [{ method: "PUT", path: "/api/sync/v1/blob/", status: 503, body: { error: "busy", retry_after: 1000 }, times: 1000 }] } });
    await wb.write("/b/c/e.txt", "one two");
    check(await until(async () => (await outbox(wb)) === 1, 10_000), `${t}: (the edit waits)`);
    return { wa, wb, a, b, own };
  };
  const inTrash = async (w, fid) => (await w.list("/Trash", { recursive: true })).find((e) => e.fid === fid);
  const tree = async (w) => J(await Promise.all((await w.list("/", { recursive: true })).concat(await w.list("/Trash", { recursive: true })).map(async (e) => [e.path, e.kind === "file" ? await contentOf(w, e.path) : 0])));
  const end = async ({ wa, wb, a }, b2, t) => {
    // (both looked at in one reading: a copy is listed first and its text fetched after, on each device in its own time, so
    // one of them read again can have the text while the other hasn't)
    const same = async () => { const [p, q] = [await tree(wa), await tree(wb)]; return p === q && !p.includes(",null]"); };
    check(await until(async () => (await outbox(wb)) === 0 && (await settled(wa, a)) && (await settled(wb, b2)) && a.debug().cursor === b2.debug().cursor && (await same()), 20_000), `${t}: synced, the same on both, every file's bytes here: ` + J([b2.status, await tree(wa), await tree(wb)]));
  };
  // (the same browser as an older copy of it left the account: a second one with its device made two changes, so this one
  // reads the log again and sends what it has as new)
  const again = async (w, held = false, n = 2) => {
    const nm = names(), had = await W.Workspace.open(nm);
    had.close();
    await new Promise((ok, no) => { const q = indexedDB.open(nm.name); q.onsuccess = () => { const db = q.result, tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put(w.device, "device"); tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => no(tx.error); }; q.onerror = () => no(q.error); });
    const w2 = await W.Workspace.open(nm), c = viewClient(w2, e2e(keysB));
    used.push(w2);
    try {
      check(await until(() => settled(w2, c), 20_000), `${t0}: (the copy synced)`);
      for (const d of ["/z1", "/z2"].slice(0, n)) await w2.mkdir(d);
      check(await until(() => settled(w2, c), 20_000), `${t0}: (its two changes up)`);
    } finally { await stop(c); w2.close(); }
    if (!held) return viewClient(w, e2e(keysB));
    const max = W.OUTBOX.maxRecords;
    W.OUTBOX.maxRecords = 0;
    try {
      const b = viewClient(w, e2e(keysB));
      check(await until(() => b.stats.rebuildPasses > 0 && b.stats.rebuildDoneAt > 0, 20_000), `${t0}: (rebuilt, nothing looked at before) ` + J(b.status));
      // (it may have looked by now, and found no room with nothing in the queue: no answer is to come that would make it look
      // again.  A full queue always has some)
      W.OUTBOX.maxRecords = max;
      b.kick();
      return b;
    } finally { W.OUTBOX.maxRecords = max; }
  };

  for (const rebuild of kitOf ? [] : [false, true]) {
    const r = rebuild ? ", then a rebuild" : "";
    {
      const t = `${t0}, an older folder of its path in Trash, its own deleted for good${r}`;
      let old;
      const x = await setUp(t, async (w) => {
        await w.mkdir("/b");
        await w.mkdir("/b/c");
        await w.create("/b/c/old.txt", { content: "old" });
        old = (await w.stat("/b")).fid;
        await w.remove("/b");
      });
      let b2 = x.b;
      try {
        await x.wa.remove("/b");
        await x.wa.emptyTrash([(await inTrash(x.wa, x.own.b)).path]);
        check(await until(async () => !(await x.wb.stat("/b")) && !(await inTrash(x.wb, x.own.b)), 10_000), `${t}: (its folder gone here)`);
        await x.wb.write("/b/c/e.txt", "one two three");
        const op = (await all(x.wb.ws, "ops")).at(-1);
        check(!!op.after && op.after.parent === null, `${t}: the save names no folder, its own is gone for good: ` + J([op.after, x.own]));
        await stop(x.b);
        await ctl("set", { set: { fakeHttp: [] } });
        b2 = rebuild ? await again(x.wb) : viewClient(x.wb, e2e(keysB));
        await end(x, b2, t);
        if (rebuild) check(b2.stats.rebuildPasses > 0, `${t}: (rebuilt)`);
        for (const w of [x.wa, x.wb]) {
          const o = await inTrash(w, old), files = (await w.list("/", { recursive: true })).filter((e) => e.kind === "file" && !e.path.startsWith("/Trash"));
          check(!!o && (await contentOf(w, o.path + "/c/old.txt")) === "old", `${t}: the older folder still in Trash, with its file: ` + (await tree(w)));
          // (a file's bytes come after its entry)
          check(await until(async () => { const has = await Promise.all(files.map((e) => contentOf(w, e.path).catch(() => null))); return has.includes("one two three") && has.every((x) => typeof x === "string"); }, 10_000), `${t}: the last text is there, and every file's contents: ` + (await tree(w)));
        }
      } finally { await ctl("set", { set: { serverNotices: false, fakeHttp: [] } }); await stop(x.a); await stop(b2); }
    }
    {
      const t = `${t0}, another made at its path, put in Trash and taken back${r}`, x = await setUp(t);
      let b2 = x.b;
      try {
        // (all of it read here at once)
        await stop(x.b);
        await x.wa.remove("/b");
        await x.wa.mkdir("/b");
        await x.wa.mkdir("/b/c");
        const other = { b: (await x.wa.stat("/b")).fid, c: (await x.wa.stat("/b/c")).fid };
        await x.wa.remove("/b");
        check(await until(() => settled(x.wa, x.a), 10_000), `${t}: (the other one put in Trash)`);
        b2 = viewClient(x.wb);
        check(await until(async () => !(await x.wb.stat("/b")) && !!(await inTrash(x.wb, other.b)) && (await outbox(x.wb)) === 1, 10_000), `${t}: (and here)`);
        await stop(b2);
        await x.wb.write("/b/c/e.txt", "one two three");
        const op = (await all(x.wb.ws, "ops")).at(-1);
        check(op.after?.parent === x.own.c, `${t}: the save names its own folder: ` + J([op.after, x.own, other]));
        await x.wa.restore((await inTrash(x.wa, other.b)).path);
        await ctl("set", { set: { fakeHttp: [] } });
        b2 = rebuild ? await again(x.wb) : viewClient(x.wb, e2e(keysB));
        await end(x, b2, t);
        if (rebuild) check(b2.stats.rebuildPasses > 0, `${t}: (rebuilt)`);
        for (const w of [x.wa, x.wb]) {
          const es = (await w.list("/", { recursive: true })).filter((e) => !e.path.startsWith("/Trash")), e = es.find((q) => q.fid === x.own.e), c = e && es.find((q) => q.path === e.path.slice(0, e.path.lastIndexOf("/")));
          check(!!e && (await contentOf(w, e.path)) === "one two three" && c?.fid === x.own.c, `${t}: the last text in the file, in its own folder: ` + (await tree(w)));
          const o = es.find((q) => q.fid === other.c);
          check(!!o && !es.some((q) => q.path.startsWith(o.path + "/")), `${t}: the other one as it was: ` + (await tree(w)));
        }
      } finally { await ctl("set", { set: { serverNotices: false, fakeHttp: [] } }); await stop(x.a); await stop(b2); }
    }
  }
  // (the file moved by the other device since the edit: the save goes with the folder it was moved to, not the one it was made in)
  for (const [how, act, want] of [
    ["the one before deleted for good here", { empty: true }, "d"],
    ["the one before still there", {}, "d"],
    ["moved twice", { twice: true }, "g"],
    ["then renamed here", { own: true }, "d"],
    ["that one deleted for good here after the save", { drop: true }, null],
    ["that one deleted for good on both before the save", { gone: true }, null],
  ].filter(([, act]) => !kitOf || act.own)) for (const rebuild of act.own ? ["queued before it", "queued after it", false] : act.drop ? [true] : [true, false]) {
    const t = `${t0}, its file moved there by the other device, ${how}${rebuild ? ", then a rebuild" + (act.own ? ", the save " + rebuild : "") : ""}`, x = await setUp(t);
    let b2 = x.b, at = "/d/e.txt", dir = "/d";
    try {
      await x.wa.mkdir("/d");
      await x.wa.rename("/b/c/e.txt", at);
      check(await until(async () => (await x.wb.stat("/d/e.txt"))?.fid === x.own.e, 10_000), `${t}: (moved here too)`);
      if (act.twice) {
        await x.wa.mkdir((dir = "/g"));
        await x.wa.rename(at, (at = "/g/e.txt"));
        check(await until(async () => (await x.wb.stat("/g/e.txt"))?.fid === x.own.e, 10_000), `${t}: (and again)`);
      }
      const to = (await x.wa.stat(dir)).fid;
      if (act.own) await x.wb.rename(at, (at = "/d/e2.txt"));
      await x.wa.remove(dir);
      if (act.gone) await x.wa.emptyTrash([(await inTrash(x.wa, to)).path]);
      check(await until(async () => !(await x.wb.stat(dir)) && !!(await inTrash(x.wb, to)) === !act.gone, 10_000), `${t}: (its folder gone here)`);
      check((await x.wb.stat(at))?.fid === x.own.e, `${t}: (the file where it was)`);
      await stop(x.b);
      await x.wb.write(at, "four");
      const op = (await all(x.wb.ws, "ops")).at(-1);
      check(op.after?.parent === (act.gone ? null : to), `${t}: the save names the folder it was moved to, if that is still here: ` + J([op.after, to, x.own]));
      if (act.empty) { await x.wb.remove("/b/c"); await x.wb.emptyTrash([(await inTrash(x.wb, x.own.c)).path]); }
      if (act.drop) await x.wb.emptyTrash([(await inTrash(x.wb, to)).path]);
      await ctl("set", { set: { fakeHttp: [] } });
      // (in the queue as the rebuild begins, after two whose numbers are taken by then; or not looked at until it is done)
      if (rebuild === "queued before it") {
        const out = new W.Outbox(x.wb, await W.switchTo(x.wb, nsOf(x.b)));
        out.sealing = !!kitOf;
        await out.scan();
        check(J((await all(x.wb.ws, "outbox")).map((r) => r.op.op)) === J(["write", "rename", "write"]), `${t}: (queued)`);
      }
      b2 = rebuild ? await again(x.wb, rebuild === "queued after it") : viewClient(x.wb, e2e(keysB));
      await end(x, b2, t);
      if (rebuild) check(b2.stats.rebuildPasses > 0, `${t}: (rebuilt)`);
      for (const w of [x.wa, x.wb]) {
        const es = (await w.list("/", { recursive: true })).filter((e) => !e.path.startsWith("/Trash")), with4 = [];
        for (const e of es) if (e.kind === "file" && (await contentOf(w, e.path)) === "four") with4.push(e);
        const e = with4[0], c = e && es.find((q) => q.path === e.path.slice(0, e.path.lastIndexOf("/")));
        check(with4.length === 1 && (want === null || (e.fid === x.own.e && c?.fid === to && e.path.split("/").at(-1) === at.split("/").at(-1))), `${t}: the last text there once${want ? ", in the folder it was moved to, by its name here" : ""}: ` + (await tree(w)));
      }
    } finally { await ctl("set", { set: { serverNotices: false, fakeHttp: [] } }); await stop(x.a); await stop(b2); }
  }
  // (two saves in the queue as the rebuild begins, the number of the first taken, or of both; the other device meanwhile saved
  // the first one's text too: the last is made from that, with no copy; or another text: both are kept)
  for (const n of [1, 2]) for (const theirs of ["one two", "theirs"]) {
    const t = `two saves, then a rebuild, ${n} of their numbers taken, "${theirs}" saved by the other device${kitOf ? ", encrypted" : ""}`, x = await setUp(t);
    let b2 = x.b;
    try {
      await stop(x.b);
      await ctl("set", { set: { fakeHttp: [] } });
      await x.wb.write("/b/c/e.txt", "last");
      const out = new W.Outbox(x.wb, await W.switchTo(x.wb, nsOf(x.b)));
      out.sealing = !!kitOf;
      await out.scan();
      check(J((await all(x.wb.ws, "outbox")).map((r) => r.op.op)) === J(["write", "write"]), `${t}: (queued)`);
      await x.wa.write("/b/c/e.txt", theirs);
      check(await until(() => settled(x.wa, x.a), 10_000), `${t}: (the other one's there)`);
      b2 = await again(x.wb, false, n);
      await end(x, b2, t);
      check(b2.stats.rebuildPasses > 0, `${t}: (rebuilt)`);
      for (const w of [x.wa, x.wb]) {
        const texts = (await Promise.all((await w.list("/", { recursive: true })).filter((e) => e.kind === "file").map((e) => contentOf(w, e.path)))).sort();
        check(J(texts) === J(theirs === "theirs" ? ["last", "theirs"] : ["last"]), `${t}: ${theirs === "theirs" ? "both texts, each once" : "the last text alone"}: ` + (await tree(w)));
      }
    } finally { await ctl("set", { set: { serverNotices: false, fakeHttp: [] } }); await stop(x.a); await stop(b2); }
  }
  if (kitOf) return;
  // (what a save costs)
  const cost = async (many) => {
    const t = `${t0}, ${many} older ones of its path in Trash`, kept = [];
    const x = await setUp(t, async (w) => { for (let i = 0; i < many; i++) { await w.mkdir("/b"); await w.remove("/b"); } });
    let n = 0;
    try {
      await x.wa.remove("/b");
      await x.wa.emptyTrash([(await inTrash(x.wa, x.own.b)).path]);
      check(await until(async () => !(await x.wb.stat("/b")) && !(await inTrash(x.wb, x.own.b)), 10_000), `${t}: (its folder gone here)`);
      await stop(x.b);
      for (const proto of [IDBObjectStore.prototype, IDBIndex.prototype]) for (const m of ["get", "getAll", "getAllKeys", "getKey", "put", "add", "delete", "count", "openCursor", "openKeyCursor"]) {
        const f = proto[m];
        if (!f) continue;
        kept.push(() => { proto[m] = f; });
        proto[m] = function (...y) { if ((this.transaction ?? this.objectStore.transaction).db === x.wb.ws) n++; return f.apply(this, y); };
      }
      const of = [];
      for (let i = 0; i < 12; i++) { n = 0; await x.wb.write("/b/c/e.txt", "s" + i); of.push(n); await sleep(20); }
      // (what goes on beside a save is counted too, and only adds: the least is the save's own.  The first may still do
      // what was left from before)
      return [Math.min(...of.slice(1)), of];
    } finally { for (const f of kept) f(); await ctl("set", { set: { serverNotices: false, fakeHttp: [] } }); await stop(x.a); await stop(x.b); }
  };
  const few = await cost(0), many = await cost(30);
  check(few[0] > 0 && few[0] === many[0], `${t0}: a save costs the same whatever Trash holds: ` + J([few, many]));
}
// (its queue sealed again: a record sealed before the start over names the text before it, too)
async function sealedInReusedFolder() { await editInReusedFolder(sealedFixture); }

const CASES = {
  requestsAtTheirCap, sealedRequestsAtTheirCap,
  editInReusedFolder, sealedInReusedFolder,
  goneWhileRebuilding,
  rebuildDeletes,
  foldersCrossed,
  editInRemovedFolder,
  sealedNewer,
  t14Figures,
  largeRenamedTwice,
  sealedDocFrames,
  keysOverPlain, keysOverPlainTwo, keysOverPlainCut, keysOverPlainTrash, keysOverPlainTrashOff, keysOverPlainTrashPass, keysOverPlainTrashClose, keysOverPlainTrashValidate, keysOverPlainTrashSweep, keysOverPlainTrashPlace,
  keysOverPlainRefused, keysOverPlainLarge, keysOverPlain413, keysOverPlainUnsent, keysOverPlainEmpty, keysOverPlainTabs, awayFirst, awaySecond, keysOverPlainNoCopy, keysOverPlainOlder, keysOverPlainPutBack, keysOverPlainWaiting, sealedResetWaiting, offThenOnOne, offThenOnMany, offThenOnManyRead, offThenOnWays, offMovePass, offMoveClose, offMoveValidate, offMoveSweep, offMovePlace, stoppedEverywhere, closedBefore, closedAfter, closedMiddle,
  closedLast, closedAgain,
  docsUnderSealedHalt,
  docKeysFrozenAtHalt,
  sealedBlobs,
  sealedDocsRefused,
  sealedAccountRefusal,
  blobConflicts,
  readyClient,
  readyOwner,
  basics,
  scanAtomic,
  lostAckReconnect,
  lostAckReload,
  refusal,
  rateProlonged,
  reloadHonorsTimer,
  invalidRebuild,
  busyOrder,
  storm,
  netWake,
  twoTabs,
  generation,
  aheadOfServer,
  aheadRebuild,
  aheadDownload,
  diverged,
  storageFull,
  tooLarge,
  reservation,
  syncedWhileOn,
  syncedAfterRebuildBetween,
  rebuildWhilePulling,
  rebuildBehindLive,
  rebuildLatePage,
  rebuildOldDriver,
  syncedWhenRead,
  syncedAfterRebuild,
  oldSender,
  firstSyncHeadPast,
  pace,
  wakesBounded,
  byteMismatch,
  replayPaced,
  replayCapped,
  echoAcrossReload,
  accountSwitch,
  restoredCheckTimer,
  restoredPause,
  indexThrottled,
  corruptConcurrent,
  manyMismatches,
  lateAnswer,
  cutRead,
  restUnderAcks,
  refusalAtomic,
  echoNoCopy,
  liveNotice,
  noticeFlood,
  idleDiscovery,
  idleMidPage,
  indexRetryMidPage,
  liveSlowPage,
  liveCheck,
  downloadBasic,
  downloadChecks,
  downloadStale,
  downloadRestart,
  downloadWaitKept,
  downloadStoreFails,
  readopted,
  readoptedTrash,
  noRoomForBoth,
  noRoomSleeps,
  noRoomForNote,
  noRoomReserves,
  readoptedFolder,
  readoptedWhose,
  readoptedModel,
  firstTrashFolder,
  noCopyName,
  noCopyKept,
  noCopyFull,
  sealedNoCopyFull,
  noCopyPlaces,
  firstTrashPlaces,
  readoptedPurged,
  overtakenTrash,
  emptiedUnread,
  emptiedOwnMoved,
  emptiedAtRandom,
  overtakenAway,
  overtakenOffline, overtakenOffline2, overtakenOffline3,
  overtakenModel,
  overtakenThenTrash,
  overtakenThree,
  overtakenOwnLater,
  downloadStale2,
  conflictFresh,
  downloadBudget,
  rebuildAfterRefusal,
  rebuildRate,
  rebuildCrashAfterAnnounce,
  rebuildAckWindow,
  rebuildAckThrows,
  rebuildExclusive,
  rebuildInvalidCrash,
  rebuildCounter,
  rebuildFailedPass,
  rebuildBehind,
  rebuildCapUnsupported,
  rebuildKickAfterHalt,
  rebuildRefusalCoreServer,
  firstSync,
  firstSyncRace,
  firstSyncCollision,
  resetRejoin,
  sameNameRenamed,
  t14Collect,
  t14Typed,
  t14Ladder,
  t14Refused,
  t14Rebuild,
  t14Lifecycle,
  t14Fencing,
  t14Seed,
  t14Cap,
  t14Skips,
  t14TwoTabs,
  t14Obsolete,
  t14Held,
  t14Large,
  t14Review,
  t14Review2,
  t14Review3,
  s5Section,
  s5Reasons,
  s5Delete,
  s5Lifecycle,
  s5Tabs,
  s5Rows,
  s5Races,
  s5Takeover,
  s5Details,
  s5Flood,
  s5DetailsGap,
  s5Refused,
  s5Notebooks,
  s5ConfirmFetched,
  s5SidebarLine,
  s5SidebarStale,
  s5Account,
  s5Echo,
  s5Verified,
  docWire,
  s5Docs,
  s5Retry,
  s5Unsent,
  s5UnsentTail,
  s5UnsentCap,
  closedByUpgrade,
  closedUnderClient,
  closedDuringRetry,
  closedDuringNamespace,
  sealedSend,
  sealedLostAck,
  sealedRefusal,
  sealedStale,
  sealedStaleAfterLost,
  sealedBusy,
  sealedLogFull,
  sealedForeign,
  sealedTamper,
  sealedEchoFirst,
  sealedEchoNoKit,
  sealedEchoOther,
  sealedEchoMalformed,
  sealedPull,
  sealedPullHalt,
  releaseSweep,
  releaseHistory,
  releaseCurrent,
  releaseRace,
  releaseUnexplained,
  releasePlaintext,
  releaseRetry,
  releaseRoom,
  releaseHistoryEarly,
  releaseHistoryView,
  releaseBacklog,
  releaseGeneration,
  releaseGenerationMid,
  docKeyDeclare,
  docKeyRace,
  docKeyEpoch,
  docKeyExact,
  sealedRebuild,
  sealedRebuildInvalid,
  sealedRebuildBehind,
  sealedRebuildReload,
  sealedRebuildHalt,
  sealedRebuildBadRelease,
  sealedRebuildInFlight,
  sealedRebuildChain,
  sealedRebuildVersions,
  sealedRebuildPlainBefore,
  sealedTooLarge,
  sealedBytesGone,
  sealedNothingAfterRefused,
  sealedRebuildLess,
  sealedHaltedGoOn,
  sealedRebuildReleased,
  sealedMoveUnread,
  sealedRefusedMoved,
  sealedOldAddresses,
  sealedLargeSaved,
  sealedPutAnswers, sealedRefusedEach, sealedRefusedEachNew, sealedAgainBefore,
  sealedOtherLog,
  sealedOtherAnswers,
  sealedFollowsNewest,
  sealedNothingDecided, sealedGoesOnFromAll, sealedOnlySealed, sealedOneCopy,
  sealedRefusedEdit, sealedRefusedTwice, sealedRefusedHeld, sealedAddressLate, sealedRefusedSaid, sealedRefusedSaidMany, sealedAgainRoom, sealedRebuildArrived, sealedRebuildRoot,
};

// ---- step 4: the rebuild at its maxima (D6 r6: the timed fixture), run only when named (minutes)

/** Puts in pages of `n` a transaction (seeding). */
async function seed(db, store, values, keyOf = null, n = 20_000) {
  for (let i = 0; i < values.length; i += n) {
    await new Promise((ok, no) => {
      const tx = db.transaction(store, "readwrite"), st = tx.objectStore(store);
      for (const v of values.slice(i, i + n)) keyOf ? st.put(v, keyOf(v)) : st.put(v);
      tx.oncomplete = ok;
      tx.onerror = () => no(tx.error);
    });
  }
}
const metaPutRaw = (db, k, v) => seed(db, "meta", [v], () => k);
const id16 = (lead, i) => lead + i.toString(16).padStart(15, "0");

/** IndexedDB requests counted per transaction, tagged with the phase running (`window.__phase`), while measuring. */
function countRequests() {
  const counts = new WeakMap(), out = [], undo = [];
  const txOf = (x) => x?.transaction ?? x?.objectStore?.transaction ?? x?.source?.transaction ?? x?.source?.objectStore?.transaction;
  const note = (self) => {
    const tx = txOf(self);
    if (!tx) return;
    if (!counts.has(tx)) {
      counts.set(tx, { n: 0, phase: window.__phase ?? "" });
      tx.addEventListener("complete", () => { const c = counts.get(tx); if (c.phase) out.push(c); });
    }
    counts.get(tx).n++;
  };
  const wrap = (proto, names) => { for (const name of names) { const f = proto[name]; undo.push(() => (proto[name] = f)); proto[name] = function (...a) { note(this); return f.apply(this, a); }; } };
  wrap(IDBObjectStore.prototype, ["get", "getAll", "getAllKeys", "getKey", "put", "add", "delete", "count", "openCursor", "openKeyCursor", "clear"]);
  wrap(IDBIndex.prototype, ["get", "getAll", "getAllKeys", "getKey", "count", "openCursor", "openKeyCursor"]);
  wrap(IDBCursor.prototype, ["continue", "advance"]);
  return { out, stop: () => undo.forEach((f) => f()) };
}

async function scaleRebuild() {
  await account();
  const w = await fresh();
  const c0 = viewClient(w);
  check(await until(() => settled(w, c0), 20_000), "scale: synced");
  const ns = nsOf(c0);
  await stop(c0);
  const t0 = Date.now();
  const gen = ((await metaGet(w.ws, `sync:${ns}:genNext`)) ?? (await metaGet(w.ws, `sync:${ns}:indexGen`)) ?? 0) + 1;
  const gp = W.genPrefix(ns, gen), jp = W.journalPrefix(ns, gen), J0 = `${ns}#reissue#old`;
  const now = Date.now(), SHA_A = "a".repeat(64), SHA_B = "b".repeat(64);
  // (the staging index: 100,000 identities, 20 folders of 4,999 files)
  const rows = [];
  for (let k = 0; k < 20; k++) rows.push({ ns: gp, id: id16("3", k), path: `/S${k}`, key: `/S${k}`, parentKey: "/", kind: "folder", fid: id16("3", k), created: now, updated: now, by: "person", seq: k + 1 });
  for (let i = 0; i < 99_980; i++) { const k = i % 20, p = `/S${k}/y${i}`; rows.push({ ns: gp, id: id16("1", i), path: p, key: p, parentKey: `/S${k}`, kind: "file", fid: id16("1", i), sha256: SHA_A, size: 1, created: now, updated: now, by: "person", seq: 100 + i }); }
  await seed(w.ws, "syncIndex", rows);
  rows.length = 0;
  // (100,000 other identities here: 20 folders of 4,999 files, disjoint from the index's)
  const ents = [];
  for (let k = 0; k < 20; k++) ents.push({ path: `/L${k}`, kind: "folder", ref: null, created: now, updated: now, fid: id16("4", k), ident: id16("4", k), nkey: `/\u0000L${k}` });
  for (let i = 0; i < 99_980; i++) { const k = i % 20, p = `/L${k}/x${i}`; ents.push({ path: p, kind: "file", ref: p, created: now, updated: now, size: 1, rev: 0, fid: id16("2", i), migrated: true, sha256: SHA_A, ident: id16("2", i), nkey: `/L${k}\u0000x${i}` }); }
  await seed(w.ws, "entries", ents);
  // (10,000 records below server_next, half of them with their echoes staged; an earlier committed journal's 100,000
  // undrained records)
  const recs = [];
  for (let d = 1; d <= 10_000; d++) { const e = ents[20 + d]; recs.push({ ns, dseq: d, lseq: 0, id: e.ident, op: { dseq: d, t: now, by: "person", op: "write", path: e.path, kind: "file", fid: e.fid, sha256: SHA_B, size: 1 } }); }
  await seed(w.ws, "outbox", recs);
  const jrows = [];
  for (let d = 1; d <= 5_000; d++) jrows.push({ ns: jp, id: "e:" + String(d).padStart(16, "0"), dseq: d, seq: d });
  for (const e of ents) jrows.push({ ns: J0, id: e.ident, parent: "", name: e.path.split("/").pop(), kind: e.kind, ...(e.kind === "file" ? { sha256: SHA_A, size: 1 } : {}), trashed: false });
  await seed(w.ws, "adoptJournal", jrows);
  ents.length = 0; jrows.length = 0; recs.length = 0;
  await metaPutRaw(w.ws, `sync:${ns}:dseq`, 10_001);
  await metaPutRaw(w.ws, `sync:${ns}:outbox`, { count: 10_000, bytes: 0, charged: 0 });
  await metaPutRaw(w.ws, `sync:${ns}:journal`, J0);
  await metaPutRaw(w.ws, `sync:${ns}:genNext`, gen);
  await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); W.obligate(tx.objectStore("meta"), ns, "refused").then(() => {}, no); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  const n0 = (await metaGet(w.ws, `sync:${ns}:rebuild`)).n;
  await metaPutRaw(w.ws, `sync:${ns}:pass`, { phase: "log", gen, n0, serverNext: 10_001, pages: { log: 0, capture: 0, view: 0, retire: 0, clean: 0 } });
  await metaPutRaw(w.ws, `sync:${ns}:pass:cursor`, 1e12);
  check(true, `scale: seeded in ${Math.round((Date.now() - t0) / 1000)} s`);
  // (measured: requests per transaction, long tasks and heap, from done's commit to the announce)
  const reqs = countRequests();
  const longs = [];
  const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) if (window.__phase) longs.push(e.duration); });
  try { obs.observe({ type: "longtask" }); } catch {}
  globalThis.gc?.();
  let heap0 = performance.memory?.usedJSHeapSize ?? 0, heapMax = heap0, pages = null;
  const at = {};
  W.REBUILD.before = async (phase) => {
    at[phase] ??= Date.now();
    if (phase === "view-page" || phase === "retire-page") { window.__phase = phase; heapMax = Math.max(heapMax, performance.memory?.usedJSHeapSize ?? 0); }
    else if (phase === "announce") { window.__phase = ""; pages = (await W.passOf(w, ns))?.pages; }
    else window.__phase = "";
  };
  await ctl("log", { reset: true });
  const c = viewClient(w);
  try {
    check(await until(async () => opsMessages(await ctl("log")).length > 0, 900_000), "scale: the pass ran and sending resumed: " + J({ phase: c.stats.rebuildPhase, error: c.stats.rebuildError }));
    const firstOps = opsMessages(await ctl("log"))[0];
    const doneToResume = (firstOps.at - c.stats.rebuildDoneAt) / 1000;
    check(pages?.view === 2000 && pages?.retire === 1100, "scale: exactly 2,000 view pages and 1,100 retire pages: " + J(pages));
    const byPhase = (ph) => reqs.out.filter((x) => x.phase === ph).map((x) => x.n);
    const vmax = Math.max(...byPhase("view-page")), rmax = Math.max(...byPhase("retire-page"));
    check(vmax <= 400 && rmax <= 400, "scale: each transaction within 400 IndexedDB requests: " + J({ view: vmax, retire: rmax }));
    const longest = Math.max(0, ...longs);
    check(longest < 50, "scale: every long task under 50 ms: longest " + Math.round(longest) + " ms, " + longs.length + " over 50");
    check(doneToResume <= 300, `scale: done to resume (the first ops message) ${doneToResume.toFixed(1)} s (at most 300 s)`);
    const secs = (a, b) => (a && b ? +((b - a) / 1000).toFixed(1) : null);
    check(true, "scale: figures " + J({ doneToResumeS: +doneToResume.toFixed(1), viewS: secs(at["view-page"], at["retire-page"]), retireS: secs(at["retire-page"], at.announce), announceToOpsS: secs(at.announce, firstOps.at), viewMaxRequests: vmax, retireMaxRequests: rmax, longestTaskMs: Math.round(longest), heapGrowthMiB: +((heapMax - heap0) / 2 ** 20).toFixed(1) }));
  } finally {
    W.REBUILD.before = null;
    window.__phase = "";
    reqs.stop();
    obs.disconnect();
    await stop(c);
  }
}
const SCALE = { scaleRebuild };

export async function run(only = "", skip = "") {
  // (3b: diagnostic only when the page has budgets and the front answers the proof route's quiet; otherwise the loop
  // below, as it was, with only window.__report.mode added)
  const mode = await diagnosticMode();
  if (mode.on) return runDiagnostic({ ...CASES, ...(only ? SCALE : {}) }, only, skip, mode.budgets);
  const seconds = {};
  window.__report = { mode: "legacy", why: mode.why, seconds };
  // (the scale cases run only when named; the cases named in `skip` never run: the runner says why, for each)
  const skipped = skip ? skip.split(",") : [];
  for (const [name, f] of Object.entries({ ...CASES, ...(only ? SCALE : {}) })) {
    if (only && !only.split(",").includes(name)) continue;
    if (skipped.includes(name)) continue;
    window.progress = { name, checks: results.length };
    const t0 = performance.now();
    try {
      await inCase(name, f);
    } catch (e) {
      check(false, `${name}: threw ${e?.stack ?? e}`);
    }
    await ctl("reset");
    seconds[name] = +((performance.now() - t0) / 1000).toFixed(1);
  }
  for (const w of used) try { w.close(); } catch {}
  return results;
}

// ---- 3b's diagnostic run (plan r2 §3, r3 §3, r4 §1): epochs, steps, a bounded cleanup after every case that proves the
// page and the front quiet (else fail-stop: nothing more runs on state that isn't proved clean), and window.__report kept
// current at every boundary, in memory, for the runner's polls

const caseBound = (b, name) => b.CASE_MS[name] ?? b.CASE_FLOOR_MS;
/** A quiet that answers with the registry's shape, else a rejection (never taken for quiescence) */
const quietD = async () => { const q = await proofD("quiet"); if (!quietShape(q)) throw new Error(`quiet answered ${J(q).slice(0, 200)}`); return q; };

/** After case n: C1-C6 within CLEANUP_MS from its start (r4 §1); ok, or where and why not.  `q0`: the quiet at the
 * case's start (its close failures and untracked reads must be unchanged at the end, r5 §2). */
async function cleanupCase(n, q0) {
  const d = D;
  d.cleanupDeadline = now() + d.budgets.CLEANUP_MS;
  const stages = [];
  let at = "C1";
  const fail = (why, quiet) => ({ ok: false, step: at, why, quiet, stages });
  const left = () => d.cleanupDeadline - now();
  try {
    // C1: each SyncOwner the case made destroyed, and its owned work (its client's stop and loop, its reconcile)
    // awaited; then each of the case's clients stopped, then its loop's end awaited.  A stop that rejects is a failure,
    // named (fail-stop); a loop (c.run) that rejected has ended: said, not a failure; anything that never ends is.
    for (const o of d.owners) {
      at = "cleanup: owner.destroy()";
      await step(at, () => o.destroy());
      stages.push(`${at} ok`);
      // (every piece of work the owner ever detached, kept by the wrapped stopClient, its destroy()'s own included: the
      // stopClient itself (a rejected stop is a failure, I-5), then its client's stop and loop)
      for (const x of d.detached.get(o) ?? []) {
        at = "cleanup: owner's detached stopClient";
        await step(at, () => x.p);
        stages.push(`${at} ok`);
        // (the client's stop is what stopClient itself awaited: not called again)
        if (x.run) {
          at = "cleanup: owner's client loop";
          try { await step(at, () => x.run); stages.push(`${at} ok`); } catch (e) { if (e instanceof StepTimeout) throw e; stages.push(`${at} rejected (${e?.message ?? e})`); }
        }
      }
      at = "cleanup: owner's reconcile";
      await step(at, () => o["reconciling"]);
      stages.push(`${at} ok`);
    }
    for (const c of d.clients) {
      at = "cleanup: c.stop()";
      await step(at, () => c.stop());
      stages.push(`${at} ok`);
      at = "cleanup: c.run";
      try { await step(at, () => c.run); stages.push(`${at} ok`); } catch (e) { if (e instanceof StepTimeout) throw e; stages.push(`${at} rejected (${e?.message ?? e})`); }
    }
    // C2, C3: the front's held waiters released, its proxied sockets closed (a rejection here is a failure)
    at = "cleanup: release";
    await ctlD("release");
    at = "cleanup: closeAll";
    const ca = await ctlD("closeAll");
    if (ca?.error) return fail(`closeAll answered ${J(ca)}`);
    // C4: drain: nothing in flight on the front (any tag), no proxied socket, no held waiter, nothing pending here
    at = "C4 drain";
    let q;
    for (;;) {
      q = await quietD();
      if (q.inflight.length === 0 && q.closers === 0 && q.held === 0 && d.pending.size === 0) break;
      if (left() <= 100) return fail(`not drained: ${J({ inflight: q.inflight, closers: q.closers, held: q.held, pending: [...d.pending].map((p) => p.label) })}`, q);
      await sleep(100);
    }
    at = "C4 drained(n)";
    await proofD("drained", n);
    // C5: the log's cross-check, read before the reset (tagged c<n> now)
    at = "C5 log";
    const l = await ctlD("log");
    if (!(l.open === 0 && l.putsNow === 0)) return fail(`log: open ${l.open}, putsNow ${l.putsNow}`);
    at = "C5 reset";
    await ctlD("reset");
    // C6: cleanup's own operations ended, c<n> drained, then nothing late or pending-late for n or c<n>, no new close
    // failure, no untracked read
    at = "C6 c(n) drain";
    for (;;) {
      q = await quietD();
      if (!q.inflight.some((e) => e.tag === `c${n}`)) break;
      if (left() <= 100) return fail(`cleanup's own operations still in flight: ${J(q.inflight)}`, q);
      await sleep(100);
    }
    at = "C6 drained(c(n))";
    await proofD("drained", n, "cleanup");
    at = "C6 final quiet";
    q = await quietD();
    const mine = (e) => e.tag === String(n) || e.tag === `c${n}`;
    const late = q.late.filter(mine), pendingLate = q.pendingLate.filter(mine);
    if (late.length || pendingLate.length) return fail(`late ${J(late)}, pending-late ${J(pendingLate)}`, q);
    if (q.closeFailures !== q0.closeFailures) return fail(`close failures ${q0.closeFailures} -> ${q.closeFailures}`, q);
    if (q.untrackedReads !== q0.untrackedReads) return fail(`untracked reads ${q0.untrackedReads} -> ${q.untrackedReads}`, q);
    return { ok: true, stages };
  } catch (e) {
    return fail(e instanceof StepTimeout ? `timed out: ${e.step}` : `rejected: ${e?.message ?? e}`);
  } finally {
    d.cleanupDeadline = null;
  }
}

/** The run in diagnostic mode: the same selection as run(), the same results array */
async function runDiagnostic(table, only, skip, budgets) {
  const d = (D = { budgets, clients: [], owners: [], pending: new Set(), steps: [], late: [], lateOpened: [], names: new Map(), detached: new Map(), openDelayMs: 0, caseDeadline: null, cleanupDeadline: null, epoch: 0, failStopNow: false });
  const rep = (window.__report = { mode: "diagnostic", why: null, startedMs: Math.round(now()), cases: [], steps: d.steps, late: d.late, lateOpened: d.lateOpened, closedAtEnd: [], stopped: null, notRun: [], progress: null, results, done: false });
  // (every SyncOwner a case makes registered for its cleanup: SyncOwner.of wrapped for this run only, restored after)
  const of0 = W.SyncOwner.of;
  // (each registered owner's stopClient wrapped on the instance, for this run: what it detaches (its client and that
  // client's loop) and its own promise are kept BEFORE the owner erases its fields, so C1 awaits work that an earlier
  // destroy(), suspend() or setDocs() left running; unwrapped in the finally)
  const wrapped = [];
  W.SyncOwner.of = function (w, opts) {
    const o = of0.call(this, w, opts);
    if (D === d && !d.owners.includes(o)) d.owners.push(o);
    if (D === d && !Object.hasOwn(o, "stopClient")) {
      const sc0 = o["stopClient"], work = [];
      d.detached.set(o, work);
      o["stopClient"] = function () { const c = this.client, run = this["run"]; const p = sc0.call(this); work.push({ c, run, p }); return p; };
      wrapped.push(o);
    }
    return o;
  };
  try {
    const skipped = skip ? skip.split(",") : [];
    const list = Object.entries(table).filter(([name]) => !(only && !only.split(",").includes(name)) && !skipped.includes(name));
    for (let i = 0; i < list.length; i++) {
      const [name, f] = list[i];
      const n = ++d.epoch;
      let q0;
      try { await proofD("epoch", n); q0 = await quietD(); } catch (e) { rep.stopped = { case: name, step: "epoch", why: e?.message ?? String(e) }; break; }
      const cs = { name, startMs: Math.round(now()), checks: results.length, outcome: null };
      rep.cases.push(cs);
      window.progress = rep.progress = { name, checks: results.length, startMs: cs.startMs };
      d.clients = [];
      d.owners = [];
      d.caseDeadline = now() + caseBound(budgets, name);
      try {
        await inCase(name, f);
        cs.outcome = "ok";
      } catch (e) {
        cs.outcome = e instanceof StepTimeout ? `timeout: ${e.step}` : `threw: ${e?.message ?? e}`;
        check(false, `${name}: threw ${e?.stack ?? e}`);
      }
      d.caseDeadline = null;
      cs.endMs = Math.round(now());
      const over = (cs.endMs - cs.startMs - caseBound(budgets, name)) / 1000;
      if (over > 0) cs.over = +over.toFixed(1);
      const cl = d.failStopNow ? { ok: false, step: "(control) failStopNow", why: "the page stops before its cleanup" } : await cleanupCase(n, q0);
      cs.cleanup = cl;
      cs.cleanupEndMs = Math.round(now());
      if (!cl.ok) {
        // FAIL-STOP: the epoch abandoned, what was still in flight named, every remaining case not run
        let q = null;
        try { await proofD("abandon", n); q = await quietD(); } catch {}
        rep.stopped = { case: name, step: cl.step, why: cl.why, pending: [...d.pending].map((p) => p.label), pendingLate: (q?.pendingLate ?? []).map((e) => `${e.label}@${e.tag}`), late: (q?.late ?? []).map((e) => `${e.label}@${e.tag}`) };
        for (const [rest] of list.slice(i + 1)) { rep.notRun.push(rest); check(false, `${rest}: not run (fail-stop after ${name})`); }
        break;
      }
    }
    return results;
  } finally {
    // (every workspace the run opened closed, however it ended, a late-opened one included; one that opens later still
    // is closed by its own fulfilment, d.over)
    d.over = true;
    // (a page that stops before its cleanup (K-RES1's failStopNow) leaves its workspaces open as well: closing one under
    // its still-running client would end that client, and its socket, before the runner's barrier can close it)
    if (!d.failStopNow) for (const w of used) try { w.close(); rep.closedAtEnd.push(d.names.get(w) ?? null); } catch {}
    W.SyncOwner.of = of0;
    for (const o of wrapped) delete o["stopClient"];
    rep.done = true;
    D = null;
  }
}

// ---- 3b's controls (plan r3 §4, r4 §3, r5 §1-§2, r6 §3): each would fail against 7777f20b's code.  The runner loads
// them on its control pages (each a fresh navigation, with small budgets) and requires every line ok.  They use their
// own accounts (ctl.html's window.ACCOUNTS).

const ctlWithin = (cmd, extra, ms) => ctlD(cmd, extra, ms);
const quietNow = () => quietD();
/** K-G's dependent work: never done after K-C's fail-stop */
let kGRuns = 0;
const CONTROL_CASES = {
  P1: {
    // K-R1: a quiet during a pending ctl sees that op, never itself
    async kR1() {
      const p = ctl("hang").catch(() => {});
      await until(async () => (await quietNow()).inflight.some((e) => e.label === "ctl hang"));
      const q = await quietNow();
      check(q.inflight.length === 1 && q.inflight[0].label === "ctl hang" && !q.inflight.some((e) => /proof|quiet/.test(e.label)), "K-R1: quiet sees the pending ctl hang and never itself: " + J(q.inflight));
      await ctl("release");
      await p;
    },
    // K-R2: a body read outside any operation is counted; then reset, the exact one only
    async kR2() {
      const q0 = await quietNow();
      const r = await S("K-R2: untracked read", (lim) => fetch("/__untracked", { method: "POST", body: "x", signal: AbortSignal.timeout(lim + 100) }).then((x) => x.json()));
      const q1 = await quietNow();
      check(q1.untrackedReads === q0.untrackedReads + 1 && r.untrackedReads === q1.untrackedReads, "K-R2: an untracked read is detected: " + J({ before: q0.untrackedReads, after: q1.untrackedReads }));
      const z = await ctl("untrackedReset", { to: q0.untrackedReads });
      const q2 = await quietNow();
      check(z.ok === true && q2.untrackedReads === q0.untrackedReads, "K-R2: …and reset, exactly that one: " + J({ reset: z, now: q2.untrackedReads }));
    },
    // K-L1: a healthy case: no late, no pending-late, c(n) closes (the runner checks its cleanup)
    async kL1() {
      await account();
      const w = await fresh();
      const c = client(w);
      const ok = await until(named("K-L1: settled", () => settled(w, c)), 3000);
      // (r6, evidence first: what the client was doing when the window ended, recorded whether it synced or not; the
      // window itself is unchanged)
      const at = { state: c.status.state, ns: (nsOf(c) ?? "").slice(0, 16), inflight: c.debug().inflight, outbox: await S("K-L1: the outbox at the window's end", () => outbox(w)) };
      check(ok, "K-L1: a client synced: at the window's end " + J(at));
      await ctl("log");
    },
    // K-B: a ctl that never answers: StepTimeout naming it; cleanup's release frees it
    async kB() { await ctl("hang"); },
    // K-D: a step that times out, then settles 1 s later: a late record, and the next case starts after it
    async kD() { await S("K-D: a slow page step", () => sleep(CONTROL_D_MS).then(() => { window.__kDSettled = now(); })); },
    // K-F: a rejection passes through as itself
    async kF() { await S("K-F: rejects at once", () => Promise.reject(new Error("K-F injected"))); },
    // K-H: until's window expiring is false, never a StepTimeout
    async kH() {
      const t0 = now();
      const r = await until(named("K-H: false after 300 ms", async () => { await sleep(300); return false; }), 1000);
      check(r === false && now() - t0 < 2000, "K-H: until's window expired: false, no StepTimeout: " + J({ r, ms: Math.round(now() - t0) }));
    },
    // K-I: a front op the page abandons at 0.5 s: cleanup waits for it (2 s), with no late
    async kI() { await ctlWithin("slow", { ms: 2000 }, 500); },
    // K-U1: probe failing after its socket is acquired: the error reaches the case; the socket closed; nothing kept
    async kU1() {
      await account();
      await ctl("set", { set: { probeFailAfterConnect: true } });
      const q0 = await quietNow();
      const r = await S("K-U1: ctl probe", (lim) => fetch("/__ctl", { method: "POST", body: J({ cmd: "probe" }), signal: AbortSignal.timeout(lim + 100) }).then(async (x) => ({ status: x.status, text: await x.text() })));
      let q1 = await quietNow();
      for (let i = 0; i < 20 && q1.unconfirmed; i++) { await sleep(20); q1 = await quietNow(); }
      check(r.status === 500 && r.text.includes("injected: probe failed after connect") && q1.armed.probeFailAfterConnect === false && q1.ups === q0.ups && q1.closeFailures === q0.closeFailures && q1.unconfirmed === 0, "K-U1: probe's error reaches the case; its socket closed and idle, nothing kept, the flag consumed: " + J({ status: r.status, text: r.text.slice(0, 80), armed: q1.armed, ups: [q0.ups, q1.ups], closeFailures: [q0.closeFailures, q1.closeFailures], unconfirmed: q1.unconfirmed }));
    },
    // K-W1: a workspace open that ends after its step timed out (2 s; it ends at 3 s): kept (registered in its own
    // fulfilment), said late, the cleanup waits for it, and the run's end closes it
    async kW1() {
      D.openDelayMs = 3000;
      try { await fresh(); } finally { D.openDelayMs = 0; }
    },
    // K-O1: a real owner, sync turned on through the panel, its client running; its client's stop made slow (1.5 s);
    // the case destroys the owner early (destroy() detaches the client and its loop, then erases its fields) and fails
    // at once: the cleanup must await that detached stop and loop (sentinels), then the owner's reconcile
    async kO1() {
      await account();
      const w = await fresh();
      const o = W.SyncOwner.of(w, { origin: location.origin });
      // (r6, evidence first: whether the Turn on button appeared, whether it was clicked, each clientRunning answer, the
      // owner's view and the durable sync:current, all recorded; no window is changed)
      const diag = { button: null, clicked: false, running: [], view: null, current: null };
      window.__kO1 = { o, stopDone: null, runDone: null, hadClient: false, diag };
      o.start();
      const el = document.createElement("div");
      const s = W.syncSection(w, el, hostOf(w));
      try {
        diag.button = await until(named("K-O1: the Turn on button", () => /Turn on sync/.test(buttons(el).join())), 3000);
        const btn = [...el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent));
        // (a missing button is a failed control with its own reason, never a silent skip)
        if (!diag.button || !btn) check(false, "K-O1: the Turn on sync button didn't appear within 3 s, so nothing was clicked: the buttons were " + J(buttons(el)));
        else { btn.click(); diag.clicked = true; }
        // (each wait one step, inside STEP_MS; up to six of them; each answer kept)
        for (let i = 0; i < 6; i++) { const r = await S("K-O1: the owner's client running", () => o.clientRunning(1500)); diag.running.push(r); if (r) break; }
        diag.view = o.view();
        diag.current = (await S("K-O1: the durable sync:current", () => metaGet(w.ws, "sync:current"))) ?? null;
        const c = o.client, run = o["run"];
        window.__kO1.hadClient = !!c && !!run;
        if (c) {
          const stop0 = c.stop.bind(c);
          c.stop = async () => { await sleep(1500); await stop0(); window.__kO1.stopDone ??= now(); };
          run.then(() => { window.__kO1.runDone = now(); }, () => { window.__kO1.runDone = now(); });
        }
      } finally { s.dispose(); }
      o.destroy();
      throw new Error("K-O1 injected: the case failed right after an early destroy()");
    },
  },
  // K-S1: a client whose stop rejects at once, its loop already settled: a named fail-stop at cleanup: c.stop()
  P9: { async kS1() { D.clients.push({ stop: () => Promise.reject(new Error("K-S1 injected")), run: Promise.resolve() }); } },
  // K-A: a predicate that never settles: StepTimeout, the pending set never empties, fail-stop naming it
  P2: { async kA() { await until(named("K-A: never settles", () => new Promise(() => {})), 10_000); } },
  // K-C: a client whose stop never settles: fail-stop at cleanup's c.stop(); then K-G never runs
  P3: {
    async kC() { D.clients.push({ stop: () => new Promise(() => {}), run: Promise.resolve() }); },
    async kG() { kGRuns++; },
  },
  // K-E: closeAll rejects: a cleanup failure, fail-stop
  P4: { async kE() { await ctl("set", { set: { closeAllReject: true } }); } },
  // K-J: a front op longer than the cleanup: fail-stop, abandoned, pending-late; the runner's barrier sees it end late
  P5: { async kJ() { await ctlWithin("slow", { ms: 10_000 }, 500); } },
  // K-L2: an op tagged n that starts at drained(n) and ends 1 s later: late or pending-late for n, fail-stop
  P6: { async kL2() { await ctl("armLate"); } },
  // K-RES1: a proxied socket left open with nothing in flight: the page stops before its cleanup; the runner's barrier
  // must close it itself
  RES1: {
    async kRES1() {
      await account();
      const w = await fresh();
      client(w);
      check(await until(named("K-RES1: a proxied socket open", async () => (await quietNow()).closers === 1), 3000), "K-RES1: a proxied socket open");
      await ctl("set", { set: { refuseUpgrades: true } });
      D.failStopNow = true;
    },
  },
};
/** K-D's step settles this long after its start: past the step's 2 s, inside the cleanup's 5 s */
const CONTROL_D_MS = 3000;

/** What each control page's run must show (beyond its cases' own checks) */
function controlLines(page, rep) {
  const cs = (name) => rep.cases.find((c) => c.name === name);
  const lines = [];
  const add = (ok, what) => lines.push([!!ok, what]);
  const clean = (name) => cs(name)?.cleanup?.ok === true;
  const own = (name, re) => results.filter(([ok, what]) => what.startsWith(re)).every(([ok]) => ok) && results.some(([, what]) => what.startsWith(re));
  if (page === "P1") {
    add(!rep.stopped && rep.cases.length === 11, "P1 ran every control, with no fail-stop: " + J({ stopped: rep.stopped, cases: rep.cases.map((c) => c.name) }));
    add(cs("kR1")?.outcome === "ok" && clean("kR1") && own("kR1", "K-R1"), "K-R1: quiet never sees itself: " + J(cs("kR1")));
    add(cs("kR2")?.outcome === "ok" && clean("kR2") && own("kR2", "K-R2"), "K-R2: an untracked read is detected, then reset exactly: " + J(cs("kR2")));
    add(cs("kL1")?.outcome === "ok" && clean("kL1") && own("kL1", "K-L1"), "K-L1: a healthy case: c(n) closes, zero late, zero pending-late: " + J(cs("kL1")));
    add(cs("kB")?.outcome === "timeout: ctl hang" && clean("kB"), "K-B: a ctl that never answers times out, named; cleanup's release frees it: " + J(cs("kB")));
    add(cs("kD")?.outcome === "timeout: K-D: a slow page step" && clean("kD") && rep.late.some((l) => l.startsWith("late: K-D: a slow page step")) && window.__kDSettled !== undefined && cs("kF")?.startMs > window.__kDSettled, "K-D: a late page record, and the next case started after it settled: " + J({ kD: cs("kD"), late: rep.late, settled: window.__kDSettled, next: cs("kF")?.startMs }));
    add(cs("kF")?.outcome === "threw: K-F injected" && clean("kF"), "K-F: a rejection passes through as itself: " + J(cs("kF")));
    add(cs("kH")?.outcome === "ok" && clean("kH") && own("kH", "K-H"), "K-H: until's window expiring is false, no StepTimeout: " + J(cs("kH")));
    add(cs("kI")?.outcome === "timeout: ctl slow" && clean("kI"), "K-I: the front op outlives the page's 0.5 s; cleanup waits for it, no late: " + J(cs("kI")));
    add(cs("kU1")?.outcome === "ok" && clean("kU1") && own("kU1", "K-U1"), "K-U1: probe's failure after acquisition reaches the case, its socket closed: " + J(cs("kU1")));
    const wName = rep.lateOpened[0];
    add(cs("kW1")?.outcome === "timeout: fresh: Workspace.open" && clean("kW1") && rep.lateOpened.length === 1 && rep.closedAtEnd.includes(wName), "K-W1: a late open is kept, said, waited for, and closed at the run's end: " + J({ kW1: cs("kW1"), late: rep.lateOpened, closed: rep.closedAtEnd.includes(wName) }));
    const k = window.__kO1 ?? {}, o = k.o, ended = cs("kO1")?.cleanup?.stages ?? [];
    add(cs("kO1")?.outcome?.startsWith("threw: K-O1 injected") && clean("kO1") && k.hadClient && k.stopDone !== null && k.runDone !== null && ended.includes("cleanup: owner's detached stopClient ok") && ended.includes("cleanup: owner's client loop ok") && o?.["suspended"] === true && o?.client === null && rep.cases.every((c) => c.name !== "kO1" || c.cleanupEndMs >= Math.max(k.stopDone, k.runDone)), "K-O1: a running owner destroyed early by a failed case: the cleanup awaited its detached (slow) stop and its loop: " + J({ outcome: cs("kO1")?.outcome, hadClient: k.hadClient, stopDone: k.stopDone, runDone: k.runDone, stages: ended, diag: k.diag }));
  } else if (page === "P9") {
    add(rep.stopped?.case === "kS1" && rep.stopped.step === "cleanup: c.stop()" && /^rejected: K-S1 injected/.test(rep.stopped.why), "K-S1: a stop that rejects (its loop settled) is a named fail-stop: " + J(rep.stopped));
  } else if (page === "P2") {
    add(rep.stopped?.case === "kA" && rep.stopped.step === "C4 drain" && rep.stopped.pending.includes("until: K-A: never settles") && cs("kA")?.outcome === "timeout: until: K-A: never settles", "K-A: a predicate that never settles: StepTimeout, then fail-stop naming it: " + J(rep.stopped));
  } else if (page === "P3") {
    add(rep.stopped?.case === "kC" && rep.stopped.step === "cleanup: c.stop()", "K-C: a stop that never settles: fail-stop at cleanup: c.stop(): " + J(rep.stopped));
    add(rep.notRun.includes("kG") && kGRuns === 0 && !cs("kG"), "K-G: after the fail-stop, the next case never runs (its counter 0): " + J({ notRun: rep.notRun, kGRuns }));
  } else if (page === "P4") {
    add(rep.stopped?.case === "kE" && rep.stopped.step === "cleanup: closeAll", "K-E: closeAll rejects: a cleanup failure, fail-stop: " + J(rep.stopped));
  } else if (page === "P5") {
    add(rep.stopped?.case === "kJ" && rep.stopped.step === "C4 drain" && rep.stopped.pendingLate.some((x) => /^ctl slow@/.test(x)), "K-J: a front op past the cleanup: fail-stop, abandoned, pending-late ctl slow: " + J(rep.stopped));
  } else if (page === "P6") {
    add(rep.stopped?.case === "kL2" && rep.stopped.step === "C6 final quiet" && [...rep.stopped.pendingLate, ...rep.stopped.late].some((x) => /^armed late@/.test(x)), "K-L2: an op of epoch n ending after drained(n): late or pending-late, fail-stop: " + J(rep.stopped));
  } else if (page === "RES1") {
    add(rep.stopped?.case === "kRES1" && rep.stopped.step === "(control) failStopNow" && own("kRES1", "K-RES1"), "K-RES1: the page stopped with its proxied socket open: " + J(rep.stopped));
  }
  return lines;
}

/** A control page's run: diagnostic for every page but P7 (no budgets: legacy, the old loop over one real case) and P8
 * (budgets, but a front whose quiet is unknown: legacy, which the runner must refuse) */
export async function runControls(page) {
  if (page === "P7" || page === "P8") {
    const mode = await diagnosticMode();
    const out = [];
    if (page === "P7") {
      // (r6, a NAMED DEVIATION from plan r3/r4's "one trivial case", the coordinator's (A): the empty selection, the legacy
      // loop with zero iterations. No case in CASES is code-bounded in legacy (account(), :19-28, makes bare fetches);
      // with a name no case has, every entry of the pinned loop continues before f() and before ctl("reset"). The
      // runner proves from its own count that this page made no request at all while it ran.)
      const res = await run("kM1-the-empty-selection");
      out.push([!mode.on && window.__report?.mode === "legacy" && Array.isArray(res) && res.every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === "boolean" && typeof x[1] === "string") && window.progress === undefined, "K-M1: no budgets: legacy, the old loop with zero iterations (the empty selection), the results shape: " + J({ mode: window.__report?.mode, why: window.__report?.why, results: res?.length, progress: window.progress ?? null })]);
    } else out.push([!mode.on && /^quiet answered /.test(mode.why), "K-M2: budgets, but quiet unknown: legacy: " + mode.why]);
    window.__report = { mode: "legacy", why: mode.why, done: true };
    return out;
  }
  const mode = await diagnosticMode();
  if (!mode.on) { window.__report = { mode: "legacy", why: mode.why, done: true }; return [[false, `${page}: diagnostic mode not active: ${mode.why}`]]; }
  await runDiagnostic(CONTROL_CASES[page], "", "", mode.budgets);
  return controlLines(page, window.__report);
}
