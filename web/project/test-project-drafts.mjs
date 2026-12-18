// ci: web-runner order=162 runner=bun
// A notebook's project writes kept in this browser until they are in the project (web/project/drafts.ts), and pushed
// again by the next page (web/project/notebook-files.ts attachProjectFiles): kept as they change and dropped once in the
// project; replayed only for the live account, through the server's checks; a refused one offered as a download (never
// rendered); one replay across tabs (a lock); a store that can't keep one said, the write still pending here; sign-out
// and expiry.
//   bun web/project/test-project-drafts.mjs
import { FakeFileSync } from "./file-sync.ts";
import { attachProjectFiles } from "./notebook-files.ts";
import { readFileSync } from "node:fs";
import { memoryDrafts, clearDrafts, resetSignOut, isSigningOut, safeBasename, downloadButton, holdDraftLock, MAX_AGE_MS } from "./drafts.ts";

let failures = 0;
const ok = (c, msg) => {
  console.log((c ? "ok   " : "FAIL ") + msg);
  if (!c) failures++;
};
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 2000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(5)) if (await f()) return true; return false; };

// A lock manager as the browser's (Web Locks: a request waits for the lock, or with ifAvailable gets null), shared by
// the "tabs" of one test
function fakeLocks() {
  const held = new Set();
  const waiting = new Map();
  const free = (name) => {
    const q = waiting.get(name);
    if (q?.length) q.shift()();
    else held.delete(name);
  };
  return {
    held,
    async request(name, opts, cb) {
      if (typeof opts === "function") [cb, opts] = [opts, {}];
      if (held.has(name)) {
        if (opts.ifAvailable) return cb(null);
        await new Promise((go) => { if (!waiting.has(name)) waiting.set(name, []); waiting.get(name).push(go); });
      } else held.add(name);
      try { return await cb({ name }); } finally { free(name); }
    },
  };
}

// A page's attach, with a worker whose requests the test makes (answers by fileId), the drafts of project P1 for an account
function requester() {
  const answers = new Map();
  const w = { postMessage: (m) => { if (m.fileAns !== undefined) answers.get(m.fileAns)?.(m); } };
  let n = 0;
  const ask = (a, fileReq, body = null) => new Promise((res) => { const fileId = ++n; answers.set(fileId, res); a.take({ fileReq, body, fileId }); });
  return { w, ask };
}
function attachWith(fs, store, o = {}) {
  const r = requester();
  const events = { wrote: [], failed: [], lost: [], unkept: [], pending: [] };
  const a = attachProjectFiles(r.w, {
    files: fs, gen: 1, folder: "/course/hw1",
    wrote: (p) => events.wrote.push(p), failed: (p, why) => events.failed.push([p, why]),
    lost: (p, b) => events.lost.push([p, dec(b)]), unkept: (p) => events.unkept.push(p), pending: (n) => events.pending.push(n),
    drafts: { store, projectId: o.projectId ?? "P1", accountId: o.accountId ?? "A1", signedOutAt: o.signedOutAt, now: o.now, locks: "locks" in o ? o.locks : fakeLocks() },
  });
  const writeText = async (path, text) => {
    const op = await r.ask(a, { op: "openw", args: { path, create: true, trunc: true, excl: false } });
    const o2 = JSON.parse(dec(op.bytes));
    const b = enc(text);
    return r.ask(a, { op: "write", args: { path, fid: o2.fid, mode: "at", rev: o2.rev, pos: 0 }, length: b.length }, b);
  };
  const readText = async (path) => {
    const op = await r.ask(a, { op: "open", args: { path } });
    const o2 = JSON.parse(dec(op.bytes));
    const rd = await r.ask(a, { op: "read", args: { path, fid: o2.fid, pos: 0, max: 1 << 16 } });
    return dec(rd.bytes);
  };
  return { a, events, writeText, readText };
}

// 0. Kept as it changes, dropped once in the project
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  let release;
  const held = new Promise((r) => (release = r));
  const create = fs.create.bind(fs);
  fs.create = async (p, b) => { await held; return create(p, b); };
  const { a, writeText } = attachWith(fs, store);
  await a.replayed;
  await writeText("/course/hw1/out.txt", "payload");
  ok(await until(() => store.all().length === 1 && dec(store.all()[0].bytes) === "payload"), "a pending write is kept in the browser as it is written");
  ok(store.all()[0]?.path === "/course/hw1/out.txt" && store.all()[0]?.base === null, "…by its project path, as a new file (no base)");
  release();
  await a.settle();
  ok(await until(() => store.all().length === 0) && dec(fs.get("/course/hw1/out.txt")) === "payload", "…and dropped once it is in the project");
}

