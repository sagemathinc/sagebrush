// ci: web-runner order=474 runner=bun
// The per-project CoCalc entry's boot (web/cocalc/entry-boot.js), end to end against fakes: the real session
// (web/cocalc/session.js) with a fake hub and a fake host connection over a fake project (web/cocalc/fake-session.js),
// the real store (web/cocalc/store.js), the real trust bar on a tiny fake DOM, and the page's open standing in as the
// notebook's attach. Off the entry nothing happens; on it the landing fragment goes before anything else, the
// session's file opens read-only through its store, the trust bar names the project, and a failure is said, not thrown.
// And index.html wires it: started before the page reads location.hash, cocalcBlobs given to the notebook, the entry's
// branch before the page's own first notebook, and no share-link handling on the entry.
//   bun web/cocalc/test-entry-boot.mjs
import { readFileSync } from "node:fs";
import { COCALC_HUB, ENTRY_WRITES, finishCocalcEntry, sharedStorage, startCocalcEntry, tabStorage } from "./entry-boot.js";
import { connect as noConnect } from "./connect.js";
import { fakeSession } from "./fake-session.js";
import { Drafts } from "./drafts.js";

let checks = 0;
const fails = [];
const ok = (c, what) => { checks++; if (!c) { fails.push(what); console.log("FAIL " + what); } else console.log("ok   " + what); };
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
setTimeout(() => { console.log(`TIMEOUT after ${checks} checks`); process.exit(1); }, 30_000).unref?.();

const PROJECT = "6a1d2c3b-0000-4000-8000-000000000001";
const NB = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "c1", cell_type: "markdown", source: "# Lab 1", metadata: {} }] });

// (a fake DOM: elements with children and textContent; innerHTML is a trap; the entry's meta when `entry`)
function fakeDoc(entry) {
  const mk = (tag) => {
    const el = { tag, children: [], textContent: "", parent: null, hidden: false, disabled: false, attrs: {},
      append(...cs) { for (const c of cs) { c.parent = el; el.children.push(c); } },
      remove() { if (el.parent) el.parent.children = el.parent.children.filter((c) => c !== el); el.parent = null; },
      setAttribute(k, v) { el.attrs[k] = v; } };
    Object.defineProperty(el, "innerHTML", { set() { throw new Error("innerHTML used"); }, get() { return ""; } });
    return el;
  };
  return { createElement: mk, querySelector: (sel) => (entry && sel === 'meta[name="sagebrush-entry"][content="cocalc"]' ? {} : null) };
}
const all = (el) => [el, ...el.children.flatMap(all)];

// (a window: the hub answers the exchange; the host's connection is the project's files in the wire's shapes)
function fakeWin({ hash = `#code=C1&project=${PROJECT}&path=hw%2Flab1.ipynb`, exchange = null, write = false, path = "hw/lab1.ipynb" } = {}) {
  const project = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
  const w = { log: [], storage: new Map(), project, connects: [] };
  w.location = { hash, pathname: "/", search: "" };
  w.history = { replaceState: (_s, _t, url) => { w.log.push("replaceState"); w.location.hash = ""; } };
  w.sessionStorage = { getItem: (k) => w.storage.get(k) ?? null, setItem: (k, v) => w.storage.set(k, v), removeItem: (k) => w.storage.delete(k) };
  w.fetch = async (url) => {
    w.log.push(`fetch ${new URL(url).pathname}`);
    if (exchange) return { ok: false, status: exchange.status, json: async () => exchange.body };
    return { ok: true, status: 200, json: async () => ({ token: "tok-1", exp: Date.now() + 900_000, sid: "sid-1", project: { id: PROJECT, title: "Lab <1>" },
      account: { account_id: "a1", name: "Student" }, host: { id: "host-a", connect_url: "https://host-a.cocalc.ai" }, path, caps: { write } }) };
  };
  w.BroadcastChannel = class { constructor(n) { this.name = n; } postMessage() {} close() {} };
  w.open = () => null;
  // (files.project-<id> as connectProjectFiles gives it, over the fake project: list answers {entries})
  w.connect = ({ host, token, projectId }) => {
    w.connects.push({ host: host.id, token: token(), projectId });
    const f = project.files;
    return { close() {}, read: (p) => f.read(p), versions: (ps) => f.versions(ps), list: async (d) => ({ entries: await f.list(d) }),
      writeIfUnchanged: () => { throw Object.assign(new Error("read-only"), { code: "PROJECT_NOT_RESIDENT" }); } };
  };
  return w;
}

