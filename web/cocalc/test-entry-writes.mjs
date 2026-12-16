// ci: web-runner order=475 runner=bun
// The CoCalc entry's write wiring (web/cocalc/entry-writes.js, through web/cocalc/entry-boot.js's finishCocalcEntry),
// end to end against fakes: the real session over the fake project (web/cocalc/fake-session.js), the real store and
// drafts, a fake notebook standing in for the page's (its events "change", "running" and "active", snapshot, applyRemote, adopt, store), and a
// tiny fake DOM.  Off by default (ENTRY_WRITES); on, an edit saves to the project, a run under way keeps an outside
// change from reloading over it and asks instead, and a crashed tab's draft is offered (never a live tab's).
//   bun web/cocalc/test-entry-writes.mjs
import { gunzipSync } from "node:zlib";
import { ENTRY_WRITES, finishCocalcEntry, startCocalcEntry } from "./entry-boot.js";
import { fakeSession } from "./fake-session.js";
import { Drafts, draftKey, legacyDraftKey } from "./drafts.js";
import { entryDrafts, offersBar, TYPING_MS } from "./entry-writes.js";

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
      replaceWith(n) { const p = el.parent; if (!p) return; n.parent = p; p.children = p.children.map((c) => (c === el ? n : c)); el.parent = null; },
      setAttribute(k, v) { el.attrs[k] = v; } };
    Object.defineProperty(el, "innerHTML", { set() { throw new Error("innerHTML used"); }, get() { return ""; } });
    return el;
  };
  return { createElement: mk, querySelector: (sel) => (sel === 'meta[name="sagebrush-entry"][content="cocalc"]' ? {} : null) };
}
const all = (el) => [el, ...el.children.flatMap(all)];
const textOf = (el) => all(el).map((x) => x.textContent).join(" ");
const buttons = (el) => all(el).filter((x) => x.tag === "button");
// (the "changed on disk" dialog's own buttons, not the offers bar's beside it)
const dialogButtons = (el) => all(el).filter((x) => x.className === "sb-disk-changed").flatMap((d) => buttons(d));
const click = async (el, label) => { const b = buttons(el).find((x) => x.textContent.startsWith(label)); await b.onclick(); await settle(); };
const offerWith = async (kv, f) => { const w = new Drafts({ kv, project: PROJECT, path: PATH, tab: "gone-tab", account: "a1" }); await w.startSession(); await f(w); return w; };

// (BroadcastChannels of one origin: a message reaches the others with the same name, never the sender)
const gated = () => { let release; const gate = new Promise((r) => (release = r)); return { gate, release }; };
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
    return { close() {}, read: (p) => f.read(p), versions: (ps) => f.versions(ps), list: async (d) => ({ entries: await f.list(d) }), mkdir: (p) => f.mkdir(p),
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
    snapshot: () => nb.doc, applyRemote(d, keep) { nb.applied.push({ d, keep }); nb.doc = d; },
    adopt(d) { nb.adopted.push(d); nb.applied.push({ d, keep: false }); nb.doc = d; }, adopted: [] };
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
  t.nb.emit("change");
  try { await t.store.save(docOf("x = 2")); } catch (err) { refused = !!err.refused; }
  ok(refused && !t.w.project.calls?.writeIfUnchanged && /x = 1/.test(await t.disk()), "writes off: a save is refused (read-only), nothing written");
  const ph = { cells: [{ id: "cocalc-refused", type: "markdown", code: "**Can't open lab1.ipynb: missing.**" }] };
  const message = await t.store.save(ph).catch((e) => e.message);
  ok(message === "not saved: read-only here" && t.store.refusedDoc === ph, "writes off: an earlier marker gets the unchanged read-only refusal");
  t.store.close();
}

// on: an edit (the notebook's "change", then its save) is written to the project; its draft became a recovery copy
{
  const t = await openEntry();
  ok(t.store.drafts instanceof Drafts && t.store.state === "clean", "writes on: the store keeps this tab's drafts; the file opened clean");
  t.nb.emit("change");
  t.nb.doc = docOf("x = 2");
  const r = await t.store.save(t.nb.doc);
  await settle();
  ok(r === "saved" && /x = 2/.test(await t.disk()) && t.store.state === "clean", "writes on: an edit is saved to the project's file", r);
  ok(JSON.parse(await t.disk()).metadata.sagebrush?.last_saved?.history?.project_id === PROJECT, "writes on: the entry enables last_saved");
  const kept = await t.kv.get(t.store.drafts.recoveryKey);
  ok(kept?.kind === "recovery" && kept.doc.cells[0].code === "x = 2", "…and kept as a recovery copy until the project confirms it");
  t.store.close();
}
// The page passes the promise of its TimeTravel history without waiting on it to open the notebook.
function timeTravel(id) {
  const listeners = new Set();
  return { listeners, patches: () => [{ time: id, wall: 123, patch: [], parents: [], userId: 0, version: 1 }],
    on(f) { listeners.add(f); return () => listeners.delete(f); } };
}
{
  const t = await openEntry(), old = timeTravel("old"), late = gated();
  t.store.attachHistory(late.gate.then(() => old));
  t.store.detachHistory();
  late.release(); await settle();
  ok(old.listeners.size === 0, "switch: a late history cannot start recording the previous document");
  t.store.attachHistory(Promise.resolve(old)); await settle();
  ok(old.listeners.size === 1 && textOf(t.root).includes(".local/share/sagebrush"), "writes on: the recorder listens and the bar says where history goes");
  t.store.detachHistory();
  ok(old.listeners.size === 0 && !textOf(t.root).includes(".local/share/sagebrush"), "switch: the recorder stops and the bar follows the page");
  t.store.close();
}
{
  const t = await openEntry(), h = timeTravel("first"), late = gated(), steps = [];
  t.store.attachHistory(late.gate.then(() => h));
  const push = t.store.push.bind(t.store), clear = t.store.clearOrigin.bind(t.store);
  t.store.push = async () => { await push(); steps.push("pushed"); };
  t.store.clearOrigin = async () => {
    steps.push([...t.w.project.disk.keys()].some((p) => p.includes("/seg-123-")) ? "sealed" : "missing");
    await clear(); steps.push("cleared");
  };
  const done = click(t.root, "Sign out of Sagebrush");
  await settle();
  ok(steps.join() === "pushed", "sign-out: notebook pushed before waiting for TimeTravel");
  late.release(); await done;
  ok(steps.join() === "pushed,sealed,cleared" && t.store.closed && !h.listeners.size, "sign-out: seal reaches the project before clearing, then the recorder closes", steps);
}
{
  const t = await openEntry(), h = timeTravel("v1"), save = gated();
  const items = h.patches();
  h.patches = () => items;
  t.store.attachHistory(Promise.resolve(h)); await settle();
  const r = t.store.recorder;
  await r.flush();
  items.push({ ...items[0], time: "v2", wall: 124 });
  for (const f of h.listeners) f();
  const write = t.store.files.writeIfUnchanged;
  t.store.files.writeIfUnchanged = async (...args) => { await save.gate; return write(...args); };
  t.nb.emit("change");
  const saving = t.store.save(docOf("v2"));
  t.store.detachHistory(); await settle();
  ok(!h.listeners.size && !!t.store.inflight && !r.closed, "switch during save: stop listening but wait for the notebook");
  items.push({ ...items[0], time: "after-switch", wall: 125 });
  save.release(); await saving; await settle(); await r.queue.done; await settle();
  const segments = [...t.w.project.disk].filter(([p]) => p.includes("/seg-"));
  const bytes = segments[0]?.[1].bytes;
  const ids = bytes && JSON.parse(gunzipSync(bytes).toString()).envs.map((e) => e.time);
  ok(r.closed && segments.length === 1 && ids.join() === "v1,v2", "switch during save: seal only pre-switch versions after the write lands", ids);
  t.store.close();
}
{
  const t = await openEntry();
  t.store.attachHistory(Promise.resolve(timeTravel("old"))); await settle();
  const r = t.store.recorder;
  t.w.project.fail("DISK_FULL", { verbs: ["create"] });
  t.store.detachHistory(); await r.queue.done;
  ok(/disk full/.test(r.notice) && !/disk full|\.local\/share/.test(textOf(t.root)), "switch: the retired recorder's failure leaves the new trust text alone");
  t.store.close();
}
{
  const t = await openEntry();
  t.store.attachHistory(Promise.resolve(timeTravel("old"))); await settle();
  t.store.markEdited();
  t.w.project.touch(PATH, nbText("outside"));
  await t.store.check(); t.store.hold();
  t.w.project.disk.delete(PATH); await t.store.check();
  await t.store.sealHistory();
  ok(t.store.state === "held" && t.store.diskSeen()?.missing && !t.w.project.calls.create, "held question: poll sees deletion, seal writes nothing");
  t.store.close();
}
// an edit whose save can't reach the project yet is kept in this browser as a draft (the drafts' session marker written)
{
  const t = await openEntry();
  t.w.project.fail("OFFLINE", { times: 50, verbs: ["writeIfUnchanged", "read"] });
  t.nb.emit("change");
  t.store.save(docOf("offline edit")).catch(() => {});
  await tick(50); await settle();
  const d = await t.kv.get(t.store.drafts.key);
  ok(d?.kind === "draft" && d.doc.cells[0].code === "offline edit" && t.store.unsynced(), "offline: the edit is kept as this tab's draft, still unsynced", d);
  t.store.close();
}
// (why the "change" wiring matters: on a freshly opened file, a save with no edit counted sends nothing)
{
  const t = await openEntry();
  const r = await t.store.save(docOf("x = 3"));
  ok(r === "saved" && /x = 1/.test(await t.disk()), "no \"change\" before a save: nothing sent (the wiring is what makes the notebook's saves write)");
  t.store.close();
}