// 1. Replay: only the live account's drafts, through the server's checks (CAS or create); a refusal drops the draft
//    and offers its bytes
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  const now = Date.now();
  await store.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/new.txt", p: "/course/hw1/new.txt", bytes: enc("mine"), base: null, at: now });
  await store.put({ projectId: "P1", accountId: "A2", path: "/course/hw1/other.txt", p: "/course/hw1/other.txt", bytes: enc("theirs"), base: null, at: now });
  const { a, events } = attachWith(fs, store);
  await a.replayed;
  ok(dec(fs.get("/course/hw1/new.txt") ?? enc("")) === "mine" && store.all().every((d) => d.accountId !== "A1"), "the live account's draft is replayed by an exclusive create, then dropped");
  ok(fs.get("/course/hw1/other.txt") === undefined && store.all().some((d) => d.accountId === "A2"), "…another account's draft is neither replayed nor removed");
  ok(events.wrote.includes("/course/hw1/new.txt"), "…and the status line says it was written");

  // a draft whose file changed in the project since: CAS refused, draft dropped, bytes offered, nothing overwritten
  const fs2 = new FakeFileSync();
  fs2.put("/course/hw1/f.txt", "orig");
  const base = (await fs2.read("course/hw1/f.txt")).sha256;
  fs2.put("/course/hw1/f.txt", "theirs");
  const store2 = memoryDrafts();
  await store2.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/f.txt", p: "/course/hw1/f.txt", bytes: enc("mine"), base, at: now });
  const r2 = attachWith(fs2, store2);
  await r2.a.replayed;
  ok(dec(fs2.get("/course/hw1/f.txt")) === "theirs", "a draft whose file changed in the project since: the project's file is kept (compare-and-swap refused)");
  ok(store2.all().length === 0 && JSON.stringify(r2.events.lost) === JSON.stringify([["/course/hw1/f.txt", "mine"]]), "…the draft dropped, its bytes offered to the person");
  ok(r2.events.failed.length === 1, "…and the status line says it wasn't saved");

  // a refusal for good (the path isn't one the project takes): dropped, said, bytes offered
  const fs3 = new FakeFileSync();
  fs3.addFolder("/course/hw1");
  fs3.create = async () => { throw { code: "BAD_PATH" }; };
  const store3 = memoryDrafts();
  await store3.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/g.txt", p: "/course/hw1/g.txt", bytes: enc("x"), base: null, at: now });
  const r3 = attachWith(fs3, store3);
  await r3.a.replayed;
  ok(store3.all().length === 0 && r3.events.lost.length === 1 && r3.events.failed.length === 1, "a replay the project refuses for good: dropped, said, bytes offered");

  // a lapsed sign-in (reconnected as the same account later): the draft kept, nothing offered
  const fs3b = new FakeFileSync();
  fs3b.addFolder("/course/hw1");
  const create3b = fs3b.create.bind(fs3b);
  let lapsed = true;
  fs3b.create = async (p, b) => { if (lapsed) throw { code: "AUTH_LAPSED", reason: "SID_DEAD" }; return create3b(p, b); };
  const store3b = memoryDrafts();
  await store3b.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/u.txt", p: "/course/hw1/u.txt", bytes: enc("unsaved"), base: null, at: now, id: "u" });
  const r3b = attachWith(fs3b, store3b);
  await r3b.a.replayed;
  ok(store3b.all().length === 1 && r3b.events.lost.length === 0, "a replay met by a lapsed sign-in: the draft kept for the next page, nothing offered");
  lapsed = false;
  const r3c = attachWith(fs3b, store3b);
  await r3c.a.replayed;
  ok(dec(fs3b.get("/course/hw1/u.txt") ?? enc("")) === "unsaved" && store3b.all().length === 0, "…and saved once the session is back");

  // a project that can't be reached now (offline, moving): the draft kept for the next page, nothing offered
  for (const code of ["OFFLINE", "PROJECT_MOVING"]) {
    const fs5 = new FakeFileSync();
    fs5.addFolder("/course/hw1");
    const create5 = fs5.create.bind(fs5);
    let down = true;
    fs5.create = async (p, b) => { if (down) throw { code }; return create5(p, b); };
    const store5 = memoryDrafts();
    await store5.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/t.txt", p: "/course/hw1/t.txt", bytes: enc("later"), base: null, at: now, id: "t" });
    const r5 = attachWith(fs5, store5);
    await r5.a.replayed;
    ok(store5.all().length === 1 && r5.events.lost.length === 0 && /kept in this browser/.test(r5.events.failed[0]?.[1] ?? ""), `a replay the project can't take now (${code}): kept for the next page, said, nothing offered`);
    down = false;
    const r6 = attachWith(fs5, store5);
    await r6.a.replayed;
    ok(dec(fs5.get("/course/hw1/t.txt") ?? enc("")) === "later" && store5.all().length === 0, "…and saved by the next page");
  }

  // a draft outside this notebook's folder: not replayed here, and kept for the notebook it belongs to
  const store4 = memoryDrafts();
  await store4.put({ projectId: "P1", accountId: "A1", path: "/course/hw2/h.txt", p: "/course/hw2/h.txt", bytes: enc("y"), base: null, at: now });
  const fs4 = new FakeFileSync();
  fs4.addFolder("/course/hw2");
  const r4 = attachWith(fs4, store4);
  await r4.a.replayed;
  ok(fs4.get("/course/hw2/h.txt") === undefined && store4.all().length === 1, "a draft outside this notebook's folder: not replayed here, kept");
}

