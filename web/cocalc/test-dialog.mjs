// ci: web-runner order=472 runner=bun
// web/cocalc/dialog.js (S3) with the real store against a fake project and a tiny fake DOM: the annex's dialog rows
// (S-11 to S-16), and that every text is set as text, never HTML.
//   bun web/cocalc/test-dialog.mjs
import { CocalcProjectStore } from "./store.js";
import { watchDiskChanged } from "./dialog.js";
import { Drafts, SESSION_MARKER } from "./drafts.js";

let checks = 0;
const fails = [];
const ok = (cond, what) => { checks++; if (!cond) { fails.push(what); console.log("FAIL " + what); } };
setTimeout(() => { console.log(`TIMEOUT after ${checks} checks`); process.exit(1); }, 30_000).unref?.();

// (a fake DOM: elements with children, textContent, onclick; innerHTML is a trap)
function fakeDoc() {
  const mk = (tag) => {
    const el = { tag, children: [], textContent: "", parent: null, disabled: false, attrs: {},
      append(...cs) { for (const c of cs) { c.parent = el; el.children.push(c); } },
      remove() { if (el.parent) el.parent.children = el.parent.children.filter((c) => c !== el); el.parent = null; },
      setAttribute(k, v) { el.attrs[k] = v; } };
    Object.defineProperty(el, "innerHTML", { set() { throw new Error("innerHTML used"); }, get() { return ""; } });
    return el;
  };
  return { createElement: mk };
}
const all = (el) => [el, ...el.children.flatMap(all)];
const buttons = (root) => all(root).filter((e) => e.tag === "button");
const click = async (root, label) => { const b = buttons(root).find((x) => x.textContent.startsWith(label)); await b.onclick(); for (let i = 0; i < 30; i++) await Promise.resolve(); };

const nb = (src) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "c1", cell_type: "code", source: src, metadata: {}, outputs: [], execution_count: null }] }, null, 1);
function setup({ drafts = null } = {}) {
  let text = nb("x = 1"), ver = 1, failWrite = null, failCreate = null, gone = false;
  const handlers = {};
  const created = new Map();
  const sha = (s) => "h" + s.length + ":" + s.slice(-12);
  const version = () => ({ size: text.length, mtime_ns: String(ver), ino: 1 });
  const files = {
    versions: async (ps) => ps.map((path) => (gone ? { path, missing: true } : { path, ...version() })),
    read: async () => gone ? Promise.reject(Object.assign(new Error("gone"), { code: "NOT_FOUND" })) : ({ bytes: new TextEncoder().encode(text), version: version(), sha256: sha(text) }),
    writeIfUnchanged: async (p, b, base) => { if (gone) throw Object.assign(new Error("gone"), { code: "NOT_FOUND" }); if (failWrite) { const e = failWrite; failWrite = null; throw e; } if (base !== sha(text)) throw Object.assign(new Error("c"), { code: "CONFLICT" }); text = new TextDecoder().decode(b); ver++; return { version: version(), sha256: sha(text) }; },
    create: async (p, b) => { if (failCreate) { const e = failCreate; failCreate = null; throw e; } if (created.has(p)) throw Object.assign(new Error("e"), { code: "EEXIST" }); created.set(p, new TextDecoder().decode(b)); return { version: { size: 1, mtime_ns: "1", ino: 2 }, sha256: "x" }; },
  };
  const env = { now: () => 0, setTimeout: () => ({}), clearTimeout: () => {}, hidden: () => false, onVisibility: () => () => {} };
  const store = new CocalcProjectStore({ files, session: { caps: { write: true }, on: (k, f) => { handlers[k] = f; return () => {}; }, placementRevision: () => "r" }, path: "hw/lab1.ipynb", env, drafts });
  let current = { name: "lab1", mode: "python", cells: [{ id: "c1", type: "code", code: "mine" }] };
  const applied = [];
  const notebook = { snapshot: () => current, applyRemote: (d, keep) => { applied.push({ d, keep }); current = d; } };
  const doc = fakeDoc();
  const root = doc.createElement("div");
  return { files, store, notebook, root, doc, applied, created, get text() { return text; }, set text(v) { text = v; ver++; }, set failWrite(e) { failWrite = e; }, set failCreate(e) { failCreate = e; }, emit: (k) => handlers[k]?.(), set gone(v) { gone = v; } };
}
async function conflicted(t) {
  await t.store.load();
  watchDiskChanged({ store: t.store, notebook: t.notebook, root: t.root, doc: t.doc, onCopy: (p) => (t.copied = p) });
  t.text = nb("theirs");
  t.store.markEdited();
  await t.store.save(t.notebook.snapshot());
}