// a run under way: an outside change asks (the dialog, by the trust bar), never reloads over the run's outputs
{
  const t = await openEntry();
  t.nb.emit("running", true);
  t.w.project.touch(PATH, nbText("theirs"));
  await t.store.check(); await settle();
  ok(t.nb.applied.length === 0 && t.store.state === "diskChanged", "a run under way: the outside change isn't reloaded over it; the store asks", t.store.state);
  ok(/changed on disk/.test(textOf(t.dialogRoot)) && dialogButtons(t.dialogRoot).map((b) => b.textContent).join("|") === "Overwrite|Reload (discard my changes)|Cancel|Save as copy…", "the \"changed on disk\" dialog shown, with its four choices");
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
// #16606 review: an entry the user's tab marked as its own (placeholder: false) is theirs even when its text quotes a
// refusal exactly; its offer's Save as copy creates the copy and marks it handled (it was refused as a placeholder)
{
  const Bus = channelBus(), kv = memKv();
  const crashed = new Drafts({ kv, project: PROJECT, path: PATH, tab: "gone-tab", account: "a1" });
  await crashed.startSession();
  const quote = { name: "lab1", mode: "python", cells: [{ id: "cocalc-refused", type: "markdown", code: "**Can't open hw/lab1.ipynb: it couldn't be read from the project.**\n\nThe file is left as it is: nothing here is saved to it." }] };
  await crashed.writeDraft(quote, "x", 3);
  const t = await openEntry({ kv, Bus });
  await tick(400); await settle();
  ok(/Unsaved work on this notebook/.test(textOf(t.dialogRoot)) && (await kv.get(draftKey(PROJECT, PATH, "gone-tab", "a1")))?.placeholder === false, "a user draft quoting a refusal exactly (placeholder: false) is offered");
  await click(t.dialogRoot, "Save as copy");
  await settle();
  const copies = (await t.w.project.files.list("hw")).map((x) => x.name).filter((n) => n.includes("my copy"));
  const kept = await kv.get(draftKey(PROJECT, PATH, "gone-tab", "a1"));
  ok(copies.length === 1 && /couldn't be read from the project/.test(new TextDecoder().decode((await t.w.project.files.read(`hw/${copies[0]}`)).bytes)) && kept?.handled?.how === "copy",
    "…and its Save as copy makes the copy and marks the entry saved as a copy", { copies, handled: kept?.handled, text: textOf(t.dialogRoot) });
  t.store.close();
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
  t.nb.emit("change"); t.nb.emit("running", true);
  ok(t.store.editGen === gen && t.store.running === 0 && Object.values(t.nb.listeners).every((l) => !l.length), "closed: the notebook's events reach nothing; no listener is left");
  other.close();
}
// site storage blocked (IndexedDB refusing): drafts kept in this page's memory, said, and the file still saves
{
  const blocked = { get: async () => { throw new Error("blocked"); }, put: async () => { throw new Error("blocked"); }, del: async () => { throw new Error("blocked"); },
    keys: async () => { throw new Error("blocked"); }, update: async () => { throw new Error("blocked"); } };
  const t = await openEntry({ kv: blocked });
  ok(t.store && !t.e.failed && t.store.drafts && t.statuses.some((s) => /blocks site storage/.test(s)), "storage blocked: the file opens with drafts in memory, and the page says so", t.statuses);
  t.nb.emit("change");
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

// ---- the Codex review's round 1
// 1: another document shown in the notebook: the old dialog's Overwrite refuses, the file isn't touched, the wiring is off
{
  const t = await openEntry();
  t.nb.emit("change");
  t.w.project.touch(PATH, nbText("theirs"));
  await t.store.save(docOf("mine")); await settle();
  ok(t.store.state === "diskChanged" && dialogButtons(t.dialogRoot).length === 4, "a conflict: the dialog is shown");
  t.nb.store = { other: true }; t.nb.doc = docOf("# separate notebook");
  await click(t.dialogRoot, "Overwrite");
  ok(/theirs/.test(await t.disk()) && !/separate notebook/.test(await t.disk()) && dialogButtons(t.dialogRoot).length === 0, "another notebook shown: Overwrite writes nothing, and the old dialog goes away");
  const gen = t.store.editGen;
  t.nb.emit("change"); t.nb.emit("running", true);
  ok(t.store.editGen === gen && t.store.running === 0, "…and while it's shown, the other notebook's edits and runs don't reach this store");
  t.store.close();
}
// 1b: the page shows another document (its "active" event): the old dialog is dismissed at once
{
  const t = await openEntry();
  t.nb.emit("change");
  t.w.project.touch(PATH, nbText("theirs"));
  await t.store.save(docOf("mine")); await settle();
  t.nb.store = { other: true };
  t.nb.emit("active", null);
  ok(dialogButtons(t.dialogRoot).length === 0 && /theirs/.test(await t.disk()), "another document shown: A's dialog is dismissed, A's file untouched");
  t.store.close();
}
// 2: Reload makes the disk's document the notebook's synced base (adopt), not a revert
{
  const t = await openEntry();
  t.nb.emit("change");
  t.w.project.touch(PATH, nbText("x = 3"));
  await t.store.save(docOf("x = 2")); await settle();
  await click(t.dialogRoot, "Reload");
  ok(t.nb.adopted.length === 1 && t.nb.adopted[0].cells[0].code === "x = 3" && t.store.state === "clean", "Reload: the notebook adopts the disk's document as its base; the store is clean");
  t.store.close();
}
// 3: an edit undone before the notebook saved (no "change"): nothing counted, sign-out isn't refused, an outside change reloads
{
  const t = await openEntry();
  t.nb.emit("dirty");                                  // (typed, then undone: the notebook never reports a change)
  ok(t.store.unsynced(), "typing not yet saved (\"dirty\") counts as unsaved for now");
  await tick(TYPING_MS + 100);
  ok(!t.store.unsynced() && t.store.editGen === 0, "\"dirty\" with no \"change\" after it (an edit undone before saving): nothing counted once the save would have come");
  t.w.project.touch(PATH, nbText("outside"));
  await t.store.check(); await settle();
  ok(t.store.state === "clean" && t.dialogRoot.children.length === 0, "…so an outside change reloads, with no dialog");
  t.store.close();
}
// 4: Save as copy from the dialog: the copy has the edits; this notebook takes the disk's version and is clean
{
  const t = await openEntry();
  t.nb.emit("change");
  t.w.project.touch(PATH, nbText("x = 3"));
  t.nb.doc = docOf("x = 2");
  await t.store.save(t.nb.doc); await settle();
  await click(t.dialogRoot, "Save as copy");
  const copies = (await t.w.project.files.list("hw")).map((x) => x.name).filter((n) => n.includes("my copy"));
  ok(copies.length === 1 && t.store.state === "clean" && t.nb.adopted.at(-1)?.cells[0].code === "x = 3" && /x = 3/.test(await t.disk()) && t.statuses.some((x) => x.includes(copies[0])), "Save as copy: the copy made, the notebook takes the disk's x = 3, clean, and the page says where the copy is", t.store.state);
  t.nb.emit("change");
  t.nb.doc = docOf("x = 9");
  await t.store.save(t.nb.doc); await settle();
  ok(/x = 9/.test(await t.disk()), "…and the next edit saves normally");
  t.store.close();
}
// 6: storage that lists keys but refuses writes (a full quota): drafts kept in page memory, said
{
  const kv = memKv();
  const refuseWrites = { ...kv, put: async () => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); } };
  const d = await entryDrafts({ session: { projectId: PROJECT, since: 0, account: { account_id: "a1" } }, path: PATH, channel: () => null, kv: refuseWrites, tab: "me" });
  ok(d.memoryOnly && d.drafts.kv !== refuseWrites, "storage that refuses writes: drafts kept in this page's memory (memoryOnly)");
  d.close();
}