// 2. The download: application/octet-stream, the download attribute, a sanitized basename, never navigated
{
  ok(safeBasename("/course/hw1/../evil<script>.html") === "evil_script_.html", `the basename only, characters a file name can't hold replaced (${safeBasename("/course/hw1/../evil<script>.html")})`);
  ok(safeBasename("/a/\u0007\u001b.html").startsWith("_") && !/[\u0000-\u001f]/.test(safeBasename("/a/\u0007\u001b.html")), "control characters removed; no leading dot");
  ok(safeBasename("/a/" + "x".repeat(500)).length === 120 && safeBasename("/a/") === "file", "at most 120 characters; never empty");
  ok(safeBasename("/a/a\u0085.txt") === "a_.txt" && safeBasename("/a/x\u202egnp.exe") === "x_gnp.exe" && safeBasename("/a/\u200bz") === "_z", "C1 controls and invisible or direction-changing characters replaced too");
  const made = [];
  const el = (tag) => {
    const listeners = {};
    return { tag, style: {}, listeners, addEventListener(t, f) { (listeners[t] ??= []).push(f); }, click() { this.clicked = true; for (const f of listeners.click ?? []) f(); }, remove() { this.removed = true; } };
  };
  const doc = { body: { appendChild: (a) => made.push(a) }, createElement: el };
  const blobs = [];
  const origCreate = URL.createObjectURL;
  URL.createObjectURL = (b) => { blobs.push(b); return "blob:test"; };
  let dismissed = false;
  try {
    const button = downloadButton("/course/hw1/page.html", enc("<script>alert(1)</script>"), doc, () => { dismissed = true; });
    ok(button.tag === "button" && button.textContent === "Download your version of page.html", `a refused draft is offered as a button (${button.textContent})`);
    ok(blobs.length === 0 && made.length === 0, "…and nothing is downloaded without the person's click");
    button.click();
  } finally {
    URL.createObjectURL = origCreate;
  }
  const a = made[0];
  ok(blobs[0]?.type === "application/octet-stream", `on the click, an HTML draft's bytes go out as application/octet-stream (${blobs[0]?.type})`);
  ok(a?.tag === "a" && a.download === "page.html" && a.href === "blob:test" && a.clicked && a.removed && dismissed, "…through an anchor with the download attribute, clicked, removed, the offer dismissed");
  ok(!("target" in a) && !("location" in doc), "…never opened in a window or navigated to");
}

// 3. One replay across tabs: two pages attach at once; the draft is created once, and nobody is offered a download
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  await store.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/two.txt", p: "/course/hw1/two.txt", bytes: enc("once"), base: null, at: Date.now() });
  const create = fs.create.bind(fs);
  let creates = 0;
  fs.create = async (p, b) => { creates++; await sleep(30); return create(p, b); };
  const locks = fakeLocks();
  const t1 = attachWith(fs, store, { locks });
  const t2 = attachWith(fs, store, { locks });
  await Promise.all([t1.a.replayed, t2.a.replayed]);
  ok(creates === 1 && dec(fs.get("/course/hw1/two.txt")) === "once", `two tabs at once: the draft is pushed once (${creates} creates)`);
  ok(t1.events.lost.length + t2.events.lost.length === 0 && t1.events.failed.length + t2.events.failed.length === 0, "…no spurious conflict, nothing offered");
  ok(store.all().length === 0, "…and the draft is gone");
}