// #6243: a landing link pasted into the open entry tab (only the fragment changes) loads the page again, which reads the
// link as at any landing; other fragments and a re-auth's don't. With something to lose here, the page asks first
{
  const link = `#code=C2&project=${PROJECT}&path=hw%2Flab2.ipynb`, link3 = link.replace("C2", "C3");
  const page = async (o = {}) => {
    const w = fakeWin({ exchange: o.exchange, path: o.path }), t = new EventTarget(), cbs = [], doc = fakeDoc(true), root = doc.createElement("div");
    Object.assign(w, { reloads: 0, asks: [], answer: true, shown: true, flush: async () => {} });
    // (as the browser: a beforeunload listener that objects makes it ask, and here it is always cancelled)
    w.prompts = 0;
    w.dispatchEvent = (e) => t.dispatchEvent(e);
    w.location.reload = () => { if (t.dispatchEvent(new Event("beforeunload", { cancelable: true }))) w.reloads++; else w.prompts++; };
    w.confirm = (t) => { w.asks.push(t); return w.answer; };
    w.addEventListener = (ev, cb, how) => { if (ev === "hashchange") cbs.push(cb); else t.addEventListener(ev, cb, how); };
    w.go = (h) => { w.location.hash = h; return Promise.all(cbs.map((cb) => cb())); };
    const started = startCocalcEntry({ doc: fakeDoc(o.entry !== false), win: w, connect: w.connect });
    started?.ready.catch(() => {});
    if (o.open === false) return { w };
    const e = await finishCocalcEntry(started, { doc, root, shown: () => w.shown, other: () => !w.shown, flushWait: 20, flushEdits: () => w.flush(), open: async (store) => { await store.load(); } });
    return { w, e, root };
  };
  const ran = (e) => e.store.save({ name: "lab1", mode: "python", cells: [{ id: "c1", type: "code", code: "100+9", outputs: [{ output_type: "stream", name: "stdout", text: "109" }] }] }).catch(() => {});
  {
    const { w, e } = await page();
    for (const h of ["#section", "", `${link}&reauth=1`]) await w.go(h);
    ok(w.reloads === 0 && !w.asks.length, "#6243: no reload for a fragment that is no landing link, nor for a re-auth's");
    const fetched = w.log.length;
    await w.go(link);
    ok(w.reloads === 1 && !w.asks.length && w.location.hash === link && w.log.length === fetched, "#6243: a landing link, nothing to lose: one reload, the link left for it, nothing asked, no request made here");
    e.store.close();
  }
  for (const [what, set] of [["a cell run", async (w, e) => ran(e)], ["another notebook shown", async (w) => { w.shown = false; }],
    ["a flush that fails", async (w) => { w.flush = async () => { throw new Error("not saved"); }; }], ["a flush that never ends", async (w) => { w.flush = () => new Promise(() => {}); }]]) {
    const { w, e } = await page();
    await set(w, e);
    w.answer = false; await w.go(link);
    const stayed = w.reloads === 0 && w.asks.length === 1 && w.location.hash === "" && /isn't saved will be lost/.test(w.asks[0]);
    w.answer = true; await w.go(link);
    ok(stayed && w.reloads === 1 && w.asks.length === 2 && w.location.hash === link, `#6243: ${what}: asked; to stay, the link goes; else it is opened (${w.reloads} reloads, ${w.asks.length} asks)`);
    e.store.close();
  }
  {
    const { w, e } = await page();
    await ran(e);
    let release; w.flush = () => new Promise((r) => { release = r; });
    const first = w.go(link); await Promise.resolve(); await Promise.resolve();
    const free = release; w.flush = async () => {};
    await w.go(link3); free?.(); await first;
    ok(w.asks.length === 1 && w.reloads === 1 && w.location.hash === link3, `#6243: two links at once: asked once, the later one opened (${w.asks.length}, ${w.reloads})`);
    e.store.close();
  }
  {
    const { w, root } = await page();
    await all(root).find((x) => x.textContent === "Sign out of Sagebrush").onclick();
    await w.go(link);
    ok(w.reloads === 0 && !w.asks.length && w.location.hash === link, "#6243: signed out: the sign-out's own reload, once it has cleared this browser's copies, opens the link");
  }
  // (a link while the sign-out still saves: it waits for that; done, the sign-out's reload opens it, refused, it is opened)
  for (const refused of [false, true]) {
    const { w, e, root } = await page();
    let end; w.flush = () => new Promise((res, rej) => { end = refused ? () => rej(new Error("busy")) : res; });
    const out = all(root).find((x) => x.textContent === "Sign out of Sagebrush").onclick();
    for (let i = 0; i < 200 && !end; i++) await new Promise((r) => setTimeout(r, 5));
    w.flush = async () => {};
    const went = w.go(link); await new Promise((r) => setTimeout(r, 50));
    const during = w.reloads; end?.(); await out; await went;
    ok(!!end && during === 0 && w.reloads === (refused ? 1 : 0) && !w.asks.length && w.location.hash === link, `#6243: a link during a sign-out ${refused ? "then refused: opened after it" : "never ends it early"}: ` + JSON.stringify({ end: !!end, during, reloads: w.reloads }));
    e.store.close();
  }
  // (a notebook opened with File > New where the landing opened none)
  for (const [what, o] of [["an expired landing", { exchange: { status: 403, body: { error: "expired" } } }], ["a session naming no file", { path: "" }]]) {
    const { w } = await page(o);
    w.shown = false; w.answer = false; await w.go(link);
    const stayed = w.reloads === 0 && w.asks.length === 1 && w.location.hash === "";
    w.shown = true; await w.go(link);
    ok(stayed && w.reloads === 1 && w.asks.length === 1, `#6243: ${what}, then another notebook: asked; with none, opened at once: ` + JSON.stringify({ stayed, reloads: w.reloads, asks: w.asks.length }));
  }
  // (what the browser would ask about is asked here, once: accepted, it asks nothing more, so the link never stays)
  {
    const { w, e } = await page();
    w.addEventListener("beforeunload", (ev) => { ev.preventDefault(); ev.returnValue = ""; });
    w.answer = false; await w.go(link);
    const stayed = w.reloads === 0 && w.asks.length === 1 && w.location.hash === "";
    w.answer = true; await w.go(link);
    ok(stayed && w.reloads === 1 && w.prompts === 0 && w.asks.length === 2, "#6243: work the browser would ask about: the page asks instead, once: " + JSON.stringify({ stayed, reloads: w.reloads, prompts: w.prompts, asks: w.asks.length }));
    e.store.close();
  }
  {
    const { w } = await page({ open: false });
    await w.go(link);
    ok(w.reloads === 1, "#6243: a link pasted while the first notebook is still opening is opened too");
    const off = (await page({ open: false, entry: false })).w;
    await off.go(link);
    ok(off.reloads === 0, "#6243: off the entry, no such listener");
  }
}
// off the entry: nothing starts, nothing is read or removed
{
  const w = fakeWin();
  ok(startCocalcEntry({ doc: fakeDoc(false), win: w, connect: w.connect }) === null && w.log.length === 0 && w.location.hash.startsWith("#code="), "off the entry: no session, no request, the fragment untouched");
}

// on the entry: the fragment goes at once, the file opens read-only through its store, the trust bar names the project
{
  const w = fakeWin();
  const doc = fakeDoc(true);
  const entry = startCocalcEntry({ doc, win: w, connect: w.connect });
  ok(entry && entry.hub === COCALC_HUB && w.log[0] === "replaceState" && w.location.hash === "", "on the entry: the landing fragment removed synchronously, in startCocalcEntry, before the page reads location.hash");
  const opened = [];
  const root = doc.createElement("div"), statuses = [];
  const e = await finishCocalcEntry(entry, { doc, root, status: (t) => statuses.push(t), open: async (store, path) => { opened.push({ path, doc: await store.load(), state: store.state }); } });
  ok(w.log.includes("fetch /api/sagebrush/exchange") && w.connects[0]?.host === "host-a" && w.connects[0]?.projectId === PROJECT, "the code exchanged with the hub; the project's host connected", w.connects);
  ok(opened.length === 1 && opened[0].path === "hw/lab1.ipynb" && opened[0].doc?.cells?.[0]?.code === "# Lab 1", "the session's file opened through its store, its cells read from the project", opened[0]?.doc);
  ok(e.store.path === "hw/lab1.ipynb" && !w.project.calls.writeIfUnchanged && ["clean", "readOnly"].includes(opened[0].state), "opened as the store's document, nothing written to the project (milestone M1: the store never writes)", opened[0].state);
  const text = all(root).find((x) => x.tag === "span")?.textContent ?? "";
  ok(root.children[0]?.className === "sb-trust-bar" && text.includes("Files in CoCalc project Lab <1> · signed in as Student."), "the trust bar above the page, naming the project and account as text", text);
  ok(all(root).find((x) => x.tag === "a")?.href === `${COCALC_HUB}/projects/${PROJECT}/files/hw/lab1.ipynb` && statuses.length === 0, "Open in CoCalc goes to that file; nothing said in the status");
  e.store.close?.();
}