// SEC at ac645cba: Save as copy from the dialog while edits are typed during the copy: they're kept, and the question stands
{
  const t = await openEntry();
  t.nb.emit("change");
  t.w.project.touch(PATH, nbText("x = 3"));
  t.nb.doc = docOf("x = 2");
  await t.store.save(t.nb.doc); await settle();
  const g = gated(), create = t.w.project.files.create;
  t.w.project.files.create = async (...a) => { await g.gate; return create(...a); };
  const b = buttons(t.dialogRoot).find((x) => x.textContent.startsWith("Save as copy"));
  const clicking = b.onclick();
  await settle();
  t.nb.doc = docOf("x = 2 and more");                  // (typed while the copy is being made)
  g.release(); await clicking; await settle();
  const copies = (await t.w.project.files.list("hw")).map((x) => x.name).filter((n) => n.includes("my copy"));
  ok(copies.length === 1 && t.nb.doc.cells[0].code === "x = 2 and more" && t.nb.adopted.length === 0, "edits typed while the copy is made stay in the editor; nothing reloaded over them", t.nb.doc);
  ok(t.store.state === "diskChanged" && dialogButtons(t.dialogRoot).length === 4 && t.statuses.some((x) => /still has your newer edits/.test(x)), "…the question stands (the dialog again), and the page says why", t.store.state);
  t.store.close();
}

// the round trip: another document shown, then this one again: edits count and save again; an open question is asked again
{
  const t = await openEntry();
  t.nb.store = { other: true }; t.nb.emit("active", "c9");
  t.nb.emit("change");
  ok(t.store.editGen === 0, "another document shown: its \"change\" isn't counted here (the shown() guard)");
  t.nb.store = t.store; t.nb.emit("active", "c1");
  t.nb.emit("change"); t.nb.doc = docOf("back again");
  const r = await t.store.save(t.nb.doc); await settle();
  ok(r === "saved" && /back again/.test(await t.disk()), "shown again: an edit is counted and saved to the project");
  t.w.project.touch(PATH, nbText("theirs"));
  t.nb.emit("change");
  await t.store.save(docOf("mine")); await settle();
  // (an offer of a recovery copy shown beside the dialog meanwhile, as a read may bring: never counted as the dialog's)
  for (const cb of [...t.store.offerListeners]) cb({ recovery: [{ key: "k-extra", entry: { kind: "recovery", doc: docOf("r"), savedAt: 1, savedSha: "q" } }] });
  await settle();
  t.nb.store = { other: true }; t.nb.emit("active", "c9");
  ok(dialogButtons(t.dialogRoot).length === 0 && t.store.state === "diskChanged", "a conflict, then another document shown: the dialog is put away, the question stays");
  t.nb.store = t.store; t.nb.emit("active", "c1");
  ok(dialogButtons(t.dialogRoot).length === 4, "this file shown again: the dialog is back with its four choices");
  t.store.close();
}
// (#12690) the same switch with no cell active: the notebook says "attached" (no "active" event), and the dialog goes,
//  then comes back when this file is attached again
{
  const t = await openEntry({});
  t.w.project.touch(PATH, nbText("theirs"));
  t.nb.emit("change");
  await t.store.save(docOf("mine")); await settle();
  ok(dialogButtons(t.dialogRoot).length === 4 && t.store.state === "diskChanged", "a conflict: the dialog is shown");
  const other = { other: true };
  t.nb.store = other; t.nb.emit("attached", other);
  ok(dialogButtons(t.dialogRoot).length === 0 && t.store.state === "diskChanged", "another document attached with no cell active (only \"attached\"): the dialog is put away, the question stays");
  t.nb.store = t.store; t.nb.emit("attached", t.store);
  ok(dialogButtons(t.dialogRoot).length === 4, "this file attached again: the dialog is back with its four choices");
  t.store.close();
}