// 3b. A tab whose own write is pending holds its lock: another tab attaching waits instead of replaying it, and takes it
//     over when that tab goes (its lock with it)
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  const locks = fakeLocks();
  await store.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/live.txt", p: "/course/hw1/live.txt", bytes: enc("unsaved"), base: null, at: Date.now(), id: "tab1" });
  const release = holdDraftLock(["P1", "A1", "/course/hw1/live.txt"], locks);
  const t2 = attachWith(fs, store, { locks });
  await sleep(60);
  ok(fs.get("/course/hw1/live.txt") === undefined && store.all().length === 1, "a draft another tab is still saving (its lock held): not replayed here meanwhile");
  release();
  await t2.a.replayed;
  ok(dec(fs.get("/course/hw1/live.txt") ?? enc("")) === "unsaved" && store.all().length === 0, "…and once that tab goes (its lock released), this tab takes it over and saves it");
}

// 3c. Without Web Locks two tabs may both replay one draft: the second finds those very bytes there and counts them
//     saved (no conflict said, nothing offered); so does a page whose create landed before it could drop the draft
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  await store.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/dup.txt", p: "/course/hw1/dup.txt", bytes: enc("same"), base: null, at: Date.now(), id: "d" });
  const create = fs.create.bind(fs);
  let creates = 0;
  fs.create = async (p, b) => { creates++; await sleep(20); return create(p, b); };
  const t1 = attachWith(fs, store, { locks: undefined });
  const t2 = attachWith(fs, store, { locks: undefined });
  await Promise.all([t1.a.replayed, t2.a.replayed]);
  ok(dec(fs.get("/course/hw1/dup.txt")) === "same" && store.all().length === 0, `no Web Locks, two tabs: the draft saved once and gone (${creates} create attempts)`);
  ok(t1.events.lost.length + t2.events.lost.length === 0 && t1.events.failed.length + t2.events.failed.length === 0, "…the second attempt finds the same bytes there: saved, no conflict said, nothing offered");

  const fs2 = new FakeFileSync();
  fs2.put("/course/hw1/landed.txt", "already");
  const s2 = memoryDrafts();
  await s2.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/landed.txt", p: "/course/hw1/landed.txt", bytes: enc("already"), base: null, at: Date.now(), id: "e" });
  const r = attachWith(fs2, s2);
  await r.a.replayed;
  ok(s2.all().length === 0 && r.events.lost.length === 0 && r.events.failed.length === 0 && r.events.wrote.includes("/course/hw1/landed.txt"), "a draft whose create landed before its page could drop it: the next page clears it as saved, offering nothing");
}

// 3d. One file the project asks to wait for holds up no other draft
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  for (const n of ["a", "b"]) await store.put({ projectId: "P1", accountId: "A1", path: `/course/hw1/${n}.txt`, p: `/course/hw1/${n}.txt`, bytes: enc(n), base: null, at: Date.now(), id: n });
  const create = fs.create.bind(fs);
  let paused = true, triesA = 0;
  fs.create = async (p, b) => {
    if (p.endsWith("a.txt") && paused) { triesA++; throw { code: "RATE_LIMITED", retryMs: 50 }; }
    return create(p, b);
  };
  const t = attachWith(fs, store);
  ok(await until(() => fs.get("/course/hw1/b.txt") !== undefined), "a paused file (rate-limited) doesn't hold up another draft: it is saved meanwhile");
  ok(triesA >= 1 && fs.get("/course/hw1/a.txt") === undefined, `…while the paused one is still being tried (${triesA} attempts)`);
  paused = false;
  await t.a.replayed;
  ok(dec(fs.get("/course/hw1/a.txt") ?? enc("")) === "a" && store.all().length === 0, "…and saved once the project takes it");
}

