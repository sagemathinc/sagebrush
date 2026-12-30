// ci: web-runner order=597 chrome
// Sign-out across a project's tabs with the browser's own IndexedDB (#6318; the post-merge review of #6236): three tabs of
// one origin share this origin's drafts database (web/cocalc/drafts.js idbKv), as the per-project entry's tabs do.
//   A signs out and discards: the session marker becomes the record of that sign-out, then the scan;
//   C opens a notebook meanwhile, its session begun before the sign-out (CocalcProjectStore.load, the real activation):
//     it must not write the marker back;
//   B's autosave, 500 ms after the sign-out is done, must be refused: no draft survives a confirmed discard.
// And a session begun after the sign-out (signed in again) keeps drafts as before.
// The modules are bundled as they are (bun build) and served from a temporary directory; no build of the site needed.
//   node web/cocalc/test-signout-tabs-browser.mjs      (CHROME=... for the browser)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../test-port.mjs";
import { browserCall, notYet, socketOpen, runChild } from "../test-deadline.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (c, what) => { count++; console.log((c ? "ok   " : "FAIL ") + what); if (!c) failures++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// (the bundle is built by a child awaited, not run synchronously, so this can fire during the build too and stop it, #5715)
let build;
setTimeout(() => { console.log("FAIL the test did not end within 240 s"); build?.kill(); process.exit(1); }, 240_000).unref();

