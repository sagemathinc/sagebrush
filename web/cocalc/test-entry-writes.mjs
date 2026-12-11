// ci: web-runner order=475 runner=bun
// The CoCalc entry's write wiring (web/cocalc/entry-writes.js, through web/cocalc/entry-boot.js's finishCocalcEntry),
// end to end against fakes: the real session over the fake project (web/cocalc/fake-session.js), the real store and
// drafts, a fake notebook standing in for the page's (its events "dirty" and "running", snapshot, applyRemote), and a
// tiny fake DOM.  Off by default (ENTRY_WRITES); on, an edit saves to the project, a run under way keeps an outside
// change from reloading over it and asks instead, and a crashed tab's draft is offered (never a live tab's).
//   bun web/cocalc/test-entry-writes.mjs
import { ENTRY_WRITES, finishCocalcEntry, startCocalcEntry } from "./entry-boot.js";
import { fakeSession } from "./fake-session.js";
import { Drafts, draftKey, legacyDraftKey } from "./drafts.js";
import { entryDrafts } from "./entry-writes.js";

let checks = 0;
const fails = [];
const ok = (c, what, detail) => { checks++; if (!c) { fails.push(what); console.log("FAIL " + what, detail ?? ""); } else console.log("ok   " + what); };
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log(`TIMEOUT after ${checks} checks`); process.exit(1); }, 30_000).unref?.();

const PROJECT = "6a1d2c3b-0000-4000-8000-000000000001";
const PATH = "hw/lab1.ipynb";
const nbText = (src) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "c1", cell_type: "code", source: src, metadata: {}, outputs: [], execution_count: null }] });
const docOf = (src) => ({ name: "lab1", mode: "python", cells: [{ id: "c1", type: "code", code: src }] });

function fakeDoc() {
  const mk = (tag) => {
    const el = { tag, children: [], textContent: "", parent: null, hidden: false, disabled: false, attrs: {}, className: "",
      append(...cs) { for (const c of cs) { c.parent = el; el.children.push(c); } },
      remove() { if (el.parent) el.parent.children = el.parent.children.filter((c) => c !== el); el.parent = null; },
      setAttribute(k, v) { el.attrs[k] = v; } };
    Object.defineProperty(el, "innerHTML", { set() { throw new Error("innerHTML used"); }, get() { return ""; } });
    return el;
  };
  return { createElement: mk, querySelector: (sel) => (sel === 'meta[name="sagebrush-entry"][content="cocalc"]' ? {} : null) };
}
const all = (el) => [el, ...el.children.flatMap(all)];
const textOf = (el) => all(el).map((x) => x.textContent).join(" ");
const buttons = (el) => all(el).filter((x) => x.tag === "button");
const click = async (el, label) => { const b = buttons(el).find((x) => x.textContent.startsWith(label)); await b.onclick(); await settle(); };
const offerWith = async (kv, f) => { const w = new Drafts({ kv, project: PROJECT, path: PATH, tab: "gone-tab", account: "a1" }); await w.startSession(); await f(w); return w; };