// 3e. An older push landing doesn't remove a newer draft another tab kept at the same path since
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  const create = fs.create.bind(fs);
  let releaseOld, releaseNew;
  const oldHeld = new Promise((r) => (releaseOld = r)), newHeld = new Promise((r) => (releaseNew = r));
  fs.create = async (p, b) => { await (dec(b) === "old!" ? oldHeld : newHeld); return create(p, b); };
  const locks = fakeLocks();
  const tA = attachWith(fs, store, { locks }), tB = attachWith(fs, store, { locks });
  await Promise.all([tA.a.replayed, tB.a.replayed]);
  await tA.writeText("/course/hw1/race.txt", "old!");
  const settledA = tA.a.settle();
  await tB.writeText("/course/hw1/race.txt", "new!");
  ok(await until(() => dec(store.all()[0]?.bytes ?? enc("")) === "new!"), "another tab's newer write at the same path is kept, replacing the older draft");
  releaseOld();
  await settledA;
  await sleep(20);
  ok(store.all().length === 1 && dec(store.all()[0].bytes) === "new!", "…and the older write's push landing doesn't remove it: the newer draft stays for its replay");
  releaseNew();
  await tB.a.settle();
}

// 3f. A write is answered only once it is kept (a page closed right after loses none of it)
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const inner = memoryDrafts();
  let releasePut;
  const putHeld = new Promise((r) => (releasePut = r));
  const store = { ...inner, put: async (d) => { await putHeld; return inner.put(d); }, all: inner.all };
  const { a, writeText } = attachWith(fs, store);
  await a.replayed;
  let answered = false;
  const w = writeText("/course/hw1/acked.txt", "durable").then((r) => { answered = true; return r; });
  await sleep(100);
  ok(!answered, "a write isn't answered to Python while this browser hasn't kept it yet");
  releasePut();
  await w;
  ok(answered && inner.all().length === 1 && dec(inner.all()[0].bytes) === "durable", "…and is answered once it is kept");
  await a.settle();
}

// 4. A store that can't keep a write: said, and the write stays pending here (the page still asks before it is left)
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  store.failPut = true;
  let release;
  const held = new Promise((r) => (release = r));
  const create = fs.create.bind(fs);
  fs.create = async (p, b) => { await held; return create(p, b); };
  const { a, events, writeText } = attachWith(fs, store);
  await a.replayed;
  await writeText("/course/hw1/k.txt", "kept here");
  ok(await until(() => events.unkept.includes("/course/hw1/k.txt")), "a write the browser couldn't keep: said (for the status line)");
  ok(events.pending.at(-1) === 1, "…and still pending in the page, which asks before it is left");
  release();
  await a.settle();
  ok(dec(fs.get("/course/hw1/k.txt")) === "kept here", "…and saved once the project takes it");

  // no IndexedDB (the page's store in memory): each write said as not kept
  const fs2 = new FakeFileSync();
  fs2.addFolder("/course/hw1");
  const r2 = attachWith(fs2, memoryDrafts({ durable: false }));
  await r2.a.replayed;
  await r2.writeText("/course/hw1/m.txt", "x");
  ok(await until(() => r2.events.unkept.includes("/course/hw1/m.txt")), "no IndexedDB in this browser: a write is said as not kept here");
  await r2.a.settle();

  // a store that fails only after the project has the write: not said as pending (it is saved)
  const fs3 = new FakeFileSync();
  fs3.addFolder("/course/hw1");
  const inner = memoryDrafts();
  let failNow;
  const failing = new Promise((r) => (failNow = r));
  const late = { ...inner, put: async () => { await failing; return false; } };
  const r3 = attachWith(fs3, late);
  await r3.a.replayed;
  await r3.writeText("/course/hw1/late.txt", "saved");
  await r3.a.settle();
  ok(dec(fs3.get("/course/hw1/late.txt") ?? enc("")) === "saved", "(a write the project took while this browser was still keeping it)");
  failNow();
  await sleep(20);
  ok(r3.events.unkept.length === 0, "…a late failure to keep it isn't said: it is in the project");
}