// Codex round 2: a poll while typing (before the notebook's save): the dialog asks; nothing is merged or written
{
  const t = await openEntry();
  t.nb.emit("dirty");                                  // (x = 2 typed; its save comes 500 ms later)
  t.w.project.touch(PATH, nbText("x = 3"));
  await t.store.check(); await settle();
  ok(t.store.state === "diskChanged" && t.nb.applied.length === 0 && dialogButtons(t.dialogRoot).length === 4 && /x = 3/.test(await t.disk()), "a change on disk seen while typing: asked, nothing applied over the typing, the disk untouched");
  t.nb.emit("change"); t.nb.doc = docOf("x = 2");
  const r = await t.store.save(t.nb.doc); await settle();
  ok(r?.policy === "ask" && /x = 3/.test(await t.disk()), "…and the save that follows is answered with the question, not written");
  t.store.close();
}
// Codex round 2: another document shown with no "active" (a detach and attach): the stale dialog's Reload refuses,
// A's draft and question kept
{
  const kv = memKv();
  const t = await openEntry({ kv });
  t.nb.emit("change"); t.nb.doc = docOf("x = 2");
  t.w.project.touch(PATH, nbText("x = 3"));
  await t.store.save(t.nb.doc); await settle();
  t.nb.store = { other: true };                        // (B shown; no event)
  await click(t.dialogRoot, "Reload");
  ok(t.store.state === "diskChanged" && t.store.unsynced() && (await kv.get(t.store.drafts.key))?.doc.cells[0].code === "x = 2" && t.nb.adopted.length === 0, "B shown: A's stale Reload changes nothing (A's draft and question kept, nothing applied)");
  t.nb.store = t.store;
  t.store.close();
}
// Codex round 2: detached (no store) and attached again (a reconnect's reopen): edits count and save again
{
  const t = await openEntry();
  t.nb.store = null; t.nb.emit("active", null);        // (detached: the placeholder's cell deselected)
  t.nb.store = t.store; t.nb.emit("active", "c1");     // (attached again)
  t.nb.emit("change"); t.nb.doc = docOf("x = 2");
  const r = await t.store.save(t.nb.doc); await settle();
  ok(r === "saved" && /x = 2/.test(await t.disk()), "detached then attached again: the edit is saved");
  t.store.close();
}

