// ci: web-runner order=473 runner=bun
// web/cocalc/trust-bar.js (S5): the entry's trust bar, with a tiny fake DOM and a session that keeps the S2 contract
// agreed for it (reauth, lapsed, lapseReason, authLapse's {reason}): its text (plan §5) set as text, never HTML; Open in
// CoCalc; Sign out of Sagebrush pushing, then clearing, then signing out, and refusing (nothing cleared) while
// anything is unsynced; a lapsed sign-in by reason, read at start and on the event; Reconnect calling reauth() at once
// in its click.
//   bun web/cocalc/test-trust-bar.mjs
import { deleteLocalHistory, isCocalcEntry, lapseFor, LOCAL_HISTORY_DBS, LOCAL_HISTORY_WAIT_MS, trustBar, trustText } from "./trust-bar.js";
import { ENTRY_WRITES } from "./entry-boot.js";
import { CocalcProjectStore } from "./store.js";
import { fakeSession } from "./fake-session.js";
import { Drafts, DRAFT_EXPIRY_MS, draftKey, SESSION_MARKER } from "./drafts.js";
import { readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";

let checks = 0;
const fails = [];
const ok = (cond, what) => { checks++; if (!cond) { fails.push(what); console.log("FAIL " + what); } else console.log("ok   " + what); };

// (a fake DOM: elements with children, textContent, onclick; innerHTML is a trap)
function fakeDoc(metas = []) {
  const mk = (tag) => {
    const el = { tag, children: [], textContent: "", parent: null, disabled: false, hidden: false, attrs: {},
      append(...cs) { for (const c of cs) { c.parent = el; el.children.push(c); } },
      remove() { if (el.parent) el.parent.children = el.parent.children.filter((c) => c !== el); el.parent = null; },
      setAttribute(k, v) { el.attrs[k] = v; } };
    Object.defineProperty(el, "innerHTML", { set() { throw new Error("innerHTML used"); }, get() { return ""; } });
    return el;
  };
  return { createElement: mk, querySelector: (sel) => (metas.includes(sel) ? {} : null) };
}
const all = (el) => [el, ...el.children.flatMap(all)];
const byText = (root, t) => all(root).find((e) => e.tag === "button" && e.textContent === t);
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

// (a session as S2 gives it, with the agreed seams; `calls` records the order of what the bar asked)
function session({ lapsed = false, lapseReason, reauth = "ok", signOutFails = false } = {}) {
  const listeners = { authLapse: new Set(), reconnected: new Set(), signedOut: new Set() };
  const calls = [];
  const s = {
    project: { title: "Lab <b>1</b>" }, account: { name: "Ada & Co" }, lapsed, lapseReason,
    cocalcUrl: (p = "") => `https://cocalc.ai/projects/p/files/${p}`,
    on(ev, cb) { listeners[ev].add(cb); return () => listeners[ev].delete(cb); },
    reauth() { calls.push("reauth"); return reauth === "ok" ? Promise.resolve() : Promise.reject(Object.assign(new Error("closed"), { code: "AUTH_LAPSED" })); },
    async signOut() { calls.push("signOut"); if (signOutFails) throw new Error("socket closed"); },
  };
  return { s, calls, emit: (ev, arg) => { for (const cb of [...listeners[ev]]) cb(arg); }, listeners };
}
const store = (calls, { unsynced = false, pushFails = null, dirtyAfterClear = false } = {}) => ({
  dirty: false,
  unsynced() { return this.dirty; },
  async push() { calls.push("push"); if (pushFails) throw pushFails; },
  async clearOrigin() { calls.push("clearOrigin"); if (unsynced) throw Object.assign(new Error("x"), { code: "UNSYNCED" }); if (dirtyAfterClear) this.dirty = true; },
});

// the entry is the page with the meta web/cocalc-entry.mts writes; the text is plan §5's, its names as given
{
  ok(isCocalcEntry(fakeDoc(['meta[name="sagebrush-entry"][content="cocalc"]'])) && !isCocalcEntry(fakeDoc()), "isCocalcEntry: the entry's meta, and only it");
  const t = trustText("Lab 1", "Ada");
  const tp = trustText("Lab 1", "Ada", { historyInProject: true });
  ok(tp.startsWith("Files in CoCalc project Lab 1 · signed in as Ada. CoCalc can read these files; they are not end-to-end encrypted.") && tp.includes(".local/share/sagebrush; anyone with access to this project can read it."), "with the history kept in the project, the bar's text is plan §5's");
  ok(t.startsWith("Files in CoCalc project Lab 1 · signed in as Ada.") && t.includes("in this browser on this computer, where anyone using this browser can read it; Sign out of Sagebrush deletes it.") && !t.includes(".local/share/sagebrush"), "until then it says the history is in this browser, never in the project");
}
{
  const doc = fakeDoc(), root = doc.createElement("div"), { s } = session();
  const bar = trustBar({ session: s, root, doc, path: "hw/lab1.ipynb" });
  const [text, open] = bar.el.children;
  ok(text.textContent.includes("project Lab <b>1</b> · signed in as Ada & Co."), "the project's title and the account's name are text (set with textContent; innerHTML would have thrown)");
  ok(open.tag === "a" && open.href === "https://cocalc.ai/projects/p/files/hw/lab1.ipynb" && open.target === "_blank" && open.rel === "noopener noreferrer" && open.textContent === "Open in CoCalc", "Open in CoCalc: the open file in CoCalc, in a new tab (never navigating this one away), no opener, no referrer");
  ok(bar.el.attrs.role === "region" && root.children[0] === bar.el, "the bar is a labelled region in its root");
  ok(byText(bar.el, "Reconnect").hidden && all(bar.el).find((e) => e.className === "sb-trust-lapse").hidden, "no lapse: no lapse text, no Reconnect");
}

// Sign out of Sagebrush: push, then clear this origin's drafts, then the session; a refusal clears nothing
{
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session();
  let out = 0;
  const bar = trustBar({ session: s, store: store(calls), root, doc, onSignedOut: () => out++ });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  ok(calls.join(",") === "push,clearOrigin,signOut" && out === 1, `sign out: push, then clearOrigin, then signOut (${calls.join(",")})`);
  ok(byText(bar.el, "Sign out of Sagebrush").hidden && /Signed out of Sagebrush on this computer/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "…then says so, and the button goes");
}
{
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session();
  const bar = trustBar({ session: s, store: store(calls, { pushFails: Object.assign(new Error("offline"), { code: "OFFLINE" }) }), root, doc });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  const st = all(bar.el).find((e) => e.className === "sb-trust-status").textContent;
  ok(calls.join(",") === "push" && /Not signed out: offline\. Nothing was cleared\./.test(st) && !byText(bar.el, "Sign out of Sagebrush").disabled, `a push that fails: nothing cleared, the session kept, the reason said (${calls.join(",")})`);
}
{
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session();
  const bar = trustBar({ session: s, store: store(calls, { unsynced: true }), root, doc });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  ok(calls.join(",") === "push,clearOrigin" && /not everything is saved to CoCalc yet\. Nothing was cleared\./.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "clearOrigin refusing UNSYNCED: the session is not signed out, and the bar says why");
}
{
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session({ signOutFails: true });
  const bar = trustBar({ session: s, store: store(calls), root, doc });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  ok(/socket closed\. This computer's drafts were cleared; try again to finish\./.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "the session's sign-out failing after the drafts went: said as it is, not as nothing cleared");
}
// with no notebook open, sign-out still clears the whole origin's drafts, refusing exactly as clearOrigin does (the
// #5951 security review: earlier notebooks and other tabs leave entries in this origin's IndexedDB)
const memKv = () => {
  // (a signed-in origin: the session marker there, web/cocalc/drafts.js; entries() counts the drafts and copies only)
  const m = new Map([[SESSION_MARKER, { at: 0 }]]);
  return { m, entries: () => [...m.keys()].filter((k) => k !== SESSION_MARKER).length, get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); },
    del: async (k) => { m.delete(k); }, keys: async (prefix) => [...m.keys()].filter((k) => k.startsWith(prefix)).sort() };
};
const NOW = 100 * DRAFT_EXPIRY_MS;
const originDrafts = (kv) => new Drafts({ kv, project: "p", path: "", tab: "", now: () => NOW });
{
  // (a leftover unsaved draft of another notebook: refused, the draft and the session kept)
  const f = fakeSession({ files: { "a.ipynb": "{}" } });
  const kv = memKv();
  await kv.put(draftKey("p", "hw/other.ipynb", "tab9"), { kind: "draft", doc: { cells: [] }, baseSha: "x", editGen: 1, time: NOW - 1000 });
  const doc = fakeDoc(), root = doc.createElement("div");
  trustBar({ session: f.session, drafts: originDrafts(kv), root, doc });
  await byText(root, "Sign out of Sagebrush").onclick();
  const st = all(root).find((e) => e.className === "sb-trust-status").textContent;
  ok(!f.signedOut && kv.entries() === 1 && /isn't confirmed in CoCalc yet\. Copies not yet confirmed in CoCalc were kept/.test(st), "no notebook open, another notebook's unsaved draft left in this origin: refused, the draft and the session kept, the reason said");
}
// #15979: sign out with nothing open, then check the offers on the next open.
{
  const path = "a.ipynb", key = draftKey("p", path, "old");
  const code = "**Can't open a.ipynb: this file isn't in the project (deleted or renamed?).**\n\nThe file is left as it is: nothing here is saved to it.";
  for (const [what, text, marker, cleanup, clears] of [
    ["user notes", "**Can't open CSV files?**\n\nTry UTF-8.\nMy notes.", {}, true, false],
    ["old refusal", code, {}, true, true],
    ["marked refusal", code, { placeholder: true }, true, true],
    ["user draft quoting a refusal", code, { placeholder: false }, true, false],
    ["one extra character", code + "!", {}, true, false],
    ["edited marked refusal", code + "!", { placeholder: true }, true, false],
    ["writes off", code, {}, ENTRY_WRITES, false],
  ]) {
    const f = fakeSession(), kv = memKv(), doc = fakeDoc(), root = doc.createElement("div");
    const cell = { id: "cocalc-refused", type: "markdown", code: text };
    await kv.put(key, { kind: "draft", doc: { name: "a", mode: "python", cells: [cell] }, editGen: 1, time: NOW, ...marker });
    const drafts = new Drafts({ kv, project: "p", path: "", tab: "", now: () => NOW, clearPlaceholders: cleanup });
    const next = new Drafts({ kv, project: "p", path, tab: "new", now: () => NOW });
    const before = await next.offers();
    trustBar({ session: f.session, drafts, root, doc });
    await byText(root, "Sign out of Sagebrush").onclick();
    const status = all(root).find((e) => e.className === "sb-trust-status").textContent;
    if (clears) ok(!before.length && f.signedOut && !kv.entries(), `${what}: never offered and cleared at sign-out`);
    else ok(!f.signedOut && /Copies not yet confirmed/.test(status) && (await kv.get(key))?.doc.cells[0].code === text
      && (!cleanup ? await drafts.clearAll("rev1") === 1 : (await next.offers())[0]?.key === key),
      `${what}: sign-out refused, entry kept${cleanup ? " and offered on reopen" : ""}`);
  }
}
{
  // (only an expired draft left: cleared, then signed out; with the contract's fake, a later files call is AUTH_LAPSED)
  const f = fakeSession({ files: { "a.ipynb": "{}" } });
  const kv = memKv();
  await kv.put(draftKey("p", "hw/old.ipynb", "tab1"), { kind: "draft", doc: { cells: [] }, baseSha: "x", editGen: 1, time: NOW - DRAFT_EXPIRY_MS - 1 });
  const doc = fakeDoc(), root = doc.createElement("div");
  trustBar({ session: f.session, drafts: originDrafts(kv), root, doc });
  await byText(root, "Sign out of Sagebrush").onclick();
  ok(kv.entries() === 0 && f.signedOut && await f.files.read("a.ipynb").then(() => "read", (e) => e.code) === "AUTH_LAPSED", "no notebook open, only an expired draft: the origin cleared, then signed out (a later files call is AUTH_LAPSED)");
}

// a lapsed sign-in: read at start and on the event; Reconnect only where it can help, called at once in the click
{
  ok(lapseFor("SID_DEAD").reconnect && !lapseFor("NOT_COLLABORATOR").reconnect && !lapseFor("EXAM_MODE").reconnect && !lapseFor("ARCHIVED").reconnect && lapseFor(undefined) === lapseFor("SID_DEAD"), "Reconnect for an ended sign-in only; not for a removed collaborator, exam mode or an archived project");
  ok(/Restore the project in CoCalc/.test(lapseFor("ARCHIVED").text), "an archived project: restore it in CoCalc");
}
{
  const doc = fakeDoc(), root = doc.createElement("div"), { s } = session({ lapsed: true, lapseReason: "EXAM_MODE" });
  const bar = trustBar({ session: s, root, doc });
  const lapse = all(bar.el).find((e) => e.className === "sb-trust-lapse");
  ok(!lapse.hidden && /exam mode/.test(lapse.textContent) && byText(bar.el, "Reconnect").hidden, "a page opened already lapsed (exam mode): shown at once, no Reconnect");
}
{
  const doc = fakeDoc(), root = doc.createElement("div"), h = session({ reauth: "refused" });
  const bar = trustBar({ session: h.s, root, doc });
  h.emit("authLapse", { reason: "SID_DEAD" });
  const lapse = all(bar.el).find((e) => e.className === "sb-trust-lapse"), rc = byText(bar.el, "Reconnect");
  ok(!lapse.hidden && !rc.hidden, "authLapse SID_DEAD: the lapse and Reconnect are shown");
  const p = rc.onclick();
  ok(h.calls.join(",") === "reauth", "Reconnect calls reauth() at once, before its handler awaits anything");
  await p;
  ok(!lapse.hidden && /Not reconnected/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "reauth refused: the bar stays as it was, and says it didn't reconnect");
}
{
  // (#5957: a reauth() that throws at once, not a rejected promise: refused the same way, and Reconnect works again)
  const doc = fakeDoc(), root = doc.createElement("div"), h = session();
  let throws = true;
  h.s.reauth = () => { h.calls.push("reauth"); if (throws) throw new Error("popup blocked"); return Promise.resolve(); };
  const bar = trustBar({ session: h.s, root, doc });
  h.emit("authLapse", { reason: "SID_DEAD" });
  const lapse = all(bar.el).find((e) => e.className === "sb-trust-lapse"), rc = byText(bar.el, "Reconnect");
  let threw = null, p;
  try { p = rc.onclick(); } catch (e) { threw = e; }
  ok(threw === null && h.calls.join(",") === "reauth", "reauth() throwing at once: the click doesn't throw, reauth() was called once");
  await p;
  ok(!lapse.hidden && !rc.hidden && /Not reconnected/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "reauth() throwing at once: the bar stays as it was, and says it didn't reconnect");
  const p2 = rc.onclick();
  ok(h.calls.join(",") === "reauth,reauth", "after a reauth() that threw, a second Reconnect calls reauth() again");
  await p2;
  ok(!lapse.hidden && h.calls.length === 2 && /Not reconnected/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "…and refused again, the same way");
  throws = false;
  await rc.onclick();
  ok(lapse.hidden && rc.hidden && h.calls.length === 3, "…and once reauth() works, Reconnect reconnects");
}
{
  const doc = fakeDoc(), root = doc.createElement("div"), h = session();
  const bar = trustBar({ session: h.s, root, doc });
  h.emit("authLapse", { reason: "SID_DEAD" });
  await byText(bar.el, "Reconnect").onclick();
  ok(all(bar.el).find((e) => e.className === "sb-trust-lapse").hidden && byText(bar.el, "Reconnect").hidden, "reauth resolved: the lapse goes");
  h.emit("authLapse", { reason: "NOT_COLLABORATOR" });
  h.emit("reconnected");
  ok(all(bar.el).find((e) => e.className === "sb-trust-lapse").hidden, "\"reconnected\" also clears a lapse");
  bar.destroy();
  ok(h.listeners.authLapse.size === 0 && h.listeners.reconnected.size === 0 && root.children.length === 0, "destroy: its listeners off, the bar removed");
}
{
  // (#6276: a file that can't be written here has its edits locked, so an ended sign-in says only running goes on)
  const texts = [];
  for (const store of [{ runOnly: true }, { runOnly: false }]) {
    const doc = fakeDoc(), root = doc.createElement("div"), h = session();
    const bar = trustBar({ session: h.s, store, root, doc });
    h.emit("authLapse", { reason: "SID_DEAD" });
    texts.push(all(bar.el).find((e) => e.className === "sb-trust-lapse").textContent);
    bar.destroy();
  }
  ok(/Running goes on here\.$/.test(texts[0]) && !/Editing/.test(texts[0]) && /Editing and running go on here\.$/.test(texts[1]), `an ended sign-in: run-only says running goes on, never editing; writable says both (${JSON.stringify(texts)})`);
}

// SEC C2 (#5926's review): the entry's origin, where the page token lives in sessionStorage, runs nothing a user wrote
// as its own: every frame the notebook page makes is sandboxed to an opaque origin (allow-scripts, never
// allow-same-origin). Each file's iframes are counted against its sandbox="allow-scripts" settings, so a new frame
// without one fails here. The one exception is named: selftest-board.js frames Sagebrush's own board page for the
// desktop app's self-test (never user content, and the board page isn't served on the entry, web/cocalc-entry.mts).
const C2_EXEMPT = { "selftest-board.js": 1 };
const frameAudit = (files) => files.flatMap(([f, src]) => {
  const code = src.split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
  const frames = (code.match(/createElement\(\s*["']iframe["']\s*\)|<iframe\b/g) ?? []).length;
  const sandboxed = (code.match(/setAttribute\(\s*"sandbox",\s*"allow-scripts"\s*\)|\.sandbox\s*=\s*"allow-scripts"|sandbox="allow-scripts"/g) ?? []).length;
  const bad = [];
  if (/allow-same-origin/.test(code)) bad.push(`${f}: allow-same-origin`);
  if (frames - (C2_EXEMPT[f] ?? 0) > sandboxed) bad.push(`${f}: ${frames} frame(s), ${sandboxed} sandboxed`);
  return bad;
});
{
  const dir = new URL("../notebook/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".js") && !f.startsWith("test-")).map((f) => [f, readFileSync(new URL(f, dir), "utf8")]);
  const bad = frameAudit(files);
  ok(bad.length === 0 && files.some(([f]) => f === "output-frames.js") && files.some(([f]) => f === "runner-worker.js"), `C2: every notebook frame is sandbox="allow-scripts" only, the self-test's own page excepted (${bad.join("; ") || "none bad"})`);
  const fixture = [["extra.js", 'const a = document.createElement("iframe"); a.setAttribute("sandbox", "allow-scripts");\nconst b = document.createElement("iframe");']];
  ok(frameAudit(fixture).length === 1 && frameAudit([["x.js", 'f.setAttribute("sandbox", "allow-scripts allow-same-origin")']]).length === 1, "…and the audit catches an added unsandboxed frame, or allow-same-origin");
}

// the review's findings (Codex round 1 at 2543b955)
{
  // (1) lapsed: sign-out refuses at once (nothing asked of the store), and a sign-out stuck saving never blocks Reconnect
  const doc = fakeDoc(), root = doc.createElement("div"), h = session();
  const calls = h.calls;
  const bar = trustBar({ session: h.s, store: store(calls), root, doc });
  h.emit("authLapse", { reason: "SID_DEAD" });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  ok(calls.length === 0 && /reconnect first/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "lapsed: Sign out refuses at once, asking to reconnect first; nothing pushed or cleared");
  const doc2 = fakeDoc(), root2 = doc2.createElement("div"), h2 = session();
  const stuck = { unsynced: () => true, push: () => new Promise(() => {}), clearOrigin: async () => {} };
  const bar2 = trustBar({ session: h2.s, store: stuck, root: root2, doc: doc2 });
  byText(bar2.el, "Sign out of Sagebrush").onclick();
  h2.emit("authLapse", { reason: "SID_DEAD" });
  byText(bar2.el, "Reconnect").onclick();
  ok(h2.calls.includes("reauth"), "a sign-out waiting on a save that can't finish: Reconnect still calls reauth()");
}
{
  // (2) an edit typed while the drafts were being cleared: refused before the session goes
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session();
  const bar = trustBar({ session: s, store: store(calls, { dirtyAfterClear: true }), root, doc });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  ok(calls.join(",") === "push,clearOrigin" && /not everything is saved to CoCalc yet\. This computer's drafts were cleared; try again to finish\./.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "an edit during the clearing: not signed out, said as it is");
}
{
  // (3) another tab keeps a fresh draft after the keys were read: checked again, refused, the draft and session kept
  const f = fakeSession({ files: { "a.ipynb": "{}" } });
  const kv = memKv();
  await kv.put(draftKey("p", "hw/old.ipynb", "tab1"), { kind: "draft", doc: { cells: [] }, baseSha: "x", editGen: 1, time: NOW - DRAFT_EXPIRY_MS - 1 });
  const d = originDrafts(kv);
  const clearAll = d.clearAll.bind(d);
  d.clearAll = async (p) => { const n = await clearAll(p); await kv.put(draftKey("p", "hw/new.ipynb", "tab2"), { kind: "draft", doc: { cells: [] }, baseSha: "y", editGen: 1, time: NOW }); return n; };
  const doc = fakeDoc(), root = doc.createElement("div");
  trustBar({ session: f.session, drafts: d, clearLocal: async () => {}, root, doc });
  await byText(root, "Sign out of Sagebrush").onclick();
  ok(!f.signedOut && kv.entries() === 1 && [...kv.m.keys()].some((k) => k.includes(encodeURIComponent("hw/new.ipynb"))), "a second tab's draft written after the keys were read: kept, and sign-out refused");
}
{
  // (4) the local history is deleted before the session goes; a tab holding it open refuses sign-out
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session();
  trustBar({ session: s, store: store(calls), clearLocal: async () => { calls.push("clearLocal"); }, root, doc });
  await byText(root, "Sign out of Sagebrush").onclick();
  ok(calls.join(",") === "push,clearOrigin,clearLocal,signOut", `the local history deleted after the drafts, before the session (${calls.join(",")})`);
  const doc2 = fakeDoc(), root2 = doc2.createElement("div"), h2 = session();
  trustBar({ session: h2.s, store: store(h2.calls), clearLocal: async () => { throw Object.assign(new Error("this computer's history isn't deleted yet (another Sagebrush tab of this project may still have it open)"), { code: "LOCAL_HISTORY_BUSY" }); }, root: root2, doc: doc2 });
  await byText(root2, "Sign out of Sagebrush").onclick();
  ok(!h2.calls.includes("signOut") && /history isn't deleted yet \(another Sagebrush tab of this project may still have it open\)\. This computer's drafts were cleared\. Its history will finish deleting once no other tab has it open \(keep this tab open, or try again to finish\)\./.test(all(root2).find((e) => e.className === "sb-trust-status").textContent), "the history held open by another tab: not signed out, said why");
  // (deleteLocalHistory: each database deleted; one blocked past the wait rejects LOCAL_HISTORY_BUSY)
  const asked = [];
  const idb = (block) => ({ deleteDatabase(name) { asked.push(name); const r = {}; setTimeout(() => (block && name === "sagebrush-history" ? r.onblocked?.() : r.onsuccess?.()), 1); return r; } });
  await deleteLocalHistory(idb(false), LOCAL_HISTORY_DBS, 50);
  ok(asked.join(",") === "sagebrush-history,sagebrush-board-history", "deleteLocalHistory deletes the history databases, and only them");
  ok(await deleteLocalHistory(idb(true), LOCAL_HISTORY_DBS, 30).then(() => "ok", (e) => e.code) === "LOCAL_HISTORY_BUSY", "…and a database still held open past the wait is LOCAL_HISTORY_BUSY");
  // (#6698: a refusal carries how the deletion still asked for ends; the trust bar corrects its words if it fails late)
  {
    const lateIdb = (outcome) => ({ deleteDatabase() { const r = {}; setTimeout(() => (outcome === "fail" ? r.onerror?.() : r.onsuccess?.()), 60); return r; } });
    const ef = await deleteLocalHistory(lateIdb("fail"), LOCAL_HISTORY_DBS, 20).then(() => null, (e) => e);
    ok(ef?.code === "LOCAL_HISTORY_BUSY" && (await ef.late) === "failed", "…a deletion that fails after the wait: refused BUSY, and its late end says failed");
    const eo = await deleteLocalHistory(lateIdb("ok"), LOCAL_HISTORY_DBS, 20).then(() => null, (e) => e);
    ok(eo?.code === "LOCAL_HISTORY_BUSY" && (await eo.late) === "deleted", "…and one that finishes after the wait: its late end says deleted");
    const quick = { deleteDatabase(name) { const r = {}; setTimeout(() => (name === "sagebrush-history" ? r.onerror?.() : undefined), 1); return r; } };
    ok(await deleteLocalHistory(quick, LOCAL_HISTORY_DBS, 500).then(() => "ok", (e) => e.code) === "LOCAL_HISTORY_FAILED", "…an error within the wait is FAILED at once, whatever the other deletion is doing");
    // (#6698 r2: one deletion failing late while another still waits: "failed" at once, not when the other ends)
    {
      const reqs = {};
      const held = { deleteDatabase(name) { const r = {}; reqs[name] = r; return r; } };
      const e = await deleteLocalHistory(held, LOCAL_HISTORY_DBS, 20).then(() => null, (x) => x);
      let end = null; e?.late?.then((r) => (end = r));
      reqs["sagebrush-history"].onerror();
      await new Promise((r) => setTimeout(r, 0));
      ok(e?.code === "LOCAL_HISTORY_BUSY" && end === "failed", "…one deletion failing after the wait while another is still held: its late end is failed at once", end);
    }
    const throws = { deleteDatabase() { throw new DOMException("denied", "SecurityError"); } };
    const t0 = Date.now();
    ok(await deleteLocalHistory(throws, LOCAL_HISTORY_DBS, 500).then(() => "ok", (e) => e.code) === "LOCAL_HISTORY_FAILED" && Date.now() - t0 < 400, "…a request the browser refuses outright (it throws): FAILED at once, not BUSY after the wait");
    for (const [outcome, expect] of [["failed", /^Not signed out: this computer's Sagebrush history couldn't be deleted\. This computer's drafts were cleared; try again to finish\.$/], ["deleted", /Its history will finish deleting/]]) {
      const d3 = fakeDoc(), r3 = d3.createElement("div"), h3 = session();
      let end; const late = new Promise((res) => (end = res));
      trustBar({ session: h3.s, store: store(h3.calls), clearLocal: async () => { throw Object.assign(new Error("this computer's history isn't deleted yet (another Sagebrush tab of this project may still have it open)"), { code: "LOCAL_HISTORY_BUSY", late }); }, root: r3, doc: d3 });
      await byText(r3, "Sign out of Sagebrush").onclick();
      end(outcome); await new Promise((res) => setTimeout(res, 0));
      ok(expect.test(all(r3).find((e) => e.className === "sb-trust-status").textContent), `…the status after a late "${outcome}": ${outcome === "failed" ? "corrected to say the history couldn't be deleted" : "left as it was"}`);
    }
  }
  // (#6698 r2: an earlier attempt's late failure never overwrites a retry's status, even with the same words)
  {
    const d4 = fakeDoc(), r4 = d4.createElement("div"), h4 = session();
    const lates = [];
    trustBar({ session: h4.s, store: store(h4.calls), clearLocal: async () => { let end; const late = new Promise((res) => (end = res)); lates.push(end); throw Object.assign(new Error("this computer's history isn't deleted yet (another Sagebrush tab of this project may still have it open)"), { code: "LOCAL_HISTORY_BUSY", late }); }, root: r4, doc: d4 });
    await byText(r4, "Sign out of Sagebrush").onclick();
    await byText(r4, "Sign out of Sagebrush").onclick();
    lates[0]("failed"); lates[1]("deleted");
    await new Promise((res) => setTimeout(res, 0));
    ok(lates.length === 2 && /Its history will finish deleting/.test(all(r4).find((e) => e.className === "sb-trust-status").textContent), "…an earlier attempt's late failure leaves a retry's status as it was");
  }
  // (#6461: a tab the browser froze holds its connection and the browser never says "blocked": the wait still ends)
  const silent = { deleteDatabase() { return {}; } };
  const t0 = Date.now();
  ok(await deleteLocalHistory(silent, LOCAL_HISTORY_DBS, 40).then(() => "ok", (e) => e.code) === "LOCAL_HISTORY_BUSY" && Date.now() - t0 < 1000, "…and a deletion the browser never answers (a frozen tab holding it, no \"blocked\"): LOCAL_HISTORY_BUSY after the wait, never a hang");
  // (…and the wait itself, as shipped, not too short: a tab that lets go 1.5 s in, inside it, is not refused)
  const late = { deleteDatabase() { const r = {}; setTimeout(() => r.onsuccess?.(), 1500); return r; } };
  ok(LOCAL_HISTORY_WAIT_MS >= 5000 && await deleteLocalHistory(late).then(() => "ok", (e) => e.code) === "ok", `…and with the shipped wait (${LOCAL_HISTORY_WAIT_MS} ms), a deletion answered 1.5 s in is done, not refused early`);
}
{
  // (5) an archived project as the service names it; an unknown or inherited name is an ended sign-in
  ok(lapseFor("PROJECT_ARCHIVED") === lapseFor("ARCHIVED") && lapseFor("constructor") === lapseFor("SID_DEAD") && lapseFor("toString") === lapseFor("SID_DEAD"), "PROJECT_ARCHIVED is archived; constructor and toString are not table entries");
  const doc = fakeDoc(), root = doc.createElement("div"), h = session({ lapsed: true, lapseReason: "PROJECT_ARCHIVED" });
  const bar = trustBar({ session: h.s, root, doc });
  ok(/Restore the project in CoCalc/.test(all(bar.el).find((e) => e.className === "sb-trust-lapse").textContent) && byText(bar.el, "Reconnect").hidden, "PROJECT_ARCHIVED at start: restore instructions, no Reconnect");
}
{
  // (6) the clearing failing partway: said as possibly partial, never as nothing cleared
  const f = fakeSession({ files: { "a.ipynb": "{}" } });
  const d = { unconfirmed: async () => false, clearAll: async () => { throw new Error("the transaction was aborted"); } };
  const doc = fakeDoc(), root = doc.createElement("div");
  trustBar({ session: f.session, drafts: d, clearLocal: async () => {}, root, doc });
  await byText(root, "Sign out of Sagebrush").onclick();
  ok(!f.signedOut && /aborted\. Some of this computer's drafts may have been cleared; the rest were kept\./.test(all(root).find((e) => e.className === "sb-trust-status").textContent), "the clearing failing partway: not signed out, and not said as nothing cleared");
}
{
  // (7) the page's callback throwing after a done sign-out: still shown as signed out
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session();
  trustBar({ session: s, store: store(calls), clearLocal: async () => {}, root, doc, onSignedOut: () => { throw new Error("page broke"); } });
  await byText(root, "Sign out of Sagebrush").onclick();
  ok(calls.at(-1) === "signOut" && /^Signed out of Sagebrush/.test(all(root).find((e) => e.className === "sb-trust-status").textContent), "onSignedOut throwing: the bar still says signed out");
}

for (const code of ["DISK_FULL", "OFFLINE"]) {
  const f = fakeSession(), doc = fakeDoc(), root = doc.createElement("div");
  const st = new CocalcProjectStore({ ...f, path: "a.ipynb", writes: true });
  let cleared = 0;
  trustBar({ session: f.session, store: st, root, doc, clearLocal: async () => { cleared++; } });
  st.attachHistory(Promise.resolve({ on: () => () => {}, patches: () => [{ time: "a", wall: 1 }] }));
  await settle(); await st.recorder.flush();
  f.fail(code, { verbs: ["create"] });
  const button = byText(root, "Sign out of Sagebrush");
  await button.onclick();
  const status = all(root).find((e) => e.className === "sb-trust-status").textContent;
  ok(!f.signedOut && !cleared && !st.closed && !button.disabled && /Not signed out: .*history.*Nothing was cleared/.test(status)
    && ![...f.disk.keys()].some((p) => p.includes("/seg-")), code + " sealing at sign-out: keep local history and explain the refusal");
  ok(!byText(root, "Sign out and discard what isn't saved").hidden, code + " HISTORY_UNSAVED offers confirmed discard");
  await button.onclick();
  ok(f.signedOut && cleared === 1 && [...f.disk.keys()].filter((p) => p.includes("/seg-")).length === 1,
    code + " sealing at sign-out: retry seals before clearing");
  st.close();
}
for (const mode of ["writable", "EXAM_MODE", "read-only", "hung"]) {
  const f = fakeSession(), doc = fakeDoc(), root = doc.createElement("div");
  const drafts = new Drafts({ kv: memKv(), project: f.session.projectId, path: "a.ipynb", tab: "t" });
  const timers = new Map();
  const env = { historyDiscardMs: 23, setTimeout(fn, ms) { timers.set(fn, ms); return fn; }, clearTimeout(fn) { timers.delete(fn); } };
  const st = new CocalcProjectStore({ ...f, drafts, env, path: "a.ipynb", writes: true });
  let sealed = false, attempts = 0;
  const end = drafts.endSession.bind(drafts);
  drafts.endSession = () => { sealed = [...f.disk.keys()].some((p) => p.includes("/seg-123-")); return end(); };
  trustBar({ session: f.session, store: st, root, doc, clearLocal: async () => {},
    flushEdits: async () => { throw new Error("unsaved edit"); } });
  const skip = mode === "EXAM_MODE" || mode === "read-only";
  st.attachHistory(skip ? new Promise(() => {}) :
    Promise.resolve({ on: () => () => {}, patches: () => [{ time: "a", wall: 123 }] }));
  if (mode === "EXAM_MODE") f.lapse(mode);
  else {
    if (mode === "read-only") f.session.caps.write = false;
    await byText(root, "Sign out of Sagebrush").onclick();
  }
  const seal = st.sealHistory.bind(st);
  st.sealHistory = (opts) => { attempts++; return seal(opts); };
  let hung = false;
  if (mode === "hung") st.recorder.seal = () => { hung = true; return new Promise(() => {}); };
  const discard = byText(root, "Sign out and discard what isn't saved");
  await discard.onclick();
  const armedOnly = !attempts && !f.signedOut;
  const done = discard.onclick();
  if (mode === "hung") {
    await settle();
    const deadline = [...timers].find(([, ms]) => ms === 23);
    ok(hung && !f.signedOut && !!deadline, "confirmed discard waits for a hung seal up to historyDiscardMs");
    deadline?.[0]();
  }
  if (mode === "writable") await done;
  else await settle();
  ok(armedOnly && attempts === (skip ? 0 : 1) && sealed === (mode === "writable") && f.signedOut && st.closed && !timers.size,
    "confirmed discard: " + mode + (skip ? " skips unresolved TimeTravel" : mode === "hung" ? " proceeds at the deadline" : " seals before discarding"));
  st.close();
}

// A refused sign-out offers discard. Drive its clock independently of the file replies.
function discardCase(clearLocal) {
  const path = "a.ipynb", f = fakeSession({ files: { [path]: '{"cells":[]}' } });
  const doc = fakeDoc(), root = doc.createElement("div"), timers = new Map();
  let now = 0;
  const env = {
    now: () => now, hidden: () => false, onVisibility: () => () => {},
    setTimeout(fn, ms) { timers.set(fn, now + ms); return fn; }, clearTimeout(fn) { timers.delete(fn); },
  };
  const advance = async (ms) => {
    const end = now + ms;
    await settle();
    for (;;) {
      const next = [...timers].sort((a, b) => a[1] - b[1])[0];
      if (!next || next[1] > end) break;
      const [fn, at] = next;
      timers.delete(fn); now = at; fn(); await settle();
    }
    now = end;
  };
  const drafts = new Drafts({ kv: memKv(), project: f.session.projectId, path, tab: "t" });
  const st = new CocalcProjectStore({ ...f, drafts, env, path, writes: true });
  trustBar({ session: f.session, store: st, root, doc, clearLocal,
    flushEdits: async () => { throw new Error("unsaved edit"); } });
  const history = { on: () => () => {}, patches: () => [{ time: "a", wall: 1 }, { time: "b", wall: 2 }] };
  const arm = async (ready = Promise.resolve(history)) => {
    st.attachHistory(ready);
    await byText(root, "Sign out of Sagebrush").onclick();
    const discard = byText(root, "Sign out and discard what isn't saved");
    await discard.onclick();
    return discard;
  };
  const ids = () => [...f.disk].filter(([p]) => p.includes("/seg-"))
    .flatMap(([, file]) => JSON.parse(gunzipSync(file.bytes)).envs.map((e) => e.time)).join();
  return { f, st, advance, arm, history, ids, timers };
}

for (const mode of ["inflight", "pending"]) {
  let saved = false, cleared;
  const { f, st, advance, arm, ids, timers } = discardCase(async () => { cleared = saved && ids(); });
  const notebook = await st.load();
  if (mode === "pending") {
    st.markEdited(); await st.save(notebook);
    await advance(4900); // 100 ms left of the five-second gap
  }
  const landed = Promise.withResolvers(), reply = Promise.withResolvers(), write = f.files.writeIfUnchanged;
  f.files.writeIfUnchanged = async (...args) => {
    const result = await write(...args);
    landed.resolve(); await reply.promise;
    return result;
  };
  st.markEdited();
  st.save({ ...notebook, cells: [{ type: "code", id: "c", code: "x = 2" }] }).then((result) => saved = result === "saved");
  if (mode === "inflight") await landed.promise;
  const discard = await arm();
  const done = discard.onclick();
  await advance(99);
  ok(st[mode] && !f.calls.create && cleared === undefined, "discard waits for the " + mode + " notebook save");
  await advance(1);
  reply.resolve();
  await done;
  ok(cleared === "a,b" && f.signedOut && !timers.size && !st.stateListeners.size,
    "discard seals both edits before clearing after the " + mode + " save");
}

{
  const listing = Promise.withResolvers(), release = Promise.withResolvers();
  let clears = 0;
  const { f, st, advance, arm, ids } = discardCase(async () => {
    if (++clears === 1) {
      release.resolve();
      await st.recorder.queue.done;
      throw new Error("deletion failed");
    }
  });
  const list = f.files.list;
  f.files.list = async (dir) => {
    const entries = await list(dir);
    if (f.calls.mkdir) { listing.resolve(); await release.promise; }
    return entries;
  };
  const discard = await arm(), done = discard.onclick();
  await listing.promise;
  await advance(3000);
  await done;
  ok(clears === 1 && !f.signedOut && !f.calls.create, "discard: a pre-create listing released during cleanup cannot start a write");
  await discard.onclick(); await discard.onclick();
  ok(clears === 2 && f.signedOut && f.calls.create === 1 && ids() === "a,b", "failed cleanup: retry can seal both edits once");
}

for (const hung of ["seal", "save"]) {
  const ready = Promise.withResolvers(), started = Promise.withResolvers();
  const { f, st, advance, arm, history, timers } = discardCase(async () => {});
  if (hung === "save") st.inflight = {};
  else f.files.create = () => { started.resolve(); return new Promise(() => {}); };
  const discard = await arm(ready.promise);
  let done = false;
  discard.onclick().then(() => done = true);
  await advance(2900);
  ready.resolve(history);
  if (hung === "seal") await started.promise;
  await advance(99);
  ok(!done && !f.signedOut, "history ready at 2900 ms: discard still waits for the hung " + hung + " at 2999 ms");
  await advance(1);
  ok(done && f.signedOut && st.closed && !timers.size && !st.stateListeners.size,
    "readiness and " + hung + " share one discard deadline at 3000 ms and release listeners");
}

// Notebooks left earlier in the session, their recorders still retiring or done without saving: sign-out holds only the
// open notebook's store, and deletes this browser's history all the same.
function leftCase({ open = true } = {}) {
  const f = fakeSession(), doc = fakeDoc(), root = doc.createElement("div"), timers = new Map();
  let now = 0;
  const env = {
    now: () => now, hidden: () => false, onVisibility: () => () => {},
    setTimeout(fn, ms) { timers.set(fn, now + ms); return fn; }, clearTimeout(fn) { timers.delete(fn); },
  };
  const real = (ms) => new Promise((r) => setTimeout(r, ms));
  // (hashing and compression end outside the microtasks)
  const until = async (done) => { for (let i = 0; i < 400 && !done(); i++) await real(5); return !!done(); };
  const advance = async (ms) => {
    const end = now + ms;
    for (;;) {
      const next = [...timers].sort((a, b) => a[1] - b[1])[0];
      if (!next || next[1] > end) break;
      timers.delete(next[0]); now = next[1]; next[0](); await settle();
    }
    now = end; await settle();
  };
  // (the project's creates: held, or failing with a code (or only `once` more), by the notebook's versions they hold)
  const held = new Set(), failing = new Map(), once = new Set(), begun = [], create = f.files.create;
  const idsIn = (bytes) => JSON.parse(gunzipSync(bytes)).envs.map((e) => e.time);
  f.files.create = async (p, bytes) => {
    const ids = idsIn(bytes);
    begun.push(ids.join());
    for (const h of held) if (ids.includes(h.id) && !h.landed) await h.gate.promise;
    for (const [id, code] of failing) if (ids.includes(id)) { if (once.delete(id)) failing.delete(id); throw Object.assign(new Error(code), { code }); }
    const v = await create(p, bytes);
    for (const h of held) if (ids.includes(h.id) && h.landed) await h.gate.promise;
    return v;
  };
  // (`landed`: the write lands and only its reply is held)
  const hold = (id, landed = false) => { const h = { id, landed, gate: Promise.withResolvers() }; held.add(h); return () => { held.delete(h); h.gate.resolve(); }; };
  const saved = () => [...f.disk].filter(([p]) => p.includes("/seg-")).flatMap(([, { bytes }]) => idsIn(bytes)).sort().join();
  const drafts = new Drafts({ kv: memKv(), project: f.session.projectId, path: "open.ipynb", tab: "t" });
  // (each notebook's history by path, which can get a version as the page's does)
  const histories = {};
  const historyOf = (ids) => {
    const items = ids.map((time, i) => ({ time, wall: i + 1 })), listeners = new Set();
    return { patches: () => items, on: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
      add(time, more = {}) { items.push({ time, wall: items.length + 1, ...more }); for (const cb of listeners) cb(); } };
  };
  const show = async (path, ...ids) => {
    const st = new CocalcProjectStore({ ...f, env, path, writes: true, ...(path === "open.ipynb" ? { drafts } : {}) });
    st.attachHistory(Promise.resolve(histories[path] = historyOf(ids)));
    await settle();
    return st;
  };
  const leave = async (path, ...ids) => { const st = await show(path, ...ids), r = st.recorder; st.detachHistory(); return r; };
  const t = { f, root, env, timers, until, advance, real, hold, failing, once, begun, saved, show, leave, histories, drafts, cleared: null, local: null, locks: [], outs: 0, clear: null, flush: null };
  t.bar = async () => {
    t.st = open ? await show("open.ipynb", "o") : null;
    trustBar({ session: f.session, store: t.st, drafts, root, doc, lockEdits: (on) => t.locks.push(on),
      flushEdits: async () => t.flush?.(), onSignedOut: () => { t.outs++; },
      ...(t.local ? { files: t.files ?? f.files, localHistory: t.local } : {}),
      clearLocal: async () => { t.cleared = saved(); await t.clear?.(); } });
  };
  // (the open notebook's "o" in the project and its recorder done with that save: the file lands before the save ends)
  t.openSaved = () => saved() === "o" && !t.st.recorder.trying && !t.st.recorder.hasUnsealed();
  t.signOut = () => { const c = { over: false }; c.done = byText(root, "Sign out of Sagebrush").onclick().then(() => { c.over = true; }); return c; };
  t.discardButton = () => byText(root, "Sign out and discard what isn't saved") ?? byText(root, "Click again to discard: changes not saved to CoCalc are lost");
  t.status = () => all(root).find((e) => e.className === "sb-trust-status").textContent;
  t.refused = (of = "") => t.cleared === null && !f.signedOut && !t.discardButton().hidden && !byText(root, "Sign out of Sagebrush").disabled &&
    t.status() === "Not signed out: edit history" + of + " hasn't been saved to the project yet. Nothing was cleared. Try again, or sign out and discard unsaved history.";
  return t;
}
for (const open of [true, false]) {
  const t = leftCase({ open }), release = t.hold("a"), what = open ? "" : " (no notebook open)";
  await t.bar();
  await t.leave("a.ipynb", "a");
  const s = t.signOut();
  await t.until(() => s.over || t.begun.includes("a")); await t.real(20);
  ok(!s.over && t.cleared === null, "sign-out waits for a notebook left just before" + what);
  release(); await s.done;
  ok(t.f.signedOut && t.cleared === (open ? "a,o" : "a") && !t.timers.size, "…and clears once its last versions are in the project" + what);
}
{
  const t = leftCase(), release = t.hold("a");
  await t.bar();
  const r = await t.leave("a.ipynb", "a"), s = t.signOut();
  await t.until(() => s.over || (t.begun.includes("a") && t.openSaved()));
  await t.advance(9_999);
  ok(!s.over && t.cleared === null, "a retirement that hangs: sign-out still waits before the retirement's own limit");
  await t.advance(1); await t.until(() => s.over && r.closed && !t.timers.size);
  ok(s.over && t.refused(' of "a.ipynb"') && r.closed && !t.timers.size, "…and is refused when it ends unsaved, nothing cleared, the discard offered");
  release(); await t.until(() => t.saved() === "a,o");
  await t.signOut().done;
  ok(t.f.signedOut && t.cleared === "a,o" && t.begun.filter((b) => b === "a").length === 1, "…its write landing late: the next sign-out goes on, nothing written twice");
}
{
  // (the save of the notebook left never ends: the retirement may take 20 s, sign-out 13 s)
  const t = leftCase();
  await t.bar();
  const a = await t.show("a.ipynb", "a");
  a.inflight = {};
  a.detachHistory();
  const s = t.signOut();
  await t.until(() => s.over || t.openSaved());
  t.hold("a");
  await t.advance(5_000); a.inflight = null; a.emitState();
  await t.until(() => s.over || t.begun.includes("a"));
  await t.advance(7_999);
  const waiting = !s.over;
  await t.advance(1); await t.until(() => s.over);
  ok(waiting && t.refused(' of "a.ipynb" (still being saved)'), "a retirement longer than sign-out's own limits: refused at 13 s, not before or after");
}
{
  const t = leftCase();
  t.failing.set("a", "DISK_FULL");
  await t.bar();
  const r = await t.leave("a.ipynb", "a");
  await t.until(() => r.closed);
  await t.signOut().done;
  ok(t.refused(' of "a.ipynb" (disk full)'), "a retirement that failed before sign-out: refused, nothing cleared, the discard offered");
  t.failing.clear();
  await t.signOut().done;
  ok(t.f.signedOut && t.cleared === "a,o" && !t.timers.size, "…and the next try saves what it left, then clears");
}
{
  const t = leftCase(), release = t.hold("b");
  t.failing.set("a", "DISK_FULL");
  await t.bar();
  await t.leave("a.ipynb", "a"); await t.leave("b.ipynb", "b");
  const s = t.signOut();
  await t.until(() => s.over || t.begun.includes("b")); await t.real(20);
  const waiting = !s.over;
  release(); await s.done;
  ok(waiting && t.refused(' of "a.ipynb" (disk full)') && t.saved() === "b,o", "two notebooks left in quick succession: both waited for, one unsaved refuses");
}
{
  // (the bar's own file left, and being opened again (its history not attached yet) while its old recorder retires)
  const t = leftCase(), release = t.hold("a1");
  t.failing.set("a1", "DISK_FULL");
  await t.bar();
  await t.leave("open.ipynb", "a1"); t.st.detachHistory();
  const s = t.signOut();
  await t.until(() => s.over || t.begun.length); await t.real(20);
  const waiting = !s.over;
  release(); await s.done;
  ok(waiting && t.refused(' of "open.ipynb" (disk full)'), "the same file being opened again while its old recorder retires: waited for, and refused when that fails");
  t.st.attachHistory(Promise.resolve({ on: () => () => {}, patches: () => ["a1", "o"].map((time, i) => ({ time, wall: i + 1 })) }));
  await settle();
  // (what the old recorder left fails once more, then the open history's own seal in the same folder saves it)
  const before = t.begun.length;
  t.once.add("a1"); await t.signOut().done;
  ok(t.f.signedOut && t.cleared === "a1,o" && t.begun.length === before + 2, "…opened, its own seal saves what the old recorder couldn't: each version once, then cleared");
}
{
  const t = leftCase(), release = t.hold("a");
  await t.bar();
  const r = await t.leave("a.ipynb", "a"), s = t.signOut();
  // (the open notebook's own "o" in the project first: the lapse is to meet only the retirement's write)
  await t.until(() => s.over || (t.begun.includes("a") && t.openSaved()));
  t.f.lapse("SID_DEAD"); await settle();
  const once = s.over && t.cleared === null && /lapsed while saving\. Nothing was cleared/.test(t.status());
  // (the write under way is refused, the sign-in still lapsed, and the retirement ends before it is back)
  release(); await t.until(() => r.closed && t.saved() === "o");
  const failed = r.closed && t.saved() === "o";
  t.f.session.reauth().catch(() => {}); t.f.reauthAnswer(true);
  await t.signOut().done;
  ok(once && failed && t.f.signedOut && t.cleared === "a,o" && t.begun.filter((b) => b === "a").length === 2,
    "a lapse while a retirement is waited for: refused at once, its write failing; reconnected, sign-out writes it again and clears");
}
{
  const t = leftCase();
  await t.bar();
  const a = await t.show("a.ipynb", "a");
  t.f.lapse("SID_DEAD"); a.detachHistory(); await settle();
  t.f.session.reauth().catch(() => {}); t.f.reauthAnswer(true);
  await t.signOut().done;
  ok(t.f.signedOut && t.cleared === "a,o", "a notebook left while the sign-in was lapsed: saved at sign-out once reconnected");
}
for (const hung of [false, true]) {
  const t = leftCase(), release = t.hold("a");
  t.failing.set("o", "DISK_FULL");
  await t.bar();
  await t.signOut().done; // (refused over the open notebook's history: the discard is offered)
  t.failing.clear();
  await t.leave("a.ipynb", "a");
  await t.discardButton().onclick();
  let over = false;
  const done = t.discardButton().onclick().then(() => { over = true; });
  await t.until(() => over || t.begun.includes("a")); await t.real(20);
  await t.advance(2_999);
  const waiting = !over && t.cleared === null;
  if (hung) await t.advance(1); else release();
  await done;
  ok(waiting && t.f.signedOut && t.cleared === (hung ? "o" : "a,o"), "confirmed discard: a retirement " + (hung ? "that hangs is let go at historyDiscardMs" : "has its chance to be saved"));
}
{
  const t = leftCase();
  t.hold("a");
  await t.bar();
  await t.leave("a.ipynb", "a");
  const s = t.signOut();
  await t.until(() => s.over || t.begun.includes("a")); await t.real(20);
  const waiting = !s.over;
  t.f.signOutElsewhere(); await t.advance(13_000); await t.until(() => s.over);
  ok(waiting && t.cleared === null && !t.locks.includes(false) && t.status() === "Signed out of Sagebrush in another tab of this project. Your files stay in CoCalc.",
    "signed out in another tab while a retirement is waited for: that sign-out stands, the editor stays locked");
}

// (what a refusal says of notebooks no longer shown: which, and why, as plain text)
{
  const t = leftCase();
  await t.bar();
  const folder = (path) => `.local/share/sagebrush/history/v1/${createHash("sha256").update(path).digest("hex")}/`;
  for (let i = 0; i < 256; i++) t.f.touch(folder("hw/full.ipynb") + i, "");
  const r = await t.leave("hw/full.ipynb", "a");
  await t.until(() => r.closed);
  await t.signOut().done;
  ok(t.refused(' of "full.ipynb" (history folder limit reached)'), "a left notebook's history folder is full: the refusal names it and says so");
}
{
  const t = leftCase();
  await t.bar();
  const path = "gone.ipynb";
  t.f.touch(path, '{"cells":[]}');
  const a = await t.show(path, "a");
  await a.load();
  t.f.disk.delete(path); await a.check();
  a.detachHistory(); await settle();
  await t.signOut().done;
  const first = t.refused(' of "gone.ipynb" (the file isn\'t there any more)');
  await t.signOut().done;
  ok(first && t.refused(' of "gone.ipynb" (the file isn\'t there any more)') && !t.begun.includes("a"), "a left notebook's file deleted: said so on each try, nothing written for it");
}
{
  const t = leftCase(), name = "<img src=x>\u202e" + "é".repeat(200) + ".ipynb";
  for (const id of ["a", "b", "c"]) t.failing.set(id, "DISK_FULL");
  await t.bar();
  const rs = [await t.leave("hw/" + name, "a")];
  await t.until(() => rs[0].closed);
  for (const id of ["b", "c"]) rs.push(await t.leave(id + ".ipynb", id));
  await t.until(() => rs.every((r) => r.closed));
  await t.signOut().done;
  ok(t.refused(` of "<img src=x>${"é".repeat(48)}…" (disk full) and 2 more notebooks`), "several left unsaved: the first named, a long name cut and kept as text, the others counted");
}
// (the reason is the last try's)
{
  const t = leftCase();
  t.failing.set("a", "DISK_FULL");
  await t.bar();
  const a = await t.show("a.ipynb", "a"), r = a.recorder;
  a.detachHistory(); await t.until(() => r.closed);
  a.inflight = {}; // (a save of its notebook that never ends: the retry isn't begun)
  const s1 = t.signOut();
  await t.until(() => s1.over || t.openSaved()); await t.advance(10_000); await t.until(() => s1.over);
  const kept = t.refused(' of "a.ipynb" (disk full)') && t.begun.filter((b) => b === "a").length === 1;
  a.inflight = null; t.failing.clear(); t.hold("a");
  const s2 = t.signOut();
  await t.until(() => s2.over || t.begun.filter((b) => b === "a").length === 2); await t.advance(10_000); await t.until(() => s2.over);
  ok(kept && t.refused(' of "a.ipynb"'), "a full disk, then a retry that only times out: no longer said to be full; kept while no retry has begun");
}
{
  const t = leftCase();
  t.failing.set("a", "DISK_FULL");
  await t.bar();
  const a = await t.show("a.ipynb", "a"), r = a.recorder;
  await r.flush();
  const full = /disk full/.test(r.notice);
  t.failing.clear(); t.hold("a"); a.detachHistory();
  const s = t.signOut(), n = t.begun.length;
  await t.until(() => s.over || (t.begun.slice(n).includes("a") && t.openSaved())); await t.advance(10_000); await t.until(() => s.over);
  ok(full && t.refused(' of "a.ipynb"'), "a full disk while the notebook was open, its last save then timing out: not said to be full");
}
// (the open notebook's history while the others are waited for)
for (const how of ["saved", "fails", "hangs"]) {
  const t = leftCase(), release = t.hold("a");
  await t.bar();
  await t.leave("a.ipynb", "a");
  const s = t.signOut();
  await t.until(() => s.over || (t.begun.includes("a") && t.openSaved()));
  await t.advance(9_000);
  t.histories["open.ipynb"].add("o2", how === "saved" ? { meta: { journal: true } } : {});
  if (how === "fails") t.failing.set("o2", "DISK_FULL");
  if (how === "hangs") t.hold("o2");
  release();
  if (how === "hangs") {
    await t.until(() => s.over || t.begun.includes("o2")); await t.real(20);
    await t.advance(3_999);
    const waiting = !s.over;
    await t.advance(1); await t.until(() => s.over);
    ok(waiting && t.refused(), "the open history's later version hangs: refused at the same 13 s, in its own words");
  } else {
    await s.done;
    ok(how === "saved" ? t.f.signedOut && t.cleared === "a,o,o2" : t.refused() && t.saved() === "a,o",
      "the open history gets a version while a left notebook is waited for: " + (how === "saved" ? "saved before clearing" : "refused when it can't be saved, in its own words"));
  }
}
{
  const t = leftCase(), release = t.hold("a");
  t.failing.set("o2", "DISK_FULL");
  await t.bar();
  await t.leave("a.ipynb", "a");
  const s = t.signOut();
  await t.until(() => s.over || (t.begun.includes("a") && t.openSaved()));
  t.st.detachHistory(); t.histories["open.ipynb"].add("o2"); // (left, then its last edit's version)
  await t.until(() => t.begun.includes("o2")); release(); await s.done;
  ok(t.refused(' of "open.ipynb" (disk full)') && t.saved() === "a,o", "a notebook left during the wait: waited for too, and named when it can't be saved");
}
// (signed out in another tab: its own sign-out has cleared this origin, and signedOutElsewhere ends this tab)
const ELSEWHERE = "Signed out of Sagebrush in another tab of this project. Your files stay in CoCalc.";
{
  const t = leftCase(), release = t.hold("a", true);
  await t.bar();
  await t.leave("a.ipynb", "a");
  const s = t.signOut();
  await t.until(() => s.over || t.saved() === "a,o");
  t.f.signOutElsewhere(); await settle();
  release(); await s.done; await settle();
  ok(t.cleared === null && t.outs === 1 && t.st.closed && t.status() === ELSEWHERE && !t.locks.includes(false), "signed out in another tab during the wait: this sign-out stops at once, and the page is told once");
}
{
  const t = leftCase();
  let starts = 0;
  await t.bar();
  const end = t.drafts.endSession.bind(t.drafts), start = t.drafts.startSession.bind(t.drafts);
  t.drafts.startSession = (...a) => { starts++; return start(...a); };
  // (the marker written and the step done; the event comes with the last check, which fails)
  let last = false;
  t.drafts.endSession = async () => { await end(); t.drafts.unconfirmed = async () => { last = true; t.f.signOutElsewhere(); throw new Error("disk error"); }; };
  await t.signOut().done; await settle();
  ok(last && !starts && t.outs === 1 && t.status() === ELSEWHERE && !t.locks.includes(false), "signed out in another tab, a later step then failing: the drafts' marker not put back, the status and lock kept");
}
// (the event in the same turn as a step ends, the step's race already won: at each of the microtasks after it)
for (const at of ["the history's seal", "the last check"]) {
  const late = [], wrong = [];
  for (let n = 0; n < 16; n++) {
    const t = leftCase(), next = at === "the last check" ? [t.f.session, "signOut"] : null;
    await t.bar();
    let event = false;
    const emit = async () => { for (let i = 0; i < n; i++) await null; if (!t.f.signedOut) { event = true; t.f.signOutElsewhere(); } };
    // (`f` run as it is, the event following its end)
    const then = (o, k) => { const f = o[k].bind(o); o[k] = (...a) => { const p = f(...a); p.then(emit); return p; }; };
    if (next) {
      const end = t.drafts.endSession.bind(t.drafts);
      t.drafts.endSession = async () => { await end(); then(t.drafts, "unconfirmed"); };
    } else then(t.st, "sealHistory");
    // (what comes after the step: begun before the event, or, wrongly, after it)
    const [o, k] = next ?? [t.st, "clearOrigin"], go = o[k].bind(o);
    o[k] = (...a) => { (event ? wrong : late).push(n); return go(...a); };
    await t.signOut().done; await settle();
    if (t.outs !== 1 || (event && (t.status() !== ELSEWHERE || t.locks.includes(false)))) wrong.push(n);
  }
  ok(!wrong.length && late.length > 0 && late.length < 16, `signed out in another tab in the turn ${at} ends: nothing after it is begun (${wrong})`);
}
{
  const t = leftCase();
  t.hold("a");
  await t.bar();
  await t.leave("a.ipynb", "a");
  const s = t.signOut();
  await t.until(() => s.over || t.begun.includes("a"));
  t.flush = () => { throw new Error("unsaved edit"); };
  t.f.signOutElsewhere(); await settle();
  const offered = !t.discardButton().hidden && !t.discardButton().disabled;
  await t.discardButton().onclick(); await t.discardButton().onclick();
  ok(offered && t.cleared !== null && t.outs === 1 && /^Signed out of Sagebrush on this computer/.test(t.status()), "signed out in another tab during the wait, edits unsaved here: the discard offered works at once");
}
{
  const t = leftCase(), flush = Promise.withResolvers();
  await t.bar();
  await t.st.recorder.seal();
  t.flush = () => flush.promise;
  t.f.signOutElsewhere();
  const s = t.signOut();
  await settle(); flush.resolve(); await s.done; await settle();
  ok(t.cleared === null && t.outs === 1 && t.status() === ELSEWHERE && !t.locks.includes(false), "Sign out clicked while another tab's sign-out is taken in: that one stands");
}
{
  const t = leftCase();
  t.failing.set("a", "DISK_FULL");
  await t.bar();
  await t.leave("a.ipynb", "a");
  await t.signOut().done;
  t.failing.clear(); const release = t.hold("a"), s = t.signOut();
  await settle();
  const off = t.discardButton().disabled;
  t.failing.set("a", "DISK_FULL"); release(); await s.done;
  const on = !t.discardButton().disabled;
  t.hold("a"); await t.discardButton().onclick();
  const done = t.discardButton().onclick();
  await settle(); t.f.signOutElsewhere(); await settle();
  await t.advance(3_000); await done;
  ok(off && on && t.outs === 1 && t.status() === ELSEWHERE, "the discard is off while a sign-out runs, on once it is refused; another tab's sign-out during it tells the page once");
}

// the final review's findings (Codex at a2be02df)
{
  // (1) a second tab keeps a draft while the local history is being deleted: refused, the draft and session kept
  for (const withStore of [false, true]) {
    const f = fakeSession({ files: { "a.ipynb": "{}" } });
    const kv = memKv();
    const d = originDrafts(kv);
    const calls = [];
    const st = withStore ? { ...store(calls), drafts: d, placement: () => "p1" } : null;
    const late = new Drafts({ kv, project: "p", path: "hw/late.ipynb", tab: "tab3", now: () => NOW });
    const clearLocal = async () => { await late.writeDraft({ cells: [] }, "z", 1); };
    const doc = fakeDoc(), root = doc.createElement("div");
    trustBar({ session: f.session, store: st, drafts: withStore ? null : d, clearLocal, root, doc });
    await byText(root, "Sign out of Sagebrush").onclick();
    ok(!f.signedOut && kv.entries() === 1 && /Copies not yet confirmed in CoCalc were kept/.test(all(root).find((e) => e.className === "sb-trust-status").textContent), `a draft another tab kept during the history's deletion (${withStore ? "a notebook open" : "none open"}): refused, the draft and session kept`);
    await settle();
    ok(kv.m.has(SESSION_MARKER) && kv.m.get(SESSION_MARKER).out === undefined && kv.m.get(SESSION_MARKER).outBy?.unknown === undefined, `…and refused, the session marker is back, so drafts are kept again (${withStore ? "a notebook open" : "none open"})`);
  }
}
{
  // (2) access revoked while a save is in flight: the attempt ends at once, refused, Sign out usable again
  const doc = fakeDoc(), root = doc.createElement("div"), h = session();
  const stuck = { unsynced: () => true, push: () => new Promise(() => {}), clearOrigin: async () => {} };
  const bar = trustBar({ session: h.s, store: stuck, root, doc });
  const p = byText(bar.el, "Sign out of Sagebrush").onclick();
  await settle();
  h.emit("authLapse", { reason: "NOT_COLLABORATOR" });
  const done = await Promise.race([p.then(() => "done"), new Promise((r) => setTimeout(() => r("pending"), 200))]);
  const st = all(bar.el).find((e) => e.className === "sb-trust-status").textContent;
  ok(done === "done" && /lapsed while saving\. Nothing was cleared\./.test(st) && !byText(bar.el, "Sign out of Sagebrush").disabled && byText(bar.el, "Reconnect").hidden && !h.calls.includes("signOut"), `a lapse while the save waits: the sign-out ends, refused (${done}; ${st.slice(0, 80)})`);
}
{
  // (backlog) a lapse after a done sign-out changes nothing; an older Reconnect never hides a newer lapse
  const doc = fakeDoc(), root = doc.createElement("div"), h = session();
  const bar = trustBar({ session: h.s, store: store(h.calls), clearLocal: async () => {}, root, doc });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  h.emit("authLapse", { reason: "SID_DEAD" });
  ok(byText(bar.el, "Reconnect").hidden && /^Signed out of Sagebrush/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "after sign-out, a late lapse shows no Reconnect, and the bar stays signed out");
  const doc2 = fakeDoc(), root2 = doc2.createElement("div"), h2 = session();
  let resolve;
  h2.s.reauth = () => { h2.calls.push("reauth"); return new Promise((r) => { resolve = r; }); };
  const bar2 = trustBar({ session: h2.s, root: root2, doc: doc2 });
  h2.emit("authLapse", { reason: "SID_DEAD" });
  const rp = byText(bar2.el, "Reconnect").onclick();
  h2.emit("reconnected");
  h2.emit("authLapse", { reason: "PROJECT_ARCHIVED" });
  resolve();
  await rp;
  ok(/Restore the project in CoCalc/.test(all(bar2.el).find((e) => e.className === "sb-trust-lapse").textContent), "an older Reconnect resolving never hides a newer archive warning");
}

// #5969: a sign-in that can't come back offers Download and a discarding sign-out, asked twice; it deletes everything
{
  const h = session();
  const doc = fakeDoc(), root = doc.createElement("div");
  const kv = memKv();
  await kv.put(draftKey("p", "hw/a.ipynb", "t1"), { kind: "draft", doc: { cells: [] }, baseSha: "x", editGen: 1, time: NOW });
  await kv.put(draftKey("p", "hw/a.ipynb", "t1") + "~recovery", { kind: "recovery", doc: { cells: [] }, savedSha: "y", savedAt: NOW, placementAtSave: "p1", placementChangedAt: null, confirmations: [] });
  let downloads = 0, out = 0;
  const bar = trustBar({ session: h.s, drafts: originDrafts(kv), clearLocal: async () => { h.calls.push("clearLocal"); }, root, doc, onDownload: () => downloads++, onSignedOut: () => out++ });
  const discard = byText(bar.el, "Sign out and discard what isn't saved"), download = byText(bar.el, "Download this notebook");
  ok(discard.hidden && download.hidden, "no lapse: neither Download nor the discarding sign-out is offered");
  h.emit("authLapse", { reason: "SID_DEAD" });
  // (coordinator ruling at 68d91787: never Reconnect alone)
  ok(!discard.hidden && !download.hidden && !byText(bar.el, "Reconnect").hidden, "an ended sign-in (Reconnect can help): Download and the discarding sign-out offered beside Reconnect");
  h.emit("authLapse", { reason: "NOT_COLLABORATOR" });
  ok(!discard.hidden && !download.hidden, "no longer a collaborator: Download and the discarding sign-out are offered");
  download.onclick();
  ok(downloads === 1, "Download calls the page's download");
  await discard.onclick();
  ok(kv.entries() === 2 && !h.calls.includes("signOut") && /Click again/.test(discard.textContent), "the first click only asks again: nothing deleted, still signed in");
  await discard.onclick();
  const st = all(bar.el).find((e) => e.className === "sb-trust-status").textContent;
  ok(kv.entries() === 0 && h.calls.join(",") === "clearLocal,signOut" && out === 1, `the second click: every draft and copy deleted (unconfirmed too), the history, then the session (${h.calls.join(",")})`);
  ok(/notebooks kept only in this browser's own workspace stay on this computer/.test(st) && discard.hidden && download.hidden, "…and the bar says the local workspace stays, the buttons gone");
}
{
  // (exam mode and an archived project offer it too; a reconnect disarms and hides it; no page download: not offered)
  const h = session({ lapsed: true, lapseReason: "EXAM_MODE" });
  const doc = fakeDoc(), root = doc.createElement("div");
  const bar = trustBar({ session: h.s, drafts: originDrafts(memKv()), clearLocal: async () => {}, root, doc });
  const discard = byText(bar.el, "Sign out and discard what isn't saved"), download = byText(bar.el, "Download this notebook");
  ok(!discard.hidden && download.hidden, "exam mode at start: the discarding sign-out offered; Download not, with no page download");
  await discard.onclick();
  h.emit("reconnected");
  ok(discard.hidden && discard.textContent === "Sign out and discard what isn't saved" && !h.calls.includes("signOut"), "a reconnect hides it and takes back the first click");
  h.emit("authLapse", { reason: "PROJECT_ARCHIVED" });
  ok(!discard.hidden, "an archived project offers it");
}

// (Codex at 7b99dffc) a draft written while the history is deleted is discarded too; drafts go before the history;
// two discards at once count each entry once
{
  const h = session({ lapsed: true, lapseReason: "NOT_COLLABORATOR" });
  const doc = fakeDoc(), root = doc.createElement("div");
  const kv = memKv();
  await kv.put(draftKey("p", "hw/a.ipynb", "t1"), { kind: "draft", doc: { cells: [] }, baseSha: "x", editGen: 1, time: NOW });
  let draftsWhenHistory = -1;
  const other = new Drafts({ kv, project: "p", path: "hw/b.ipynb", tab: "t2", now: () => NOW });
  let otherWrite = null;
  const clearLocal = async () => { draftsWhenHistory = kv.entries(); otherWrite = await other.writeDraft({ cells: [] }, "y", 1).then(() => "kept", (e) => e.code); };
  const bar = trustBar({ session: h.s, drafts: originDrafts(kv), clearLocal, root, doc });
  const discard = byText(bar.el, "Sign out and discard what isn't saved");
  await discard.onclick(); await discard.onclick();
  ok(draftsWhenHistory === 0, "the drafts are discarded before the history is deleted");
  ok(otherWrite === "SIGNED_OUT" && kv.entries() === 0 && h.calls.includes("signOut"), "a draft another notebook tries to keep while the history goes: refused (the marker went first), then signed out");
  const kv2 = memKv();
  kv2.update = async (k, f) => { const r = f(kv2.m.get(k)); if (r === null) kv2.m.delete(k); else if (r !== undefined) kv2.m.set(k, r); };
  await kv2.put(draftKey("p", "hw/a.ipynb", "t1"), { kind: "draft", doc: { cells: [] }, baseSha: "x", editGen: 1, time: NOW });
  const [n1, n2] = await Promise.all([originDrafts(kv2).discardAll(), originDrafts(kv2).discardAll()]);
  ok(n1 + n2 === 1 && kv2.entries() === 0, `two discards at once count the one entry once (${n1} + ${n2})`);
}

// (coordinator ruling at 0b01a3f0) the session marker goes first, so after it no tab keeps a draft, and one scan finds
// all there is; nothing touches storage after the session goes
{
  // (two tabs: the other keeps a draft just before the marker goes (found by the scan), and tries again while the
  //  history goes and while the session goes (refused); the bar says done with no draft left)
  const h = session({ lapsed: true, lapseReason: "NOT_COLLABORATOR" });
  const doc = fakeDoc(), root = doc.createElement("div");
  const kv = memKv();
  const d = originDrafts(kv), other = new Drafts({ kv, project: "p", path: "hw/z.ipynb", tab: "t2", now: () => NOW });
  const tries = [];
  const save = async () => tries.push(await other.writeDraft({ cells: [] }, "z", tries.length + 1).then(() => "kept", (e) => e.code));
  const end = d.endSession.bind(d);
  d.endSession = async () => { await save(); return end(); };
  h.s.signOut = async () => { await save(); h.calls.push("signOut"); };
  const bar = trustBar({ session: h.s, drafts: d, clearLocal: save, root, doc });
  const discard = byText(bar.el, "Sign out and discard what isn't saved");
  await discard.onclick(); await discard.onclick();
  const st = all(bar.el).find((e) => e.className === "sb-trust-status").textContent;
  ok(tries.join() === "kept,SIGNED_OUT,SIGNED_OUT" && kv.entries() === 0 && kv.m.get(SESSION_MARKER)?.outBy?.unknown !== undefined && /^Signed out of Sagebrush on this computer/.test(st), `two tabs: a draft kept before the marker went is discarded by the one scan, every later one refused; signed out, no draft left (${tries})`);
}
{
  // (an autosave the other tab queued before sign-out, run after the bar says done: refused, nothing left)
  const h = session({ lapsed: true, lapseReason: "NOT_COLLABORATOR" });
  const doc = fakeDoc(), root = doc.createElement("div");
  const kv = memKv();
  const other = new Drafts({ kv, project: "p", path: "hw/z.ipynb", tab: "t2", now: () => NOW });
  let release; const slow = other.run(() => new Promise((r) => (release = r)));
  const queued = other.writeDraft({ cells: [] }, "z", 1).then(() => "kept", (e) => e.code);
  let called = 0;
  const bar = trustBar({ session: h.s, drafts: originDrafts(kv), clearLocal: async () => {}, root, doc, onSignedOut: () => called++ });
  const discard = byText(bar.el, "Sign out and discard what isn't saved");
  await discard.onclick(); await discard.onclick();
  const done = /^Signed out of Sagebrush on this computer/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent);
  release(); await slow;
  ok(done && called === 1 && (await queued) === "SIGNED_OUT" && kv.entries() === 0, "an autosave queued before sign-out, run after it is done: refused, no draft left");
}
{
  // (storage failing after the session went: nothing there touches it, so the bar says signed out and the page's
  //  callback runs; storage failing before: not signed out, the session kept, and the marker back)
  const h = session({ lapsed: true, lapseReason: "NOT_COLLABORATOR" });
  const doc = fakeDoc(), root = doc.createElement("div");
  const kv = memKv();
  let broken = false, called = 0;
  for (const m of ["get", "put", "del", "keys"]) { const f = kv[m]; kv[m] = async (...a) => { if (broken) throw Object.assign(new Error("The database connection is closing."), { name: "InvalidStateError" }); return f(...a); }; }
  h.s.signOut = async () => { h.calls.push("signOut"); broken = true; };
  const bar = trustBar({ session: h.s, drafts: originDrafts(kv), clearLocal: async () => {}, root, doc, onSignedOut: () => called++ });
  const discard = byText(bar.el, "Sign out and discard what isn't saved");
  await discard.onclick(); await discard.onclick();
  ok(/^Signed out of Sagebrush on this computer/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent) && called === 1, "storage failing once the session went: signed out, the page's callback run");
  const h2 = session({ lapsed: true, lapseReason: "NOT_COLLABORATOR" });
  const kv2 = memKv(), root2 = doc.createElement("div");
  await kv2.put(draftKey("p", "hw/a.ipynb", "t1"), { kind: "draft", doc: { cells: [] }, baseSha: "x", editGen: 1, time: NOW });
  const keys = kv2.keys; kv2.keys = async () => { throw Object.assign(new Error("The database connection is closing."), { name: "InvalidStateError" }); };
  const bar2 = trustBar({ session: h2.s, drafts: originDrafts(kv2), clearLocal: async () => {}, root: root2, doc });
  const discard2 = byText(bar2.el, "Sign out and discard what isn't saved");
  await discard2.onclick(); await discard2.onclick(); await settle();
  kv2.keys = keys;
  ok(!h2.calls.includes("signOut") && /^Not signed out/.test(all(bar2.el).find((e) => e.className === "sb-trust-status").textContent) && kv2.m.get(SESSION_MARKER)?.out === undefined && kv2.m.get(SESSION_MARKER)?.outBy?.unknown === undefined && kv2.m.has(SESSION_MARKER), "storage failing before the session went: not signed out, the session kept, the marker back");
}

// (coordinator ruling at 68d91787) the editor's own edits, autosave still to run, flushed before sign-out decides
{
  // (signed in, an edit whose autosave hasn't run: flushed, refused (it can't be saved), sign-out refused and the way
  //  out offered; nothing pushed, cleared or signed out)
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session();
  let flushed = 0;
  const bar = trustBar({ session: s, store: store(calls), clearLocal: async () => { calls.push("clearLocal"); }, root, doc, onDownload: () => {},
    flushEdits: async () => { flushed++; throw new Error("not saved: read-only here"); } });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  const st = all(bar.el).find((e) => e.className === "sb-trust-status").textContent;
  ok(flushed === 1 && calls.length === 0 && /^Not signed out: this notebook has changes not saved to CoCalc yet\. Download it to keep them, or sign out and discard them\. Nothing was cleared\./.test(st) && !byText(bar.el, "Sign out and discard what isn't saved").hidden && !byText(bar.el, "Download this notebook").hidden, `an edit still waiting for autosave: flushed first, sign-out refused, Download and discard offered, nothing done (${st})`);
}
{
  // (a flush that never answers: taken as unsaved after the wait, never as saved)
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session();
  const bar = trustBar({ session: s, store: store(calls), clearLocal: async () => {}, root, doc, flushEdits: () => new Promise(() => {}) });
  const t0 = Date.now();
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  ok(calls.length === 0 && Date.now() - t0 >= 2900 && Date.now() - t0 < 4500 && /^Not signed out/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "a flush that never answers: unsaved after the wait (3 s, no longer), not signed out");
}
{
  // (lapsed, with an edit not saved: Download and discard offered beside Reconnect, the lapse said; nothing else done)
  const h = session({ lapsed: true, lapseReason: "SID_DEAD" });
  const doc = fakeDoc(), root = doc.createElement("div");
  const bar = trustBar({ session: h.s, drafts: originDrafts(memKv()), clearLocal: async () => {}, root, doc, onDownload: () => {}, flushEdits: async () => { throw new Error("not saved: read-only here"); } });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  const st = all(bar.el).find((e) => e.className === "sb-trust-status").textContent;
  ok(/^Not signed out: your CoCalc sign-in lapsed, and this notebook has changes not saved to CoCalc\. Reconnect, or Download/.test(st) && !byText(bar.el, "Reconnect").hidden && !byText(bar.el, "Sign out and discard what isn't saved").hidden && !byText(bar.el, "Download this notebook").hidden && !h.calls.includes("signOut"), `lapsed with an unsaved edit: Reconnect, Download and discard offered (${st.slice(0, 70)})`);
  const h2 = session({ lapsed: true, lapseReason: "SID_DEAD" });
  const root2 = doc.createElement("div");
  const bar2 = trustBar({ session: h2.s, drafts: originDrafts(memKv()), clearLocal: async () => {}, root: root2, doc, flushEdits: async () => {} });
  await byText(bar2.el, "Sign out of Sagebrush").onclick();
  ok(/^Not signed out: reconnect first/.test(all(bar2.el).find((e) => e.className === "sb-trust-status").textContent), "lapsed with nothing unsaved: reconnect first, as before");
}

// (coordinator ruling at 805b2deb) the editor locked from the click until sign-out is refused (unlocked) or done
{
  // (refused: locked, then unlocked; the flush ran while locked)
  const doc = fakeDoc(), root = doc.createElement("div"), { s, calls } = session();
  const locks = [];
  let lockedAtFlush = null;
  const bar = trustBar({ session: s, store: store(calls), clearLocal: async () => {}, root, doc, lockEdits: (on) => locks.push(on),
    flushEdits: async () => { lockedAtFlush = locks.at(-1); throw new Error("not saved: read-only here"); } });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  ok(locks.join() === "true,false" && lockedAtFlush === true, `a refused sign-out: the editor locked from the click (the flush ran locked), unlocked when refused (${locks})`);
  // (done: locked, never unlocked; the page goes)
  const s2 = session(), locks2 = [], root2 = doc.createElement("div");
  const bar2 = trustBar({ session: s2.s, store: store(s2.calls), clearLocal: async () => {}, root: root2, doc, lockEdits: (on) => locks2.push(on), flushEdits: async () => {} });
  await byText(bar2.el, "Sign out of Sagebrush").onclick();
  ok(locks2.join() === "true" && s2.calls.at(-1) === "signOut", `a done sign-out: locked from the click, never unlocked (${locks2})`);
}
{
  // (the discard: locked from the confirming click; refused, unlocked; done, locked)
  for (const fail of [true, false]) {
    const h = session({ lapsed: true, lapseReason: "NOT_COLLABORATOR" });
    const doc = fakeDoc(), root = doc.createElement("div"), locks = [];
    if (fail) h.s.signOut = async () => { throw new Error("hub down"); };
    const bar = trustBar({ session: h.s, drafts: originDrafts(memKv()), clearLocal: async () => {}, root, doc, lockEdits: (on) => locks.push(on) });
    const discard = byText(bar.el, "Sign out and discard what isn't saved");
    await discard.onclick();
    const afterFirst = locks.join();
    await discard.onclick();
    ok(afterFirst === "" && locks.join() === (fail ? "true,false" : "true"), `the discard ${fail ? "refused: locked, then unlocked" : "done: locked, never unlocked"}; the first click locks nothing (${locks})`);
  }
  // (lapsed: locked while it decides, then unlocked: nothing was done)
  const h = session({ lapsed: true, lapseReason: "SID_DEAD" }), locks = [];
  const doc = fakeDoc(), root = doc.createElement("div");
  const bar = trustBar({ session: h.s, drafts: originDrafts(memKv()), clearLocal: async () => {}, root, doc, lockEdits: (on) => locks.push(on), flushEdits: async () => {} });
  await byText(bar.el, "Sign out of Sagebrush").onclick();
  ok(locks.join() === "true,false", `lapsed: locked while it decides, unlocked after (${locks})`);
}

// #6318: signed out by another of the project's tabs
{
  // (nothing unsaved: this tab signed out too; its store closed, the page told once, the editor locked)
  const h = session(), doc = fakeDoc(), root = doc.createElement("div"), locks = [];
  let closed = 0, out = 0;
  const st = { ...store(h.calls), close() { closed++; } };
  const bar = trustBar({ session: h.s, store: st, clearLocal: async () => {}, root, doc, onSignedOut: () => out++, lockEdits: (on) => locks.push(on), flushEdits: async () => {} });
  h.emit("signedOut", { elsewhere: true }); await settle();
  const t = all(bar.el).find((e) => e.className === "sb-trust-status").textContent;
  ok(/^Signed out of Sagebrush in another tab of this project/.test(t) && out === 1 && closed === 1 && locks.join() === "true" && byText(bar.el, "Sign out of Sagebrush").hidden, `another tab's sign-out, nothing unsaved here: signed out too, the store closed, the page told (${t.slice(0, 60)})`);
  h.emit("signedOut", { elsewhere: true }); h.emit("authLapse", { reason: "SID_DEAD" }); await settle();
  ok(out === 1 && /^Signed out of Sagebrush in another tab/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "…and nothing after changes it (told once)");
}
{
  // (edits not saved here: kept, the editor locked, Download and the confirmed discard offered; the page not told
  //  until the discard is confirmed)
  const h = session(), doc = fakeDoc(), root = doc.createElement("div"), locks = [];
  let out = 0, downloads = 0;
  const kv = memKv();
  const bar = trustBar({ session: h.s, drafts: originDrafts(kv), clearLocal: async () => {}, root, doc, onSignedOut: () => out++, onDownload: () => downloads++, lockEdits: (on) => locks.push(on),
    flushEdits: async () => { throw new Error("not saved: read-only here"); } });
  h.emit("signedOut", { elsewhere: true }); await settle();
  const t = all(bar.el).find((e) => e.className === "sb-trust-status").textContent;
  const discard = byText(bar.el, "Sign out and discard what isn't saved"), dl = byText(bar.el, "Download this notebook");
  ok(/^Signed out of Sagebrush in another tab of this project\. This notebook has changes not saved to CoCalc: Download it to keep them, or discard them\./.test(t) && out === 0 && !discard.hidden && !dl.hidden && locks.join() === "true", `another tab's sign-out with edits not saved here: kept, locked, Download and discard offered, the page not told (${t.slice(0, 70)})`);
  dl.onclick();
  await discard.onclick();
  ok(downloads === 1 && out === 0, "…Download gives the page's copy; one click on discard changes nothing");
  await discard.onclick();
  ok(out === 1 && /^Signed out of Sagebrush on this computer/.test(all(bar.el).find((e) => e.className === "sb-trust-status").textContent), "…the confirmed discard: the page told, signed out");
}

// #6711, #6737: a confirmed discard refused says how far it got: nothing discarded, some drafts may have been, or every
// stored draft discarded with the history still to go (a timeout, a deletion still held open and its late end)
{
  const BUSY = "this computer's history isn't deleted yet (another Sagebrush tab of this project may still have it open)";
  const run = async ({ clearLocal = async () => {}, drafts: wrap = (d) => d, signOutFails = false } = {}) => {
    const h = session({ lapsed: true, lapseReason: "PROJECT_ARCHIVED" });
    if (signOutFails) h.s.signOut = async () => { throw new Error("hub down"); };
    const doc = fakeDoc(), root = doc.createElement("div");
    const kv = memKv();
    await kv.put(draftKey("p", "hw/a.ipynb", "t1"), { kind: "draft", doc: { cells: [] }, baseSha: "x", editGen: 1, time: NOW });
    const bar = trustBar({ session: h.s, drafts: wrap(originDrafts(kv)), clearLocal, root, doc });
    const discard = byText(bar.el, "Sign out and discard what isn't saved");
    await discard.onclick(); await discard.onclick();
    return { kv, h, discard, st: () => all(bar.el).find((e) => e.className === "sb-trust-status").textContent };
  };
  {
    const r = await run({ clearLocal: async () => { throw new Error("deleting this computer's history timed out"); } });
    ok(r.kv.entries() === 0 && !r.h.calls.includes("signOut") && r.st() === "Not signed out: deleting this computer's history timed out. This computer's drafts were discarded; try again to finish." && !r.discard.hidden && !r.discard.disabled, `a discard whose history deletion times out: the drafts said discarded, not "may have been"; still signed in (${r.st()})`);
  }
  {
    const r = await run({ signOutFails: true });
    ok(r.kv.entries() === 0 && /^Not signed out: hub down\. This computer's drafts were discarded; try again to finish\.$/.test(r.st()), `…the session's sign-out failing after the history went: the drafts said discarded (${r.st()})`);
  }
  for (const [outcome, expect] of [["failed", /^Not signed out: this computer's Sagebrush history couldn't be deleted\. This computer's drafts were discarded; try again to finish\.$/], ["deleted", /^Not signed out: this computer's history isn't deleted yet \(another Sagebrush tab of this project may still have it open\)\. This computer's drafts were discarded\. Its history will finish deleting once no other tab has it open \(keep this tab open, or try again to finish\)\.$/]]) {
    let end; const late = new Promise((res) => (end = res));
    const r = await run({ clearLocal: async () => { throw Object.assign(new Error(BUSY), { code: "LOCAL_HISTORY_BUSY", late }); } });
    const before = r.st();
    end(outcome); await new Promise((res) => setTimeout(res, 0));
    ok(r.kv.entries() === 0 && /This computer's drafts were discarded\. Its history will finish deleting/.test(before) && expect.test(r.st()), `a discard with the history held open (#6737): the drafts said discarded, the history pending; after a late "${outcome}" ${outcome === "failed" ? "corrected" : "left as it was"} (${r.st()})`);
  }
  {
    const r = await run({ drafts: (d) => { d.endSession = async () => { throw new Error("storage full"); }; return d; } });
    ok(r.kv.entries() === 1 && /^Not signed out: storage full\. Nothing was discarded; try again\.$/.test(r.st()), `…the session marker refused: nothing discarded, the draft kept (${r.st()})`);
  }
  {
    const r = await run({ drafts: (d) => { d.discardAll = async () => { throw new Error("disk error"); }; return d; } });
    ok(/^Not signed out: disk error\. Some of this computer's drafts may have been discarded; try again\.$/.test(r.st()), `…the scan failing part way: some drafts may have been discarded (${r.st()})`);
  }
  {
    // (#11116's review: two tabs' discards overlap; the other tab's, refused, puts the marker back and autosaves a draft
    //  after this one's scan read the keys: that draft is left, so the drafts are not said discarded, at the refusal
    //  or after the history's late failure)
    let end; const late = new Promise((res) => (end = res));
    const r = await run({
      drafts: (d) => {
        const scan = d.discardAll.bind(d);
        d.discardAll = async () => {
          const n = await scan();
          const a = new Drafts({ kv: d.kv, project: "p", path: "hw/b.ipynb", tab: "tA", now: () => NOW });
          await a.startSession(); await a.writeDraft({ cells: [] }, "y", 1);
          return n;
        };
        return d;
      },
      clearLocal: async () => { throw Object.assign(new Error(BUSY), { code: "LOCAL_HISTORY_BUSY", late }); },
    });
    const before = r.st();
    end("failed"); await new Promise((res) => setTimeout(res, 0));
    ok(r.kv.entries() === 1 && /Some of this computer's drafts may have been discarded; try again\.$/.test(before) && r.st() === before, `…another tab's draft kept while the scan ran: not said discarded, at the refusal or after a late failure (${r.st()})`);
  }
  {
    const r = await run({ drafts: (d) => { d.remaining = async () => { throw new Error("read failed"); }; return d; }, clearLocal: async () => { throw new Error("timed out"); } });
    ok(/^Not signed out: timed out\. Some of this computer's drafts may have been discarded; try again\.$/.test(r.st()), `…what is left can't be read: not said discarded (${r.st()})`);
  }
  for (const unsaved of [true, false]) {
    // (#11116's round-2 review: tab A signs out while this tab's refused discard counts what is left: A's sign-out
    //  stands, never undone by putting the marker back; the editor stays locked, the status is A's)
    const h = session({ lapsed: true, lapseReason: "PROJECT_ARCHIVED" });
    const doc = fakeDoc(), root = doc.createElement("div"), locks = [];
    const kv = memKv(), d = originDrafts(kv);
    d.remaining = async () => {
      await new Drafts({ kv, project: "p", path: "", tab: "tA", now: () => NOW + 1 }).endSession();
      h.emit("signedOut", { elsewhere: true });
      return 0;
    };
    let out = 0;
    const st0 = { dirty: unsaved, unsynced() { return this.dirty; }, discardUnsaved() {}, drafts: d };
    const bar = trustBar({ session: h.s, store: st0, drafts: d, clearLocal: async () => { throw new Error("timed out"); }, root, doc, lockEdits: (on) => locks.push(on), onSignedOut: () => out++ });
    const discard = byText(bar.el, "Sign out and discard what isn't saved");
    await discard.onclick(); await discard.onclick(); await settle();
    const later = await new Drafts({ kv, project: "p", path: "hw/c.ipynb", tab: "t3", now: () => NOW }).writeDraft({ cells: [] }, "c", 1).then(() => "kept", (e) => e.code);
    const st = all(bar.el).find((e) => e.className === "sb-trust-status").textContent;
    ok(later === "SIGNED_OUT" && kv.m.get(SESSION_MARKER)?.outBy?.unknown === NOW + 1 && !locks.includes(false) && st.startsWith("Signed out of Sagebrush in another tab of this project.") && (unsaved ? out === 0 && !discard.hidden && !discard.disabled : out === 1), `another tab's sign-out while a refused discard counts what is left${unsaved ? " (edits not saved here)" : ""}: it stands, the marker not put back, the editor locked, its status kept (${later}, ${locks}, ${st.slice(0, 60)})`);
  }
  {
    // (a discard's late failure after a retry: the retry's status left as it was)
    const lates = [];
    const r = await run({ clearLocal: async () => { let end; const late = new Promise((res) => (end = res)); lates.push(end); throw Object.assign(new Error(BUSY), { code: "LOCAL_HISTORY_BUSY", late }); } });
    await r.discard.onclick(); await r.discard.onclick();
    lates[0]("failed"); lates[1]("deleted");
    await new Promise((res) => setTimeout(res, 0));
    ok(lates.length === 2 && /Its history will finish deleting/.test(r.st()), `…an earlier discard's late failure leaves a retry's status as it was (${r.st()})`);
  }
}

// What this browser has of notebooks no recorder was ever made for (#22262): left before their history opened, or by an
// earlier page. `t.local` is the marked versions as web/notebook/stores.js reads them (the real store: the suite
// test-signout-tabs-browser.mjs).
const localOf = (t, path, ids, { owner = {}, marked = ids } = {}) => ({ id: `cocalc/${owner.project ?? t.f.session.projectId}/${"account" in owner ? owner.account ?? "" : t.f.session.account.account_id}:${path}`, envs: ids.map((time, i) => ({ time, wall: i + 1 })),
  marks: marked.map((time) => ({ time, owner: { project: t.f.session.projectId, account: t.f.session.account.account_id, ...owner } })) });
const localCase = async (opts, ...left) => {
  const t = leftCase(opts);
  t.found = left.map(([path, ids, more]) => { t.f.touch(path, '{"cells":[]}'); return localOf(t, path, ids, more); });
  t.looked = 0;
  t.local = async () => { t.looked++; return t.found; };
  await t.bar();
  return t;
};
for (const open of [true, false]) {
  const t = await localCase({ open }, ["hw/a.ipynb", ["a1", "a2"], { marked: ["a2"] }]);
  await t.signOut().done;
  const seg = [...t.f.disk].filter(([p]) => p.includes("/seg-")).map(([, { bytes }]) => JSON.parse(gunzipSync(bytes))).find((d) => d.path === "hw/a.ipynb");
  ok(t.f.signedOut && t.cleared === (open ? "a1,a2,o" : "a1,a2") && seg?.envs.every((e) => e.author?.account_id === t.f.session.account.account_id) && !t.timers.size,
    "a notebook never opened here: its versions, with those they build on, are in the project before the clearing" + (open ? "" : " (no notebook open)"));
}
{
  const t = await localCase({}, ["a.ipynb", ["a"]]);
  t.failing.set("a", "DISK_FULL");
  await t.signOut().done;
  const refused = t.refused(' of "a.ipynb" (disk full)');
  t.failing.clear();
  await t.signOut().done;
  ok(refused && t.f.signedOut && t.cleared === "a,o", "a notebook never opened here, the disk full: refused by name, then saved on the next try");
}
for (const [what, owner] of [["account", { account: "someone-else" }], ["project", { project: "another" }], ["unknown account", { account: null }]]) {
  const t = await localCase({}, ["a.ipynb", ["a1", "a2"], { owner, marked: ["a2"] }]);
  await t.signOut().done;
  const refused = t.refused(' of "a.ipynb" (kept by another account)');
  await t.signOut().done;
  const again = t.refused(' of "a.ipynb" (kept by another account)') && !t.begun.some((b) => b.includes("a"));
  t.found = [];
  await t.signOut().done;
  ok(refused && again && t.f.signedOut && t.cleared === "o", `versions of another ${what}: never written, refused on each try, and only while they are there`);
}
{
  const t = await localCase({}, ["a.ipynb", ["a"], { owner: { account: "someone-else" } }]);
  await t.signOut().done;
  const refused = t.refused(' of "a.ipynb" (kept by another account)');
  await t.discardButton().onclick(); await t.discardButton().onclick();
  ok(refused && t.f.signedOut && t.cleared === "o" && !t.begun.includes("a"), "…the confirmed discard goes on, and writes them nowhere");
}
{
  const t = await localCase({}, ["gone.ipynb", ["a"]]);
  t.f.disk.delete("gone.ipynb");
  await t.signOut().done;
  const gone = t.refused(' of "gone.ipynb" (the file isn\'t there any more)') && !t.begun.includes("a");
  t.f.touch("gone.ipynb", '{"cells":[]}');
  await t.signOut().done;
  ok(gone && t.f.signedOut && t.cleared === "a,o", "a file deleted or renamed since: nothing written for it, refused with why; back again, saved");
}
{
  const t = await localCase({}, ["a.ipynb", ["a"]]), versions = t.f.files.versions;
  t.f.files.versions = async (ps) => { if (ps.includes("a.ipynb")) throw Object.assign(new Error("offline"), { code: "OFFLINE" }); return versions(ps); };
  await t.signOut().done;
  ok(t.refused(' of "a.ipynb"') && !t.begun.includes("a"), "a file that can't be looked at: nothing written for it, refused");
}
{
  const t = await localCase({ open: false }, ["a.ipynb", ["a"]]);
  Object.defineProperty(t.f.session, "caps", { value: { write: false } });
  await t.signOut().done;
  ok(t.refused(' of "a.ipynb" (this project is read-only for you)') && !t.begun.length, "a project this account may no longer write: nothing written, refused with why");
}
for (const how of ["fails", "hangs"]) {
  const t = leftCase();
  t.local = () => how === "fails" ? Promise.reject(new Error("no")) : new Promise(() => {});
  await t.bar();
  const s = t.signOut();
  await t.until(() => s.over || t.openSaved());
  let waiting = true;
  if (how === "hangs") { await t.advance(2_999); waiting = !s.over; await t.advance(1); }
  await t.until(() => s.over);
  ok(waiting && s.over && t.cleared === null && !t.f.signedOut && !t.discardButton().hidden && /edit history couldn't be read .*so some may not be in the project yet\. Nothing was cleared/.test(t.status()),
    `this browser's history ${how === "fails" ? "can't be read" : "doesn't open within 3 s"}: refused, never taken as empty`);
}
{
  // (as after a mark whose removal was lost: the project's folder is what says)
  const t = await localCase({}, ["a.ipynb", ["a"]]);
  const r = await t.leave("a.ipynb", "a");
  await t.until(() => r.closed);
  let asked = 0;
  const versions = t.f.files.versions;
  t.f.files.versions = async (ps) => { if (ps.includes("a.ipynb")) asked++; return versions(ps); };
  await t.signOut().done;
  ok(t.looked === 2 && t.f.signedOut && !asked && t.begun.filter((b) => b === "a").length === 1, "a version this page has put in the project, still marked: the project isn't asked");
}
{
  // (a fresh client: nothing remembered of the folder)
  const t = leftCase();
  let looked = 0;
  t.files = { ...t.f.files };
  t.f.touch("a.ipynb", '{"cells":[]}');
  t.local = async () => { looked++; return [localOf(t, "a.ipynb", ["a"])]; };
  await t.bar();
  const r = await t.leave("a.ipynb", "a");
  await t.until(() => r.closed);
  await t.signOut().done;
  ok(looked === 2 && t.f.signedOut && t.begun.filter((b) => b === "a").length === 1, "a version the project already has: not written again");
}
for (const full of [false, true]) {
  // (made by another tab after sign-out looked, that tab closed before it saved it: nobody else has it)
  const t = await localCase({}, ["a.ipynb", ["late"]]), found = t.found;
  Object.defineProperty(t, "found", { get: () => (t.looked === 1 ? [] : found) });
  if (full) t.failing.set("late", "DISK_FULL");
  await t.signOut().done;
  ok(full ? t.cleared === null && !t.f.signedOut && !t.discardButton().hidden && /of "a\.ipynb" \(disk full\).* This computer's drafts were cleared\./.test(t.status()) : t.f.signedOut && t.cleared === "late,o",
    "a version another tab made while sign-out was saving: found right before the clearing, and " + (full ? "refused, its history kept, when it can't be saved" : "saved"));
}
{
  // (left here with a version the database never took, and others an earlier page marked)
  const t = await localCase({}, ["a.ipynb", ["a1"]]);
  t.failing.set("a2", "DISK_FULL");
  const r = await t.leave("a.ipynb", "a2");
  await t.until(() => r.closed);
  t.failing.clear();
  await t.signOut().done;
  ok(t.f.signedOut && t.cleared === "a1,a2,o", "a notebook left here, with an earlier page's versions too: both are saved");
}
{
  const t = await localCase({}, ["open.ipynb", ["o"]]);
  await t.signOut().done;
  ok(t.looked === 2 && t.f.signedOut && t.cleared === "o" && t.begun.length === 1, "the open notebook's own marks: its recorder saves them, once");
}
{
  const t = await localCase({}, ["open.ipynb", ["o"]]);
  t.failing.set("o", "DISK_FULL");
  await t.signOut().done;
  ok(t.looked === 1 && t.refused() && t.begun.length === 1, "…and tries them once when it can't, refusing in the open notebook's words");
}
{
  const t = await localCase({}, ["a.ipynb", ["a1"], { owner: { account: "someone-else" } }]);
  t.failing.set("a2", "DISK_FULL");
  const r = await t.leave("a.ipynb", "a2");
  await t.until(() => r.closed);
  t.failing.clear();
  await t.signOut().done;
  const refused = t.refused(' of "a.ipynb" (kept by another account)');
  t.found = [];
  await t.signOut().done;
  ok(refused && t.f.signedOut && t.cleared === "a2,o", "another account's versions of a notebook left here: once they are gone, this account's own are saved");
}
{
  const t = await localCase({}, ["a.ipynb", ["a"], { owner: { account: null } }]);
  t.f.session.account = { account_id: null, name: null };
  await t.signOut().done;
  ok(t.refused(' of "a.ipynb" (kept by another account)') && !t.begun.includes("a"), "no account known, for the versions or here: never taken as the same");
}
{
  // (the open notebook's, another account's: its own recorder saves this account's alone)
  const t = await localCase({}, ["open.ipynb", ["x"], { owner: { account: "someone-else" } }]);
  await t.signOut().done;
  ok(t.refused(' of "open.ipynb" (kept by another account)') && t.saved() === "o" && !t.begun.some((b) => b.includes("x")), "another account's versions of the open notebook: never written, refused");
}
{
  // (this account's and another's of one notebook: each by itself)
  const t = await localCase({}, ["a.ipynb", ["x"], { owner: { account: "someone-else" } }], ["a.ipynb", ["a"]], ["a.ipynb", ["y"], { owner: { project: "another" } }]);
  await t.signOut().done;
  ok(t.refused(' of "a.ipynb" (kept by another account) and 1 more notebook') && t.saved() === "a,o", "one notebook's versions by two accounts: this account's saved, the others refused");
}
{
  let looked = 0;
  const calls = async (local) => {
    const t = leftCase();
    if (local) t.local = async () => { looked++; return local.map((id) => localOf(t, "open.ipynb", [id])); };
    await t.bar();
    const before = { ...t.f.calls };
    await t.signOut().done;
    return JSON.stringify([t.f.signedOut, Object.fromEntries(Object.entries(t.f.calls).map(([k, n]) => [k, n - (before[k] ?? 0)]))]);
  };
  const [a, b, c] = [await calls(null), await calls([]), await calls(["o"])];
  ok(looked === 4 && a === b && a === c && a.startsWith("[true"), "nothing marked, or only the open notebook's: sign-out asks the project nothing more " + [a, b, c]);
}
for (const discard of [false, true]) {
  const t = await localCase({}, ["a.ipynb", ["a"]]);
  if (discard) { t.failing.set("o", "DISK_FULL"); t.failing.set("a", "DISK_FULL"); await t.signOut().done; t.failing.clear(); await t.discardButton().onclick(); }
  t.hold("a");
  const s = { over: false }, n = t.begun.length;
  s.done = (discard ? t.discardButton().onclick() : byText(t.root, "Sign out of Sagebrush").onclick()).then(() => { s.over = true; });
  await t.until(() => s.over || t.begun.slice(n).includes("a")); await t.real(20);
  await t.advance(discard ? 2_999 : 9_999);
  const waiting = !s.over;
  await t.advance(1); await t.until(() => s.over);
  ok(waiting && (discard ? t.f.signedOut : t.refused(' of "a.ipynb"')), `a notebook never opened here whose write hangs: ${discard ? "the discard goes on at 3 s" : "refused at the retirement's 10 s"}`);
}

{
  // (the page's own handler; what it does: test-signout-tabs-browser.mjs)
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8"), h = /openHistoryDb\(\{ onVersionChange: \(\) => \{([^]*?)\n\} \}\)/.exec(page)?.[1] ?? "";
  ok(h.indexOf("entryBar?.holdHistory()") > 0 && h.indexOf("holdHistory") < h.indexOf("nbHistory?.close()") && /return held;/.test(h), "the page holds its history before it closes it for another tab's sign-out");
}

await settle();
console.log(fails.length ? `${fails.length} of ${checks} failed` : `${checks}/${checks} passed`);
process.exit(fails.length ? 1 : 0);