// 5. Sign-out and expiry: the account's drafts of every project removed; another account's kept; drafts from before
//    the last sign-out (a tab closed then) dropped, not replayed; old drafts of any account removed at each load
{
  const store = memoryDrafts();
  const now = Date.now();
  const d = (projectId, accountId, path, at = now) => store.put({ projectId, accountId, path, p: path, bytes: enc("z"), base: null, at });
  await d("P1", "A1", "/course/hw1/a"); await d("P2", "A1", "/course/hw1/b"); await d("P1", "A2", "/course/hw1/c");
  await clearDrafts(null, "A1", store);
  ok(store.all().length === 1 && store.all()[0].accountId === "A2", "sign-out removes the account's drafts of every project, and no one else's");
  await d("P1", "A1", "/course/hw1/late-put");
  ok(!store.all().some((x) => x.path === "/course/hw1/late-put"), "a write kept after the sign-out began (still queued): not kept");
  resetSignOut();

  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const s2 = memoryDrafts();
  await s2.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/before.txt", p: "/course/hw1/before.txt", bytes: enc("b"), base: null, at: now - 1000 });
  await s2.put({ projectId: "P9", accountId: "A7", path: "/course/hw1/old.txt", p: "/course/hw1/old.txt", bytes: enc("o"), base: null, at: now - MAX_AGE_MS - 1 });
  const asked = [];
  const r = attachWith(fs, s2, { signedOutAt: (pid) => { asked.push(pid); return pid === "P1" ? now - 500 : 0; }, now: () => now });
  await r.a.replayed;
  ok(fs.get("/course/hw1/before.txt") === undefined && !s2.all().some((x) => x.path === "/course/hw1/before.txt"), "a draft from before the account's last sign-out: dropped, not replayed");
  ok(!s2.all().some((x) => x.accountId === "A7"), "a draft older than 7 days, of any account: removed at load");
  ok(JSON.stringify(asked) === JSON.stringify(["P1"]), `the last sign-out asked for this project (${JSON.stringify(asked)})`);
}

// 6. The page: a project notebook opened from cocalc.ai writes (and replays) in its own folder, not the project's top
{
  const src = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  ok(/const at = typeof owner === "string" && owner\.startsWith\("cocalc:"\) \? "\/" \+ owner\.slice\("cocalc:"\.length\)/.test(src) && /folder = at \? at\.slice\(0, at\.lastIndexOf\("\/"\)\) \|\| "\/" : "\/";/.test(src), "a cocalc.ai project's notebook: its folder in the project is its working folder and the only one it writes in");
  ok(/signedOutAt: \(pid\) => Number\(globalThis\.__sagebrushProject\?\.signedOutAt\?\.\(pid\)\)/.test(src), "the page asks the session for the project's own last sign-out");
}

// 7. The bytes this page kept, its later write not kept: the older draft removed (never replayed over what was saved)
{
  const fs = new FakeFileSync();
  fs.put("/course/hw1/f.txt", "0");
  const store = memoryDrafts();
  let release;
  const held = new Promise((r) => (release = r));
  const wiu = fs.writeIfUnchanged.bind(fs);
  fs.writeIfUnchanged = async (...x) => { await held; return wiu(...x); };
  const t = attachWith(fs, store);
  await t.a.replayed;
  await t.writeText("/course/hw1/f.txt", "A");
  ok(await until(() => dec(store.all()[0]?.bytes ?? enc("")) === "A"), "(the first write kept)");
  store.failPut = true;
  await t.writeText("/course/hw1/f.txt", "0");
  release();
  await t.a.settle();
  await sleep(20);
  ok(dec(fs.get("/course/hw1/f.txt")) === "0" && store.all().length === 0, `a later write not kept, then saved: the older kept bytes are gone, not replayed over it (${store.all().map((d) => dec(d.bytes))})`);
}

// 8. Neither kept here nor in the project: said so, never as "kept in this browser"
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  fs.create = async () => { throw { code: "OFFLINE" }; };
  const store = memoryDrafts();
  store.failPut = true;
  const t = attachWith(fs, store);
  await t.a.replayed;
  await t.writeText("/course/hw1/n.txt", "nowhere");
  await t.a.settle();
  ok(t.events.unkept.includes("/course/hw1/n.txt") && t.events.failed.length === 1 && !/kept in this browser/.test(t.events.failed[0][1]), `a write this browser couldn't keep, which the project can't take now: said as not saved, not as kept (${t.events.failed[0]?.[1]})`);

  // a put that doesn't finish while the project asks to wait: said once the write is answered
  const fs2 = new FakeFileSync();
  fs2.addFolder("/course/hw1");
  const create2 = fs2.create.bind(fs2);
  let paused = true;
  fs2.create = async (p, b) => { if (paused) throw { code: "RATE_LIMITED", retryMs: 50 }; return create2(p, b); };
  const inner = memoryDrafts();
  const stuck = { ...inner, put: () => new Promise(() => {}), all: inner.all };
  const t2 = attachWith(fs2, stuck);
  await t2.a.replayed;
  await t2.writeText("/course/hw1/slow.txt", "abcdef");
  ok(t2.events.unkept.includes("/course/hw1/slow.txt"), "a write answered before this browser could keep it (storage stuck, the project asking to wait): said as not kept");
  paused = false;
  await t2.a.settle();
}