// the dialog opens on a conflict, once, with the plain-text message and four choices
{
  const t = setup(); await conflicted(t);
  const boxes = t.root.children;
  ok(boxes.length === 1 && /changed on disk/.test(all(boxes[0]).map((e) => e.textContent).join(" ")), "a conflict opens one dialog with the message");
  ok(buttons(t.root).map((b) => b.textContent).join("|") === "Overwrite|Reload (discard my changes)|Cancel|Save as copy…", "four choices");
}
// S-11 Overwrite
{
  const t = setup(); await conflicted(t);
  await click(t.root, "Overwrite");
  ok(/mine/.test(t.text) && t.root.children.length === 0, "S-11: Overwrite writes mine; the dialog closes");
}
// S-12 Overwrite raced by a third write: a dialog again
{
  const t = setup(); await conflicted(t);
  t.text = nb("third");
  await click(t.root, "Overwrite");
  ok(/third/.test(t.text) && t.root.children.length === 1 && t.store.state === "diskChanged", "S-12: a third write first: asked again, nothing lost");
}
// S-13 Reload
{
  const t = setup(); await conflicted(t);
  await click(t.root, "Reload");
  ok(t.applied.length === 1 && t.applied[0].keep === false && t.applied[0].d.cells[0].code === "theirs" && t.root.children.length === 0, "S-13: Reload applies the disk document as a replace; closes");
}
// S-14 Cancel: held, the dialog stays as the bar
{
  const t = setup(); await conflicted(t);
  await click(t.root, "Cancel");
  ok(t.store.state === "held" && t.root.children.length === 1 && /paused/.test(all(t.root).map((e) => e.textContent).join(" ")), "S-14: Cancel holds saving; the choices stay");
}
// S-15 / S-16 Save as copy (and a taken name)
{
  const t = setup(); await conflicted(t);
  t.created.set(`hw/lab1 (my copy 1970-01-01 0000).ipynb`, "taken");
  await click(t.root, "Save as copy");
  ok(t.copied === "hw/lab1 (my copy 1970-01-01 0000 2).ipynb" && /mine/.test(t.created.get(t.copied)) && /theirs/.test(t.text), "S-15/16: Save as copy makes a new file (the taken name skipped); the original untouched");
}
// a file that isn't a notebook: Reload is disabled
{
  const t = setup(); await t.store.load();
  watchDiskChanged({ store: t.store, notebook: t.notebook, root: t.root, doc: t.doc });
  t.text = "{broken";
  t.store.markEdited();
  await t.store.save(t.notebook.snapshot());
  const r = buttons(t.root).find((b) => b.textContent.startsWith("Reload"));
  ok(r?.disabled === true && /can't be read as a notebook/.test(all(t.root).map((e) => e.textContent).join(" ")), "S-17: not a notebook: Reload disabled, said so");
}

// a Codex review, 15: a failed Overwrite keeps the dialog, with every choice, and says why
{
  const t = setup(); await conflicted(t);
  t.failWrite = Object.assign(new Error("disk full"), { code: "DISK_FULL" });
  await click(t.root, "Overwrite");
  const r = buttons(t.root).find((b) => b.textContent.startsWith("Reload"));
  ok(t.root.children.length === 1 && r && !r.disabled && buttons(t.root).length === 4 && /disk full/.test(all(t.root).map((e) => e.textContent).join(" ")), "15: Overwrite failed: the dialog stays, Reload enabled, the failure said");
  await click(t.root, "Reload");
  ok(t.applied.at(-1)?.d.cells[0].code === "theirs" && t.root.children.length === 0, "15: and Reload still gives the disk version");
}
// #15980: a refusal must release the dialog's busy flag, even if the old read fails.
for (const code of ["RATE_LIMITED", "AUTH_LAPSED"]) {
  const t = setup(); await conflicted(t);
  t.emit("reconnected");
  let fail;
  t.files.read = () => new Promise((_, reject) => { fail = reject; });
  const answer = click(t.root, "Overwrite");
  t.store.session.caps.write = false; t.emit("reconnected");
  fail({ code, retryMs: 8000 });
  await Promise.race([answer, new Promise((resolve) => setTimeout(resolve, 0))]);
  await click(t.root, "Cancel");
  ok(t.store.state === "held" && !t.store.waiters.length && t.text === nb("theirs") && t.root.children.length === 1,
    `#15980: Cancel works after Overwrite loses access and verification returns ${code}`);
}
// a Codex review, 9: held, the disk becomes invalid JSON: Reload is disabled, and does nothing if pressed
{
  const t = setup(); await conflicted(t);
  await click(t.root, "Cancel");
  t.text = "{broken";
  await t.store.check();
  const r = buttons(t.root).find((b) => b.textContent.startsWith("Reload"));
  ok(r?.disabled === true, "9: held, the disk not a notebook: Reload disabled");
  await click(t.root, "Reload");
  ok(t.applied.length === 0 && t.root.children.length === 1 && t.store.state === "held", "9: Reload pressed anyway: nothing applied, the dialog stays");
}
// a review's backlog item: after Save as copy (no onCopy), a later change on disk opens the dialog again
{
  const t = setup(); await t.store.load();
  watchDiskChanged({ store: t.store, notebook: t.notebook, root: t.root, doc: t.doc });
  t.text = nb("theirs"); t.store.markEdited(); await t.store.save(t.notebook.snapshot());
  await click(t.root, "Save as copy");
  ok(t.root.children.length === 0, "Save as copy closes the dialog");
  t.text = nb("theirs again");
  await t.store.check();
  ok(t.root.children.length === 1, "a later change on disk opens it again");
}

// the review's second round, 5 and 6: the file deleted while asking: Reload and Overwrite off, Save as copy still works
{
  const t = setup(); await conflicted(t);
  t.gone = true;
  await t.store.check();
  const b = (l) => buttons(t.root).find((x) => x.textContent.startsWith(l));
  ok(b("Reload").disabled && b("Overwrite").disabled && /deleted or renamed/.test(all(t.root).map((e) => e.textContent).join(" ")), "R2-5: the file gone: Reload and Overwrite disabled, said so");
  await click(t.root, "Overwrite");
  await click(t.root, "Save as copy");
  ok(t.applied.length === 0 && /mine/.test(t.created.get(t.copied) ?? ""), "R2-6: nothing reloaded; Save as copy still makes the copy");
}
// a review's backlog item: Cancel, then Save as copy, then a change on disk: the choices again
{
  const t = setup(); await conflicted(t);
  await click(t.root, "Cancel");
  await click(t.root, "Save as copy");
  ok(t.root.children.length === 0, "Cancel then Save as copy: closed");
  t.text = nb("theirs again");
  await t.store.check();
  ok(t.root.children.length === 1, "a later change on disk shows the choices again");
}

// #5475: draft storage that refuses writes (quota) while `full`; a put waits for `gate` when one is set
function quotaDrafts() {
  const q = { full: true, gate: null };
  const m = new Map([[SESSION_MARKER, { at: 0 }]]);
  const kv = { get: async (k) => structuredClone(m.get(k)), put: async (k, v) => { if (q.gate) await q.gate; if (q.full) throw new Error("QuotaExceededError"); m.set(k, structuredClone(v)); }, del: async (k) => { m.delete(k); },
    keys: async (pre) => [...m.keys()].filter((k) => k.startsWith(pre)),
    update: async (k, f) => { const r = f(structuredClone(m.get(k))); if (r === null) m.delete(k); else if (r !== undefined) m.set(k, structuredClone(r)); return r; } };
  q.drafts = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t1", now: () => 0 });
  q.hold = () => { let open; q.gate = new Promise((r) => { open = r; }); return () => { q.gate = null; open(); }; };
  return q;
}
const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const said = (t) => all(t.root).map((e) => e.textContent).join(" ");
const WARN = /can't be kept in this browser: download a copy/;
const edit = async (t, code) => { t.store.markEdited(); t.store.save({ ...t.notebook.snapshot(), cells: [{ id: "c1", type: "code", code }] }).catch(() => {}); await flush(); };
// the dialog says it, before and after Cancel, until a draft is kept
{
  const q = quotaDrafts(); const t = setup({ drafts: q.drafts });
  await conflicted(t); await flush();
  ok(t.root.children.length === 1 && /changed on disk/.test(said(t)) && WARN.test(said(t)), "#5475: a conflict with a draft not kept: the dialog says both");
  await click(t.root, "Cancel");
  ok(t.store.state === "held" && /paused/.test(said(t)) && WARN.test(said(t)), "#5475: after Cancel the storage warning stays beside the pause");
  q.full = false;
  await edit(t, "mine 2");
  ok(t.store.state === "held" && /paused/.test(said(t)) && !WARN.test(said(t)) && !WARN.test(t.store.problem ?? ""), "#5475: once a draft is kept, the warning goes (dialog and store)");
}
// review 1: a failed Save as copy says why, and the warning stays
{
  const q = quotaDrafts(); const t = setup({ drafts: q.drafts });
  await conflicted(t); await click(t.root, "Cancel");
  t.failCreate = Object.assign(new Error("project disk full"), { code: "DISK_FULL" });
  await click(t.root, "Save as copy");
  ok(t.root.children.length === 1 && /Couldn't do that: project disk full/.test(said(t)) && WARN.test(said(t)), "#5475 review 1: a failed Save as copy: its reason and the warning both said");
}
// review 2: paused by a sign-in lapse, the open dialog follows the warning both ways
{
  const q = quotaDrafts(); q.full = false; const t = setup({ drafts: q.drafts });
  await conflicted(t); await click(t.root, "Cancel");
  ok(!WARN.test(said(t)), "#5475 review 2: storage fine: no warning");
  t.emit("authLapse");
  q.full = true; await edit(t, "lapsed 1");
  ok(t.store.state === "paused" && t.root.children.length === 1 && WARN.test(said(t)), "#5475 review 2: paused, a draft refused: the open dialog says so");
  q.full = false; await edit(t, "lapsed 2");
  ok(t.store.state === "paused" && t.root.children.length === 1 && !WARN.test(said(t)), "#5475 review 2: paused, a draft kept again: the warning goes");
}
// review 3: a draft kept after Save as copy doesn't reopen the dialog for the same disk version
{
  const q = quotaDrafts(); const t = setup({ drafts: q.drafts });
  await conflicted(t); await click(t.root, "Cancel");
  q.full = false; const open = q.hold();
  await edit(t, "mine 2");
  await click(t.root, "Save as copy");
  ok(t.root.children.length === 0, "#5475 review 3: Save as copy closes the dialog");
  open(); await flush();
  ok(t.root.children.length === 0 && !WARN.test(t.store.problem ?? ""), "#5475 review 3: the draft kept later: still closed, the warning gone");
}
// review 4: a draft kept after a failed Overwrite leaves the Overwrite's reason said
{
  const q = quotaDrafts(); const t = setup({ drafts: q.drafts });
  await conflicted(t); await flush();
  q.full = false; const open = q.hold();
  t.failWrite = Object.assign(new Error("project disk full"), { code: "DISK_FULL" });
  await click(t.root, "Overwrite");
  ok(/project disk full/.test(said(t)), "#5475 review 4: a failed Overwrite says why");
  open(); await flush();
  ok(t.root.children.length === 1 && /project disk full/.test(said(t)) && !WARN.test(said(t)), "#5475 review 4: the draft kept later: the reason stays, the warning goes");
}
// review 5: after Reload discarded the edits, nothing unsaved is left: no warning on a later dialog
{
  const q = quotaDrafts(); const t = setup({ drafts: q.drafts });
  await conflicted(t); await flush();
  await click(t.root, "Reload");
  ok(t.root.children.length === 0 && !t.store.draftProblem && !WARN.test(t.store.problem ?? ""), "#5475 review 5: Reload discards the edits, and the warning with them");
  t.text = "{broken";
  await t.store.check(); await flush();
  ok(t.root.children.length === 1 && /can't be read as a notebook/.test(said(t)) && !WARN.test(said(t)), "#5475 review 5: a later unreadable file: the dialog without the warning");
}

// final review 1: a draft write still out when Reload discards the edits fails later: no warning comes back
{
  const q = quotaDrafts(); q.full = false; const t = setup({ drafts: q.drafts });
  await conflicted(t); await flush();
  await click(t.root, "Cancel");
  q.full = true; const open = q.hold();
  await edit(t, "mine 2");
  await click(t.root, "Reload");
  open(); await flush();
  ok(t.root.children.length === 0 && !t.store.unsynced() && !t.store.draftProblem && !WARN.test(t.store.problem ?? ""), "#5475 final 1: a late draft failure after Reload: no warning in the store");
  t.text = "{broken";
  await t.store.check(); await flush();
  ok(t.root.children.length === 1 && /can't be read as a notebook/.test(said(t)) && !WARN.test(said(t)), "#5475 final 1: and a later dialog has no warning");
}

console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