// (BroadcastChannels of one origin: a message reaches the others with the same name, never the sender)
function channelBus() {
  const open = new Set();
  return class {
    constructor(name) { this.name = name; this.onmessage = null; open.add(this); }
    postMessage(data) { for (const c of [...open]) if (c !== this && c.name === this.name) queueMicrotask(() => c.onmessage?.({ data: structuredClone(data) })); }
    close() { open.delete(this); }
  };
}
function memKv() {
  const m = new Map();
  return { m, get: async (k) => structuredClone(m.get(k)), put: async (k, v) => { m.set(k, structuredClone(v)); }, del: async (k) => { m.delete(k); },
    keys: async (pre) => [...m.keys()].filter((k) => k.startsWith(pre)),
    update: async (k, f) => { const r = f(structuredClone(m.get(k))); if (r === null) m.delete(k); else if (r !== undefined) m.set(k, structuredClone(r)); return r; } };
}
// (a window: the hub answers the exchange (write caps); the host's connection is the fake project's files)
function fakeWin({ Bus = channelBus(), text = nbText("x = 1") } = {}) {
  const project = fakeSession({ projectId: PROJECT, files: { [PATH]: text } });
  const w = { storage: new Map(), project, BroadcastChannel: Bus };
  w.location = { hash: `#code=C1&project=${PROJECT}&path=${encodeURIComponent(PATH)}`, pathname: "/", search: "" };
  w.history = { replaceState: () => { w.location.hash = ""; } };
  w.sessionStorage = { getItem: (k) => w.storage.get(k) ?? null, setItem: (k, v) => w.storage.set(k, v), removeItem: (k) => w.storage.delete(k) };
  w.fetch = async () => ({ ok: true, status: 200, json: async () => ({ token: "tok-1", exp: Date.now() + 900_000, sid: "sid-1", project: { id: PROJECT, title: "Lab" },
    account: { account_id: "a1", name: "Student" }, host: { id: "host-a", connect_url: "https://host-a.cocalc.ai" }, path: PATH, caps: { write: true } }) });
  w.open = () => null;
  w.connect = () => {
    const f = project.files;
    return { close() {}, read: (p) => f.read(p), versions: (ps) => f.versions(ps), list: async (d) => ({ entries: await f.list(d) }),
      writeIfUnchanged: (p, b, s) => f.writeIfUnchanged(p, b, s), create: (p, b) => f.create(p, b) };
  };
  return w;
}
// (the page's notebook, as the wiring sees it: events, the document shown, a replace from the disk)
function fakeNotebook() {
  const ls = {};
  const nb = { doc: null, applied: [], listeners: ls,
    on(ev, f) { (ls[ev] ??= []).push(f); return () => { ls[ev] = ls[ev].filter((g) => g !== f); }; },
    emit(ev, ...a) { for (const f of ls[ev] ?? []) f(...a); },
    snapshot: () => nb.doc, applyRemote(d, keep) { nb.applied.push({ d, keep }); nb.doc = d; } };
  return nb;
}
async function openEntry({ writes = true, kv = memKv(), Bus, confirm = () => true } = {}) {
  const w = fakeWin({ Bus }), doc = fakeDoc(), root = doc.createElement("div"), dialogRoot = doc.createElement("div"), statuses = [];
  const nb = fakeNotebook();
  const e = await finishCocalcEntry(startCocalcEntry({ doc, win: w, connect: w.connect }), { doc, root, dialogRoot, status: (t) => statuses.push(t), writes, kv, notebook: nb, confirm,
    open: async (store) => { nb.doc = await store.load(); nb.store = store; } });
  await settle();
  return { w, doc, root, dialogRoot, statuses, nb, e, store: e.store, kv, disk: async () => new TextDecoder().decode((await w.project.files.read(PATH)).bytes) };
}

// off (the default until the write path lands): nothing wired, no drafts, a save refused
{
  ok(ENTRY_WRITES === false, "ENTRY_WRITES is off until the write path lands (it flips with it)");
  const t = await openEntry({ writes: false });
  ok(!t.store.drafts && Object.values(t.nb.listeners).every((l) => !l.length), "writes off: the store keeps no drafts; nothing listens to the notebook");
  let refused = false;
  t.nb.emit("dirty");
  try { await t.store.save(docOf("x = 2")); } catch (err) { refused = !!err.refused; }
  ok(refused && !t.w.project.calls?.writeIfUnchanged && /x = 1/.test(await t.disk()), "writes off: a save is refused (read-only), nothing written");
  t.store.close();
}

// on: an edit (the notebook's "dirty", then its save) is written to the project; its draft became a recovery copy
{
  const t = await openEntry();
  ok(t.store.drafts instanceof Drafts && t.store.state === "clean", "writes on: the store keeps this tab's drafts; the file opened clean");
  t.nb.emit("dirty");
  t.nb.doc = docOf("x = 2");
  const r = await t.store.save(t.nb.doc);
  await settle();
  ok(r === "saved" && /x = 2/.test(await t.disk()) && t.store.state === "clean", "writes on: an edit is saved to the project's file", r);
  const kept = await t.kv.get(t.store.drafts.recoveryKey);
  ok(kept?.kind === "recovery" && kept.doc.cells[0].code === "x = 2", "…and kept as a recovery copy until the project confirms it");
  t.store.close();
}
// an edit whose save can't reach the project yet is kept in this browser as a draft (the drafts' session marker written)
{
  const t = await openEntry();
  t.w.project.fail("OFFLINE", { times: 50, verbs: ["writeIfUnchanged", "read"] });
  t.nb.emit("dirty");
  t.store.save(docOf("offline edit")).catch(() => {});
  await tick(50); await settle();
  const d = await t.kv.get(t.store.drafts.key);
  ok(d?.kind === "draft" && d.doc.cells[0].code === "offline edit" && t.store.unsynced(), "offline: the edit is kept as this tab's draft, still unsynced", d);
  t.store.close();
}
// (why the "dirty" wiring matters: on a freshly opened file, a save with no edit counted sends nothing)
{
  const t = await openEntry();
  const r = await t.store.save(docOf("x = 3"));
  ok(r === "saved" && /x = 1/.test(await t.disk()), "no \"dirty\" before a save: nothing sent (the wiring is what makes the notebook's saves write)");
  t.store.close();
}