const dir = mkdtempSync(join(tmpdir(), "sb-signout-tabs-"));
await (build = runChild(process.env.BUN ?? "bun", ["build", join(here, "test-signout-tabs-browser.page.js"), "--outfile", join(dir, "b.js"), "--format", "esm"]));
writeFileSync(join(dir, "index.html"), `<!doctype html><script type="module" src="b.js"></script>`);
const server = spawn("python3", ["-u", "-m", "http.server", "0", "--bind", "127.0.0.1"], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
const port = await new Promise((r) => { const f = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) r(Number(m[1])); }; server.stdout.on("data", f); server.stderr.on("data", f); });
const base = `http://127.0.0.1:${port}/`;
const profile = mkdtempSync(join(tmpdir(), "sb-signout-tabs-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });

// (one tab: a page at the served origin, driven over its own DevTools connection)
async function tab(cdp) {
  const t = await (await fetch(`http://127.0.0.1:${cdp}/json/new?${encodeURIComponent(base)}`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await socketOpen(ws);
  let n = 0; const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  for (let i = 0; i < 100 && !(await ev("!!globalThis.T").catch(notYet)); i++) await sleep(100);
  // (`gone`: the tab closed, as a person closes it)
  return { ev, close: () => ws.close(), gone: async () => { ws.close(); await fetch(`http://127.0.0.1:${cdp}/json/close/${t.id}`); await sleep(100); } };
}

try {
  const cdp = await devtoolsPort(profile);
  for (let i = 0; i < 300; i++) { try { await (await fetch(`http://127.0.0.1:${cdp}/json/version`)).json(); break; } catch { await sleep(100); } }
  const [A, B, C] = [await tab(cdp), await tab(cdp), await tab(cdp)];
  // (each tab's drafts of this origin, its own tab id; `since` 1000: a session begun long before the sign-out)
  const mk = (path, tabId) => `new T.Drafts({ kv: T.idbKv(), project: "p", path: ${JSON.stringify(path)}, tab: ${JSON.stringify(tabId)} })`;
  const doc = `{ name: "x", mode: "python", cells: [{ id: "c1", type: "code", code: "40+2" }] }`;
  const state = `(async () => { const kv = T.idbKv(); const keys = await kv.keys("sb-cocalc-draft"); const m = await kv.get(T.SESSION_MARKER); return { drafts: keys.length, marker: m ?? null }; })()`;

  ok(await A.ev(`(globalThis.d = ${mk("", "A")}).startSession(1000)`) === true, "A signs in: the marker written");
  ok(await B.ev(`(globalThis.d = ${mk("hw/b.ipynb", "B")}).writeDraft(${doc}, "s", 1).then(() => "kept", (e) => e.code)`) === "kept", "B, signed in, keeps a draft");

  // (A's confirmed discard: the marker first, then the scan; the history's deletion still to come)
  await A.ev(`d.endSession()`);
  ok(await A.ev(`d.discardAll()`) === 1, "A discards: the marker made the sign-out's record, the one draft found by the scan");

  // (C opens a notebook now, its session begun before the sign-out: the real activation, CocalcProjectStore.load)
  const c = await C.ev(`(async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [] }));
    const version = { size: bytes.length, mtime_ns: "1", ino: 1 };
    const files = { versions: async (ps) => ps.map((path) => ({ path, ...version })), read: async () => ({ bytes, version, sha256: "s1" }) };
    const session = { since: 1000, lapsed: false, caps: { write: false }, on: () => () => {}, placementRevision: () => "r1" };
    const drafts = ${mk("hw/c.ipynb", "C")};
    const store = new T.CocalcProjectStore({ files, session, path: "hw/c.ipynb", drafts });
    await store.load(); store.close();
    const write = await drafts.writeDraft(${doc}, "s", 1).then(() => "kept", (e) => e.code);
    return { write, marker: (await T.idbKv().get(T.SESSION_MARKER)) ?? null };
  })()`);
  ok(c.marker?.outBy?.unknown !== undefined && c.write === "SIGNED_OUT", `C opens a notebook during the sign-out (its session older): the marker not written back, its own draft refused (${JSON.stringify(c)})`);

  // (A's sign-out done; B's autosave 500 ms later)
  await sleep(500);
  const b = await B.ev(`d.writeDraft(${doc}, "s", 2).then(() => "kept", (e) => e.code)`);
  const s = await A.ev(state);
  ok(b === "SIGNED_OUT" && s.drafts === 0 && s.marker?.outBy?.unknown !== undefined, `B's autosave 500 ms after the sign-out: refused; no draft left, the marker still the sign-out's record (${b}, ${JSON.stringify(s)})`);

  // (signed in again: a session begun after the sign-out keeps drafts)
  const again = await C.ev(`(async () => { const d = ${mk("hw/c.ipynb", "C2")}; const on = await d.startSession(Date.now() + 1); const w = await d.writeDraft(${doc}, "s", 3).then(() => "kept", (e) => e.code); await d.discardAll(); return { on, w }; })()`);
  ok(again.on === true && again.w === "kept", `a session begun after the sign-out: the marker written, drafts kept (${JSON.stringify(again)})`);
  for (const t of [A, B, C]) await t.gone();

  // The edit history this browser alone has (#22262): the page's own wiring, web/cocalc/test-signout-tabs-browser.page.js.
  const N = "hw/n.ipynb", M = "hw/main.ipynb";
  // (a new project and an empty browser, then the tabs asked for, each at its notebook)
  const open = [];
  const fresh = async (...tabs) => {
      for (const t of open.splice(0)) await t.gone();
    const first = await tab(cdp);
    await first.ev(`(async () => { for (const d of await indexedDB.databases()) if (d.name !== "test-project") indexedDB.deleteDatabase(d.name); await new Promise((r) => { const q = indexedDB.deleteDatabase("test-project"); q.onsuccess = q.onerror = r; }); })()`);
    await first.gone();
    return Promise.all(tabs.map((path) => at(path)));
  };
  const at = async (path, opts = {}) => {
    const t = await tab(cdp);
    open.push(t);
    await t.ev(`(async () => { for (const f of [${JSON.stringify(N)}, ${JSON.stringify(M)}]) if ((await T.files.versions([f]))[0].missing) await T.touch(f); await T.start(${JSON.stringify(path)}, ${JSON.stringify(opts)}); })()`);
    return t;
  };
  const times = (saved, path) => (saved[path] ?? []).map((v) => v.time);
  const MARKS = "unsaved:cocalc:";
  // (versions of N an earlier page couldn't save, its tab then closed)
  const earlier = async (opts) => {
    const t = await at(N, opts);
    const v = await t.ev(`(async () => { T.fail = "DISK_FULL"; T.edit("x = 1"); T.edit("x = 2"); await T.kept(); return T.versions(); })()`);
    open.splice(open.indexOf(t), 1);
    await t.gone();
    return v;
  };
  {
    await fresh();
    const v = await earlier(), a = await at(M), rows = await a.ev("T.rows()");
    const r = await a.ev("T.signOut()"), saved = await a.ev("T.saved()");
    ok(v.length === 3 && rows[MARKS + N] >= 3 && r.out && same(times(saved, N), v) && saved[N].every((e) => e.by === "ann") && (await a.ev("T.rows()")) === null,
      `an earlier page's versions, their notebook not opened since: in the project before this browser's history goes (${JSON.stringify([v, saved, r])})`);
  }
  {
    await fresh();
    const v = await earlier(), a = await at(M);
    await a.ev(`(async () => { const load = T.p.loadHistory; T.p.loadHistory = () => new Promise(() => {}); await T.open(${JSON.stringify(N)}, false); T.p.loadHistory = load; await T.open(${JSON.stringify(M)}); })()`);
    const r = await a.ev("T.signOut()"), saved = await a.ev("T.saved()");
    ok(r.out && same(times(saved, N), v), `a notebook left before its history opened: its earlier versions are in the project (${r.status})`);
  }
  {
    await fresh();
    const v = await earlier(), a = await at(M, { account: "bob" });
    const r = await a.ev("T.signOut()"), rows = await a.ev("T.rows()"), saved = await a.ev("T.saved()");
    const d = await a.ev("T.discard()");
    ok(!r.out && /of "n\.ipynb" \(kept by another account\)/.test(r.status) && !saved[N] && rows["cocalc:" + N] >= v.length && d.out && !(await a.ev("T.saved()"))[N],
      `another account's versions: written under no account, still here, sign-out refused; the confirmed discard goes on, writing them nowhere (${r.status})`);
  }
  {
    // (bob opens the very notebook ann's versions are of: #22721)
    await fresh();
    const v = await earlier(), a = await at(N, { account: "bob" });
    const shown = await a.ev("T.versions()"), own = await a.ev(`(async () => { T.edit("y = 1"); await T.main.recorder.seal(); return T.versions(); })()`);
    const r = await a.ev("T.signOut()"), saved = await a.ev("T.saved()"), left = await a.ev("T.rows(true)");
    await a.gone(); open.splice(open.indexOf(a), 1);
    const b = await at(M), r2 = await b.ev("T.signOut()"), all = await b.ev("T.saved()");
    ok(!shown.some((t) => v.includes(t)) && same(times(saved, N), own) && saved[N].every((e) => e.by === "bob") && /of "n\.ipynb" \(kept by another account\)/.test(r.status) &&
      Object.entries(left).some(([id, n]) => /^cocalc\/[^/]*\/ann:/.test(id) && n >= v.length) &&
      r2.out && same(all[N].filter((e) => e.by === "ann").map((e) => e.time), v) && same(all[N].filter((e) => e.by === "bob").map((e) => e.time), own),
      `another account opening the same notebook: neither shown nor saved as its own, sign-out refused; ann's saved by ann (${JSON.stringify([v, own, all[N], r.status, r2.status])})`);
  }
  {
    const [a] = await fresh(N);
    const rows = "(async () => { await T.kept(); return T.rows(); })()";
    await a.ev(`T.edit("x = 1")`);
    const before = await a.ev(rows);
    await a.ev("T.main.recorder.seal()");
    const after = await a.ev(rows);
    // (what a read-only view, or the "Can't open" placeholder, makes: never marked, and never in the way)
    const views = [];
    for (const [path, opts] of [[N, { write: false }], ["hw/none.ipynb", {}]]) {
      await fresh();
      const t = await at(path, opts), made = await t.ev(rows), r = await t.ev("T.signOut()");
      views.push(made["cocalc:" + path] === 1 && !made[MARKS + path] && r.out && !(await t.ev("T.writes.length")));
    }
    ok(before[MARKS + N] >= 2 && !after[MARKS + N] && after["cocalc:" + N] >= 2 && views.every(Boolean),
      `versions are marked until they are in the project, and stay in TimeTravel; a read-only view's and the placeholder's never are (${JSON.stringify([before, after, views])})`);
  }
  {
    // (never this browser's own notebooks, nor rows from before the marks)
    await fresh();
    const v = await earlier(), a = await at(M);
    await a.ev(`(async () => { const db = await T.p.historyDbReady; for (const id of ["0123456789ab", "cocalc:hw/old.ipynb"]) { const s = new T.IdbPatchStore(db, id); s.append({ time: T.versions()[0], wall: 1, patch: [], parents: [] }); await s.appending; } })()`);
    const r = await a.ev("T.signOut()"), saved = await a.ev("T.saved()");
    ok(r.out && same(Object.keys(saved).sort(), [M, N]) && same(times(saved, N), v), `a workspace notebook's versions, and a project's with no mark, beside marked ones: only the marked are written (${JSON.stringify(Object.keys(saved))})`);
  }
  {
    // (left with its save still out, which its last seal waits for; cleared meanwhile. And the marks go with the rows)
    const [a] = await fresh(M);
    await a.ev(`(async () => { await T.open(${JSON.stringify(N)}); T.edit("x = 1"); await T.kept(); T.v = T.versions(); T.st = T.p.nb.store; T.st.inflight = {}; await T.open(${JSON.stringify(M)}); })()`);
    await a.ev(`(async () => { await T.open(${JSON.stringify(N)}); await T.clear(); await T.kept(); })()`);
    const rows = await a.ev("T.rows()");
    const r = await a.ev(`(async () => { T.st.inflight = null; T.st.emitState(); return T.signOut(); })()`), saved = await a.ev("T.saved()"), v = await a.ev("T.v");
    ok(v.length === 2 && rows["cocalc:" + N] === 1 && rows[MARKS + N] === 1 && r.out && !times(saved, N).some((t) => v.includes(t)), `a history cleared while its last seal waits: not written after all (${JSON.stringify([rows, saved[N], r.status])})`);
  }
  for (const other of [false, true]) {
    // (left with unsaved versions, held in memory; then TimeTravel's Clear, in this tab or another)
    const [a] = await fresh(M);
    const v = await a.ev(`(async () => { T.fail = "DISK_FULL"; await T.open(${JSON.stringify(N)}); T.edit("x = 1"); await T.kept(); const v = T.versions(), r = T.p.nb.store.recorder; await T.open(${JSON.stringify(M)}); for (let i = 0; i < 100 && !r.closed; i++) await new Promise((r) => setTimeout(r, 50)); return v; })()`);
    const b = other ? await at(N) : a;
    if (!other) await a.ev(`T.open(${JSON.stringify(N)})`);
    await b.ev("T.clear()");
    if (other) await b.gone();
    await sleep(200);
    const r = await a.ev(`(async () => { T.fail = null; return T.signOut(); })()`), saved = await a.ev("T.saved()");
    ok(v.length === 2 && r.out && !times(saved, N).some((t) => v.includes(t)), `a history cleared on purpose${other ? " in another tab" : ""} never comes back in the project (${r.status}, ${JSON.stringify(saved[N])})`);
  }

  // Two tabs, one signing out while the other still has versions (#22277). A's sign-out is stopped once its last look at
  // the history is over, just before it clears (or, `at`, after its first look); B then makes a version A never saw.
  const SIGNED = /^Signed out of Sagebrush on this computer/, OTHER = /^Not signed out: edit history in another tab of this project hasn't been saved to the project yet\. This computer's drafts were cleared\. Reload this page to go on recording edit history\. Try again, or sign out and discard unsaved history\.$/;
  const start = (t, at = "beforeClear") => t.ev(`new Promise((ready) => { T.${at} = () => new Promise((go) => { T.${at} = null; T.go = go; ready(); }); T.run = T.signOut(); T.run.then(() => ready()); })`);
  const finish = (t) => t.ev(`(async () => { const t0 = performance.now(); T.go(); return { ...(await T.run), ms: performance.now() - t0 }; })()`);
  const two = async (fail = null) => {
    const [a, b] = await fresh(M, N);
    await start(a);
    const v = await b.ev(`(async () => { T.fail = ${JSON.stringify(fail)}; T.edit("x = 1"); T.edit("x = 2"); return T.versions(); })()`);
    return { a, b, v };
  };
  const slowLock = (t, ms) => t.ev(`(() => { const ask = navigator.locks.request.bind(navigator.locks); navigator.locks.request = async (...x) => { await new Promise((r) => setTimeout(r, ${ms})); return ask(...x); }; })()`);
  // (30 s at most: what B holds it tries again after 5, 10, then 20)
  const until = async (t, what) => { for (let i = 0; i < 300; i++) { if (await t.ev(what)) return true; await sleep(100); } return false; };
  {
    const { a, b, v } = await two();
    const r = await finish(a), saved = await a.ev("T.saved()");
    ok(SIGNED.test(r.status) && r.ms < 5000 && same(times(saved, N), v) && (await b.ev("T.signedOut")) === 1, `tab A signs out with versions only tab B has: B saves them, then both are signed out (${JSON.stringify([v, saved[N], r])})`);
  }
  {
    // (B closed before it saved it: only this browser's history has it)
    const [a, b] = await fresh(M, N);
    await start(a, "beforeLook");
    const v = await b.ev(`(async () => { T.fail = "DISK_FULL"; T.edit("x = 1"); T.edit("x = 2"); await T.kept(); return T.versions(); })()`);
    await b.gone(); open.splice(open.indexOf(b), 1);
    const r = await finish(a), saved = await a.ev("T.saved()");
    ok(SIGNED.test(r.status) && v.length === 3 && same(times(saved, N), v), `tab B makes versions while A is signing out, and is closed: A saves them before the clearing (${JSON.stringify([v, saved[N], r.status])})`);
  }
  {
    const { a, b, v } = await two("DISK_FULL");
    const r = await finish(a), says = await b.ev("T.status()"), hist = await b.ev("T.p.nbHistory");
    // (B signs out itself: its own check still knows)
    const own = await b.ev("T.signOut()");
    const r2 = await a.ev("T.signOut()");
    await b.ev("T.fail = null");
    const saved = await until(b, "T.saved().then((s) => s['hw/n.ipynb']?.length === 3)"), then = await b.ev("T.status()"), r3 = await a.ev("T.signOut()");
    ok(OTHER.test(r.status) && r.ms < 8000 && OTHER.test(r2.status) && r2.ms < 8000 && /keep this tab open/.test(says) && hist === null, `B can't save in time: A is refused within its 5 s, and says why, each time (${JSON.stringify([r, r2, says])})`);
    ok(!own.out && /edit history hasn't been saved to the project yet/.test(own.status), `B signing out too, its history closed by A's: refused, not passed as saved (${own.status})`);
    ok(saved && /Reload this page to go on recording/.test(then) && SIGNED.test(r3.status) && same(times(await a.ev("T.saved()"), N), v), `B's versions saved once they can be, A's next sign-out goes on (${JSON.stringify([then, r3])})`);
  }
  {
    const { a, b, v } = await two("DISK_FULL");
    const refused = OTHER.test((await finish(a)).status), said = await b.ev("T.status()");
    await b.ev("T.fail = null");
    const done = await until(b, "/Reload this page to go on recording/.test(T.status())");
    ok(refused && /Saving this tab's to the project: keep this tab open/.test(said) && done && same(times(await b.ev("T.saved()"), N), v) && !(await b.ev("T.locks()")).length, `what tab B says: that it is saving, then that it has (${said})`);
  }
  {
    const { a, b } = await two("HANG");
    await b.ev("T.main.unsynced = () => true"); // (its notebook has edits too: signed out, it stays, to be downloaded)
    const r = await finish(a), d = await a.ev("T.discard()");
    ok(OTHER.test(r.status) && SIGNED.test(d.status) && d.ms < 4500 && (await until(b, "T.locks().then((l) => !l.length)")), `B's write hangs: A is refused, and its confirmed discard doesn't wait for B, which then lets go though its page stays (${Math.round(d.ms)} ms)`);
  }
  {
    const { a, b } = await two("DISK_FULL");
    // (its lock slow to be granted: the database isn't let go of before)
    await slowLock(b, 300);
    const refused = OTHER.test((await finish(a)).status);
    await b.gone(); open.splice(open.indexOf(b), 1);
    const r = await a.ev("T.signOut()");
    ok(refused && SIGNED.test(r.status), `B closed while it held versions: A's next sign-out isn't kept waiting (${JSON.stringify(r)})`);
  }
  {
    const { a, b } = await two("HANG");
    await slowLock(b, 60_000);
    // (and its writes slower than the second the database is held for it)
    await b.ev("T.fail = null; T.slow = 1500");
    const r = await finish(a);
    ok(SIGNED.test(r.status) && r.ms > 900 && r.ms < 4500, `B's lock never granted: A waits a second for B, no longer (${Math.round(r.ms)} ms)`);
  }
  for (const lapsed of [false, true]) {
    // (B leaves the notebook while it holds its versions, its sign-in lapsed or not)
    const { a, b, v } = await two("DISK_FULL");
    const refused = OTHER.test((await finish(a)).status);
    await b.ev(`(async () => { if (${lapsed}) T.fake.lapse("SID_DEAD"); T.main.detachHistory(); T.fail = null; if (${lapsed}) { await new Promise((r) => setTimeout(r, 200)); T.session.reauth().catch(() => {}); T.fake.reauthAnswer(true); } })()`);
    const saved = await until(b, "T.saved().then((s) => s['hw/n.ipynb']?.length === 3)");
    ok(refused && saved && same(times(await b.ev("T.saved()"), N), v), `B leaves the notebook while it holds its versions${lapsed ? ", its sign-in lapsed" : ""}: still saved`);
  }
  for (const saving of [false, true]) {
    // (B holds them, but for the first, which A saved; the history cleared on purpose in a third tab, open since. `saving`:
    //  as B tries again to save them, and has read them but sent nothing yet: held there until it has heard)
    const { a, b, v } = await two("DISK_FULL");
    const refused = OTHER.test((await finish(a)).status), c = await at(N);
    // (B tries again by itself every few seconds: begun only while no such attempt is under way, for one that has read the
    //  folder already isn't held any more, and would write now that nothing fails)
    if (saving) { await b.ev(`(async () => { while (T.main.recorder.trying) await new Promise((r) => setTimeout(r, 10)); T.held = new Promise((r) => (T.go = r)); T.w = T.writes.length; void T.main.recorder.seal(); T.fail = null; })()`); await sleep(300); }
    await c.ev("T.clear()");
    const heard = await until(b, "T.main.recorder.finalPatches.length === 0");
    await b.ev("T.fail = null; T.held = null; T.go?.()");
    const free = await until(b, "T.locks().then((l) => !l.length)"), sent = await b.ev(saving ? "T.writes.length - T.w" : "0"), r = await a.ev("T.signOut()"), got = times(await a.ev("T.saved()"), N);
    ok(refused && heard && sent === 0 && free && SIGNED.test(r.status) && !got.some((t) => v.slice(1).includes(t)), `a history cleared on purpose while B ${saving ? "is about to write its" : "holds a"} copy: not written after all (${JSON.stringify([v, got, heard, sent])})`);
  }
  {
    // (typed while a Clear still runs: its versions follow the Clear's, and sign-out saves them)
    const [a] = await fresh(N);
    const [v, w] = await a.ev(`(async () => { T.edit("x = 1"); await T.kept(); const v = T.versions(), c = T.clear(); T.edit("x = 2"); T.edit("x = 2\\ny = 2"); await c; T.edit("x = 3\\ny = 2"); await T.kept(); return [v, T.versions()]; })()`);
    const r = await a.ev("T.signOut()"), got = times(await a.ev("T.saved()"), N);
    ok(v.length === 2 && w.length === 4 && !w.some((t) => v.includes(t)) && SIGNED.test(r.status) && w.every((t) => got.includes(t)) && !got.some((t) => v.includes(t)), `typed while a Clear runs: kept, and saved at sign-out (${JSON.stringify([v, w, got, r.status])})`);
  }
  for (const told of [true, false]) {
    // (typed after another tab's Clear has deleted the versions, before this tab hears of it, or it never does: made again
    //  from what is there now, never kept as a change of what is gone, which reads back as nothing)
    const [a, c] = await fresh(N, N);
    const v = await a.ev(`(async () => { T.edit("x = 1"); await T.kept(); return T.versions(); })()`);
    await c.ev(`(async () => { const post = BroadcastChannel.prototype.postMessage, held = []; BroadcastChannel.prototype.postMessage = function (m) { if (m?.clear) held.push(() => post.call(this, m)); else post.call(this, m); }; T.tell = () => { for (const f of held) f(); }; await T.clear("x = 1"); await T.kept(); })()`);
    await a.ev(`(async () => { T.edit("x = 1\\ny = 2"); T.edit("x = 1\\ny = 2\\nz = 3"); })()`);
    if (told) await c.ev("T.tell()");
    await until(a, `!T.p.nbHistory.clearing && T.p.nbHistory.session && !T.versions().some((t) => ${JSON.stringify(v)}.includes(t))`);
    await a.ev(`(async () => { T.edit("x = 1\\ny = 2\\nz = 34"); await T.kept(); })()`);
    const [w, texts] = await a.ev("[T.versions(), T.texts()]"), r = await a.ev("T.signOut()"), got = times(await a.ev("T.saved()"), N);
    const own = ["x = 1\ny = 2", "x = 1\ny = 2\nz = 3", "x = 1\ny = 2\nz = 34"];
    ok(own.every((t) => texts.includes(t)) && texts.every((t) => t) && SIGNED.test(r.status) && own.every((t) => got.includes(w[texts.indexOf(t)])) && !got.some((t) => v.slice(1).includes(t)), `typed after another tab's Clear, ${told ? "before it is told" : "never told"}: each a version that reads back whole, saved at sign-out (${JSON.stringify([texts, w, got, r.status])})`);
  }
  // (typed about a Clear, each case: `saved` counts the project's versions with a word in them, for those a sign-out saved)
  const words = (t, ...of) => t.ev(`(async () => { const found = ${JSON.stringify(of)}.map(() => 0), db = await new Promise((r) => { const q = indexedDB.open("test-project"); q.onsuccess = () => r(q.result); }), st = db.transaction("files").objectStore("files"), all = (x) => new Promise((r) => { x.onsuccess = () => r(x.result); }); const [keys, vals] = await Promise.all([all(st.getAllKeys()), all(st.getAll())]); db.close(); for (const [i, k] of keys.entries()) if (k.includes("/history/v1/")) for (const e of JSON.parse(await new Response(new Blob([vals[i].bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text()).envs) ${JSON.stringify(of)}.forEach((w, j) => { if (JSON.stringify(e.patch).includes(w)) found[j]++; }); return found; })()`);
  const slow = (t, ms, refused = false) => t.ev(`(() => { const st = T.p.nbHistory.store, clear = st.clear.bind(st); st.clear = async (...x) => { await new Promise((r) => setTimeout(r, ${ms})); if (${refused}) throw new Error("refused"); return clear(...x); }; return 1; })()`);
  // (its word of a Clear reaches the other tabs only once `T.tell()` is called)
  const withheld = `const post = BroadcastChannel.prototype.postMessage, held = []; BroadcastChannel.prototype.postMessage = function (m) { if (m?.clear) held.push(() => post.call(this, m)); else post.call(this, m); }; T.tell = () => { for (const f of held) f(); };`;
  // (far apart: a patch has some of the text around it)
  const X = "x = 1", Y = `${X}\nyyy # ${"0123456789".repeat(5)}`, Z = Y + "\nzzz";
  {
    // (left and opened again while its Clear runs: what is typed then belongs to the notebook)
    const [a] = await fresh(N);
    await a.ev(`(async () => { T.edit("${X}"); await T.kept(); })()`); await slow(a, 400);
    const now = await a.ev(`(async () => { const c = T.clear(); T.edit(${JSON.stringify(Y)}); await T.touch(${JSON.stringify(N)}, ${JSON.stringify(Y)}); await T.open(${JSON.stringify(M)}); await T.open(${JSON.stringify(N)}); T.edit(${JSON.stringify(Z)}); await c; await new Promise((r) => setTimeout(r, 300)); await T.touch(${JSON.stringify(N)}, ${JSON.stringify(Z)}); return T.texts(); })()`);
    const c = await at(N), there = await c.ev("T.texts()");
    ok(same(there, [X, Y, Z]) && same(now, there), `typed while a Clear runs, the notebook left and opened again meanwhile: each a version after the Clear's (${JSON.stringify([now, there])})`);
  }
  for (const refused of [true, false]) {
    // (…and signed out while it still runs, the notebook shown by another store than the one signed in with)
    const [a] = await fresh(N);
    await a.ev(`(async () => { await T.touch(${JSON.stringify(N)}, "${X}"); await T.open(${JSON.stringify(M)}); await T.open(${JSON.stringify(N)}); T.edit(${JSON.stringify(X + "\n")}); await T.kept(); })()`); await slow(a, 400, refused);
    const r = await a.ev(`(async () => { void T.clear().catch(() => {}); T.edit(${JSON.stringify(Y)}); T.edit(${JSON.stringify(Z)}); return T.signOut(); })()`);
    const got = await words(a, "yyy", "zzz");
    ok(SIGNED.test(r.status) && same(got, [1, 1]), `signed out while a Clear${refused ? ", refused at its end," : ""} runs: what was typed meanwhile is in the project (${JSON.stringify([r.status, got])})`);
  }
  {
    // (…and by another tab)
    const [a, b] = await fresh(N, M);
    await a.ev(`(async () => { T.edit("${X}"); await T.kept(); })()`); await slow(a, 600);
    await a.ev(`(void T.clear().catch(() => {}), T.edit(${JSON.stringify(Y)}), 1)`);
    const r = await b.ev("T.signOut()"); await sleep(1500);
    const got = await words(b, "yyy"), still = SIGNED.test(r.status) ? null : await a.ev("T.texts().includes(" + JSON.stringify(Y) + ")");
    ok(same(got, [1]) || still, `a Clear running with something typed as another tab signs out: in the project, or not signed out and still here (${JSON.stringify([r.status, got, still])})`);
  }
  // (the Clear's deletion done, its history not read again yet, or just read: what is typed then waits)
  const reading = (t, ms, read = false) => t.ev(`(() => { const h = T.p.nbHistory, init = h.init.bind(h); h.init = async () => { h.init = init; const r = ${read} ? await init() : null; await new Promise((r) => setTimeout(r, ${ms})); return r ?? init(); }; void T.clear("${X}").catch(() => {}); T.edit(${JSON.stringify(Y)}); T.edit(${JSON.stringify(Z)}); return 1; })()`);
  // (the project's versions made from nothing, and those whose parent isn't there: after a Clear of all before, 1 and 0)
  const chain = (t) => t.ev(`(async () => { const db = await new Promise((r) => { const q = indexedDB.open("test-project"); q.onsuccess = () => r(q.result); }), st = db.transaction("files").objectStore("files"), all = (x) => new Promise((r) => { x.onsuccess = () => r(x.result); }); const [keys, vals] = await Promise.all([all(st.getAllKeys()), all(st.getAll())]); db.close(); const m = new Map(); for (const [i, k] of keys.entries()) if (k.includes("/history/v1/")) for (const e of JSON.parse(await new Response(new Blob([vals[i].bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text()).envs) m.set(e.time, e); const l = [...m.values()]; return [l.filter((e) => !e.parents?.length).length, l.filter((e) => e.parents?.some((p) => !m.has(p))).length]; })()`);
  for (const sealed of [false, true]) {
    const [a, b] = await fresh(N, M);
    await a.ev(`(async () => { T.edit("${X}"); await T.kept(); if (${sealed}) await T.p.nb.store.recorder.seal(); })()`); await reading(a, 400);
    const r = await b.ev("T.signOut()"); await sleep(300);
    const got = await words(b, "yyy", "zzz"), [, orphans] = await chain(b);
    ok(SIGNED.test(r.status) && same(got, [1, 1]) && !orphans, `another tab signs out as a Clear reads its history again${sealed ? ", all from before saved already" : ""}: what was typed meanwhile is in the project, with what it was made from (${JSON.stringify([r.status, got, orphans])})`);
  }
  for (const read of [false, true]) {
    const [a] = await fresh(N);
    await a.ev(`(async () => { T.edit("${X}"); await T.kept(); })()`); await reading(a, 400, read);
    await a.ev(`(async () => { await T.touch(${JSON.stringify(N)}, ${JSON.stringify(Z)}); await T.open(${JSON.stringify(M)}); })()`);
    let got; for (let i = 0; i < 40 && !same(got, [1, 1]); i++) { await sleep(100); got = await words(a, "yyy", "zzz"); }
    const made = await chain(a);
    ok(same(got, [1, 1]) && same(made, [1, 0]), `the notebook left as a Clear reads its history again${read ? " (read by then)" : ""}: all of the new history is in the project, whole (${JSON.stringify([got, made])})`);
  }
  for (const read of [false, true]) {
    // (longer than the other tab waits: it doesn't sign out, or it's saved)
    const [a, b] = await fresh(N, M);
    await a.ev(`(async () => { T.edit("${X}"); await T.kept(); })()`); await reading(a, 7000, read);
    const r = await b.ev("T.signOut()"), got = await words(b, "yyy", "zzz");
    ok(!SIGNED.test(r.status) || same(got, [1, 1]), `another tab signs out as a Clear takes longer than it waits${read ? ", its history read by then" : ""}: refused, nothing said to be saved that isn't (${JSON.stringify([r.status, got])})`);
  }
  for (const how of ["left", "word comes late", "signed out at once", "signed out as it is made again"]) {
    // (another tab clears it and goes to another notebook; its word is late, and what is typed here is refused by the store)
    const [a, c] = await fresh(N, N);
    const v = await a.ev(`(async () => { T.edit("${X}"); await T.kept(); return T.versions(); })()`);
    await c.ev(`(async () => { ${withheld} await T.clear("${X}"); await T.kept(); await T.open(${JSON.stringify(M)}); })()`);
    if (how === "signed out as it is made again") await a.ev(`(() => { const h = T.p.nbHistory, init = h.init.bind(h); h.init = async () => { const r = await init(); T.again = 1; await new Promise((r) => setTimeout(r, 500)); return r; }; return 1; })()`);
    const type = `T.edit(${JSON.stringify(Y)}); T.edit(${JSON.stringify(Z)});`;
    if (how === "left") {
      const live = await a.ev(`(async () => { const h = T.p.nbHistory; ${type} await T.touch(${JSON.stringify(N)}, ${JSON.stringify(Z)}); await T.open(${JSON.stringify(M)}); await new Promise((r) => setTimeout(r, 800)); return !!h.session; })()`);
      const n = await at(N), there = await n.ev("T.texts()");
      ok(!live && same(there, [X, Y, Z]), `typed after another tab's Clear, the notebook left at once: its history stays closed, and has them (${JSON.stringify([live, there])})`);
      continue;
    }
    if (how === "signed out at once") await a.ev(`(() => { ${type} return 1; })()`);
    else if (how === "word comes late") { await a.ev(`(() => { ${type} return 1; })()`); await until(a, `T.texts().includes(${JSON.stringify(Z)}) && !T.versions().some((t) => ${JSON.stringify(v)}.includes(t))`); await c.ev("T.tell()"); await sleep(200); }
    else { await a.ev(`(() => { ${type} return 1; })()`); await until(a, "T.again"); }
    const r = await a.ev("T.signOut()"), got = await words(a, "yyy", "zzz"), old = times(await a.ev("T.saved()"), N).filter((t) => v.slice(1).includes(t));
    ok(SIGNED.test(r.status) && same(got, [1, 1]) && !old.length, `typed after another tab's Clear, ${how}: in the project once each, and nothing from before the Clear (${JSON.stringify([r.status, got, old])})`);
  }
  {
    // (typed in another tab as a Clear has deleted the versions and hasn't shown its own yet: after its first one)
    const [a, c] = await fresh(N, N);
    await a.ev(`(async () => { T.edit("${X}"); await T.kept(); })()`);
    await c.ev(`(() => { const h = T.p.nbHistory, init = h.init.bind(h); h.init = async () => { const r = await init(); T.read = 1; await new Promise((r) => setTimeout(r, 600)); return r; }; T.c = T.clear("${X}"); return 1; })()`);
    await until(c, "T.read"); await sleep(100);
    await a.ev(`(async () => { T.edit(${JSON.stringify(Y)}); T.edit(${JSON.stringify(Z)}); await T.kept(); })()`);
    await c.ev(`(async () => { await T.c; await T.touch(${JSON.stringify(N)}, ${JSON.stringify(Z)}); })()`); await sleep(300);
    const n = await at(N), there = [await n.ev("T.texts()"), await c.ev("T.texts()"), await n.ev("T.p.nbHistory.session.getHeads().length")];
    ok(same(there, [[X, Y, Z], [X, Y, Z], 1]), `typed in another tab as a Clear is under way: after the version it starts again from (${JSON.stringify(there)})`);
  }
  for (const other of [false, true]) for (const how of ["seal", "flush"]) {
    // (a notebook simply open, a save of its history under way that has sent nothing yet; then TimeTravel's Clear)
    const [a] = await fresh(N), c = await at(N);
    const v = await a.ev(`(async () => { T.lag = 1500; T.edit("x = 1"); T.edit("x = 2"); await T.kept(); T.w = T.writes.length; T.saving = T.main.recorder.${how}(); return T.versions(); })()`);
    await sleep(300);
    await (other ? c : a).ev("T.clear()");
    const sent = await a.ev("T.writes.length - T.w");
    await a.ev("T.saving"); await a.ev("(T.lag = 0, 1)");
    const later = await a.ev(`(async () => { for (let i = 0; i < 100 && T.versions().some((t) => ${JSON.stringify(v)}.includes(t)); i++) await new Promise((r) => setTimeout(r, 50)); const t = T.edit("x = 3"); await T.kept(); await T.main.recorder.seal(); return t; })()`);
    const got = times(await a.ev("T.saved()"), N);
    ok(v.length === 3 && sent === 0 && !got.some((t) => v.includes(t)) && later && got.includes(later), `a history cleared${other ? " in another tab" : ""} as a ${how} of it is under way: not written after all, and what is made later is (${JSON.stringify([v, got, later, sent])})`);
  }
  {
    // (B's versions all in this browser's history before A looks: A saves them, and B, asked to hold them, looks first)
    //  (its folder has a sealed file from an earlier page, and one of B's own: neither is read again)
    await fresh();
    const c = await at(N);
    await c.ev(`(async () => { T.edit("x = 0.5"); await T.main.recorder.seal(); await T.kept(); })()`);
    await c.gone(); open.splice(open.indexOf(c), 1);
    const a = await at(M), b = await at(N);
    const v = await b.ev(`(async () => { T.edit("x = 1"); await T.main.recorder.seal(); T.edit("x = 2"); await T.kept(); return T.versions(); })()`), old = await b.ev("T.files.list(T.main.recorder.dir).then((l) => l.map((e) => e.name).filter((n) => n.startsWith('seg-')))");
    await b.ev("T.reads = []");
    await start(a);
    const before = times(await a.ev("T.saved()"), N);
    const more = await b.ev(`T.edit("x = 3")`), r = await finish(a), saved = times(await a.ev("T.saved()"), N), reads = await b.ev("T.reads");
    ok(old.length === 2 && reads.some((p) => p.includes("/seg-")) && !reads.some((p) => old.some((n) => p.endsWith(n))) && same(before, v) && SIGNED.test(r.status) && same(saved, [...v, more]), `what A saved of B's isn't written again by B (${JSON.stringify([before, saved])})`);
  }
  {
    // (nothing unsaved in B: no wait, and B says why its TimeTravel stops)
    const [a, b] = await fresh(M, N);
    await b.ev("T.main.recorder.seal()");
    await start(a);
    const listen = `T.said = []; new MutationObserver(() => T.said.push(T.status())).observe(document.querySelector(".sb-trust-status"), { childList: true });`;
    await a.ev(`(() => { ${listen} })()`);
    await b.ev(`(() => { const ask = navigator.locks.request.bind(navigator.locks); T.asked = 0; navigator.locks.request = (...x) => { if (x[0].startsWith("sb-cocalc-history")) T.asked++; return ask(...x); }; ${listen} })()`);
    const r = await finish(a), said = await b.ev("T.said"), asked = await b.ev("T.asked"), own = await a.ev("T.said");
    ok(own.length === 1 && SIGNED.test(r.status) && r.ms < 3000 && asked === 0 && /Reload this page to go on recording/.test(said[0]) && (await b.ev("T.status()")).startsWith("Signed out of Sagebrush in another tab"), `B has nothing unsaved: A isn't kept waiting, and says only that it signed out; B says why its TimeTravel stops (${JSON.stringify([Math.round(r.ms), said, own])})`);
  }
  for (const t of open.splice(0)) await t.gone();
} catch (e) {
  ok(false, `${e?.message ?? e}`);
} finally {
  chrome.kill("SIGKILL"); server.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: sign-out across tabs with native IndexedDB, ${count} checks`);
process.exit(failures ? 1 : 0);
