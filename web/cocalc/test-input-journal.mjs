// ci: web-runner order=477 runner=bun
// bun web/cocalc/test-input-journal.mjs
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { MemoryPatchStore } from "patchflow";
import { NotebookHistory } from "../notebook/history.js";
import { toIpynb } from "../notebook/ipynb.js";
import { ENTRY_WRITES, finishCocalcEntry, sharedStorage } from "./entry-boot.js";
import { memoryKv } from "./entry-writes.js";
import { fakeSession } from "./fake-session.js";
import { outsideChange } from "./input-journal.js";
import { CocalcProjectStore } from "./store.js";

const path = "lab.ipynb", start = 1700000000000;
// (the hashing and the packing under way, done outside this thread: `soon` waits until there has been none for a few turns,
// however busy the machine, never a fixed time)
let working = 0;
for (const [o, k] of [[crypto.subtle, "digest"], [Response.prototype, "arrayBuffer"], [ReadableStreamDefaultReader.prototype, "read"]]) {
  const real = o[k];
  o[k] = async function (...a) { working++; try { return await real.apply(this, a); } finally { working--; } };
}
const soon = async () => { for (let quiet = 0; quiet < 5; quiet = working ? 0 : quiet + 1) await new Promise((r) => setTimeout(r, 1)); };
const file = (...sources) => toIpynb({ mode: "python", cells: sources.map((code, i) => ({ id: "c" + i, code })) });
const notice = "Sagebrush records your edit history, including how and when text was typed or pasted. Your instructor can see it.";
const field = (id) => {
  const cell = { id, version: { text: "" } };
  return cell.ta = { value: "", selectionStart: 0, selectionEnd: 0, closest: () => ({ cell }) };
};
function target() {
  const listeners = new Map();
  return {
    listeners, contains: () => false,
    addEventListener(k, f) { if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k).add(f); },
    removeEventListener(k, f) { listeners.get(k).delete(f); },
    dispatch(type, e = {}) { for (const f of listeners.get(type) ?? []) f(e); },
  };
}
function storage() {
  const map = new Map();
  return sharedStorage({ localStorage: { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) } });
}
async function setup({ writes = true, write = true, refused = false, shared = storage(), initial = file("ab", "cd"), lapse = false, ready = null, log = null } = {}) {
  const fake = fakeSession({ write, files: { [path]: refused ? "invalid" : initial } });
  const page = target(), doc = target(), root = target(), jobs = new Map();
  root.ownerDocument = doc;
  doc.createElement = () => ({ children: [], append(...els) { this.children.push(...els); },
    set innerHTML(v) { throw new Error("HTML"); } });
  let now = start;
  const env = {
    page, now: () => now, hidden: () => false, onVisibility: () => () => {},
    setTimeout(f, ms) { jobs.set(f, now + ms); return f; }, clearTimeout(f) { jobs.delete(f); },
  };
  const advance = async (ms) => {
    const end = now + ms;
    for (;;) {
      const job = [...jobs].sort((a, b) => a[1] - b[1])[0];
      if (!job || job[1] > end) break;
      jobs.delete(job[0]); now = job[1]; await job[0](); await soon();
    }
    now = end;
  };
  const history = await new NotebookHistory(new MemoryPatchStore()).init();
  const session = Object.assign(Object.create(fake.session), { path });
  const { store, bar, failed } = await finishCocalcEntry({ ready: Promise.resolve({ files: fake.files, session }), shared }, {
    doc, root: doc.createElement(), writes, kv: memoryKv(),
    createStore: (opts) => new CocalcProjectStore({ ...opts, env }),
    async open(s) { await s.load(); if (lapse) fake.lapse(); s.attachHistory(ready ? ready.then(() => history) : Promise.resolve(history), root); },
  });
  assert.ifError(failed);
  const ta = field("c0");
  const edit = (inputType = "insertText", data = "x", t = ta, extra = {}) =>
    root.dispatch("input", { target: t, inputType, data, isTrusted: true, ...extra });
  const segments = () => [...fake.disk].filter(([p]) => p.includes("/seg-")).map(([, f]) => f.bytes);
  const sealed = () => segments().flatMap((b) => JSON.parse(gunzipSync(b)).envs);
  const patches = () => history.patches();
  return { store, page, doc, root, ta, edit, history, patches, advance, sealed, segments, fake,
    bar, input: store.inputJournal, events: () => patches().flatMap((e) => e.meta.rec.ev),
    text: () => bar.el.children[0].textContent, tick(ms) { now += ms; } };
}
let checks = 0;
async function row(label, run) {
  try { await run(); console.log("ok   " + label); checks++; }
  catch (e) { console.log("FAIL " + label, String(e).slice(0, 500)); process.exitCode = 1; }
}