// a run under way: an outside change asks (the dialog, by the trust bar), never reloads over the run's outputs
{
  const t = await openEntry();
  t.nb.emit("running", true);
  t.w.project.touch(PATH, nbText("theirs"));
  await t.store.check(); await settle();
  ok(t.nb.applied.length === 0 && t.store.state === "diskChanged", "a run under way: the outside change isn't reloaded over it; the store asks", t.store.state);
  ok(/changed on disk/.test(textOf(t.dialogRoot)) && buttons(t.dialogRoot).map((b) => b.textContent).join("|") === "Overwrite|Reload (discard my changes)|Cancel|Save as copy…", "the \"changed on disk\" dialog shown, with its four choices");
  await click(t.dialogRoot, "Reload");
  ok(t.nb.applied.length === 1 && t.nb.applied[0].keep === false && t.nb.applied[0].d.cells[0].code === "theirs", "Reload replaces the notebook with the disk's version");
  t.nb.emit("running", false);
  t.store.close();
}
// no run, nothing unsaved: an outside change reloads silently (the "running" wiring is what makes the case above ask)
{
  const t = await openEntry();
  t.w.project.touch(PATH, nbText("outside"));
  await t.store.check(); await settle();
  ok(t.store.state === "clean" && t.dialogRoot.children.length === 0, "no run under way: an outside change reloads, no dialog");
  t.store.close();
}

// a crashed tab's draft is offered on open, with Save as copy and Discard; a live tab's is not
{
  const Bus = channelBus(), kv = memKv();
  const crashed = new Drafts({ kv, project: PROJECT, path: PATH, tab: "gone-tab", account: "a1" });
  await crashed.startSession();
  await crashed.writeDraft(docOf("lost work"), "x", 3);
  // (another tab of the project, open now, with its own draft: it answers for itself)
  const live = await entryDrafts({ session: { projectId: PROJECT, since: 0, account: { account_id: "a1" } }, path: PATH, channel: (n) => new Bus(n), kv, tab: "live-tab" });
  await live.drafts.writeDraft(docOf("open elsewhere"), "x", 1);
  const t = await openEntry({ kv, Bus });
  await tick(400); await settle();
  const offered = textOf(t.dialogRoot);
  ok(/Unsaved work on this notebook/.test(offered) && buttons(t.dialogRoot).length === 2, "a closed tab's draft is offered on open, as text, with two choices", offered);
  ok(!offered.includes("open elsewhere") && all(t.dialogRoot).filter((x) => x.className === "sb-offer").length === 1, "the open tab's draft isn't offered");
  await click(t.dialogRoot, "Save as copy");
  const copies = (await t.w.project.files.list("hw")).map((x) => x.name).filter((n) => n.includes("my copy"));
  ok(copies.length === 1 && /lost work/.test(new TextDecoder().decode((await t.w.project.files.read(`hw/${copies[0]}`)).bytes)) && t.statuses.some((s) => s.includes(copies[0])), "Save as copy makes a new file beside it with the draft, and says where", copies);
  const kept = await kv.get(draftKey(PROJECT, PATH, "gone-tab", "a1"));
  ok(!all(t.dialogRoot).some((x) => x.className === "sb-offer" && /Unsaved work/.test(textOf(x))) && kept?.kind === "draft" && kept.handled?.how === "copy" && /Kept copies \(1\)/.test(textOf(t.dialogRoot)), "the offer goes; the draft itself stays, marked saved as a copy, listed under Kept copies", kept?.handled);
  live.close(); t.store.close();
}
// Discard drops a crashed tab's draft
{
  const kv = memKv();
  const crashed = new Drafts({ kv, project: PROJECT, path: PATH, tab: "gone-tab", account: "a1" });
  await crashed.startSession();
  await crashed.writeDraft(docOf("lost work"), "x", 3);
  const t = await openEntry({ kv });
  await tick(400); await settle();
  await click(t.dialogRoot, "Discard");
  ok(!(await kv.get(draftKey(PROJECT, PATH, "gone-tab", "a1"))) && t.dialogRoot.children.length === 0, "Discard drops that draft; the offer goes");
  t.store.close();
}

