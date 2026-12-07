// ci: web-runner order=473 runner=bun
// web/cocalc/trust-bar.js (S5): the entry's trust bar, with a tiny fake DOM and a session that keeps the S2 contract
// agreed for it (reauth, lapsed, lapseReason, authLapse's {reason}): its text (plan §5) set as text, never HTML; Open in
// CoCalc; Sign out of Sagebrush pushing, then clearing, then signing out, and refusing (nothing cleared) while
// anything is unsynced; a lapsed sign-in by reason, read at start and on the event; Reconnect calling reauth() at once
// in its click.
//   bun web/cocalc/test-trust-bar.mjs
import { isCocalcEntry, lapseFor, trustBar, trustText } from "./trust-bar.js";
import { fakeSession } from "./fake-session.js";
import { Drafts, DRAFT_EXPIRY_MS, draftKey } from "./drafts.js";
import { readdirSync, readFileSync } from "node:fs";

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
  const listeners = { authLapse: new Set(), reconnected: new Set() };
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
const store = (calls, { unsynced = false, pushFails = null } = {}) => ({
  async push() { calls.push("push"); if (pushFails) throw pushFails; },
  async clearOrigin() { calls.push("clearOrigin"); if (unsynced) throw Object.assign(new Error("x"), { code: "UNSYNCED" }); },
});

// the entry is the page with the meta web/cocalc-entry.mts writes; the text is plan §5's, its names as given
{
  ok(isCocalcEntry(fakeDoc(['meta[name="sagebrush-entry"][content="cocalc"]'])) && !isCocalcEntry(fakeDoc()), "isCocalcEntry: the entry's meta, and only it");
  const t = trustText("Lab 1", "Ada");
  ok(t.startsWith("Files in CoCalc project Lab 1 · signed in as Ada. CoCalc can read these files; they are not end-to-end encrypted.") && t.includes(".local/share/sagebrush; anyone with access to this project can read it."), "the bar's text is plan §5's");
}
{
  const doc = fakeDoc(), root = doc.createElement("div"), { s } = session();
  const bar = trustBar({ session: s, root, doc, path: "hw/lab1.ipynb" });
  const [text, open] = bar.el.children;
  ok(text.textContent.includes("project Lab <b>1</b> · signed in as Ada & Co."), "the project's title and the account's name are text (set with textContent; innerHTML would have thrown)");
  ok(open.tag === "a" && open.href === "https://cocalc.ai/projects/p/files/hw/lab1.ipynb" && open.rel === "noopener noreferrer" && open.textContent === "Open in CoCalc", "Open in CoCalc: the open file in CoCalc, no opener, no referrer");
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
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); },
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
  ok(!f.signedOut && kv.m.size === 1 && /isn't confirmed in CoCalc yet\. Copies not yet confirmed in CoCalc were kept/.test(st), "no notebook open, another notebook's unsaved draft left in this origin: refused, the draft and the session kept, the reason said");
}
{
  // (only an expired draft left: cleared, then signed out; with the contract's fake, a later files call is AUTH_LAPSED)
  const f = fakeSession({ files: { "a.ipynb": "{}" } });
  const kv = memKv();
  await kv.put(draftKey("p", "hw/old.ipynb", "tab1"), { kind: "draft", doc: { cells: [] }, baseSha: "x", editGen: 1, time: NOW - DRAFT_EXPIRY_MS - 1 });
  const doc = fakeDoc(), root = doc.createElement("div");
  trustBar({ session: f.session, drafts: originDrafts(kv), root, doc });
  await byText(root, "Sign out of Sagebrush").onclick();
  ok(kv.m.size === 0 && f.signedOut && await f.files.read("a.ipynb").then(() => "read", (e) => e.code) === "AUTH_LAPSED", "no notebook open, only an expired draft: the origin cleared, then signed out (a later files call is AUTH_LAPSED)");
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

// SEC C2 (#5926's review): the entry's origin, where the page token lives in sessionStorage, runs nothing a user wrote
// as its own: every frame the notebook page makes for code or output is sandboxed to an opaque origin (allow-scripts,
// never allow-same-origin), so no notebook output can read the token
{
  const dir = new URL("../notebook/", import.meta.url);
  const sets = readdirSync(dir).filter((f) => f.endsWith(".js") && !f.startsWith("test-")).flatMap((f) =>
    [...readFileSync(new URL(f, dir), "utf8").matchAll(/setAttribute\("sandbox", "([^"]*)"\)|\.sandbox\s*=\s*"([^"]*)"/g)].map((m) => `${f}: ${m[1] ?? m[2]}`));
  ok(sets.length >= 2 && sets.every((x) => x.endsWith(": allow-scripts")), `C2: the notebook's frames are sandbox="allow-scripts" only (${sets.join("; ")})`);
}

await settle();
console.log(fails.length ? `${fails.length} of ${checks} failed` : `${checks}/${checks} passed`);
process.exit(fails.length ? 1 : 0);