// Codex final re-review: two copy requests in flight: the first landing after the second failed doesn't reload over newer work
{
  const kv = memKv();
  const t = await openEntry({ kv });
  t.nb.emit("change");
  t.w.project.touch(PATH, nbText("x = 3"));
  t.nb.doc = docOf("x = 2");
  await t.store.save(t.nb.doc); await settle();
  const g = gated(), create = t.w.project.files.create;
  let n = 0;
  t.w.project.files.create = async (...a) => { n++; if (n === 1) { await g.gate; return create(...a); } throw Object.assign(new Error("full"), { code: "DISK_FULL" }); };
  const first = buttons(t.dialogRoot).find((x) => x.textContent.startsWith("Save as copy")).onclick();
  await settle();
  t.nb.store = { other: true }; t.nb.emit("active", "b1");          // (another notebook, then this one again)
  t.nb.store = t.store; t.nb.emit("active", "c1");
  t.nb.emit("change"); t.nb.doc = docOf("x = 99");
  await t.store.save(t.nb.doc).catch(() => {}); await settle();
  await click(t.dialogRoot, "Save as copy");                        // (the second request: refused, DISK_FULL)
  g.release(); await first; await settle();
  const copies = (await t.w.project.files.list("hw")).map((x) => x.name).filter((x) => x.includes("my copy"));
  ok(copies.length === 1 && /x = 2/.test(new TextDecoder().decode((await t.w.project.files.read(`hw/${copies[0]}`)).bytes)), "the first copy holds x = 2");
  ok(t.nb.doc.cells[0].code === "x = 99" && t.nb.adopted.length === 0 && t.store.state === "diskChanged" && (await kv.get(t.store.drafts.key))?.doc.cells[0].code === "x = 99", "…and the newer x = 99 stays in the editor and the draft; nothing reloaded; the question stands");
  t.store.close();
}
// (#12690) two copy requests in flight that both succeed, landing in either order: each copy holds its own snapshot, and
// only the one whose snapshot is still what the editor shows when it lands reloads the disk's version; the other keeps
// the editor as it is
for (const order of ["second first", "first first", "both at once"]) {
  const t = await openEntry({});
  t.nb.emit("change");
  t.w.project.touch(PATH, nbText("x = 3"));
  t.nb.doc = docOf("x = 2");
  await t.store.save(t.nb.doc); await settle();
  const g1 = gated(), g2 = gated(), create = t.w.project.files.create;
  let n = 0;
  t.w.project.files.create = async (...a) => { const k = ++n; await (k === 1 ? g1 : g2).gate; return create(...a); };
  const first = buttons(t.dialogRoot).find((x) => x.textContent.startsWith("Save as copy")).onclick();   // (x = 2)
  await settle();
  // (another notebook, then this one again: the dialog is back with its choices, while the first copy is still out)
  t.nb.store = { other: true }; t.nb.emit("active", "b1");
  t.nb.store = t.store; t.nb.emit("active", "c1");
  t.nb.emit("change"); t.nb.doc = docOf("x = 99");
  await t.store.save(t.nb.doc).catch(() => {}); await settle();
  const second = buttons(t.dialogRoot).find((x) => x.textContent.startsWith("Save as copy")).onclick();  // (x = 99)
  await settle();
  if (order === "second first") { g2.release(); await second; await settle(); g1.release(); await first; await settle(); }
  else if (order === "first first") { g1.release(); await first; await settle(); g2.release(); await second; await settle(); }
  else { g1.release(); g2.release(); await Promise.all([first, second]); await settle(); }
  const names = (await t.w.project.files.list("hw")).map((x) => x.name).filter((x) => x.includes("my copy"));
  const texts = await Promise.all(names.map(async (x) => new TextDecoder().decode((await t.w.project.files.read(`hw/${x}`)).bytes)));
  const held = ["x = 2", "x = 99"].every((v) => texts.some((tx) => tx.includes(v)));
  // (the x = 99 copy matches the editor when it lands, so it reloads; the x = 2 copy never does)
  const reloaded = t.nb.adopted.length === 1 && t.nb.adopted[0].cells[0].code === "x = 3" && t.nb.doc.cells[0].code === "x = 3";
  // (each copy's own status: the x = 2 one says the editor kept newer edits; the x = 99 one doesn't)
  const pathOf = (v) => names.find((x, i) => texts[i].includes(v));
  const said = (v) => t.statuses.filter((x) => x.includes(pathOf(v) ?? "\u0000"));
  const own = said("x = 2").some((x) => /newer edits/.test(x)) && said("x = 99").length > 0 && !said("x = 99").some((x) => /newer edits/.test(x));
  ok(names.length === 2 && held && reloaded && own, `two copies both succeeding (${order}): each holds its own snapshot (x = 2, x = 99), only the one matching the editor reloads (once, to x = 3), and each says its own outcome`, { names, reloaded: t.nb.adopted.map((d) => d.cells[0].code), own });
  t.store.close();
}
// (#13237) both creates done, their replies held and released together, in both orders: each copy is decided by its own
// mark (a shared mark would decide each by the other's: statuses reversed, or no reload at all)
for (const order of ["x = 2 reply first", "x = 99 reply first"]) {
  const t = await openEntry({});
  t.nb.emit("change");
  t.w.project.touch(PATH, nbText("x = 3"));
  t.nb.doc = docOf("x = 2");
  await t.store.save(t.nb.doc); await settle();
  const gates = [gated(), gated()], saveAsCopy = t.store.saveAsCopy.bind(t.store);
  let n = 0;
  // (the file is made at once (the store's saveAsCopy done); only its reply to the page waits)
  t.store.saveAsCopy = async (...a) => { const p = await saveAsCopy(...a); const k = n++; await gates[k].gate; return p; };
  const first = buttons(t.dialogRoot).find((x) => x.textContent.startsWith("Save as copy")).onclick();   // (x = 2)
  await settle();
  t.nb.store = { other: true }; t.nb.emit("active", "b1");
  t.nb.store = t.store; t.nb.emit("active", "c1");
  t.nb.emit("change"); t.nb.doc = docOf("x = 99");
  await t.store.save(t.nb.doc).catch(() => {}); await settle();
  const second = buttons(t.dialogRoot).find((x) => x.textContent.startsWith("Save as copy")).onclick();  // (x = 99)
  await settle();
  // (both replies held: each create done and parked at its gate, before either is released)
  for (let i = 0; i < 50 && n < 2; i++) await tick(5);
  const made = (await t.w.project.files.list("hw")).filter((x) => x.name.includes("my copy")).length;
  if (order === "x = 2 reply first") { gates[0].release(); gates[1].release(); } else { gates[1].release(); gates[0].release(); }
  await Promise.all([first, second]); await settle();
  const names = (await t.w.project.files.list("hw")).map((x) => x.name).filter((x) => x.includes("my copy"));
  const texts = await Promise.all(names.map(async (x) => new TextDecoder().decode((await t.w.project.files.read(`hw/${x}`)).bytes)));
  const pathOf = (v) => names.find((x, i) => texts[i].includes(v));
  const said = (v) => t.statuses.filter((x) => x.includes(pathOf(v) ?? "\u0000"));
  const own = said("x = 2").some((x) => /newer edits/.test(x)) && said("x = 99").length > 0 && !said("x = 99").some((x) => /newer edits/.test(x));
  const reloaded = t.nb.adopted.length === 1 && t.nb.doc.cells[0].code === "x = 3";
  ok(n === 2 && made === 2 && own && reloaded, `both copies made, replies released together (${order}): each decided by its own mark, the x = 2 copy says newer edits were kept, the x = 99 copy reloads once`, { made, own, reloaded: t.nb.adopted.map((d) => d.cells[0].code) });
  t.store.close();
}
// Codex final re-review: runs are counted against their own document (the event names the store)
{
  const t = await openEntry();
  const other = { other: true };
  t.nb.emit("running", true, t.store);                 // (A's run queued)
  t.nb.emit("running", false, other);                  // (B's run ends while A is shown)
  ok(t.store.running === 1, "another notebook's run ending doesn't lower this file's count");
  t.nb.store = other;
  t.nb.emit("running", true, other);
  t.nb.emit("running", false, t.store);                // (A's run ends while B is shown)
  ok(t.store.running === 0, "this file's run ending while another notebook is shown still counts here");
  t.nb.store = t.store;
  t.store.close();
}

