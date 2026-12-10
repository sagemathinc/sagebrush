// ci: web-runner order=162 runner=bun
// A notebook's project writes kept in this browser until they are in the project (web/project/drafts.ts), and pushed
// again by the next page (web/project/notebook-files.ts attachProjectFiles): kept as they change and dropped once in the
// project; replayed only for the live account, through the server's checks; a refused one offered as a download (never
// rendered); one replay across tabs (a lock); a store that can't keep one said, the write still pending here; sign-out
// and expiry.
//   bun web/project/test-project-drafts.mjs
import { FakeFileSync } from "./file-sync.ts";
import { attachProjectFiles } from "./notebook-files.ts";
import { memoryDrafts, clearDrafts, resetSignOut, safeBasename, downloadButton, withDraftLock, MAX_AGE_MS } from "./drafts.ts";

let failures = 0;
const ok = (c, msg) => {
  console.log((c ? "ok   " : "FAIL ") + msg);
  if (!c) failures++;
};
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 2000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(5)) if (await f()) return true; return false; };

// A lock manager as the browser's (Web Locks, ifAvailable), shared by the "tabs" of one test
function fakeLocks() {
  const held = new Set();
  return {
    held,
    async request(name, opts, cb) {
      if (held.has(name)) return cb(null);
      held.add(name);
      try { return await cb({ name }); } finally { held.delete(name); }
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
    drafts: { store, projectId: o.projectId ?? "P1", accountId: o.accountId ?? "A1", signedOutAt: o.signedOutAt, now: o.now, locks: o.locks ?? fakeLocks() },
  });
  const writeText = async (path, text) => {
    const op = await r.ask(a, { op: "openw", args: { path, create: true, trunc: true, excl: false } });
    const o2 = JSON.parse(dec(op.bytes));
    const b = enc(text);
    return r.ask(a, { op: "write", args: { path, fid: o2.fid, mode: "at", rev: o2.rev, pos: 0 }, length: b.length }, b);
  };
  return { a, events, writeText };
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

  // a refusal for good (the account no longer allowed to write: the service refuses): dropped and said
  const fs3 = new FakeFileSync();
  fs3.addFolder("/course/hw1");
  fs3.create = async () => { throw { code: "AUTH_LAPSED" }; };
  const store3 = memoryDrafts();
  await store3.put({ projectId: "P1", accountId: "A1", path: "/course/hw1/g.txt", p: "/course/hw1/g.txt", bytes: enc("x"), base: null, at: now });
  const r3 = attachWith(fs3, store3);
  await r3.a.replayed;
  ok(store3.all().length === 0 && r3.events.lost.length === 1 && r3.events.failed.length === 1, "a replay the server refuses (no longer authorized): dropped, said, bytes offered");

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
  // (the lock itself: a second holder at the same time is refused)
  let inner = null;
  await withDraftLock(["P", "A", "/x"], async () => { inner = await withDraftLock(["P", "A", "/x"], async () => {}, locks); }, locks);
  ok(inner === false, "a draft's lock held: another tab's attempt doesn't run");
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
  const r = attachWith(fs, s2, { signedOutAt: () => now - 500, now: () => now });
  await r.a.replayed;
  ok(fs.get("/course/hw1/before.txt") === undefined && !s2.all().some((x) => x.path === "/course/hw1/before.txt"), "a draft from before the account's last sign-out: dropped, not replayed");
  ok(!s2.all().some((x) => x.accountId === "A7"), "a draft older than 7 days, of any account: removed at load");
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