// 9. A Python read of a kept draft's path waits for its replay: appending to it keeps the draft's bytes
{
  const fs = new FakeFileSync();
  fs.put("/course/hw1/log.txt", "0");
  const base = (await fs.read("course/hw1/log.txt")).sha256;
  const inner = memoryDrafts();
  await inner.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/log.txt", p: "/course/hw1/log.txt", bytes: enc("0A"), base, at: Date.now(), id: "k" });
  let listGo;
  const listHeld = new Promise((r) => (listGo = r));
  const store = { ...inner, list: async (...x) => { await listHeld; return inner.list(...x); }, all: inner.all };
  const t = attachWith(fs, store);
  const seen = t.readText("/course/hw1/log.txt");
  await sleep(30);
  listGo();
  const before = await seen;
  await t.writeText("/course/hw1/log.txt", before + "B");
  await t.a.settle();
  ok(before === "0A" && dec(fs.get("/course/hw1/log.txt")) === "0AB", `a read while the page's drafts are still being listed sees the replayed draft (${before}), so an append keeps it (${dec(fs.get("/course/hw1/log.txt"))})`);
}

// 10. A sign-out seen while a replay waits for its lock: the draft dropped, not pushed; one under way when the page
//     signs out offers nothing
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  const locks = fakeLocks();
  const t0 = Date.now();
  await store.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/w.txt", p: "/course/hw1/w.txt", bytes: enc("stale"), base: null, at: t0, id: "w" });
  let out = 0;
  const release = holdDraftLock(["P1", "A1", "/course/hw1/w.txt"], locks);
  const t = attachWith(fs, store, { locks, signedOutAt: () => out });
  await sleep(30);
  out = t0 + 1;
  release();
  await t.a.replayed;
  ok(fs.get("/course/hw1/w.txt") === undefined && store.all().length === 0, "a sign-out that came while the replay waited for its lock: the draft dropped, never pushed");

  const fs2 = new FakeFileSync();
  fs2.addFolder("/course/hw1");
  let go;
  const gate = new Promise((r) => (go = r));
  fs2.create = async () => { await gate; throw { code: "BAD_PATH" }; };
  const s2 = memoryDrafts();
  await s2.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/x.txt", p: "/course/hw1/x.txt", bytes: enc("secret"), base: null, at: Date.now(), id: "x" });
  const t2 = attachWith(fs2, s2);
  await sleep(30);
  await clearDrafts(null, "A1", s2);
  go();
  await t2.a.replayed;
  ok(isSigningOut() && t2.events.lost.length === 0, "a replay refused after this page signed out: nothing offered (no bytes of the account left on the page)");
  resetSignOut();
}

// 11. A page rebasing its newer write after its older push lands never overwrites the draft another tab kept since
{
  const fs = new FakeFileSync();
  fs.addFolder("/course/hw1");
  const store = memoryDrafts();
  const locks = fakeLocks();
  const create = fs.create.bind(fs);
  let releaseA1, a1Started = false;
  const a1Held = new Promise((r) => (releaseA1 = r));
  fs.create = async (p, b) => {
    const t = dec(b);
    if (t === "A1") { a1Started = true; await a1Held; return create(p, b); }
    if (t === "B") throw { code: "OFFLINE" };
    return create(p, b);
  };
  const tA = attachWith(fs, store, { locks }), tB = attachWith(fs, store, { locks });
  await Promise.all([tA.a.replayed, tB.a.replayed]);
  await tA.writeText("/course/hw1/f.txt", "A1");
  const settledA = tA.a.settle();
  ok(await until(() => a1Started), "(tab A's first push under way)");
  await tA.writeText("/course/hw1/f.txt", "A2");
  await tB.writeText("/course/hw1/f.txt", "B");
  ok(await until(() => dec(store.all()[0]?.bytes ?? enc("")) === "B"), "(tab B's acknowledged write kept)");
  await tB.a.settle();
  releaseA1();
  await settledA;
  await sleep(30);
  ok(store.all().length === 1 && dec(store.all()[0].bytes) === "B", `tab A's older push landing doesn't rebase its newer write over tab B's kept draft (${store.all().map((d) => dec(d.bytes))})`);
}

