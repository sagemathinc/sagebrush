// One tab of a project's entry for test-signout-tabs-browser.mjs: the real entry, store, recorder, trust bar, TimeTravel
// (web/page/session.ts startHistory over NotebookHistory) and this browser's own IndexedDB and Web Locks. Only the
// project is made up: a database of its own that every tab shares, whose writes a tab can make fail or hang.
import { Drafts, idbKv, SESSION_MARKER } from "./drafts.js";
import { CocalcProjectStore } from "./store.js";
import { finishCocalcEntry } from "./entry-boot.js";
import { fakeSession } from "./fake-session.js";
import { IdbPatchStore, openHistoryDb, openDb } from "../notebook/stores.js";
import * as historyModule from "../notebook/history.js";
import { pageSession } from "../page/session.ts";

const PROJECT = "6a1d2c3b-0000-4000-8000-000000000001";
const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const fault = (code) => Object.assign(new Error(code), { code });
const sha = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
let project;
const store = async (mode) => {
  project ??= (() => { const r = indexedDB.open("test-project"); r.onupgradeneeded = () => r.result.createObjectStore("files"); return req(r); })();
  return (await project).transaction("files", mode).objectStore("files");
};
const get = async (path) => req((await store("readonly")).get(path));
const versionOf = (f) => ({ size: f.bytes.length, mtime_ns: f.mtime, ino: 1 });
// (`fail`: the code this tab's writes in the project end with; `slow`: ms each takes; `lag`: ms before it is told what a folder has; `held`: a promise that waits for; `writes`, `reads`: the paths it has written, and read)
const T = { fail: null, slow: 0, lag: 0, held: null, writes: [], reads: [], bar: null, beforeLook: null, beforeClear: null, signedOut: 0 };
const put = async (path, bytes, allowed) => {
  if (T.fail === "HANG") await new Promise(() => {});
  if (T.slow) await new Promise((r) => setTimeout(r, T.slow));
  if (T.fail) throw fault(T.fail);
  const digest = await sha(bytes), old = await get(path), oldSha = old && await sha(old.bytes);
  allowed(old, oldSha);
  const f = { bytes, mtime: String(BigInt(Date.now()) * 1_000_000n) };
  await req((await store("readwrite")).put(f, path));
  T.writes.push(path);
  return { version: versionOf(f), sha256: digest };
};
const files = {
  async read(path) { T.reads.push(path); const f = await get(path); if (!f) throw fault("NOT_FOUND"); return { bytes: f.bytes, version: versionOf(f), sha256: await sha(f.bytes) }; },
  versions: (paths) => Promise.all(paths.map(async (path) => { const f = await get(path); return f ? { path, ...versionOf(f) } : { path, missing: true }; })),
  async list(dir) {
    if (T.lag) await new Promise((r) => setTimeout(r, T.lag));
    await T.held;
    const st = await store("readonly"), keys = await req(st.getAllKeys(IDBKeyRange.bound(dir + "/", dir + "/\uffff")));
    return Promise.all(keys.map(async (k) => ({ name: k.slice(dir.length + 1), size: (await get(k)).bytes.length, isDir: false, isSymlink: false })));
  },
  create: (path, bytes) => put(path, bytes, (old) => { if (old) throw fault("EEXIST"); }),
  writeIfUnchanged: (path, bytes, base) => put(path, bytes, (old, oldSha) => { if (oldSha !== base) throw fault("CONFLICT"); }),
  mkdir: async () => {},
};

const docOf = (code) => ({ name: "n", mode: "python", cells: [{ id: "c1", type: "code", code }] });
let doc = null;
const p = {
  nb: { store: null, snapshot: () => doc }, nbHistory: null, historyQueue: [], kernels: new Map(), current: { id: null }, ttEl: { hidden: true },
  journalPage: { switchJournal: () => null }, ttRefresh() {}, IdbPatchStore, loadHistory: async () => historyModule,
  // (as web/index.html's)
  historyDbReady: openHistoryDb({ onVersionChange: () => { const held = T.bar?.holdHistory?.(); p.nbHistory?.close(); p.nbHistory = null; return held; } }),
};
const page = pageSession(p);
// (sign-out's last look over, the history's deletion about to be asked for: held back while `beforeClear` waits)
const deleteDatabase = indexedDB.deleteDatabase.bind(indexedDB);
indexedDB.deleteDatabase = (name) => {
  if (name !== "sagebrush-history" || !T.beforeClear) return deleteDatabase(name);
  const asked = {};
  T.beforeClear().then(() => { const r = deleteDatabase(name); for (const on of ["onsuccess", "onerror", "onblocked"]) r[on] = (e) => asked[on]?.(e); });
  return asked;
};
const channel = new BroadcastChannel("test-session");
const button = (text) => [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith(text));