// ---- the Codex review's round 1 (#12264): the offers bar against a stand-in store over the real drafts
function barWith(kv, { confirm = () => true, isLive = async () => false } = {}) {
  const listeners = new Set(), copies = [];
  const drafts = new Drafts({ kv, project: PROJECT, path: PATH, tab: "me", account: "a1" });
  const store = { drafts, isLive, onOffer: (cb) => (listeners.add(cb), () => listeners.delete(cb)), saveAsCopy: async (d) => (copies.push(d.cells[0].code), `copy-${copies.length}.ipynb`) };
  const doc = fakeDoc(), root = doc.createElement("div");
  const off = offersBar({ store, root, doc, confirm });
  return { store, drafts, root, off, copies, emit: (o) => { for (const cb of [...listeners]) cb(o); } };
}
const offerRows = (root) => all(root).filter((x) => x.className === "sb-offer");
// 3: an earlier version's draft whose tab answers at the click: Discard refused (asked first), the draft kept
{
  const kv = memKv();
  await offerWith(kv, async () => {});
  const key = legacyDraftKey(PROJECT, PATH, "old-tab");
  await kv.put(key, { kind: "draft", doc: docOf("old"), baseSha: "x", editGen: 1, time: 1 });
  const asked = [];
  const b = barWith(kv, { confirm: () => true, isLive: async (t) => (asked.push(t), t === "old-tab") });
  b.emit({ drafts: await b.drafts.offers(async () => false) }); await settle();
  await click(b.root, "Discard");
  ok(asked.includes("old-tab") && (await kv.get(key))?.kind === "draft" && /open now/.test(textOf(b.root)), "an earlier version's draft: its tab asked at the click; it answers, so Discard is refused and the draft kept");
  b.off();
}
// 4: an earlier version's recovery copy: Hide asks first; declined, nothing marked and it's still offered
{
  const kv = memKv();
  await offerWith(kv, async () => {});
  const key = legacyDraftKey(PROJECT, PATH, "old-tab") + "~recovery";
  await kv.put(key, { kind: "recovery", doc: docOf("old save"), savedSha: "s", savedAt: 1, confirmations: [] });
  let n = 0;
  const b = barWith(kv, { confirm: () => (n++, false) });
  const [item] = await b.drafts.offers();
  b.emit({ recovery: [item] }); await settle();
  await click(b.root, "Hide");
  ok(n === 1 && !(await kv.get(key)).handled && buttons(b.root).some((x) => x.textContent === "Hide"), "Hide on an earlier version's copy asks first; declined, it isn't marked and stays offered");
  b.off();
}
// 6: a recovery copy replaced after its offer: the fresh offer takes the old row's place, and Save as copy copies it
{
  const kv = memKv();
  const w = await offerWith(kv, (w) => w.saved(docOf("first"), "s1", "rev1"));
  const b = barWith(kv);
  b.emit({ recovery: await b.drafts.observedRead("other", "rev1") }); await settle();
  await w.saved(docOf("second"), "s2", "rev1");
  b.emit({ recovery: await b.drafts.observedRead("other", "rev1") }); await settle();
  ok(offerRows(b.root).length === 1, "the fresh offer for the same key replaces the old row (one row)");
  await click(b.root, "Save as copy");
  ok(b.copies.join() === "second" && (await kv.get(w.recoveryKey)).handled?.how === "copy", "…and Save as copy copies the replacement, marked saved as a copy");
  b.off();
}
// A second scan found real work, but the row's refresh reads a placeholder left meanwhile.
{
  const kv = memKv(), b = barWith(kv);
  const w = await offerWith(kv, (w) => w.writeDraft(docOf("first"), "s", 1));
  b.emit({ drafts: await b.drafts.offers() }); await settle();
  const before = offerRows(b.root).length;
  await w.writeDraft(docOf("second"), "s", 2);
  const drafts = await b.drafts.offers();
  const code = "**Can't open hw/lab1.ipynb: it couldn't be read from the project.**\n\nThe file is left as it is: nothing here is saved to it.";
  await kv.put(w.key, { kind: "draft", editGen: 3, time: Date.now(), doc: { name: "lab1", mode: "python", cells: [{ id: "cocalc-refused", type: "markdown", code }] } });
  b.emit({ drafts }); await settle();
  ok(before === 1 && drafts.length === 1 && !offerRows(b.root).length && !buttons(b.root).length, "a refresh that finds a placeholder removes the row and its Save as copy");
  b.off();
}
// 7: a kept copy confirmed and dropped by a later read: the next read's offers leave it off the list; a Discard on a
//    list opened before it says it's gone, and its row goes
{
  const kv = memKv();
  const w = await offerWith(kv, (w) => w.saved(docOf("s"), "s1", "rev1"));
  const b = barWith(kv);
  const [o] = await b.drafts.observedRead("other", "rev1");
  await b.drafts.markHandled(o.key, { savedAt: o.entry.savedAt, savedSha: o.entry.savedSha }, "hide");
  b.emit({}); await settle();
  ok(/Kept copies \(1\)/.test(textOf(b.root)), "a hidden copy: listed under Kept copies");
  await click(b.root, "Kept copies");
  await kv.del(w.recoveryKey);
  await click(b.root, "Discard");
  ok(!buttons(b.root).some((x) => x.textContent === "Discard") && !/Kept copies|changed since/.test(textOf(b.root)), "its Discard after it was dropped: the row goes, the list read again (empty), no \"changed\" said");
  const w2 = await offerWith(kv, (w) => w.saved(docOf("t"), "s2", "rev1"));
  const [o2] = await b.drafts.observedRead("other", "rev1");
  await b.drafts.markHandled(o2.key, { savedAt: o2.entry.savedAt, savedSha: o2.entry.savedSha }, "hide");
  b.emit({}); await settle();
  ok(/Kept copies \(1\)/.test(textOf(b.root)), "another hidden copy listed");
  await kv.del(w2.recoveryKey);
  b.emit({}); await settle();
  ok(!/Kept copies/.test(textOf(b.root)), "dropped (confirmed in the project), the next read's offers retire it from the list");
  b.off();
}
// 8: the bar closed while its kept-copy read is out: it stays closed when the read comes back with an entry
{
  const kv = memKv();
  const { gate, release } = gated();
  const b0 = { drafts: { kept: async () => { await gate; return [{ key: "k", entry: { kind: "recovery", doc: docOf("k"), savedAt: 1 } }]; } }, onOffer: () => () => {} };
  const doc = fakeDoc(), root = doc.createElement("div");
  const off = offersBar({ store: b0, root, doc });
  off();
  release(); await settle(); await tick(10);
  ok(root.children.length === 0, "closed while its kept-copy read was out: nothing attached after");
}