await row("H-35 typing, paste, drop, replacement, deletion, committed IME and completion", async () => {
  const t = await setup(), b = field("c1");
  t.edit(); t.edit("insertFromPaste", "abc"); t.edit("insertFromDrop", "abcd", b);
  t.edit("insertReplacementText", "xy", b);
  b.value = "abcd";
  t.root.dispatch("beforeinput", { target: b });
  b.value = "a";
  t.edit("deleteContentBackward", null, b);
  t.root.dispatch("compositionstart", { target: b });
  t.edit("insertCompositionText", "k", b, { isComposing: true });
  t.edit("insertCompositionText", "かな", b, { isComposing: true });
  t.root.dispatch("compositionend", { target: b, data: "かな" });
  t.edit("insertFromComposition", "かな", b);
  t.root.dispatch("compositionstart", { target: b });
  t.root.dispatch("compositionend", { target: b, data: "" });
  t.input.completing = b;
  t.edit("insertText", "suffix", b);
  t.input.flush();
  assert.deepEqual(t.events(), [[0, "insertText", "c0", 1], [0, "insertFromPaste", "c0", 3],
    [0, "insertFromDrop", "c1", 4], [0, "insertReplacementText", "c1", 2], [0, "deleteContentBackward", "c1", 3],
    [0, "insertCompositionText", "c1", 2], [0, "completion", "c1", 6]]);
});
await row("Markdown block paste is counted once at a cell-relative cursor offset", async () => {
  const t = await setup(), cell = t.ta.closest().cell;
  const field = { closest: t.ta.closest, selectionStart: 2, selectionEnd: 2 };
  cell.blocks = { field, fieldOffset: 9 };
  t.doc.activeElement = field;
  t.root.dispatch("selectionchange", { target: field });
  t.root.dispatch("paste", { target: field, clipboardData: { getData: () => "x\r\ny" } });
  t.root.dispatch("input", { target: t.ta, isTrusted: false });
  field.selectionEnd += 3;
  t.root.dispatch("selectionchange", { target: field });
  t.input.flush();
  assert.deepEqual(t.events(), [[0, "cursor", "c0", 11], [0, "insertFromPaste", "c0", 3]]);
  assert.equal(t.patches()[0].meta.rec.untrusted, 0);
});
await row("H-36 only explicitly untrusted events count", async () => {
  const t = await setup();
  t.edit(); t.edit("insertText", "abc", t.ta, { isTrusted: false });
  t.input.flush();
  assert.equal(t.patches()[0].meta.rec.untrusted, 1);
});
await row("H-37 versions poll counts each outside change once, also while asking", async () => {
  const t = await setup();
  const change = async (text) => { t.fake.touch(path, text); await t.store.check(); await t.store.check(); };
  await change(file("aXb", "cY", "xyz"));
  t.store.markTyping(true);
  await change(file("aXb", "cY"));
  await change(file("aXb", "cZ"));
  await change(file("aXb", "cZ"));
  await t.store.recorder.seal();
  assert.deepEqual(t.events(), [[3, 5], [1, 3], [1, 1]].map(([cells, chars]) =>
    [0, "outside", cells, chars, "outside Sagebrush (author unknown)"]));
  assert.ok(!("author" in t.sealed()[0]));
});
await row("typed right before the history is cleared, not in it yet: forgotten with it; typed after: kept", async () => {
  const t = await setup();
  t.edit("a");
  assert.ok(t.input.rec);
  t.store.recorder.clearedNow();
  assert.equal(t.input.rec, null);
  t.input.flush();
  assert.deepEqual(t.events(), []);
  t.edit("b"); t.input.flush();
  assert.ok(t.events().length > 0);
});
await row("H-37 old files without cell ids and an outputs-only save", async () => {
  const legacy = (code, count) => JSON.stringify({ cells: [code, "same"].map((source) =>
    ({ cell_type: "code", source, execution_count: count, outputs: [] })) });
  const t = await setup({ initial: legacy("one", 1) });
  t.fake.touch(path, legacy("one", 2)); await t.store.check();
  t.fake.touch(path, legacy("one!", 2)); await t.store.check();
  t.input.flush();
  assert.deepEqual(t.events(), [[0, "outside", 1, 1, "outside Sagebrush (author unknown)"]]);
});
await row("H-38 named edit counts disjoint changes", async () => {
  const t = await setup();
  t.input.agent("test", "c1", "a bc d", "e bc f");
  t.input.flush();
  assert.deepEqual(t.events(), [[0, "agent:test", "c1", 2]]);
});
await row("#16226 named edit counts line endings as the editor holds them (CRLF and CR are one character)", async () => {
  const t = await setup();
  t.input.agent("test", "c1", "", "a\r\nb");
  t.input.agent("test", "c1", "x\r\ny", "x\ny");
  t.input.agent("test", "c1", "p\rq", "p\nq!");
  t.input.flush();
  assert.deepEqual(t.events(), [[0, "agent:test", "c1", 3], [0, "agent:test", "c1", 0], [0, "agent:test", "c1", 1]]);
});
await row("2 s batches, journal metadata, no versions", async () => {
  const t = await setup();
  t.edit(); await t.advance(1999); t.edit();
  assert.equal(t.patches().length, 0);
  await t.advance(1);
  assert.deepEqual(t.patches()[0].meta, { journal: true, input: true,
    rec: { v: 1, t0: start, untrusted: 0, ev: [[0, "insertText", "c0", 1], [200, "insertText", "c0", 1]] } });
  await t.advance(2000); t.edit(); await t.advance(2000);
  assert.deepEqual(t.patches().map((e) => e.meta.rec.t0), [start, start + 4000]);
  assert.deepEqual(t.history.versions(), []);
});
for (const action of ["pagehide", "seal", "switch"]) await row(action + " includes the pending batch in the sealed segment", async () => {
  const t = await setup(), r = t.store.recorder;
  t.edit();
  if (action === "pagehide") t.page.dispatch("pagehide");
  if (action === "seal") await r.seal();
  if (action === "switch") { t.store.detachHistory(); t.edit(); }
  await r.queue.done;
  await t.advance(2000);
  assert.deepEqual(t.sealed().map((e) => e.meta.rec.ev), [[[0, "insertText", "c0", 1]]]);
  assert.equal(t.patches().length, 1);
});
await row("sign-out seals pending input before clearing local history", async () => {
  const t = await setup();
  t.edit();
  await t.bar.el.children.find((el) => el.textContent === "Sign out of Sagebrush").onclick();
  assert.ok(t.fake.signedOut);
  assert.deepEqual(t.sealed().map((e) => e.meta.rec.ev), [[[0, "insertText", "c0", 1]]]);
});
await row("dt rounds each interval to the nearest 10 ms", async () => {
  const t = await setup();
  for (const dt of [0, 4, 5, 14, 15, 36]) { t.tick(dt); t.edit(); }
  t.input.flush();
  assert.deepEqual(t.events().map(([dt]) => dt), [0, 0, 1, 1, 2, 4]);
});
await row("typed text never appears in input envelopes", async () => {
  const t = await setup(), secret = "do-not-record-this";
  t.ta.value = secret;
  t.edit("insertText", secret);
  await t.store.recorder.seal();
  assert.equal(t.sealed().length, 1);
  assert.ok(!JSON.stringify([t.patches(), t.sealed()]).includes(secret));
});
await row("non-editor input, including a prompt inside a cell, records nothing", async () => {
  const t = await setup();
  for (const target of [{}, { closest: t.ta.closest }]) t.edit("insertText", "text", target);
  await t.advance(2000);
  assert.deepEqual(t.patches(), []);
});
await row("focus, cursor jumps only, visibility and run error lines", async () => {
  const t = await setup(), target = t.ta, cell = target.closest().cell;
  t.doc.activeElement = target;
  t.root.dispatch("focusin", { target });
  target.selectionEnd = 1; t.edit(); t.root.dispatch("selectionchange", { target });
  target.selectionEnd = 0; t.root.dispatch("selectionchange", { target });
  t.root.dispatch("focusout", { target });
  for (const hidden of [true, false]) { t.doc.hidden = hidden; t.doc.dispatch("visibilitychange"); }
  cell.out = { querySelectorAll: () => [{ sbKind: "error", textContent: 'File "cell", line 2\nFile "cell", line 10' }] };
  t.input.run(cell, true); t.input.run(cell, false);
  t.input.flush();
  assert.deepEqual(t.events(), [[0, "focus"], [0, "cursor", "c0", 0], [0, "insertText", "c0", 1],
    [0, "cursor", "c0", 0], [0, "blur"], [0, "hidden"], [0, "visible"], [0, "run", "c0", [2, 10]], [0, "run", "c0", []]]);
});
await row("#16225 run error lines come from the error's own locations, never from text that looks like one", async () => {
  const t = await setup(), cell = t.ta.closest().cell;
  // (a raised error's <pre> (sbKind "error", its message in sbError.evalue), or other error text, stderr, in a span.e)
  const raised = (textContent, evalue) => ({ sbKind: "error", textContent, sbError: evalue == null ? undefined : { evalue }, querySelector: () => null });
  const stderr = (textContent) => ({ sbKind: undefined, textContent, querySelector: () => ({}) });
  // (a MATLAB cell defining the functions its stack names)
  const F = "f()\nfunction f()\n  g();\nend\nfunction r = g()\n  r = 1;\nend";
  const cases = [
    [raised('Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\nValueError: bad data (line 99)\n', "bad data (line 99)"), [1]],
    [stderr("bad data (line 99)\n"), []],
    // (Codex: IPython's header as IPython prints it, indented)
    [raised("  Cell In[9], line 2\n    b =\n       ^\nSyntaxError: invalid syntax\n", "invalid syntax"), [2]],
    // (#15968: a Python or Sage cell's lines count from its first line that isn't blank; another file's are its own,
    //  and the CPython fallback counts the cell's)
    [raised("  Cell In[9], line 1\n    1 +\n       ^\nSyntaxError: invalid syntax\n", "invalid syntax"), [3], "python", "\n  \n1 +"],
    [raised('Traceback (most recent call last):\n  File "<cell>", line 2, in <module>\n  File "/x.py", line 7, in f\nValueError\n', ""), [4, 7], "sage", "\n\nx = 1\nf()"],
    [raised('Traceback (most recent call last):\n  File "<cell>", line 3, in <module>\nValueError\n', ""), [3], "cpython", "\n\nf()"],
    // (a frame of a function an earlier cell defined: that cell's line, never moved by this cell's blank lines; one of
    //  this cell's own function: moved with them, its name as page-order scoping renamed it too; a frame showing no source
    //  isn't known to be this cell's)
    [raised('Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\n    fail()\n  File "<cell>", line 2, in fail\n    raise ValueError\nValueError\n', ""), [3, 2], "python", "\n\nfail()"],
    [raised('Traceback (most recent call last):\n  File "<cell>", line 3, in <module>\n    g()\n  File "<cell>", line 2, in g\n    return fail(x\u02b92)\n  File "<cell>", line 1, in fail\n    def fail(x): raise ValueError\nValueError\n', ""), [5, 4, 1], "sage", "\n\ndef g():\n    return fail(x)\ng()"],
    [raised('Traceback (most recent call last):\n  File "<cell>", line 2, in fail', ""), [2], "python", "\n\nfail()\n\n"],
    // (page-order scoping's line above the blank ones in the source sent: counted in the cell as typed)
    [raised('Traceback (most recent call last):\n  File "<cell>", line 3, in <module>\nValueError: 5\n', "5"), [5], "python",
      "if 'x' in (lambda: 0).__globals__ or 'x' in (lambda: 0).__builtins__: x\u02b92 = (lambda: x)()  # page-order scoping\n\n\nif 0:\n    x\u02b92 = 2\nraise ValueError(x\u02b92)", "\n\nif 0:\n    x = 2\nraise ValueError(x)"],
    // (Codex: prose on stderr, in a location's words)
    [stderr("Error in data.csv (line 99)\n"), []],
    [stderr("Cell B7, line 99 contains a typo\n"), []],
    // (Codex: location-like text inside the error's own message)
    [raised('Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\nValueError: bad data:\nError in data.csv (line 99)\n', "bad data:\nError in data.csv (line 99)"), [1]],
    [raised('Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\nValueError: see\n  File "x.py", line 99\n', 'see\n  File "x.py", line 99'), [1]],
    [raised("Error using f\nError in data.csv (line 99)\n\nError in f (line 3)\n", "Error in data.csv (line 99)"), [3], "matlab", F],
    [stderr("Error using f\nError in data.csv (line 99)\n\nError in f (line 3)\n"), [3], "matlab", F],
    // (MATLAB's stack and a Magma syntax error, as the runtimes write them, in their own notebooks)
    [raised("Error using f\nboom\n\nError in f (line 7)\n\nError in g (line 12)\n"), [7, 12], "matlab", F],
    [stderr("\n>> x =\n     ^\nUser error: bad syntax: unexpected end (line 3)\n"), [3], "magma"],
    [stderr("User error: bad syntax: x (line 99)\n"), [], "magma"],
  ];
  for (const [el, , mode = "python", source = "", typed = source] of cases) {
    cell.out = { querySelectorAll: () => [el] }; t.input.run(cell, true, { mode, source, typed });
  }
  t.input.flush();
  assert.deepEqual(t.events(), cases.map(([, want]) => [0, "run", "c0", want]));
});
// (a runtime's error shapes count only in its own notebook, and MATLAB's stack only for the cell's own functions)
// (a runtime's error shapes count only in a run of its own language, as the run was sent; a MATLAB syntax error only
//  when it quotes the run's own line)
await row("#18256 #18305 run error lines: each runtime's own shapes, in a run of its language, as sent", async () => {
  const t = await setup(), cell = t.ta.closest().cell;
  const stderr = (textContent) => ({ sbKind: undefined, textContent, querySelector: () => ({}) });
  const cases = [
    // (#18256: a MATLAB syntax error, as src/matlab.ts matlabSyntaxMessage writes it for a cell)
    [stderr("line 2\nunexpected end of input\n\ny = \n    ^\n"), [2], "matlab", "x=1;\ny = "],
    // (#18305: a Python cell's stderr prose in MATLAB's words, and the other runtimes' shapes outside their runs)
    [stderr("Reading files:\n\nError in data.csv (line 99)\n"), [], "python"],
    [stderr("line 2\nunexpected end of input\n\ny = \n    ^\n"), [], "sage", "x=1;\ny = "],
    [stderr("\n>> x =\n     ^\nUser error: bad syntax: unexpected end (line 3)\n"), [], "matlab"],
    // (Codex: a MATLAB stack counts whatever the declaration's form: master's rule, in MATLAB runs)
    [stderr("boom\n\nError in f (line 1)\n"), [1], "matlab", "f(); function f(), error('boom'); end"],
    [stderr("boom\n\nError in f (line 4)\n"), [4], "matlab", "f()\nfunction y = ...\n f()\nerror('boom');\nend"],
    // (Codex: syntax-error-shaped prose that doesn't quote the run's line N is no location)
    [stderr("Invalid file:\nline 99\nbad input\n\nx =\n   ^\n"), [], "matlab", "error(sprintf('Invalid file:\\nline 99\\nbad input\\n\\nx =\\n   ^'))"],
    [stderr("line 1\nbad input\n\nx =\n   ^\n"), [], "matlab", "fprintf(2,'line 1\\nbad input\\n\\nx =\\n   ^\\n');"],
  ];
  for (const [el, , mode, source = ""] of cases) {
    cell.out = { querySelectorAll: () => [el] }; t.input.run(cell, true, { mode, source });
  }
  // (Codex: an edit or a language switch while the run goes on changes nothing: the run as it was sent counts)
  cell.ta.value = "disp(42)";
  cell.out = { querySelectorAll: () => [stderr("line 2\nunexpected end of input\n\ny = \n    ^\n")] };
  t.input.run(cell, true, { mode: "matlab", source: "x=1;\ny = " });
  cell.out = { querySelectorAll: () => [stderr("boom\n\nError in f (line 3)\n")] };
  t.input.run(cell, true, { mode: "matlab", source: "f()\nfunction f()\nerror('boom');\nend" });
  t.input.flush();
  assert.deepEqual(t.events(), [...cases.map(([, want]) => [0, "run", "c0", want]), [0, "run", "c0", [2]], [0, "run", "c0", [3]]]);
});
await row("H-40 20,000 keystrokes in real gzip segments", async () => {
  const t = await setup();
  for (let i = 0; i < 20000; i++) { t.edit(); t.tick(100); }
  await t.store.recorder.seal();
  const size = t.segments().reduce((n, b) => n + b.length, 0);
  console.log("gzip bytes", size);
  assert.equal(t.sealed().reduce((n, e) => n + e.meta.rec.ev.length, 0), 20000);
  assert.ok(size <= 100000);
});
await row("64 KB UTF-8 bound, early split loses no events", async () => {
  const t = await setup();
  for (let i = 0; i < 4000; i++) t.input.agent("例", "c1", "", "abc");
  assert.ok(t.patches().length > 0);
  t.input.flush();
  assert.equal(t.events().length, 4000);
  for (const { meta } of t.patches()) assert.ok(Buffer.byteLength(JSON.stringify(meta.rec)) <= 64000);
});
for (const [name, opts] of [["off", { writes: ENTRY_WRITES }], ["read-only", { write: false }], ["refused", { refused: true }]]) {
  await row(name + " has no input listener, envelope or notice", async () => {
    const t = await setup(opts);
    assert.equal(t.root.listeners.size + t.page.listeners.size + t.doc.listeners.size, 0);
    t.edit(); await t.advance(2000);
    assert.deepEqual(t.patches(), []);
    assert.ok(!t.text().includes(notice));
  });
}
await row("lapse while history opens waits for a writable session and shows the notice", async () => {
  const t = await setup({ lapse: true });
  t.edit();
  assert.equal(t.root.listeners.size, 0);
  assert.ok(!t.text().includes(notice));
  const ready = t.fake.session.reauth(); t.fake.reauthAnswer(true); await ready;
  assert.ok(t.text().includes(notice));
  t.edit(); t.fake.lapse(); t.edit();
  assert.deepEqual(t.events(), [[0, "insertText", "c0", 1]]);
});
await row("notice exact, once per project origin, including storage and TimeTravel", async () => {
  const shared = storage();
  await setup({ writes: false, shared });
  const t = await setup({ shared });
  const full = notice + " It's kept in this project's hidden folder .local/share/sagebrush, readable by anyone with access to the project. CoCalc's own TimeTravel separately keeps the edits made in CoCalc.";
  assert.equal(t.text().split(full).length, 2);
  t.store.historyStatus(true, "Retrying");
  assert.equal(t.text().split(full).length, 2);
  assert.ok(!(await setup({ shared })).text().includes(notice));
  assert.ok((await setup()).text().includes(full));
});
const outside = (cells, chars) => [0, "outside", cells, chars, "outside Sagebrush (author unknown)"];
const outsides = (t) => { t.store.inputJournal.flush(); return t.events().filter(([, type]) => type === "outside").map((e) => [0, ...e.slice(1)]); };
for (const first of ["poll", "save"]) await row(`#16221 an outside edit under an unsaved one is recorded once, found first by the ${first}`, async () => {
  const t = await setup();
  t.store.markEdited();
  t.fake.touch(path, file("aXb", "cd"));
  const save = () => t.store.save({ mode: "python", cells: [{ id: "c0", code: "ab" }, { id: "c1", code: "cdef" }] });
  if (first === "poll") await t.store.check();
  const saved = save(); await t.advance(5000); await saved;
  await t.store.check();
  assert.equal(t.store.state, "diskChanged");
  assert.equal(t.store.reload().cells[0].code, "aXb");
  await t.store.check(); await t.store.recorder.seal();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
});
await row("this tab's own saves and an overwrite are no outside edits", async () => {
  const t = await setup(), cells = (b) => ({ mode: "python", cells: [{ id: "c0", code: "ab" }, { id: "c1", code: b }] });
  const save = async (b) => { t.store.markEdited(); const p = t.store.save(cells(b)); await t.advance(5000); return p; };
  await save("cdef"); await t.store.check();
  t.store.markTyping(true);
  t.fake.touch(path, file("aXb", "cdef")); await t.store.check();
  const over = t.store.overwrite(cells("mine")); await t.advance(5000); await over;
  t.store.markTyping(false);
  await save("mine too"); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
});
await row("asked about an outside edit, then the file is back as this tab saved it: both changes are recorded", async () => {
  const t = await setup();
  t.store.markEdited();
  const p = t.store.save({ mode: "python", cells: [{ id: "c0", code: "ab" }, { id: "c1", code: "cdef" }] }); await t.advance(5000); await p; await t.store.check();
  const mine = new TextDecoder().decode(t.fake.disk.get(path).bytes);
  t.store.markTyping(true);
  t.fake.touch(path, mine.replace('"ab"', '"aXYb"')); await t.store.check();
  assert.equal(t.store.state, "diskChanged");
  t.store.markTyping(false);
  t.fake.touch(path, mine); await t.store.check(); // (the next edit comes before another check)
  assert.equal(t.store.asking, null);
  t.fake.touch(path, mine.replace('"ab"', '"aZb"')); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 2), outside(1, 2), outside(1, 1)]);
});
// (this tab's writes, `n` characters added to the first cell, over a project whose replies are held, or lost)
const LONG = "z".repeat(500);
const lossy = async () => {
  const t = await setup(), files = t.fake.files, real = files.writeIfUnchanged;
  t.reply = null; // null: at once; "lost": landed, then OFFLINE; a function: landed, its answer when that promise resolves
  files.writeIfUnchanged = async (p, ...rest) => {
    const r = await real.call(files, p, ...rest);
    if (p !== path) return r;
    if (t.reply === "lost") { t.reply = null; throw Object.assign(new Error("offline"), { code: "OFFLINE" }); }
    if (t.reply) await t.reply;
    return r;
  };
  t.save = (code) => { t.store.markEdited(); const p = t.store.save({ mode: "python", cells: [{ id: "c0", code }, { id: "c1", code: "cd" }] }); p.catch(() => {}); return p; };
  t.disk = () => new TextDecoder().decode(t.fake.disk.get(path).bytes);
  t.landed = () => { const text = t.disk(); assert.ok(text.includes(LONG)); return text; };
  return t;
};
await row("an outside edit over this tab's write whose reply was lost doesn't count what was typed here", async () => {
  const t = await lossy();
  t.reply = "lost"; t.save("ab" + LONG); await soon();
  t.fake.touch(path, t.landed().replace('"cd"', '"cXd"'));
  await t.advance(20000); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
});
await row("an outside edit read before this tab's write is answered is recorded once", async () => {
  const t = await lossy();
  let answer; t.reply = new Promise((r) => { answer = r; });
  t.save("ab" + LONG); await soon();
  t.fake.touch(path, t.landed().replace('"cd"', '"cXd"'));
  await t.store.check();
  answer(); await soon();
  await t.advance(5000); await t.store.check();
  t.store.reload(); t.fake.touch(path, t.disk()); await t.store.check(); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
});
await row("this tab's lost write, found again, then touched, is no outside edit", async () => {
  const t = await lossy();
  t.reply = "lost"; t.save("ab" + LONG); await soon();
  const landed = t.landed();
  // (write access goes and comes back: the waiting save is refused, the newer edit is the one sent, and it fails)
  t.store.session.caps = { ...t.store.session.caps, write: false }; t.store.pump();
  t.save("ab" + LONG + "y");
  t.store.session.caps = { ...t.store.session.caps, write: true };
  t.fake.fail("DISK_FULL", { times: 1, verbs: ["writeIfUnchanged"] });
  t.store.pump(true); await soon(); await t.advance(1500); await soon();
  assert.equal(t.store.diskText, landed);
  t.fake.touch(path, landed); await t.store.check(); await t.store.check();
  assert.deepEqual(outsides(t), []);
});
await row("an outside edit found while nothing can be written is recorded once it can", async () => {
  const t = await setup(), caps = t.fake.session.caps;
  t.store.session.caps = { ...caps, write: false };
  t.fake.touch(path, file("aXb", "cd")); await t.store.check();
  t.store.session.caps = { ...caps, write: true };
  await t.store.check(); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
});
for (const how of ["missing", "unreadable"]) await row(`#16222 an outside edit is recorded once when the file comes back from being ${how}`, async () => {
  const t = await setup();
  if (how === "missing") t.fake.disk.delete(path); else t.fake.touch(path, file("aXb", "cd").slice(0, 60));
  await t.store.check(); await t.store.check();
  t.fake.touch(path, file("aXb", "cd"));
  await t.store.check(); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
});
await row("#16222 a file gone and back as it was is no edit", async () => {
  const t = await setup();
  t.fake.disk.delete(path); await t.store.check();
  t.fake.touch(path, file("ab", "cd")); await t.store.check();
  assert.deepEqual(outsides(t), []);
});
await row("#16223 a seal for size takes the pending input", async () => {
  const t = await setup(), noise = Buffer.from(crypto.getRandomValues(new Uint8Array(50000))).toString("base64") + Buffer.from(crypto.getRandomValues(new Uint8Array(50000))).toString("base64");
  t.edit("insertFromPaste", noise);
  const doc = (code) => ({ mode: "python", cells: [{ id: "c0", code }] });
  t.history.record(doc(noise), doc("ab"));
  await t.advance(0); await t.store.recorder.queue.done;
  const input = t.sealed().filter((e) => e.meta?.input);
  assert.deepEqual(input.map((e) => e.meta.rec.ev), [[[0, "insertFromPaste", "c0", noise.length]]]);
  await t.advance(2000);
  assert.equal(t.patches().filter((e) => e.meta?.input).length, 1);
});
await row("#16224 #14045 a Markdown block split or joined, and a cell pasted", async () => {
  const t = await setup(), key = (key) => ({ key, isTrusted: true });
  t.input.blockKey(key("Enter"), "c0", "abcXY", "abcXY\n\n");
  t.input.blockKey(key("Backspace"), "c0", "abcXY\n\n", "abcXY");
  t.input.blockKey(key("Delete"), "c0", "a\n\nb", "ab");
  t.input.blockKey(key("Enter"), "c0", "- a\n- ", "- a\n");
  t.input.blockKey(key("Backspace"), "c0", "same", "same");
  t.input.pasteCell(key("v"), "c1", "abcXY");
  t.input.pasteCell(key("v"), "c1", "");
  t.input.flush();
  assert.deepEqual(t.events(), [[0, "insertParagraph", "c0", 2], [0, "deleteContentBackward", "c0", 2], [0, "deleteContentForward", "c0", 2],
    [0, "deleteContentBackward", "c0", 2], [0, "insertFromPaste", "c1", 5]]);
});
await row("#16227 input while the history opens is kept, and the notice comes before any write", async () => {
  let open;
  const t = await setup({ ready: new Promise((r) => { open = r; }) });
  assert.equal(t.store.recorder, null);
  assert.ok(t.text().includes(notice));
  t.edit(); await t.advance(2000); t.edit("insertText", "ab");
  t.input.agent("test", "c1", "a wz! d", "e wz! f");
  t.fake.touch(path, file("aXb", "cd")); await t.store.check();
  assert.deepEqual(t.patches(), []);
  open(); await soon();
  t.edit("insertText", "abc");
  await t.store.recorder.seal();
  assert.deepEqual(t.sealed().flatMap((e) => e.meta.rec.ev), [[0, "insertText", "c0", 1], [0, "insertText", "c0", 2], [0, "agent:test", "c1", 2], outside(1, 1), [0, "insertText", "c0", 3]]);
  assert.ok(!JSON.stringify(t.sealed()).includes("wz!")); // (never in a random id)
  assert.deepEqual(t.sealed().map((e) => e.meta.rec.t0), [start, start + 2000]);
});
await row("#16227 a history that can't open records nothing, and its notice is shown again at the next open", async () => {
  const shared = storage();
  const failing = Promise.reject(new Error("no storage"));
  failing.catch(() => {});
  for (const ready of [failing, new Promise(() => {})]) {
    const t = await setup({ shared, ready });
    await soon();
    t.store.detachHistory();
    assert.equal(t.root.listeners.get("input")?.size ?? 0, 0);
    assert.ok(!t.text().includes(notice));
    t.edit(); await t.advance(2000);
    assert.deepEqual(t.patches(), []);
    t.store.attachHistory(Promise.resolve(t.history), t.root);
    assert.ok(t.text().includes(notice));
    t.store.detachHistory();
  }
  assert.ok((await setup({ shared })).text().includes(notice));
  assert.ok(!(await setup({ shared })).text().includes(notice));
});
await row("#16228 #14046 cells matched without ids; moved cells", async () => {
  const raw = (...cells) => JSON.stringify({ cells: cells.map(([source, id, cell_type = "code"]) => ({ cell_type, source, ...(id ? { id } : {}) })) });
  const cases = [
    [raw(["x=1"]), raw(["x=1", "a"]), null], // (ids given)
    [raw(["x=1"], ["y"], ["x=1"]), raw(["x=1", "a"], ["y", "b"], ["x=1", "c"]), null],
    [raw(["x=1", "a"]), raw(["x=1", "b"]), null], // (new ids)
    [raw(["x=1"], ["y"]), raw(["x=1", "a"], ["y!", "b"]), [1, 1]], // (ids given, one cell edited)
    [raw(["x=1"], ["y"]), raw(["new"], ["x=1"], ["y"]), [1, 3]],
    [raw(["x", "a"], ["y", "b"]), raw(["y", "b"], ["x", "a"]), [1, 0]], // (moved)
    [raw(["1", "a"], ["2", "b"], ["3", "c"], ["4", "d"]), raw(["4", "d"], ["1", "a"], ["2", "b"], ["3", "c"]), [1, 0]],
    [raw(["1", "a"], ["2", "b"], ["3", "c"], ["4", "d"]), raw(["4", "d"], ["3", "c"], ["2", "b"], ["1", "a"]), [3, 0]],
    [raw(["1", "a"], ["2", "b"], ["3", "c"]), raw(["1", "a"], ["3", "c"]), [1, 1]], // (deleted: nothing moved)
    [raw(["1", "a"], ["2", "b"]), raw(["2!!", "b"], ["1", "a"]), [1, 2]], // (one cell, moved and edited)
    [raw(["1", "a"]), raw(["1", "a", "markdown"]), [1, 0]],
    [raw(["1", "a"], ["2", "a"]), raw(["1", "a"], ["2", "a"]), null], // (an id twice)
    [raw(["1", "a"], ["2", "b"]), raw(["2", "b"], ["1!!", "a"]), [1, 2]], // (the same the other way: one cell)
    [raw(["x"], ["y"]), raw(["y"], ["y"]), [1, 1]], // (one cell edited to another's text: nothing moved)
    [raw(["x"], ["y"], ["x"], ["z"]), raw(["y"], ["x"], ["z"], ["x"]), [1, 0]], // (moved, among others with its text)
    [raw(["x"], ["y"], ["x"], ["z"]), raw(["y", "a"], ["x", "b"], ["z", "c"], ["x", "d"]), [1, 0]],
    [raw(["x"], ["y"], ["z"]), raw(["z"], ["y"], ["x!"]), [2, 1]],
    [raw(["d"], ["a long cell"]), raw(["a long cell!"]), [2, 2]], // (without ids: one deleted, the other edited)
    [raw(["import numpy as np"]), raw(["# Imports\nimport numpy as np\nimport math"], ["import pandas as pd"]), [2, 41]], // (put around it: still that cell)
    [raw(["import numpy as np\n" + "x = 1\n".repeat(800)]), raw(["# Imports\nimport numpy as np\n" + "x = 1\n".repeat(800) + "y"], ["import pandas as pd\n" + "z = 2\n".repeat(800)]), [2, 11 + 4820]],
    [raw(["intro"], ["a long cell"]), raw(["new"], ["intro"], ["a long cell!"]), [2, 4]],
  ];
  for (const [from, to, want] of cases) {
    const t = await setup();
    for (const h of [t.history, null]) assert.deepEqual(outsideChange([from], to, h)?.map((x) => typeof x === "number" ? x : x.count(t.history)) ?? null, want, from + " -> " + to);
    const change = outsideChange([from], to);
    if (change) assert.equal(t.input.outside(change), true);
    t.input.flush();
    assert.deepEqual(t.events(), want ? [outside(...want)] : [], from + " -> " + to);
  }
  assert.equal(outsideChange([raw(["x"])], "{"), undefined);
  const many = Array.from({ length: 4000 }, (_, i) => ["c" + i % 7]), t0 = performance.now();
  assert.ok(outsideChange([raw(...many)], raw(...many.slice(2000), ["new"], ...many.slice(0, 2000)), (await setup()).history)[0] < 4000);
  assert.ok(performance.now() - t0 < 5000);
});
await row("an outside edit under a save that was refused counts from the file, not from that save", async () => {
  const t = await setup(), files = t.fake.files, real = files.writeIfUnchanged;
  let answer; const hold = new Promise((r) => { answer = r; });
  files.writeIfUnchanged = async (p, ...rest) => { if (p === path) await hold; return real.call(files, p, ...rest); };
  t.store.markEdited();
  t.fake.touch(path, file("abcd", "cd"));
  t.store.save({ mode: "python", cells: [{ id: "c0", code: "abc" }, { id: "c1", code: "cd" }] }).catch(() => {});
  await soon(); await t.store.check();
  assert.deepEqual(outsides(t), []); // (not before the reply says what it was made over)
  answer(); await soon(); await t.advance(5000); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 2)]);
});
await row("the same text typed here and by someone else first: theirs is recorded", async () => {
  const t = await setup();
  t.store.markEdited();
  t.fake.touch(path, file("abc", "cd") + "\n");
  t.store.save({ mode: "python", cells: [{ id: "c0", code: "abc" }, { id: "c1", code: "cd" }] }).catch(() => {});
  await soon(); await t.advance(5000); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
});
await row("an outside edit at both ends of what a lost write added: only it is counted", async () => {
  const t = await lossy();
  t.reply = "lost"; t.save("a" + LONG + "b"); await soon();
  t.fake.touch(path, t.landed().replace("a" + LONG + "b", "A" + LONG + "B"));
  await t.advance(20000); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 2)]);
});
for (const code of ["RATE_LIMITED", "PROJECT_MOVING", "DISK_FULL", "BAD_PATH"]) await row("a save answered with " + code + " never landed", async () => {
  const t = await setup();
  t.fake.fail(code, { times: 1, verbs: ["writeIfUnchanged"] });
  t.store.markEdited(); t.store.save({ mode: "python", cells: [{ id: "c0", code: "abc" }, { id: "c1", code: "cd" }] }).catch(() => {}); await soon();
  t.fake.touch(path, file("abcd", "cd")); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 2)]);
});
await row("a lost save that lands late, under a retry that is refused, is still this tab's", async () => {
  const t = await setup(), files = t.fake.files, real = files.writeIfUnchanged;
  let late = null, n = 0;
  files.writeIfUnchanged = async (p, ...rest) => {
    if (p !== path) return real.call(files, p, ...rest);
    if (!n++) { late = () => real.call(files, p, ...rest); throw Object.assign(new Error("offline"), { code: "OFFLINE" }); }
    if (n === 2) { await late(); t.fake.touch(path, new TextDecoder().decode(t.fake.disk.get(path).bytes).replace('"cd"', '"cXd"')); }
    return real.call(files, p, ...rest);
  };
  t.store.markEdited(); t.store.save({ mode: "python", cells: [{ id: "c0", code: "ab" + LONG }, { id: "c1", code: "cd" }] }).catch(() => {});
  await soon(); await t.advance(3000); await soon(); await t.store.check(); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
});
for (const how of ["lands", "lands, its reply lost"]) await row("a save that " + how + " after the notebook was closed and opened again is this tab's", async () => {
  const t = await setup(), files = t.fake.files, real = files.writeIfUnchanged;
  let go; const hold = new Promise((r) => { go = r; });
  files.writeIfUnchanged = async (p, ...rest) => {
    if (p !== path) return real.call(files, p, ...rest);
    files.writeIfUnchanged = real; await hold;
    const r = await real.call(files, p, ...rest);
    if (how !== "lands") throw Object.assign(new Error("offline"), { code: "OFFLINE" });
    return r;
  };
  t.store.markEdited(); t.store.save({ mode: "python", cells: [{ id: "c0", code: "ab" + LONG }, { id: "c1", code: "cd" }] }).catch(() => {}); await soon();
  t.store.detachHistory(); await t.store.load(); t.store.attachHistory(Promise.resolve(t.history), t.root); await soon(); await t.store.check();
  go(); await soon(); await t.advance(20000); await soon(); await t.store.check(); await t.store.check();
  assert.deepEqual(outsides(t), []);
  t.fake.touch(path, new TextDecoder().decode(t.fake.disk.get(path).bytes).replace('"cd"', '"cXd"')); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
});
for (const first of ["load", "attach"]) await row("a conflict cancelled, the notebook opened again (" + first + " first), Reload, then an outside edit before any check: recorded", async () => {
  const t = await setup();
  t.store.markEdited(); t.fake.touch(path, file("aXb", "cd")); await t.store.check(); t.store.hold(); await soon();
  assert.deepEqual(outsides(t), [outside(1, 1)]);
  t.store.detachHistory(); t.fake.touch(path, file("aXXXb", "cd"));
  const attach = () => t.store.attachHistory(Promise.resolve(t.history), t.root);
  if (first === "attach") attach();
  await t.store.load(); if (first === "load") attach(); await soon();
  await t.store.reload(); await soon();
  t.fake.touch(path, file("aXXXbYZ", "cd")); await t.store.check(); await soon();
  assert.deepEqual(outsides(t), [outside(1, 1), outside(1, 2)]);
});
await row("a Markdown cell in the new editor: its changes and its caret, the page's own changes not", async () => {
  const t = await setup(), j = t.store.inputJournal, e = { isTrusted: true };
  j.typed({ e, type: "insertText", chars: 1 }, "c0", 3); j.moved(e, "c0", 3); j.moved(e, "c0", 1); j.moved(e, "c0", 1);
  j.typed({ e: null, type: "", chars: 0 }, "c0", 9); j.moved(e, "c0", 9); j.typed({ e, type: "insertFromPaste", chars: 12 }, "c1", 12);
  j.flush();
  assert.deepEqual(t.events().map((x) => [0, ...x.slice(1)]), [[0, "insertText", "c0", 1], [0, "cursor", "c0", 1], [0, "insertFromPaste", "c1", 12]]);
});
await row("an outside edit seen while a save is out, then the notebook closed: recorded", async () => {
  const t = await lossy();
  let answer; t.reply = new Promise((r) => { answer = r; });
  t.save("ab" + LONG); await soon();
  t.fake.touch(path, t.landed().replace('"cd"', '"cXd"')); await t.store.check();
  t.store.detachHistory(); answer(); await soon();
  assert.deepEqual(t.events().map((e) => [0, ...e.slice(1)]), [outside(1, 1)]);
});
await row("a notebook that isn't there when it is opened has no recorder, and nothing says it has", async () => {
  const t = await setup();
  t.store.detachHistory(); t.fake.disk.delete(path);
  await t.store.load(); t.store.attachHistory(Promise.resolve(t.history), t.root); await soon();
  assert.equal(t.store.recorder, null);
  assert.ok(!t.text().includes("hidden folder"));
});
await row("a file deleted while the history opens, then back with an outside edit: all is recorded", async () => {
  let open;
  const t = await setup({ ready: new Promise((r) => { open = r; }) });
  t.edit(); t.fake.disk.delete(path); await t.store.check();
  open(); await soon();
  t.fake.touch(path, file("aXb", "cd")); await t.store.check(); await t.store.check();
  t.edit("insertText", "ab"); t.store.inputJournal.flush();
  assert.deepEqual(t.events().map((e) => [0, ...e.slice(1)]), [[0, "insertText", "c0", 1], outside(1, 1), [0, "insertText", "c0", 2]]);
});
await row("a version of the file this app can't open is no edit", async () => {
  const t = await setup(), was = t.fake.disk.get(path).bytes;
  t.fake.touch(path, file("ef", "gh").replace(/"nbformat": *4/, '"nbformat": 5')); await t.store.check();
  assert.ok(new TextDecoder().decode(t.fake.disk.get(path).bytes).includes('"nbformat": 5'));
  t.fake.touch(path, new TextDecoder().decode(was)); await t.store.check(); await t.store.check();
  assert.deepEqual(outsides(t), []);
});
await row("what changed while the notebook was closed isn't recorded; what changes after is", async () => {
  const t = await setup();
  t.store.markEdited();
  t.fake.touch(path, file("aXb", "cd")); await t.store.check();
  t.store.inputJournal.flush();
  for (const between of [file("aXXXb", "cd"), null]) {
    t.store.detachHistory();
    if (between) t.fake.touch(path, between);
    t.store.attachHistory(Promise.resolve(t.history), t.root); await t.store.load(); await soon();
    await t.store.check(); await t.store.check();
  }
  assert.deepEqual(outsides(t), [outside(1, 1)]);
  t.fake.touch(path, file("aXXXbYZ", "cd")); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1), outside(1, 2)]);
});
await row("changes found one by one while nothing can be written are recorded one by one", async () => {
  const t = await setup(), caps = t.fake.session.caps;
  t.store.session.caps = { ...caps, write: false };
  t.fake.touch(path, file("aXb", "cd")); await t.store.check();
  t.fake.touch(path, file("ab", "cd")); await t.store.check();
  t.store.session.caps = { ...caps, write: true };
  await t.store.check(); await t.store.check();
  assert.deepEqual(outsides(t), [outside(1, 1), outside(1, 1)]);
});
await row("#16223 a text too big for one history file takes the pending input too", async () => {
  const t = await setup(), big = "z".repeat(16 << 20);
  t.edit("insertFromPaste", big);
  const doc = (...codes) => ({ mode: "python", cells: codes.map((code, i) => ({ id: "c" + i, code })) });
  t.history.record(doc(big, ""), doc("ab", "cd"));
  t.edit("insertFromPaste", big);
  t.history.record(doc(big, big), doc(big, ""));
  await t.advance(0); await t.store.recorder.queue.done;
  const kept = [...t.fake.disk].filter(([p]) => /\/(seg|open)-[^/]*\.gz$/.test(p)).flatMap(([, f]) => JSON.parse(gunzipSync(f.bytes)).envs).filter((e) => e.meta?.input).flatMap((e) => e.meta.rec.ev);
  assert.equal(t.store.recorder.input.rec, null);
  assert.deepEqual(kept, [[0, "insertFromPaste", "c0", big.length], [0, "insertFromPaste", "c0", big.length]]);
});
console.log(checks + " rows passed");