Object.assign(T, {
  Drafts, idbKv, SESSION_MARKER, CocalcProjectStore, p, files, IdbPatchStore, openDb,
  touch: async (path, code = "x = 0") => { await req((await store("readwrite")).put({ bytes: new TextEncoder().encode(JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "c1", cell_type: "code", source: code, metadata: {}, outputs: [], execution_count: null }] })), mtime: "1" }, path)); },
  /** Signed in, with `path` open and the trust bar over it, as the entry does. */
  async start(path, { account = "ann", write = true } = {}) {
    T.fake = fakeSession({ projectId: PROJECT, account: { account_id: account, name: account }, write });
    T.session = T.fake.session;
    const signOut = T.session.signOut.bind(T.session);
    T.session.signOut = async () => { channel.postMessage(account); await signOut(); };
    channel.onmessage = (m) => { if (m.data === account) T.fake.signOutElsewhere(); };
    Object.defineProperty(T.session, "path", { value: path });
    const e = await finishCocalcEntry({ ready: Promise.resolve({ files, session: T.session }), channel: (name) => new BroadcastChannel(name) },
      { root: document.body, writes: true, flushEdits: async () => {}, onSignedOut: () => { T.signedOut++; }, open: async (st, path) => { T.main = st; await T.open(path, true, st); } });
    if (e.failed) throw e.failed;
    T.bar = e.bar;
    // (sign-out's first look at the history over; it looks again before it deletes it)
    const clear = T.main.clearOrigin.bind(T.main);
    T.main.clearOrigin = async () => { await T.beforeLook?.(); await clear(); };
  },
  /** `path` shown, its history begun; ready: also open. */
  async open(path, ready = true, st = new CocalcProjectStore({ files, session: T.session, path, writes: true })) {
    const id = "cocalc:" + path;
    p.nb.store?.detachHistory();
    p.nb.store = st; p.current = { id };
    doc = await st.load();
    const started = page.startHistory(id);
    st.attachHistory(started.then(() => p.nbHistory), document.body);
    if (ready) await started;
    return st;
  },
  edit(code) { const base = doc; doc = docOf(code); return p.nbHistory.record(doc, base)?.time ?? null; },
  texts: () => p.nbHistory.versions().map((v) => p.nbHistory.valueAt(v.time).get({ type: "cell" }).map((c) => String(c.code ?? c.input)).join("|")),
  versions: () => p.nbHistory.versions().map((v) => v.time),
  kept: async () => { await p.nbHistory.store.appending; },
  async signOut() { const t0 = performance.now(); await button("Sign out of Sagebrush").onclick(); return { ms: performance.now() - t0, status: T.status(), out: T.session.lapsed }; },
  async discard() { const b = button("Sign out and discard"), t0 = performance.now(); await b.onclick(); await b.onclick(); return { ms: performance.now() - t0, status: T.status(), out: T.session.lapsed }; },
  status: () => document.querySelector(".sb-trust-status").textContent,
  /** The versions in the project's history folders, oldest first, by the notebook's path; every copy listed. */
  async saved() {
    const st = await store("readonly"), keys = await req(st.getAllKeys()), out = {};
    for (const k of keys.filter((k) => k.includes("/history/v1/"))) {
      const text = await new Response(new Blob([(await get(k)).bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text(), d = JSON.parse(text);
      (out[d.path] ??= []).push(...d.envs.filter((e) => !e.meta?.journal).map((e) => ({ time: e.time, by: e.author?.account_id })));
    }
    for (const v of Object.values(out)) v.sort((a, b) => (a.time < b.time ? -1 : 1));
    return out;
  },
  /** The rows of this browser's history: [nb, how many], none if it is deleted; a project's and account's own id read as
   *  a view's unless `whole`. */
  async rows(whole = false) {
    if (!(await indexedDB.databases()).some((d) => d.name === "sagebrush-history")) return null;
    const db = await openHistoryDb(), keys = await req(db.transaction("history").objectStore("history").getAllKeys()), out = {};
    db.close();
    for (const [key] of keys) { const nb = whole ? key : key.replace(/cocalc\/[^/]*\/[^/]*:/, "cocalc:"); out[nb] = (out[nb] ?? 0) + 1; }
    return out;
  },
  /** `code`: what this tab shows by now. */
  async clear(code) { if (code) doc = docOf(code); await p.nbHistory.clear(doc); },
  locks: async () => (await navigator.locks.query()).held.map((l) => l.name).filter((n) => n.startsWith("sb-cocalc-history")),
});
globalThis.T = T;