// 12. A rename onto a path whose kept draft is being replayed waits for that replay
{
  const fs = new FakeFileSync();
  fs.put("/course/hw1/source.txt", "source");
  const store = memoryDrafts();
  const locks = fakeLocks();
  await store.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/target.txt", p: "/course/hw1/target.txt", bytes: enc("draft"), base: null, at: Date.now(), id: "t" });
  const release = holdDraftLock(["P1", "A1", "/course/hw1/target.txt"], locks);
  const r = requester();
  const a = attachProjectFiles(r.w, { files: fs, gen: 1, folder: "/course/hw1", drafts: { store, projectId: "P1", accountId: "A1", locks } });
  let done = null;
  const renamed = r.ask(a, { op: "rename", args: { from: "/course/hw1/source.txt", to: "/course/hw1/target.txt" } }).then((m) => (done = m));
  await sleep(80);
  ok(done === null && dec(fs.get("/course/hw1/source.txt") ?? enc("")) === "source", "a rename onto a path whose kept draft is being replayed: not done meanwhile");
  release();
  await renamed;
  await a.replayed;
  ok(dec(fs.get("/course/hw1/target.txt") ?? enc("")) === "draft" && dec(fs.get("/course/hw1/source.txt") ?? enc("")) === "source" && store.all().length === 0, "…the replay saves the draft first, and the rename finds the path taken: both files kept");
}

// 11. A stored draft is never dropped unless replayed or offered, whatever the order of the page's scan and a write:
//     scan first, the append keeps the draft's bytes; write first (the scan held past the gate), the draft is offered
for (const order of ["scan first", "write first"]) {
  const fs = new FakeFileSync();
  fs.put("/course/hw1/log.txt", "0");
  const base = (await fs.read("course/hw1/log.txt")).sha256;
  const inner = memoryDrafts();
  await inner.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/log.txt", p: "/course/hw1/log.txt", bytes: enc("0A"), base, at: Date.now(), id: "older-page" });
  let listGo;
  const listHeld = new Promise((r) => (listGo = r));
  const store = { ...inner, list: async (...x) => { await listHeld; return inner.list(...x); }, all: inner.all };
  const t = attachWith(fs, store);
  if (order === "scan first") listGo();
  const seen = await t.readText("/course/hw1/log.txt");
  await t.writeText("/course/hw1/log.txt", seen + "B");
  listGo();
  await t.a.replayed;
  await t.a.settle();
  await sleep(20);
  const saved = dec(fs.get("/course/hw1/log.txt"));
  const offered = t.events.lost.map(([, b]) => b);
  ok(saved === "0AB" || offered.includes("0A"), `${order}: the stored draft is kept in what's saved or offered, never dropped unseen (saved ${saved}, offered ${JSON.stringify(offered)})`);
  if (order === "scan first") ok(saved === "0AB" && offered.length === 0, "…scan first: the append keeps the draft's bytes, nothing offered");
}

// 12. A replay the project couldn't take (a lapsed sign-in), then a write to that path after reconnecting in place:
//     the kept draft is offered, not erased under the new write
{
  const fs = new FakeFileSync();
  fs.put("/course/hw1/log.txt", "0");
  const base = (await fs.read("course/hw1/log.txt")).sha256;
  const wiu = fs.writeIfUnchanged.bind(fs);
  let lapsed = true;
  fs.writeIfUnchanged = async (...x) => { if (lapsed) throw { code: "AUTH_LAPSED", reason: "SID_DEAD" }; return wiu(...x); };
  const store = memoryDrafts();
  await store.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/log.txt", p: "/course/hw1/log.txt", bytes: enc("0A"), base, at: Date.now(), id: "older-page" });
  const t = attachWith(fs, store);
  await t.a.replayed;
  ok(store.all().length === 1 && t.events.lost.length === 0, "(a replay refused as lapsed: the draft kept, nothing offered yet)");
  lapsed = false;
  const seen = await t.readText("/course/hw1/log.txt");
  await t.writeText("/course/hw1/log.txt", seen + "B");
  await t.a.settle();
  await sleep(20);
  ok(JSON.stringify(t.events.lost.map(([, b]) => b)) === JSON.stringify(["0A"]), `…a write over its path after reconnecting offers the kept draft's bytes (offered ${JSON.stringify(t.events.lost.map(([, b]) => b))}, saved ${dec(fs.get("/course/hw1/log.txt"))})`);
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