// ---- the Codex review's round 2 (#12264)
// a delayed opening scan landing after a later read's offer: the row keeps the newer copy, and Save as copy copies it
{
  const kv = memKv();
  const w = await offerWith(kv, (w) => w.saved(docOf("first"), "s1", "rev1"));
  const b = barWith(kv);
  const stale = await b.drafts.observedRead("other", "rev1"); // (the opening scan's result, held back)
  await w.saved(docOf("second"), "s2", "rev1");
  b.emit({ recovery: await b.drafts.observedRead("other", "rev1") }); await settle(); // (the later read lands first)
  b.emit({ recovery: stale }); await settle(); await tick(5); await settle(); // (then the delayed one)
  ok(offerRows(b.root).length === 1, "the delayed older offer: still one row");
  await click(b.root, "Save as copy");
  ok(b.copies.join() === "second", `…and Save as copy copies the newer content, as stored (${b.copies.join()})`);
  b.off();
}
// (the same order, with the copy acted on in another tab meanwhile: the row goes, nothing to act on)
{
  const kv = memKv();
  const w = await offerWith(kv, (w) => w.saved(docOf("first"), "s1", "rev1"));
  const b = barWith(kv);
  const [o1] = await b.drafts.observedRead("other", "rev1");
  b.emit({ recovery: [o1] }); await settle();
  await w.saved(docOf("second"), "s2", "rev1");
  const [o2] = await b.drafts.observedRead("other", "rev1");
  await b.drafts.markHandled(o2.key, { savedAt: o2.entry.savedAt, savedSha: o2.entry.savedSha }, "copy");
  b.emit({ recovery: [o2] }); await settle(); await tick(5); await settle();
  ok(offerRows(b.root).length === 0 && !buttons(b.root).some((x) => x.textContent === "Hide"), "a newer offer for a copy already saved as a copy elsewhere: the stale row goes");
  b.off();
}
// (two re-reads of one key landing out of order: the later-asked one is what shows)
{
  const kv = memKv();
  const w = await offerWith(kv, (w) => w.saved(docOf("v1"), "s1", "rev1"));
  const b = barWith(kv);
  b.emit({ recovery: await b.drafts.observedRead("other", "rev1") }); await settle();
  const get = b.drafts.kv.get.bind(b.drafts.kv);
  b.drafts.kv.get = async (k) => { const v = await get(k); if (v?.doc?.cells?.[0]?.code === "v2") await tick(30); return v; };
  await w.saved(docOf("v2"), "s2", "rev1");
  b.emit({ recovery: await b.drafts.observedRead("other", "rev1") }); // (its re-read reads v2, and lands late)
  await w.saved(docOf("v3"), "s3", "rev1");
  b.emit({ recovery: await b.drafts.observedRead("other", "rev1") }); // (its re-read reads v3, and lands first)
  await tick(50); await settle();
  b.drafts.kv.get = get;
  await click(b.root, "Save as copy");
  ok(b.copies.join() === "v3", `two re-reads landing out of order: the later one shows, Save as copy copies v3 (${b.copies.join()})`);
  b.off();
}
// (the review's backlog) Kept copies clicked twice while its read is out: each copy listed once
{
  const kv = memKv();
  const w = await offerWith(kv, (w) => w.saved(docOf("k"), "s1", "rev1"));
  const b = barWith(kv);
  const [o] = await b.drafts.observedRead("other", "rev1");
  await b.drafts.markHandled(o.key, { savedAt: o.entry.savedAt, savedSha: o.entry.savedSha }, "hide");
  b.emit({}); await settle();
  const kept = b.drafts.kept.bind(b.drafts);
  b.drafts.kept = async () => { await tick(30); return kept(); };
  const k = buttons(b.root).find((x) => x.textContent.startsWith("Kept copies"));
  const p1 = k.onclick(); await tick(10); const p2 = k.onclick();
  await Promise.all([p1, p2]); await settle();
  ok(buttons(b.root).filter((x) => x.textContent === "Discard").length === 1, "Kept copies clicked twice: the one copy listed once");
  b.off();
}

// A -> B -> A, as attach() loads each store and then announces it.
async function reattach(t) {
  const other = { other: true };
  t.nb.store = other; t.nb.doc = docOf("notebook B"); t.nb.emit("attached", other);
  t.nb.doc = await t.store.load(); t.nb.store = t.store; t.nb.emit("attached", t.store); await settle();
  return t.nb.doc.cells[0].code;
}

// #13254: on the wire, and requeued after a failed write, only the serialized snapshot is held by the write.
// Reuse the caller's mutable document so returning lastDoc instead would show a different value.
for (const where of ["inflight", "pending"]) {
  const t = await openEntry();
  const g = gated();
  t.w.project.files.writeIfUnchanged = async () => { await g.gate; throw Object.assign(new Error("full"), { code: "DISK_FULL" }); };
  t.nb.doc = docOf("x = 2"); t.nb.emit("change");
  const save = t.store.save(t.nb.doc).catch((e) => e.code);
  await settle();
  t.nb.doc.cells[0].code = "x = 99";
  if (where === "pending") { g.release(); await save; }
  const write = t.store[where];
  const back = await reattach(t);
  g.release();
  ok(await save === "DISK_FULL" && !write?.doc && write?.text.includes("x = 2") && back === "x = 2", `reattach with only ${where}.text: the editor gets the write's snapshot`, back);
  t.store.close();
}
// (typing alone still reads the disk. Once a change is recorded, keep the last snapshot until save supplies one.)
{
  const t = await openEntry();
  t.store.markTyping(true);
  t.w.project.touch(PATH, nbText("x = 2"));
  const typing = await reattach(t);
  t.nb.emit("change");
  t.w.project.touch(PATH, nbText("x = 333"));
  const back = await reattach(t);
  ok(typing === "x = 2" && t.store.editGen > t.store.savedGen && back === "x = 2" && t.store.state === "dirty", "reattach before the first save: read over typing alone, keep a recorded edit's base", { typing, back });
  t.store.close();
}
// (only a queued document, even the edit count caught up)
{
  const t = await openEntry();
  t.store.noteQueued(docOf("x = 5"));
  const back = await reattach(t);
  ok(!t.store.unsynced() && back === "x = 5", "reattach with only a queued document: the editor gets x = 5", back);
  t.store.close();
}
// (a change seen while typing, then typing undone: only the question remains. Recheck the disk for Reload.)
{
  const t = await openEntry();
  t.store.markTyping(true);
  t.w.project.touch(PATH, nbText("x = 333")); await t.store.check();
  t.store.markTyping(false);
  const asked = !!t.store.asking && !t.store.unsynced();
  t.w.project.touch(PATH, nbText("x = 444"));
  const back = await reattach(t);
  ok(asked && back === "x = 1" && dialogButtons(t.dialogRoot).length === 4 && t.store.diskSeen()?.doc?.cells[0].code === "x = 444", "reattach with only the question: keep the editor and ask about the latest disk version", back);
  t.store.close();
}

// #13314: an archived project's failed write is pending as text, then autosave is refused a newer edit.
{
  const t = await openEntry();
  t.w.project.fail("ARCHIVED", { verbs: ["writeIfUnchanged"] });
  t.nb.doc = docOf("x = 2"); t.nb.emit("change");
  const first = await t.store.save(t.nb.doc).catch((e) => e.code);
  t.nb.doc = docOf("x = 3"); t.nb.emit("change");
  const refused = await t.store.save(t.nb.doc).catch((e) => e.refused);
  await t.store.drafts.queue;
  const reader = new Drafts({ kv: t.kv, project: PROJECT, path: PATH, tab: "next", account: "a1" });
  const offered = (await reader.offers())[0]?.entry.doc.cells[0].code;
  ok(offered === "x = 3", "after ARCHIVED a later page is offered the newest refused edit", offered);
  const back = await reattach(t);
  ok(first === "ARCHIVED" && refused === true && t.store.pending?.text.includes("x = 2") && back === "x = 3" && t.store.state === "refused", "reattach after ARCHIVED: the newer refused edit x = 3 is shown", { first, refused, back, state: t.store.state });
  t.store.noteQueued(docOf("x = 4"));
  ok(await reattach(t) === "x = 4", "a still newer queued edit supersedes the refused edit");
  t.store.close();
}