// closed (sign-out, or the page leaving the file): this tab stops answering for its drafts; nothing listens any more
{
  const Bus = channelBus(), kv = memKv();
  const t = await openEntry({ kv, Bus });
  const other = await entryDrafts({ session: { projectId: PROJECT, since: 0, account: { account_id: "a1" } }, path: PATH, channel: (n) => new Bus(n), kv, tab: "other-tab" });
  const mine = t.store.drafts.tab;
  ok(await other.isLive(mine), "open: another tab of the project hears this tab answer for its drafts");
  t.store.close();
  await settle();
  ok(!(await other.isLive(mine)), "closed: it no longer answers, so its drafts are offered as a closed tab's");
  const gen = t.store.editGen;
  t.nb.emit("dirty"); t.nb.emit("running", true);
  ok(t.store.editGen === gen && t.store.running === 0 && Object.values(t.nb.listeners).every((l) => !l.length), "closed: the notebook's events reach nothing; no listener is left");
  other.close();
}
// site storage blocked (IndexedDB refusing): drafts kept in this page's memory, said, and the file still saves
{
  const blocked = { get: async () => { throw new Error("blocked"); }, put: async () => { throw new Error("blocked"); }, del: async () => { throw new Error("blocked"); },
    keys: async () => { throw new Error("blocked"); }, update: async () => { throw new Error("blocked"); } };
  const t = await openEntry({ kv: blocked });
  ok(t.store && !t.e.failed && t.store.drafts && t.statuses.some((s) => /blocks site storage/.test(s)), "storage blocked: the file opens with drafts in memory, and the page says so", t.statuses);
  t.nb.emit("dirty");
  const r = await t.store.save(docOf("x = 5")); await settle();
  ok(r === "saved" && /x = 5/.test(await t.disk()) && !/can't be kept/.test(t.store.problem ?? ""), "…and an edit still saves to the project, with no storage warning", t.store.problem);
  t.store.close();
}

// Hide on a recovery copy: the offer goes, the copy stays (only a confirmation in the project deletes it); the next open
// offers it again
{
  const kv = memKv();
  const gone = new Drafts({ kv, project: PROJECT, path: PATH, tab: "gone-tab", account: "a1" });
  await gone.startSession();
  await gone.saved(docOf("saved elsewhere"), "sha-not-in-the-file", "placement-1");
  const t = await openEntry({ kv });
  await tick(100); await settle();
  ok(/isn't in the project's file now/.test(textOf(t.dialogRoot)) && buttons(t.dialogRoot).map((b) => b.textContent).join("|") === "Save as copy…|Hide", "a recovery copy the file lacks is offered, with Save as copy and Hide");
  await click(t.dialogRoot, "Hide");
  ok(!all(t.dialogRoot).some((x) => x.tag === "button" && x.textContent === "Hide") && (await kv.get(gone.recoveryKey))?.handled?.how === "hide", "Hide: the offer goes; the recovery copy itself is kept, marked hidden");
  t.store.close();
  const again = await openEntry({ kv });
  await tick(100); await settle();
  ok(!buttons(again.dialogRoot).some((b) => b.textContent === "Hide") && /Kept copies \(1\)/.test(textOf(again.dialogRoot)), "…the next open doesn't offer it again; it's listed under Kept copies");
  await click(again.dialogRoot, "Kept copies");
  ok(/isn't in the project's file now/.test(textOf(again.dialogRoot)) && buttons(again.dialogRoot).map((b) => b.textContent).join("|") === "Save as copy…|Discard", "Kept copies lists it, with Save as copy and Discard");
  again.store.close();
}
// no BroadcastChannel (blocked or missing): no tab is known to be open, so a closed tab's draft counts as closed
{
  const kv = memKv();
  for (const [how, channel] of [["none", () => null], ["throws", () => { throw new Error("BroadcastChannel unavailable"); }]]) {
    const d = await entryDrafts({ session: { projectId: PROJECT, since: 0, account: { account_id: "a1" } }, path: PATH, channel, kv, tab: "me" });
    ok((await d.isLive("gone-tab")) === false && (await d.isLive("me")) === true, `no channel (${how}): another tab's draft counts as a closed tab's (offered); this tab is itself`);
    d.close();
  }
}

// ---- the pre-flip SEC items
// a frozen tab: not answering at open (its draft offered), answering at the click: Discard refused, the draft kept
{
  const Bus = channelBus(), kv = memKv();
  await offerWith(kv, (w) => w.writeDraft(docOf("frozen tab's work"), "x", 3));
  const t = await openEntry({ kv, Bus });
  await tick(400); await settle();
  ok(/Unsaved work on this notebook/.test(textOf(t.dialogRoot)), "a tab that didn't answer at open: its draft is offered");
  const thaw = await entryDrafts({ session: { projectId: PROJECT, since: 0, account: { account_id: "a1" } }, path: PATH, channel: (n) => new Bus(n), kv, tab: "gone-tab" });
  await click(t.dialogRoot, "Discard"); await tick(50);
  ok((await kv.get(draftKey(PROJECT, PATH, "gone-tab", "a1")))?.kind === "draft" && /open now/.test(textOf(t.dialogRoot)), "it answers at the click: Discard refused, said, the draft kept");
  thaw.close(); t.store.close();
}
// a draft its tab wrote again after the offer: Discard does nothing
{
  const kv = memKv();
  const w = await offerWith(kv, (w) => w.writeDraft(docOf("v1"), "x", 3));
  const t = await openEntry({ kv });
  await tick(400); await settle();
  await w.writeDraft(docOf("v2"), "x", 4);
  await click(t.dialogRoot, "Discard");
  ok((await kv.get(draftKey(PROJECT, PATH, "gone-tab", "a1")))?.doc.cells[0].code === "v2" && /changed since it was offered/.test(textOf(t.dialogRoot)), "written again after the offer (editGen 4): Discard does nothing, and says why");
  t.store.close();
}
// another account's draft, on this browser: never offered
{
  const kv = memKv();
  const b = new Drafts({ kv, project: PROJECT, path: PATH, tab: "b-tab", account: "b9" });
  await b.startSession();
  await b.writeDraft(docOf("account B's work"), "x", 2);
  const t = await openEntry({ kv });
  await tick(400); await settle();
  ok(!/account B's work|Unsaved work/.test(textOf(t.dialogRoot)) && (await kv.get(b.key))?.kind === "draft", "account B's draft isn't offered to account A, and isn't touched");
  t.store.close();
}
// an earlier version's entry (no account in its key): offered as such, acted on only after a confirm, never dropped
{
  const kv = memKv();
  const marker = new Drafts({ kv, project: PROJECT, path: PATH, tab: "m", account: "a1" });
  await marker.startSession();
  await kv.put(legacyDraftKey(PROJECT, PATH, "old-tab"), { kind: "draft", doc: docOf("old version's work"), baseSha: "x", editGen: 1, time: Date.now() - 1000 });
  await kv.put(legacyDraftKey(PROJECT, PATH + ":b.ipynb", "t"), { kind: "draft", doc: docOf("another path"), baseSha: "x", editGen: 1, time: Date.now() });
  let asked = 0;
  const t = await openEntry({ kv, confirm: () => (asked++, false) });
  await tick(400); await settle();
  ok(/earlier version of Sagebrush/.test(textOf(t.dialogRoot)) && !/another path/.test(textOf(t.dialogRoot)) && all(t.dialogRoot).filter((x) => x.className === "sb-offer").length === 1, `an earlier version's draft for this path is offered as such; one for "${PATH}:b.ipynb" isn't`);
  await click(t.dialogRoot, "Discard");
  ok(asked === 1 && (await kv.get(legacyDraftKey(PROJECT, PATH, "old-tab")))?.kind === "draft", "acting on it asks first; refused, it's kept as it was (never migrated or dropped silently)");
  t.store.close();
}

// SEC round 1: a session with no account id keeps its drafts in this page's memory only, never on disk
{
  const kv = memKv();
  const d = await entryDrafts({ session: { projectId: PROJECT, since: 0, account: {} }, path: PATH, channel: () => null, kv, tab: "me" });
  await d.drafts.startSession();
  await d.drafts.writeDraft(docOf("no account"), "x", 1);
  ok(d.memoryOnly && kv.m.size === 0 && (await d.drafts.kv.get(d.drafts.key))?.kind === "draft", "no account id: drafts kept in memory, nothing written to the browser's storage");
  d.close();
}

console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
process.exit(0);