// a session with no file: the bar, and a status asking to open one from CoCalc
{
  const w = fakeWin({ hash: `#code=C2&project=${PROJECT}` });
  w.fetch = async () => ({ ok: true, status: 200, json: async () => ({ token: "t", exp: Date.now() + 900_000, sid: "s", project: { id: PROJECT, title: "Lab" }, account: { account_id: "a", name: "S" }, host: { id: "h", connect_url: "https://h.cocalc.ai" }, path: "" }) });
  const doc = fakeDoc(true), root = doc.createElement("div"), statuses = [];
  let opens = 0;
  const e = await finishCocalcEntry(startCocalcEntry({ doc, win: w, connect: w.connect }), { doc, root, status: (t) => statuses.push(t), open: async () => { opens++; } });
  ok(e.store === null && opens === 0 && root.children.length === 1 && /Open a notebook from CoCalc/.test(statuses[0] ?? ""), "no file named: nothing opened, the trust bar shown, the status says to open one from CoCalc");
}

// a refused exchange: said in the status as plain text, nothing opened, no bar
{
  const w = fakeWin({ exchange: { status: 401, body: { code: "CODE_INVALID", message: "code used" } } });
  const doc = fakeDoc(true), root = doc.createElement("div"), statuses = [];
  let opens = 0;
  const e = await finishCocalcEntry(startCocalcEntry({ doc, win: w, connect: w.connect }), { doc, root, status: (t) => statuses.push(t), open: async () => { opens++; } });
  ok(e.failed?.code === "AUTH_LAPSED" && opens === 0 && root.children.length === 0 && /^Couldn't open this from CoCalc: .*Open the notebook from CoCalc again\.$/.test(statuses[0] ?? ""), "a used code: said, nothing opened, no trust bar", statuses);
}

// a re-auth landing: its code handed to the waiting tab, nothing else
{
  const w = fakeWin({ hash: `#code=C3&project=${PROJECT}&reauth=1` });
  const doc = fakeDoc(true), root = doc.createElement("div");
  const e = await finishCocalcEntry(startCocalcEntry({ doc, win: w, connect: w.connect }), { doc, root, open: async () => {} });
  ok(e.handedOff === true && !w.log.some((x) => x.startsWith("fetch")) && root.children.length === 0, "a re-auth landing: handed off (the page closes it), no request, no bar");
}

// the default connection, until the conat client lands: every call refused OFFLINE, never hanging
{
  const c = noConnect({ host: { id: "h" }, token: () => "t", projectId: PROJECT });
  const r = await c.read("a").then(() => "read", (e) => e.code + ":" + e.reason);
  ok(r === "OFFLINE:NO_CONNECT" && typeof c.close === "function", "the default connect refuses OFFLINE (NO_CONNECT) until the conat client is swapped in");
  const w = fakeWin();
  const doc = fakeDoc(true), root = doc.createElement("div"), statuses = [];
  const e = await finishCocalcEntry(startCocalcEntry({ doc, win: w, connect: noConnect }), { doc, root, status: (t) => statuses.push(t), open: async (store) => { await store.load(); } });
  ok(e.store?.state === "refused" || e.store?.problem, "…and the entry with it opens to the store's refusal, not a hang", e.store?.state);
  e.store?.close?.();
}

// the review's findings (Codex round 1 at 3a10bdc7)
{
  // (1) read-only in M1: the store refuses a save as read-only, never reports it saved
  const w = fakeWin();
  const doc = fakeDoc(true), root = doc.createElement("div");
  const e = await finishCocalcEntry(startCocalcEntry({ doc, win: w, connect: w.connect }), { doc, root, open: async (store) => { await store.load(); } });
  const saved = await e.store.save({ name: "lab1", mode: "python", cells: [{ id: "c1", type: "code", code: "100+9" }] }).then(() => "saved", (x) => x.message);
  ok(ENTRY_WRITES === false && e.store.state === "readOnly" && saved === "not saved: read-only here" && !w.project.calls.writeIfUnchanged, `M1: the store sees a read-only session; a save is refused as read-only (${saved}), nothing written`);
  // (#6276: and says so before any edit, so the page locks the notebook's edits rather than take one it refuses)
  ok(e.store.runOnly === true, `M1: the store is run-only before anything is typed (${e.store.runOnly})`);
  e.store.close?.();
}
// #6318: the origin's shared storage, where a sign-out is recorded for the project's other tabs
{
  const m = new Map();
  const sh = sharedStorage({ localStorage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { if (k === "full") throw new Error("QuotaExceededError"); m.set(k, v); }, removeItem: (k) => m.delete(k) } });
  const wrote = sh.setItem("sb-cocalc-signed-out:p", "5"), refused = sh.setItem("full", "x");
  ok(sh.getItem("sb-cocalc-signed-out:p") === "5" && !m.has("full") && wrote === true && refused === false, "sharedStorage: localStorage, a write it refuses never thrown, and said (false), so a sign-out that can't be recorded signs every tab out");
  sh.removeItem("sb-cocalc-signed-out:p");
  ok(!m.has("sb-cocalc-signed-out:p"), "…and a record removed (room freed for the project-wide record)");
  ok(sharedStorage({ get localStorage() { throw Object.assign(new Error("denied"), { name: "SecurityError" }); } }) === null, "…null where the browser refuses it (the broadcast alone then reaches the open tabs)");
}
// the coordinator's narrow check at 899e9f23
{
  // (1) an edit refused as read-only, then Sign out: refused, the edit kept (still unsaved in the store), still signed in
  const w = fakeWin();
  const doc = fakeDoc(true), root = doc.createElement("div");
  let downloads = 0, signedOutCalls = 0;
  const e = await finishCocalcEntry(startCocalcEntry({ doc, win: w, connect: w.connect }), { doc, root, open: async (store) => { await store.load(); }, onDownload: () => downloads++, onSignedOut: () => signedOutCalls++ });
  const edit = { name: "lab1", mode: "python", cells: [{ id: "c1", type: "code", code: "100+9" }] };
  const refused = await e.store.save(edit).then(() => "saved", (x) => x.message);
  await all(root).find((x) => x.textContent === "Sign out of Sagebrush").onclick();
  const st = all(root).find((x) => x.className === "sb-trust-status").textContent;
  ok(refused === "not saved: read-only here" && /^Not signed out: this notebook has changes that can't be saved to CoCalc, because it is read-only here\. Download it to keep them, or sign out and discard them\. Nothing was cleared\./.test(st) && !e.session.lapsed && e.store.unsynced() && e.store.refusedDoc?.cells[0].code === "100+9" && !e.store.closed, `a refused edit, then Sign out: refused, the edit kept, still signed in, read-only said plainly (${st})`);
  const btn = (t) => all(root).find((x) => x.textContent === t);
  const dl = btn("Download this notebook"), discard = btn("Sign out and discard what isn't saved");
  ok(dl && !dl.hidden && discard && !discard.hidden, "…Download and Sign out and discard offered");
  // (this origin's drafts, in memory here (no IndexedDB in this test), as the bar finds them on the store: in place before the first click, so
  //  that click would sign out if it didn't only ask again)
  const m = new Map([["sb-cocalc-session", { at: 0 }]]);
  e.store.drafts = new Drafts({ kv: { get: async (k) => m.get(k), put: async (k, v) => void m.set(k, v), del: async (k) => void m.delete(k), keys: async (p) => [...m.keys()].filter((k) => k.startsWith(p)) }, project: PROJECT, path: "", tab: "" });
  dl.onclick();
  await discard.onclick();
  ok(downloads === 1 && !e.session.lapsed && e.store.unsynced() && signedOutCalls === 0 && m.has("sb-cocalc-session") && /^Click again/.test(discard.textContent), "…Download gives the page's copy; one click on discard changes nothing (asked again; the session marker still there)");
  await btn("Click again to discard: changes not saved to CoCalc are lost").onclick();
  const st2 = all(root).find((x) => x.className === "sb-trust-status").textContent;
  ok(/^Signed out of Sagebrush/.test(st2) && e.session.lapsed && !e.store.unsynced() && e.store.closed && signedOutCalls === 1, `…confirmed: signed out, the edit discarded, the store closed, the page told (${st2.slice(0, 60)})`);
}
{
  // (2) Sign out while the file is still being read: the read, when it comes, is discarded; nothing attached, no check
  // scheduled, nothing said over the bar's "signed out"
  const w = fakeWin();
  let release;
  const connect = w.connect;
  w.connect = (o) => { const c = connect(o); const read = c.read; c.read = (p) => new Promise((r) => (release = () => r(read(p)))); return c; };
  const doc = fakeDoc(true), root = doc.createElement("div"), statuses = [];
  let attached = null, store = null;
  const done = finishCocalcEntry(startCocalcEntry({ doc, win: w, connect: w.connect }), { doc, root, status: (t) => statuses.push(t), open: async (s) => { store = s; attached = await s.load(); } });
  for (let i = 0; i < 50 && !release; i++) await settle();
  await all(root).find((x) => x.textContent === "Sign out of Sagebrush").onclick();
  const signed = all(root).find((x) => x.className === "sb-trust-status").textContent;
  release();
  const e = await done;
  ok(/^Signed out of Sagebrush/.test(signed) && store?.closed && attached === null && statuses.length === 0 && e.bar && store.offs.length === 0 && store.timer === null, `signed out during the first read: the read discarded, nothing attached, no check scheduled, nothing said (${JSON.stringify({ signed: signed.slice(0, 40), attached, statuses })})`);
}
{
  // (3) the browser refusing storage: the fragment still goes first, and the session opens in this page's memory
  const w = fakeWin();
  Object.defineProperty(w, "sessionStorage", { get() { throw Object.assign(new Error("denied"), { name: "SecurityError" }); } });
  const doc = fakeDoc(true), root = doc.createElement("div");
  const entry = startCocalcEntry({ doc, win: w, connect: w.connect });
  ok(w.location.hash === "" && w.log[0] === "replaceState", "storage refused: the landing fragment still removed at once");
  const e = await finishCocalcEntry(entry, { doc, root, open: async (store) => { await store.load(); } });
  ok(e.session?.projectId === PROJECT && e.store?.path === "hw/lab1.ipynb", "…and the session opens in memory, the file read");
  const ts = tabStorage({ get sessionStorage() { throw new Error("denied"); } });
  ts.setItem("k", "v");
  ok(ts.getItem("k") === "v" && (ts.removeItem("k"), ts.getItem("k") === null), "tabStorage: this page's memory where sessionStorage is refused");
  // (Codex final round at 831e14c4) storage full: a renewal's larger value can't be kept; the older copy goes from the
  // tab's storage (a reload never reopens with it), the new one is kept in memory, and a sign-out's removal clears both
  const real = new Map([["sb-cocalc-session", "old-token"], ["other", "o"]]);
  const full = tabStorage({ sessionStorage: { getItem: (k) => real.get(k) ?? null, removeItem: (k) => real.delete(k), setItem: (k, v) => { if (v.length > 5) throw Object.assign(new Error("quota"), { name: "QuotaExceededError" }); real.set(k, v); } } });
  full.setItem("sb-cocalc-session", "new-longer-token");
  ok(!real.has("sb-cocalc-session") && full.getItem("sb-cocalc-session") === "new-longer-token" && full.getItem("other") === "o", "storage full: the stale copy removed from the tab's storage, the new one kept in memory, other keys still read");
  full.removeItem("sb-cocalc-session");
  ok(full.getItem("sb-cocalc-session") === null && !real.has("sb-cocalc-session"), "…and a sign-out's removal leaves no session anywhere");
  full.setItem("sb-cocalc-session", "short");
  ok(real.get("sb-cocalc-session") === "short" && full.getItem("sb-cocalc-session") === "short", "…and once it fits again, the tab's storage keeps it");
  e.store?.close?.();
}
{
  // (4) a file not read because the sign-in had lapsed is read again once reconnected
  const f = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
  f.fail("AUTH_LAPSED", { times: 1 });
  const doc = fakeDoc(true), root = doc.createElement("div");
  const opened = [];
  const entry = { hub: COCALC_HUB, ready: Promise.resolve({ files: f.files, session: Object.assign(Object.create(f.session), { path: "hw/lab1.ipynb" }) }) };
  const e = await finishCocalcEntry(entry, { doc, root, open: async (store) => { opened.push(await store.load()); } });
  ok(e.store.state === "refused" && opened.length === 1, "the first read refused (a lapsed sign-in): the store's refusal", e.store.state);
  f.emit("reconnected");
  for (let i = 0; i < 20 && opened.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  ok(opened.length === 2 && opened[1]?.cells?.[0]?.code === "# Lab 1", "reconnected: the file read again and shown", opened.length);
  e.store.close?.();
}
{
  // (#6279) an edit made while the file was refused is never replaced by the reconnect's read: kept, and said
  const f = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
  f.fail("AUTH_LAPSED", { times: 1 });
  const doc = fakeDoc(true), root = doc.createElement("div"), statuses = [];
  const opened = [];
  const note = { name: "lab1", mode: "python", cells: [{ id: "c1", type: "markdown", code: "# Lab 1" }, { id: "c2", type: "code", code: "# Keep this offline note" }] };
  let store = null, typed = null;
  const entry = { hub: COCALC_HUB, ready: Promise.resolve({ files: f.files, session: Object.assign(Object.create(f.session), { path: "hw/lab1.ipynb" }) }) };
  const e = await finishCocalcEntry(entry, { doc, root, status: (t) => statuses.push(t), open: async (s) => { store = s; opened.push(await s.load()); },
    flushEdits: () => typed ? store.save(typed) : undefined });
  ok(e.store.state === "refused" && opened.length === 1, "#6279: the first read refused (a lapsed sign-in)", e.store.state);
  // (typed in the editor, not yet autosaved: the reconnect's flush hands it to the store, which refuses and keeps it)
  typed = note;
  f.emit("reconnected");
  for (let i = 0; i < 20 && !statuses.length; i++) await new Promise((r) => setTimeout(r, 5));
  ok(opened.length === 1 && e.store.refusedDoc?.cells[1].code === "# Keep this offline note" && /^Reconnected, but this notebook wasn't read again from CoCalc: it has changes made here/.test(statuses[0] ?? ""),
    "…an edit made meanwhile: reconnected, the file not read over it, the edit kept, and the page says why", { opens: opened.length, statuses });
  // (once the edit is discarded, a later reconnect reads the file again)
  e.store.discardUnsaved(); typed = null;
  f.emit("reconnected");
  for (let i = 0; i < 20 && opened.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  ok(opened.length === 2 && opened[1]?.cells?.[0]?.code === "# Lab 1", "…with nothing unsaved, the next reconnect reads the file again", opened.length);
  e.store.close?.();
}
{
  // (#7736 review round 1) the retry's reads, as the page's open does them: a refused read, then the file
  const boot = async ({ shown = () => true, read = null, flushWait = undefined } = {}) => {
    const f = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
    f.fail("AUTH_LAPSED", { times: 1 });
    const doc = fakeDoc(true), root = doc.createElement("div");
    const t = { statuses: [], opened: [], locks: [], flushes: 0, typed: null, store: null };
    const entry = { hub: COCALC_HUB, ready: Promise.resolve({ files: f.files, session: Object.assign(Object.create(f.session), { path: "hw/lab1.ipynb" }) }) };
    t.e = await finishCocalcEntry(entry, { doc, root, status: (x) => t.statuses.push(x), shown, flushWait, lockEdits: (on) => t.locks.push(on),
      open: async (s) => { t.store = s; if (t.opened.length && read) await read(); t.opened.push({ doc: await s.load(), locked: t.locks.at(-1) === true }); },
      flushEdits: () => { t.flushes++; if (t.flush) return t.flush(); return t.typed ? t.store.save(t.typed) : undefined; } });
    t.f = f;
    t.wait = async (c) => { for (let i = 0; i < 40 && !c(); i++) await new Promise((r) => setTimeout(r, 5)); };
    return t;
  };
  const note = { name: "lab1", mode: "python", cells: [{ id: "c1", type: "code", code: "# Keep this offline note" }] };
  // (1) the retry's read held: the file is shown once it comes back. Nothing typed meanwhile is replaced, by #13713's
  //     loadGuard (checked after the read), not by an edit lock: the lock is never taken
  {
    let release;
    const t = await boot({ read: () => new Promise((r) => (release = r)) });
    t.f.emit("reconnected");
    await t.wait(() => release);
    // (the edit lock is never taken (#13713's design: a lock undid a quarantine's read-only state, and a refused sign-out
    //  left the editor locked): what is typed during the read is kept by the store's loadGuard, a row below)
    const lockedDuringRead = t.locks.length === 0;
    release();
    await t.wait(() => t.opened.length === 2);
    await t.wait(() => t.locks.length === 2);
    ok(lockedDuringRead && t.opened.length === 2 && !t.opened[1].locked && t.opened[1].doc?.cells?.[0]?.code === "# Lab 1" && t.locks.length === 0 && t.statuses.length === 0,
      "#7736 (1): the retry's read, held: the file then shown, nothing said, the edit lock never touched", t.locks);
    t.e.store.close?.();
  }
  {
    // (…and a retry whose read fails unlocks the editor again)
    const t = await boot({ read: async () => { throw new Error("gone again"); } });
    t.f.emit("reconnected");
    await t.wait(() => t.locks.length === 2);
    ok(t.locks.length === 0, "#7736 (1): a retry that fails: the edit lock never touched", t.locks);
    t.e.store.close?.();
  }
  // (2) an edit undone again (the editor as the refusal showed it, autosaved and refused): nothing held, the file read
  {
    const t = await boot();
    await t.e.store.save(note).catch(() => {});
    t.typed = JSON.parse(JSON.stringify(t.opened[0].doc));
    t.f.emit("reconnected");
    await t.wait(() => t.opened.length === 2);
    ok(t.opened.length === 2 && t.opened[1].doc?.cells?.[0]?.code === "# Lab 1" && t.statuses.length === 0 && !t.e.store.refusedDoc,
      "#7736 (2): an edit deleted again (the editor back to the refusal shown): reconnect reads the file, nothing said", { opens: t.opened.length, statuses: t.statuses });
    t.e.store.close?.();
  }
  // (#7736 review round 2) only the title changed (autosaved and refused): an edit, kept, and said
  {
    const t = await boot();
    t.typed = { ...JSON.parse(JSON.stringify(t.opened[0].doc)), name: "My offline draft" };
    t.f.emit("reconnected");
    await t.wait(() => t.statuses.length);
    ok(t.opened.length === 1 && t.e.store.refusedDoc?.name === "My offline draft" && /^Reconnected, but this notebook wasn't read again/.test(t.statuses[0] ?? ""),
      "#7736 round 2 (2): a title changed only: the file not read over it, the title kept in the store, and said", { opens: t.opened.length, statuses: t.statuses });
    t.e.store.close?.();
  }
  // (3) another notebook shown (the edit kept as its own copy when it was left): nothing read over it, nothing said
  //     (the page's line naming the copy stays), no flush or lock of the other notebook
  {
    const t = await boot({ shown: () => false });
    await t.e.store.save(note).catch(() => {});
    t.f.emit("reconnected");
    await t.wait(() => false);
    ok(t.opened.length === 1 && t.statuses.length === 0 && t.flushes === 0 && t.locks.length === 0 && t.e.store.refusedDoc?.cells[0].code === "# Keep this offline note",
      "#7736 (3): another notebook shown: the file not read, nothing said, the other notebook neither flushed nor locked", { opens: t.opened.length, statuses: t.statuses, flushes: t.flushes, locks: t.locks });
    t.e.store.close?.();
  }
  // (4) the reconnect's flush doesn't settle in time, the newest document still queued behind an earlier save
  //     (noteQueued): discardUnsaved would drop it, so it is kept, the file not read over it, and said
  {
    const t = await boot({ flushWait: 20 });
    t.flush = () => { t.store.noteQueued(note); return new Promise(() => {}); };
    t.f.emit("reconnected");
    await t.wait(() => t.statuses.length);
    ok(t.opened.length === 1 && t.e.store.queuedDoc?.cells[0].code === "# Keep this offline note" && /^Reconnected, but this notebook wasn't read again/.test(t.statuses[0] ?? "") && t.locks.length === 0,
      "#7736 (4): a flush that times out with an edit queued: the file not read over it, the edit kept in the store, said, the edit lock never touched", { opens: t.opened.length, statuses: t.statuses, locks: t.locks });
    t.e.store.close?.();
  }
  // (5) a cell typed under the refusal shown (the document still holds the refusal's own cell, so it is never
  //     written): kept as the refused edit, the file not read over it, and said
  {
    const t = await boot();
    const shownDoc = JSON.parse(JSON.stringify(t.opened[0].doc));
    t.typed = { ...shownDoc, cells: [...shownDoc.cells, { id: "c9", type: "code", code: "x = 1  # typed while refused" }] };
    t.f.emit("reconnected");
    await t.wait(() => t.statuses.length);
    ok(t.opened.length === 1 && t.e.store.refusedDoc?.cells?.at(-1)?.code === "x = 1  # typed while refused" && /^Reconnected, but this notebook wasn't read again/.test(t.statuses[0] ?? ""),
      "#7736 (5): a cell typed under the refusal shown: kept, the file not read over it, and said", { opens: t.opened.length, statuses: t.statuses });
    t.e.store.close?.();
  }
}
{
  // (#6278) another notebook opened while the sign-in was being renewed (File → New): the reconnect leaves it shown
  const f = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
  f.fail("AUTH_LAPSED", { times: 1 });
  const doc = fakeDoc(true), root = doc.createElement("div");
  let current = null;
  const opens = [];
  const entry = { hub: COCALC_HUB, ready: Promise.resolve({ files: f.files, session: Object.assign(Object.create(f.session), { path: "hw/lab1.ipynb" }) }) };
  const e = await finishCocalcEntry(entry, { doc, root, shown: (path) => current === "cocalc:" + path,
    open: async (store, path, how) => { opens.push(how ?? null); current = "cocalc:" + path; await store.load(); } });
  ok(e.store.state === "refused" && current === "cocalc:hw/lab1.ipynb", "the first read refused (a lapsed sign-in), the project file shown", e.store.state);
  current = "browser:new-workspace-notebook";
  f.emit("reconnected");
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 5));
  ok(opens.length === 1 && current === "browser:new-workspace-notebook", "reconnected after File → New: the later notebook stays shown, the project file not reopened", { opens, current });
  // (still shown: reopened, and the page told it is a reopen, to check again holding its navigation lease)
  current = "cocalc:hw/lab1.ipynb";
  f.fail("AUTH_LAPSED", { times: 1 });
  await e.store.load().catch(() => {});
  f.emit("reconnected");
  for (let i = 0; i < 20 && opens.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  ok(opens.length === 2 && opens[1]?.reopen === true, "…while it is still shown, reconnected reopens it (as a reopen)", opens);
  e.store.close?.();
}
{
  // (#6278, with the page's notebook given, as index.html does: another notebook shown meanwhile (File → New) isn't taken
  //  for edits to the placeholder: nothing is reopened and nothing said about changes made here)
  const f = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
  f.fail("AUTH_LAPSED", { times: 1 });
  const doc = fakeDoc(true), root = doc.createElement("div");
  let current = null;
  const opened = [], statuses = [];
  const nb = { doc: null, snapshot() { return structuredClone(this.doc); } };
  const entry = { hub: COCALC_HUB, ready: Promise.resolve({ files: f.files, session: Object.assign(Object.create(f.session), { path: "hw/lab1.ipynb" }) }) };
  const e = await finishCocalcEntry(entry, { doc, root, notebook: nb, status: (t) => statuses.push(t), shown: (path) => current === "cocalc:" + path,
    open: async (store, path) => { current = "cocalc:" + path; const d = await store.load(); opened.push(d); nb.doc = structuredClone(d); } });
  current = "browser:new-workspace-notebook";
  nb.doc = { cells: [{ id: "a", type: "code", code: "" }] };
  f.emit("reconnected");
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 5));
  ok(opened.length === 1 && current === "browser:new-workspace-notebook" && !statuses.some((t) => /changes made here/.test(t)), "reconnected after File → New (the page's notebook given): the later notebook stays shown, nothing said about changes", { n: opened.length, current, statuses });
  e.store.close?.();
}
{
  // (#13713) a refused open: the placeholder is read again on reconnect only while it's unchanged. Anything typed there,
  // a rename or a cell added keeps the file from being read over it, and the page says why; the edit lock is never used
  const run = async (edit, { lapses = 1 } = {}) => {
    const f = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
    f.fail("AUTH_LAPSED", { times: lapses });
    const doc = fakeDoc(true), root = doc.createElement("div");
    const opened = [], statuses = [], locks = [];
    const nb = { doc: null, snapshot() { return structuredClone(this.doc); } };
    const entry = { hub: COCALC_HUB, ready: Promise.resolve({ files: f.files, session: Object.assign(Object.create(f.session), { path: "hw/lab1.ipynb" }) }) };
    const e = await finishCocalcEntry(entry, { doc, root, notebook: nb, status: (t) => statuses.push(t), lockEdits: (on) => locks.push(on),
      open: async (store) => { const d = await store.load(); opened.push(d); nb.doc = structuredClone(d); } });
    const settle = async (n) => { for (let i = 0; i < 20 && opened.length < n; i++) await new Promise((r) => setTimeout(r, 5)); await new Promise((r) => setTimeout(r, 5)); };
    if (lapses > 1) { f.emit("reconnected"); await settle(2); } // (the second read refused too: a second placeholder)
    edit?.(nb.doc);
    f.emit("reconnected");
    await settle(opened.length + 1);
    e.store.close?.();
    return { opened, statuses, locks };
  };
  const plain = await run(null);
  ok(plain.opened.length === 2 && plain.opened[1]?.cells?.[0]?.code === "# Lab 1" && plain.locks.length === 0, "an unchanged placeholder: the file is read again on reconnect (the edit lock untouched)", plain.opened.length);
  for (const [what, edit] of [["a cell typed", (d) => d.cells.push({ id: "n", type: "code", code: "# Keep this offline note" })],
    ["the notebook renamed", (d) => { d.name = "New work"; }], ["the placeholder's text edited", (d) => { d.cells[0].code += " USER-NOTE"; }]]) {
    const r = await run(edit);
    ok(r.opened.length === 1 && r.statuses.some((t) => /wasn't read again from CoCalc: it has changes made here/.test(t)) && r.locks.length === 0, `${what} in the placeholder: not read over on reconnect, and the page says why`, r);
  }
  {
    // (a second refused read with a different placeholder (the file unreadable as a notebook meanwhile), left unchanged:
    //  once it's fixed, the next reconnect reads it: what's compared is the placeholder shown last, not the first one)
    const f = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
    f.fail("AUTH_LAPSED", { times: 1 });
    const doc = fakeDoc(true), root = doc.createElement("div");
    const opened = [];
    const nb = { doc: null, snapshot() { return structuredClone(this.doc); } };
    const entry = { hub: COCALC_HUB, ready: Promise.resolve({ files: f.files, session: Object.assign(Object.create(f.session), { path: "hw/lab1.ipynb" }) }) };
    const e = await finishCocalcEntry(entry, { doc, root, notebook: nb, open: async (store) => { const d = await store.load(); opened.push(d); nb.doc = structuredClone(d); } });
    const wait = async (n) => { for (let i = 0; i < 20 && opened.length < n; i++) await new Promise((r) => setTimeout(r, 5)); await new Promise((r) => setTimeout(r, 5)); };
    f.touch("hw/lab1.ipynb", "{not json");
    f.emit("reconnected"); await wait(2);
    const first = opened[0]?.cells?.[0]?.code ?? "", second = opened[1]?.cells?.[0]?.code ?? "";
    f.touch("hw/lab1.ipynb", NB);
    f.emit("reconnected"); await wait(3);
    ok(/Can't open/.test(second) && second !== first && opened.length === 3 && opened[2]?.cells?.[0]?.code === "# Lab 1", "a second, different placeholder left unchanged: read again on the next reconnect", { first, second, n: opened.length });
    e.store.close?.();
  }
  {
    // (a cell typed while the reconnect's read is out: checked again after the read, before anything is shown, so the
    //  file isn't shown over it and the page says why (a TESTS review))
    const f = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
    f.fail("AUTH_LAPSED", { times: 1 });
    let held = null;
    const files = { ...f.files, read: async (...a) => { if (held) await held.p; return f.files.read(...a); } };
    const doc = fakeDoc(true), root = doc.createElement("div");
    const opened = [], statuses = [];
    const nb = { doc: null, snapshot() { return structuredClone(this.doc); } };
    const entry = { hub: COCALC_HUB, ready: Promise.resolve({ files, session: Object.assign(Object.create(f.session), { path: "hw/lab1.ipynb" }) }) };
    const e = await finishCocalcEntry(entry, { doc, root, notebook: nb, status: (t) => statuses.push(t),
      open: async (store) => { const d = await store.load(); opened.push(d); nb.doc = structuredClone(d); } });
    let release; held = { p: new Promise((r) => (release = r)) };
    f.emit("reconnected");
    await new Promise((r) => setTimeout(r, 10));
    nb.doc.cells.push({ id: "n", type: "code", code: "# typed while the read was out" });
    release();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 5));
    ok(opened.length === 2 && opened[1].cells.some((c) => c.code === "# typed while the read was out") && nb.doc.cells.some((c) => c.code === "# typed while the read was out") && statuses.some((t) => /changes made here/.test(t)) && e.store.loadGuard == null, "a cell typed while the reconnect's read is out: the file isn't shown over it, and the page says why", { n: opened.length, statuses });
    e.store.close?.();
  }
  {
    // (the same, with the page's open as it is: it detaches the notebook before the read and attaches the store's answer.
    //  The edited placeholder is what the read gives, so the notebook is attached again, the store stays refused and
    //  holds the edits as unsaved: a later edit is refused too, and sign-out asks; nothing is written (a Codex review:
    //  a refused load left the editor detached, and sign-out dropped its edits unasked))
    const f = fakeSession({ projectId: PROJECT, files: { "hw/lab1.ipynb": NB } });
    f.fail("AUTH_LAPSED", { times: 1 });
    let held = null;
    const files = { ...f.files, read: async (...a) => { if (held) await held.p; return f.files.read(...a); } };
    const doc = fakeDoc(true), root = doc.createElement("div");
    const statuses = [];
    const nb = { doc: null, store: null, snapshot() { return structuredClone(this.doc); } };
    const entry = { hub: COCALC_HUB, ready: Promise.resolve({ files, session: Object.assign(Object.create(f.session), { path: "hw/lab1.ipynb" }) }) };
    const e = await finishCocalcEntry(entry, { doc, root, notebook: nb, status: (t) => statuses.push(t),
      open: async (store) => { nb.store = null; const d = await store.load(); nb.store = store; nb.doc = structuredClone(d); } });
    let release; held = { p: new Promise((r) => (release = r)) };
    f.emit("reconnected");
    await new Promise((r) => setTimeout(r, 10));
    nb.doc.cells[0].code += " USER-NOTE";
    release();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 5));
    const attached = nb.store === e.store && /USER-NOTE/.test(nb.doc.cells[0].code);
    ok(attached && e.store.state === "refused" && e.store.unsynced() && statuses.some((t) => /changes made here/.test(t)), "an edit during the reconnect's read: the notebook attached again with it, the store refused, the edit unsaved (sign-out asks)", { attached, state: e.store.state, unsynced: e.store.unsynced() });
    nb.doc.cells.push({ id: "t", type: "markdown", code: "ANOTHER-NOTE" });
    e.store.markEdited(); // (as the attached notebook does on each change)
    const saved = await e.store.save(nb.snapshot()).then(() => "saved", (x) => (x?.refused ? "refused" : String(x)));
    const onDisk = new TextDecoder().decode(f.disk.get("hw/lab1.ipynb").bytes);
    ok(saved === "refused" && e.store.unsynced() && !/USER-NOTE|ANOTHER-NOTE/.test(onDisk) && !f.calls.writeIfUnchanged, "…a later edit is refused and stays unsaved, and nothing reaches the file", { saved, calls: f.calls });
    f.emit("reconnected");
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 5));
    ok(/ANOTHER-NOTE/.test(JSON.stringify(nb.doc)) && e.store.state === "refused", "…and a later reconnect doesn't read over them either");
    e.store.close?.();
  }
  const twice = await run((d) => { d.cells[0].code += " USER-NOTE"; }, { lapses: 2 });
  ok(twice.opened.length === 2 && /Can't open/.test(twice.opened[1]?.cells?.[0]?.code ?? "") && twice.statuses.some((t) => /changes made here/.test(t)), "a second refused read, then an edit to that placeholder: not read over either", twice.opened.length);
}
{
  // (9) a malformed answer (a path that isn't a string): said in the status, never thrown
  const w = fakeWin();
  const real = w.fetch;
  w.fetch = async (...a) => { const r = await real(...a); const body = await r.json(); return { ok: true, status: 200, json: async () => ({ ...body, path: 7 }) }; };
  const doc = fakeDoc(true), root = doc.createElement("div"), statuses = [];
  const e = await finishCocalcEntry(startCocalcEntry({ doc, win: w, connect: w.connect }), { doc, root, status: (t) => statuses.push(t), open: async () => {} });
  ok(e.failed && /^Couldn't open this from CoCalc: /.test(statuses[0] ?? ""), "a path that isn't a string: said in the status, no throw", statuses);
}
{
  // (the test seam: used on a loopback page only, never on another host)
  const seam = { fetch: async () => ({ ok: true, status: 200, json: async () => ({ token: "t", exp: Date.now() + 900_000, sid: "s", project: { id: PROJECT, title: "T" }, account: { account_id: "a", name: "N" }, host: { id: "h", connect_url: "https://h.cocalc.ai" }, path: "" }) }), connect: () => ({ close() {} }) };
  const loop = fakeWin(); loop.location.hostname = "127.0.0.1"; loop.__SAGEBRUSH_TEST_COCALC__ = seam;
  const r1 = await startCocalcEntry({ doc: fakeDoc(true), win: loop, connect: loop.connect }).ready;
  ok(r1.session?.project?.title === "T" && !loop.log.some((x) => x.startsWith("fetch")), "on a loopback page the test seam's hub answers");
  const away = fakeWin(); away.location.hostname = "p-abc.sagebrushusercontent.com"; away.__SAGEBRUSH_TEST_COCALC__ = seam;
  const r2 = await startCocalcEntry({ doc: fakeDoc(true), win: away, connect: away.connect }).ready;
  ok(r2.session?.project?.title === "Lab <1>" && away.log.includes("fetch /api/sagebrush/exchange"), "on an entry's own host the seam is ignored: the real hub is asked");
}

// index.html wires it so
{
  const src = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const start = src.indexOf("const ENTRY = startCocalcEntry();"), hashRead = src.indexOf("if (!pairLink() && !location.search && !location.hash)");
  ok(start > 0 && hashRead > start, "index.html starts the entry before the page first reads location.hash");
  ok(/const nb = createNotebook\(\$\("#cells"\), \{[^}]*cocalcBlobs: ENTRY\?\.hub \?\? null,/.test(src), "…gives the notebook cocalcBlobs (the hub) on the entry, null elsewhere");
  ok(/  if \(ENTRY\) \{[\s\S]{0,5000}finishCocalcEntry\(ENTRY, \{ open: \(store, path, how\) => open\(store, "cocalc:" \+ path, "cocalc", null, how\?\.reopen \? \{ attach: attachSeq, current: \(\) => entryShown\(path\) \} : null\),\s+shown: \(path\) => entryShown\(path\)[\s\S]{0,1600}\n  \}\n(?:  \/\/[^\n]*\n)*  else if \(LOCAL && nbParam [^\n]*\{\}\n  else if \(LOCAL\) \{/.test(src), "…opens the entry's file through the page's own open, before (and instead of) its own first notebook");
  ok(/if \(!LOCAL && !ENTRY\) addEventListener\("hashchange"/.test(src), "…and handles no share-link fragments on the entry");
  ok(/if \(!ENTRY && qs\.has\("resume"\)\)/.test(src) && /if \(!ENTRY && remote && !opened\)/.test(src), "…never opens ?resume= or ?open= on the entry (a refused exchange opens nothing)");
  ok(/const signedOut = \(\) => \{[\s\S]{0,1500}ttShow\(false\); ttView\?\.destroy\(\);[\s\S]{0,200}\$\("#ttview"\)\.replaceChildren\(\)[\s\S]{0,200}kernels\.delete\(oid\)[\s\S]{0,200}consoleKernel = null;/.test(src) && /flushEdits: \(\) => nb\.saved\(\),/.test(src), "…sign-out tears down every view (TimeTravel, the interpreters, the console), and the editor's edits are flushed before sign-out decides");
  ok(/function startKernel\(e\) \{\n  if \(e\.started \|\| !kernelsMayStart \|\| entryGone\) return;/.test(src) && /async function toggleConsole\(show = consoleEl\.hidden\) \{\n  if \(entryGone\) return;/.test(src) && /sagebrush-console\.js", location\.href\)\.href\);[^\n]*\n[^\n]*\n  if \(entryGone\) \{ consoleEl\.hidden = true;/.test(src) && /const signedOut = \(\) => \{\n      entryGone = true;/.test(src) && /lockEdits: \(on\) => \{ if \(on\) nb\.lockEdits\(true\); else if \(!entryGone\) nb\.lockEdits\(false\); \},/.test(src), "…signed out, no interpreter or console starts again (one still loading included), and the editor is locked while sign-out runs");
  ok(/onSignedOut: signedOut/.test(src) && /const signedOut = \(\) => \{[\s\S]{0,1000}\.close\?\.\(\)[\s\S]{0,1500}nbHistory = null;\s*try \{ nb\.discardUnsaved\(\); \} catch \{\}[\s\S]{0,200}replaceChildren\(\);[\s\S]{0,700}void Promise\.race\(\[Promise\.all\(\[dropEntryNotebook\(\), draftsGone\]\), new Promise\(\(r\) => setTimeout\(r, 5000\)\)\]\)\.finally\(\(\) => \{ historyQueue = \[\]; location\.reload\(\); \}\);/.test(src) && /async function dropEntryNotebook\(\) \{\n  const endSwitch = await navLease\(\);\n  try \{\n    try \{ nb\.discardUnsaved\(\); nb\.detach\(\); nb\.load\(\{ mode: nb\.mode, cells: \[\] \}\); \} catch \{\}\n  \} finally \{ endSwitch\(\); \}/.test(src), "…after sign-out closes the store and history, forgets the unsaved edits, removes the view, empties the model holding the navigation lease, then loads the page again (a cancelled leave prompt keeps nothing of it)");
  ok(/const signedOut = \(\) => \{[\s\S]{0,400}const draftsGone = who \? clearDrafts\(null, who\.accountId\)/.test(src) && /const signedOut = \(\) => \{[\s\S]{0,2500}document\.getElementById\("projlost"\)\?\.remove\(\);/.test(src), "…and removes the account's project drafts kept in this browser, and any offer of a refused draft's bytes, before the reload");
  // (one shown option, #6278's (the entry's file the document shown): a second, later key would override it)
  { const call = src.slice(src.indexOf("finishCocalcEntry(ENTRY, {"), src.indexOf("if (e.handedOff) window.close();"));
    ok(/flushEdits: \(\) => nb\.saved\(\),/.test(call) && (call.match(/\bshown: /g) ?? []).length === 1 && /shown: \(path\) => entryShown\(path\)/.test(call), "…and a reconnect reads the entry's file again (and flushes its edits) only while the notebook shows it (#6279, #6278)"); }
  ok(/entryBar\?\.setPath\(kind === "cocalc" \? id\.slice\("cocalc:"\.length\) : ""\);/.test(src) && /entryBar = e\.bar \?\? null;/.test(src), "…and keeps the trust bar's Open in CoCalc on the document shown");
}

await settle();
console.log(fails.length ? `${fails.length} of ${checks} failed` : `${checks}/${checks} passed`);
process.exit(fails.length ? 1 : 0);