// saved() retries the snapshot from the previous visit with a fresh stamp, sometimes behind another save.
for (const queued of [false, true]) {
  const t = await openEntry();
  const autosave = async (code) => {
    t.nb.doc = docOf(code); t.nb.emit("change");
    return t.store.save(t.nb.doc, { stamp: t.store.stamp() }).catch((e) => e.code ?? e.refused);
  };
  t.w.project.fail("ARCHIVED", { verbs: ["writeIfUnchanged"] });
  const first = await autosave("x = 2"), second = await autosave("x = 3"), retry = t.nb.doc;
  const back = await reattach(t);
  await autosave("x = 4");
  const stamp = t.store.stamp();
  if (queued) t.store.noteQueued(retry, stamp);
  await t.store.save(retry, { stamp }).catch(() => {});
  const again = await reattach(t);
  ok(first === "ARCHIVED" && second === true && back === "x = 3" && again === "x = 4", `retry of the earlier visit's refused save (queued: ${queued}): second return shows x = 4`, { first, second, back, again });
  t.store.close();
}

// The session announces the lapse before the archived write rejects. Reauth should retry against the original base.
for (const changed of [false, true]) {
  const t = await openEntry();
  t.w.project.fail("ARCHIVED", { verbs: ["writeIfUnchanged"] });
  t.nb.emit("change");
  const first = await t.store.save(docOf("x = 2")).catch((e) => e.code);
  const outcome = (p) => Promise.race([p.then(() => "ok", (e) => e.code ?? e.message), tick(500).then(() => "pending")]);
  const lapsed = t.e.session.lapsed, paused = await outcome(t.store.push());
  ok(first === "ARCHIVED" && lapsed && paused === "ARCHIVED", "push while lapsed reports ARCHIVED", { first, lapsed, paused });
  if (changed) t.w.project.touch(PATH, nbText("outside"));
  t.w.open = () => ({ closed: false });
  const auth = t.e.session.reauth();
  const ch = new t.w.BroadcastChannel(`sb-cocalc:${PROJECT}`);
  ch.postMessage({ kind: "reauth-code", code: "again", project: PROJECT });
  await auth; ch.close();
  const back = await reattach(t);
  const pushed = await outcome(t.store.push());
  if (changed) {
    ok(pushed === "CONFLICT" && t.store.asking && back === "x = 2" && (await t.disk()).includes("outside"), "reauth after ARCHIVED preserves an outside edit and asks", { pushed, back });
  } else {
    const state = t.store.state;
    t.nb.emit("change");
    const save = t.store.save(docOf("x = 4"));
    const [saved, flushed] = await Promise.all([outcome(save), outcome(t.store.push())]);
    ok(back === "x = 2" && pushed === "ok" && state === "clean" && saved === "ok" && flushed === "ok" && !t.store.unsynced() && (await t.disk()).includes("x = 4"),
      "reauth after ARCHIVED: clean on return, x = 4 saves and push resolves", { pushed, state, saved, flushed });
  }
  t.store.close();
}

// (a Codex review of #13225, data loss) edit A to x = 2, the file changed outside to x = 333 (the question asked), then
// A -> B -> A: re-attaching A (the notebook calls store.load()) gives back the user's x = 2, the question stays, and
// Save as copy / Overwrite write x = 2: nothing of the user's is lost
for (const choice of ["Save as copy", "Overwrite"]) {
  const t = await openEntry({});
  t.w.project.touch(PATH, nbText("x = 333"));
  t.nb.doc = docOf("x = 2"); t.nb.emit("change");
  await t.store.save(t.nb.doc); await settle();
  const asked = t.store.state === "diskChanged" && dialogButtons(t.dialogRoot).length === 4;
  await reattach(t);
  const back = t.nb.doc?.cells?.[0]?.code === "x = 2" && t.store.state === "diskChanged" && dialogButtons(t.dialogRoot).length === 4;
  await click(t.dialogRoot, choice); await tick(20); await settle();
  let files;
  if (choice === "Save as copy") {
    const copies = (await t.w.project.files.list("hw")).map((x) => x.name).filter((n) => n.includes("my copy"));
    const copy = copies.length === 1 ? new TextDecoder().decode((await t.w.project.files.read(`hw/${copies[0]}`)).bytes) : "";
    files = /x = 2/.test(copy) && /x = 333/.test(await t.disk());
  } else files = /x = 2/.test(await t.disk()) && !/x = 333/.test(await t.disk());
  ok(asked && back && files, `A -> B -> A with the question open: A comes back with the user's x = 2, the question stays, and ${choice} writes x = 2 (${choice === "Save as copy" ? "the copy has x = 2, the file keeps x = 333" : "the file has x = 2"})`, { asked, back, files });
  t.store.close();
}

// (the same with no question, a write still pending (the 5 s spacing): re-attaching gives back the newest edit, not the
//  disk's older version)
{
  const t = await openEntry({});
  t.nb.doc = docOf("x = 2"); t.nb.emit("change");
  await t.store.save(t.nb.doc); await settle();
  t.nb.doc = docOf("x = 3"); t.nb.emit("change");
  void t.store.save(t.nb.doc); await settle();
  const pending = t.store.unsynced() && /x = 2/.test(await t.disk());
  const d = await t.store.load();
  ok(pending && d?.cells?.[0]?.code === "x = 3", "re-attached with a write still pending: the newest edit (x = 3) comes back, not the disk's x = 2", { pending, got: d?.cells?.[0]?.code });
  t.store.close();
}

// (a SEC review) a queued edit, then "discard what isn't saved" (store.discardUnsaved, the trust bar's sign-out and
// discard), then a re-attach: the disk's version comes back, never the discarded edit
{
  const t = await openEntry({});
  t.nb.doc = docOf("x = 2"); t.nb.emit("change");
  await t.store.save(t.nb.doc); await settle();
  void t.store.save(docOf("x = 6")).catch(() => {}); await settle();   // (pending: the 5 s spacing)
  t.store.noteQueued(docOf("x = 7"));                                     // (queued behind it)
  t.store.discardUnsaved();
  const d = await t.store.load();
  ok(d?.cells?.[0]?.code === "x = 2", `queued and pending edits discarded, then re-attached: the disk's version (x = 2) comes back, not a discarded edit (${d?.cells?.[0]?.code})`);
  t.store.close();
}

// (the same with the question open: the edit asked about, then discarded; a re-attach reads the disk's version, never
//  the discarded edit kept as the last asked to save)
{
  const t = await openEntry({});
  t.w.project.touch(PATH, nbText("x = 333"));
  t.nb.doc = docOf("x = 2"); t.nb.emit("change");
  await t.store.save(t.nb.doc); await settle();
  const asked = t.store.state === "diskChanged";
  t.store.discardUnsaved();
  const d = await t.store.load();
  ok(asked && d?.cells?.[0]?.code === "x = 333", `the question open, the edit discarded, then re-attached: the disk's x = 333 comes back, not the discarded x = 2 (${d?.cells?.[0]?.code})`);
  t.store.close();
}

console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
process.exit(0);
