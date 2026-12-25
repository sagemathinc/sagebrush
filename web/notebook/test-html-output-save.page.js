// The page for test-html-output-save.mjs: cells run through the real WorkerKernel (a stand-in worker that publishes an
// HTML display) in the real notebook component over the real journal store; then saved, exported and reloaded.
import { W, N, H, IP, createNotebook, WorkerKernel } from "./all.js";

const J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (db, st, k) => new Promise((ok, no) => { const r = db.transaction(st).objectStore(st).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

window.run = async () => {
  // (each run shows the display its code names: {"html": i} -> HTML[i])
  const HTML = [
    { "text/html": "<b>KEEP</b>", "text/plain": "<IPython.core.display.HTML object>" },
    { "text/html": "<table><tr><th>α</th><th>β</th></tr><tr><td>Ω 1</td><td>✓ 2</td></tr></table>", "text/plain": "  α  β\n  Ω 1 ✓ 2" },
  ];
  // (code "half": a math display, as a remote kernel's earlier run of the same cell sent it)
  const HALF = { "text/latex": "$\\frac{1}{2}$", "application/vnd.sagebrush.typeset": "1", "text/plain": "one half" };
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    const i = Number(/html(\d+)/.exec(m.code)?.[1] ?? 0);
    const d = /^half/.test(m.code) ? HALF : HTML[i];
    queueMicrotask(() => { w0.onmessage({ data: { id: m.id, start: true } }); w0.onmessage({ data: { id: m.id, display: d } }); w0.onmessage({ data: { id: m.id, done: true, ms: 1 } }); });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "html-save", mainName: "html-save-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const id = crypto.randomUUID();
  let st = new Kit.JournalStore(w.main, hdb, id, { name: "html", mode: "python", cells: HTML.map((_, i) => ({ id: `c${i}`, code: `html${i}` })) }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  await nb.attach(st);
  const shown = [], texts = [];
  for (let i = 0; i < HTML.length; i++) { await nb.run(nb.cells()[i]); await sleep(20); shown.push(nb.cells()[i].out.textContent); texts.push(nb.outputText(nb.cells()[i].out)); }
  // (and HTML with no text form, or none of its own)
  const htmlText = [undefined, " ", "<foo.Bar object at 0x7f00Ab>", "<__main__.C at 0x7f0000001020>", "<__main__.f.<locals>.T at 0x7f00000017e0>", "<IPython.core.display.Caf\u00e9 object>", "<b> object>"].map((plain) => { const box = root.appendChild(document.createElement("div")); nb.output.display(box, { "text/html": HTML[1]["text/html"], ...(plain === undefined ? {} : { "text/plain": plain }) }, {}); const t = nb.outputText(box); box.remove(); return t; });
  // (a large table, with and without a text form; many outputs in one cell; one long line, cut inside a surrogate pair)
  const textOf = (...bundles) => { const box = root.appendChild(document.createElement("div")); for (const b of bundles) nb.output.display(box, b, {}); const t = [nb.outputText(box), nb.outputText(box, Infinity)]; box.remove(); return t; };
  const rows = Array.from({ length: 5000 }, (_, i) => `row ${i}`);
  const longText = {
    plain: textOf({ "text/html": "<b>t</b>", "text/plain": rows.join("\n") }), shown: textOf({ "text/html": `<table>${rows.map((x) => `<tr><td>${x}`).join("")}</table>` }),
    many: textOf(...Array.from({ length: 30 }, (_, i) => ({ "text/html": "<b>t</b>", "text/plain": `${i}:`.padEnd(1000, "x") }))),
    line: textOf({ "text/html": "<b>t</b>", "text/plain": "a" + "\u{1f600}".repeat(12000) + "b" }), exact: textOf({ "text/html": "<b>t</b>", "text/plain": "y".repeat(10000) }),
    emoji: textOf({ "text/html": "<b>t</b>", "text/plain": "\u{1f600}".repeat(10000) }),
  };
  // (an output whose cell is hidden, or that isn't in the page: a board's item out of view)
  const hidden = ["", "none", "out"].map((how) => {
    const box = root.appendChild(document.createElement("div"));
    nb.output.display(box, { "text/html": HTML[1]["text/html"] }, {});
    nb.output.display(box, { "text/html": '<span style="display:none">omitted</span>A<br>B' }, {});
    if (how === "none") box.style.display = "none";
    if (how === "out") box.remove();
    const n = document.body.children.length, t = nb.outputText(box);
    if (document.body.children.length !== n) return "left in the page";
    box.remove();
    return t;
  });
  await nb.saved();
  const snap = nb.snapshot(), rec = await get(w.main, "notebooks", id);
  const exported = IP.fromFile("saved.ipynb", IP.toIpynb(snap));
  nb.destroy();
  await st.release();
  st = new Kit.JournalStore(w.main, hdb, id, null, H);
  const loaded = await st.load();
  await st.release();
  // (a host's output: marked in its cell's metadata (sagebrush.hostOutputs, which only the page writes), never in the
  //  output's own metadata, which is saved exactly as it came; loaded with this browser's interpreter)
  const hostDoc = (metadata, cellMeta) => ({ name: "host", mode: "python", cells: [{ id: "h0", type: "code", code: "", ...(cellMeta ? { metadata: cellMeta } : {}), outputs: [{ output_type: "display_data", data: { "text/html": '<b id="hostmark">h</b>', "text/plain": "h" }, metadata }] }] });
  const root2 = document.body.appendChild(document.createElement("div"));
  const nb2 = createNotebook(root2, { kernel: k, reactive: false });
  const look = () => { nb2.cells()[0].out.sbLoaded = null; const c = nb2.snapshot().cells[0]; return { inline: root2.querySelectorAll(".html-out").length, hosts: root2.querySelectorAll("sb-host-output").length, mark: !!document.getElementById("hostmark"), md: c.outputs[0].metadata, cellMd: c.metadata ?? null }; };
  const at = async (metadata, cellMeta) => { nb2.load(hostDoc(metadata, cellMeta)); await sleep(50); return look(); };
  // (an unmarked cell whose output carries a "sagebrush.host" key of its own: drawn as on master, its metadata as it came)
  const plainFalse = await at({ "sagebrush.host": false, tags: ["review"] });
  // (a cell a remote kernel ran: isolated, whatever its outputs' own metadata says)
  const marked = await at({ sagebrush: "run-42", "sagebrush.host": "batch-a", tags: ["review"] }, { sagebrush: { hostOutputs: true }, tags: ["c"] });
  // (only exactly true marks a cell)
  const notTrue = await at({}, { sagebrush: { hostOutputs: "yes" } });
  // (F1: a synced copy merges metadata and outputs separately; the host mark goes with whichever outputs are kept. First
  //  a replacement (keepLocal false), whose metadata, once named, is the cell's: its mark, or none)
  const doc = (cellMeta, html, code = "") => ({ name: "host", mode: "python", cells: [{ id: "h0", type: "code", code, ...(cellMeta ? { metadata: cellMeta } : {}), outputs: [{ output_type: "display_data", data: { "text/html": html, "text/plain": "h" }, metadata: {} }] }] });
  const HOSTED = '<b id="hostmark">h</b>';
  nb2.load(doc({ sagebrush: { hostOutputs: true } }, HOSTED));
  await sleep(50);
  nb2.applyRemote(doc({ tags: ["x"] }, HOSTED), false);
  await sleep(50);
  const tagOnly = look();
  // (case 2: synced while marked; re-run here on this browser's interpreter (unmarked, its own outputs); then a copy
  //  with a remote re-run's outputs and the base's mark: the local metadata is kept, the remote outputs taken)
  nb2.load(doc({ sagebrush: { hostOutputs: true } }, HOSTED, "html0"));
  await sleep(50);
  nb2.applyRemote({ ...doc({ sagebrush: { hostOutputs: true } }, HOSTED, "html0"), rev: 1 }, true);
  await nb2.run(nb2.cells()[0]);
  await sleep(100);
  nb2.applyRemote({ ...doc({ sagebrush: { hostOutputs: true } }, '<b id="hostmark">h2</b>', "html0"), rev: 2 }, true);
  await sleep(50);
  const remoteOuts = look();
  // (T1: a run on this browser's interpreter clears the mark: its outputs are its own)
  nb2.load(doc({ sagebrush: { hostOutputs: true }, tags: ["t"] }, HOSTED, "html0"));
  await sleep(50);
  await nb2.run(nb2.cells()[0]);
  await sleep(100);
  const localRun = look();
  // (T2: a remote run here, then a synced copy that only adds a tag: this side's outputs are kept, and their mark with
  //  them; still isolated when reopened with this browser's interpreter)
  // (outside the reactive notebook the page runs nothing on a remote kernel (run's guards, its two reads of `remote`
  //  before the run): the stand-in answers those two reads false, then is remote for the run itself, its clear and
  //  sink; any other read in between would leave the cell unmarked or the run refused, and the rows below fail)
  let guardReads = 0;
  const rk = { get remote() { if (guardReads > 0) { guardReads--; return false; } return true; }, on() {}, interact() {}, stop() {}, execute(c, o, sink) { sink.start?.(); sink.display?.({ "text/html": '<b id="hostmark">r</b>', "text/plain": "r" }, {}); sink.done?.(1, {}); } };
  const bare = (cellMeta) => ({ name: "host", mode: "python", cells: [{ id: "h0", type: "code", code: "html0", ...(cellMeta ? { metadata: cellMeta } : {}), outputs: [] }] });
  nb2.load(bare(null));
  await sleep(50);
  nb2.applyRemote({ ...bare(null), rev: 1 }, true);
  nb2.setKernel(rk, { stale: false });
  guardReads = 2;
  await nb2.run(nb2.cells()[0]);
  await sleep(100);
  nb2.setKernel(k, { stale: false });
  nb2.applyRemote({ ...bare({ tags: ["x"] }), rev: 2 }, true);
  await sleep(50);
  const tagAfterRun = look();
  nb2.load(nb2.snapshot());
  await sleep(50);
  const tagAfterRunReopened = look();
  // (a merge arriving after a remote run here has ended but before its save: the copy has this cell's older outputs
  //  (none) and no metadata, another cell edited; the outputs here are new here only, kept with their mark)
  const lagDoc = (other) => ({ name: "host", mode: "python", cells: [{ id: "h0", type: "code", code: "html0", outputs: [] }, { id: "h1", type: "code", code: other, outputs: [] }] });
  nb2.load(lagDoc("x = 1"));
  await sleep(50);
  nb2.applyRemote({ ...lagDoc("x = 1"), rev: 1 }, true);
  nb2.setKernel(rk, { stale: false });
  guardReads = 2;
  await nb2.run(nb2.cells()[0]);
  nb2.setKernel(k, { stale: false });
  nb2.applyRemote({ ...lagDoc("x = 2"), rev: 2 }, true);
  await sleep(50);
  const lag = { ...look(), other: nb2.cells()[1].ta.value };
  nb2.load(nb2.snapshot());
  await sleep(50);
  const lagReopened = look();
  // (a cell a remote kernel ran, rerun here with the same bytes out (its mark cleared), then a synced copy that changes
  //  only another cell: its outputs equal on both sides, the mark merges as a field, the change here kept; reopened,
  //  drawn here again)
  const twoDoc = (outputs, mark, other) => ({ name: "host", mode: "python", cells: [
    { id: "h0", type: "code", code: "half", ...(mark ? { metadata: { sagebrush: { hostOutputs: true } } } : {}), outputs },
    { id: "h1", type: "code", code: other, outputs: [] }] });
  nb2.load(twoDoc([], false, "x = 1"));
  await sleep(50);
  await nb2.run(nb2.cells()[0]);
  await sleep(100);
  const halfOuts = nb2.snapshot().cells[0].outputs;
  nb2.load(twoDoc(halfOuts, true, "x = 1"));
  await sleep(50);
  nb2.applyRemote({ ...twoDoc(halfOuts, true, "x = 1"), rev: 1 }, true);
  await nb2.run(nb2.cells()[0]);
  await sleep(100);
  const sameBytes = J(nb2.snapshot().cells[0].outputs) === J(halfOuts);
  nb2.applyRemote({ ...twoDoc(halfOuts, true, "x = 2"), rev: 2 }, true);
  await sleep(50);
  const tex = () => !!nb2.cells()[0].out.querySelector(".katex");
  await sleep(300);
  const rerunHere = { ...look(), tex: tex(), sameBytes, other: nb2.cells()[1].ta.value };
  nb2.load(nb2.snapshot());
  await sleep(50);
  await sleep(300);
  const rerunHereReopened = { ...look(), tex: tex() };
  // (the receiving side: a collaborator reran it on their own interpreter with the same bytes out, clearing its mark;
  //  their copy, the same outputs, its metadata with a tag kept, or none at all (a snapshot leaves an empty one out):
  //  the mark cleared here too and the math drawn again, typeset, at once and reopened)
  const received = async (md) => {
    const marked = { ...(md ?? {}), sagebrush: { hostOutputs: true } };
    const one = (meta) => ({ name: "host", mode: "python", cells: [{ id: "h0", type: "code", code: "half", ...(meta ? { metadata: meta } : {}), outputs: halfOuts }] });
    nb2.load(one(marked));
    await sleep(50);
    nb2.applyRemote({ ...one(marked), rev: 1 }, true);
    await sleep(300);
    const before = tex();
    nb2.applyRemote({ ...one(md), rev: 2 }, true);
    await sleep(300);
    const now = { ...look(), tex: tex(), before, outs: nb2.cells()[0].out.childElementCount };
    nb2.load(nb2.snapshot());
    await sleep(300);
    return { now, reopened: { ...look(), tex: tex() } };
  };
  const receivedTagged = await received({ tags: ["t"] });
  const receivedBare = await received(null);
  // (a 3D scene past a host's size bound (REMOTE_SCENE_MAX, 64,000,000 characters), drawn here unmarked; a synced
  //  copy marks it: drawn again isolated as its picture, which the bound asks for at once, so drawn attached, never
  //  left blank)
  const big3d = JSON.stringify({ version: 2, lo: [0, 0, 0], hi: [1, 1, 1], scale: [1, 1, 1], title: "big", objects: [], padding: "x".repeat(64_000_000) });
  const B3 = { output_type: "display_data", data: { "application/vnd.sagebrush.scene3d+json": big3d, "image/svg+xml": '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', "text/plain": "3D" }, metadata: {} };
  const d3 = (meta) => ({ name: "host", mode: "python", cells: [{ id: "h0", type: "code", code: "half", ...(meta ? { metadata: meta } : {}), outputs: [B3] }] });
  nb2.load(d3(null));
  await sleep(50);
  nb2.applyRemote({ ...d3(null), rev: 1 }, true);
  await sleep(300);
  nb2.applyRemote({ ...d3({ sagebrush: { hostOutputs: true } }), rev: 2 }, true);
  await sleep(300);
  const fig3 = nb2.cells()[0].out.querySelector("figure");
  const big3dMarked = { figs: nb2.cells()[0].out.querySelectorAll("figure").length, still: !!fig3?.querySelector("sb-host-output"), svgInPage: !!fig3?.querySelector(":scope > svg"), mark: nb2.snapshot().cells[0].metadata?.sagebrush?.hostOutputs ?? null };
  // (a picture: drawn alike for a host and here, from its bundle)
  const PIC = { output_type: "display_data", data: { "image/png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "text/plain": "seven" }, metadata: {} };
  // (the other way: drawn here unmarked, its HTML in this page; a synced copy marks the same outputs (a remote run
  //  there with the same bytes out): drawn again isolated at once)
  // (with an output drawn alike either way before it: that drawing kept as it is)
  const mixed = (meta) => { const d = doc(meta, HOSTED); d.cells[0].outputs = [PIC, ...d.cells[0].outputs]; return d; };
  nb2.load(mixed(null));
  await sleep(50);
  nb2.applyRemote({ ...mixed(null), rev: 1 }, true);
  await sleep(50);
  const inlineBefore = root2.querySelectorAll(".html-out").length, first = nb2.cells()[0].out.firstElementChild;
  nb2.applyRemote({ ...mixed({ sagebrush: { hostOutputs: true } }), rev: 2 }, true);
  await sleep(50);
  // (saved first: look() sets the loaded outputs aside)
  const markedSaved = J(nb2.snapshot().cells[0].outputs) === J(mixed(null).cells[0].outputs);
  const markedHere = { ...look(), inlineBefore, same: nb2.cells()[0].out.firstElementChild === first && !!first, n: nb2.cells()[0].out.childElementCount, saved: markedSaved };
  // (the same, with an output drawn alike for a host and here (a 3D view's stand-in: live state its saved form may
  //  lack) beside its math: the mark cleared, that drawing left as it is, the math drawn again typeset; its outputs
  //  saved as before)
  // (and a text display, saved as it was loaded only while its loaded outputs are kept (sbLoaded))
  const plainOuts = [PIC, { output_type: "display_data", data: { "text/plain": "seven" }, metadata: {} }, ...halfOuts];
  const plainDoc = (meta) => ({ name: "host", mode: "python", cells: [{ id: "h0", type: "code", code: "half", ...(meta ? { metadata: meta } : {}), outputs: plainOuts }] });
  nb2.load(plainDoc({ sagebrush: { hostOutputs: true } }));
  await sleep(50);
  nb2.applyRemote({ ...plainDoc({ sagebrush: { hostOutputs: true } }), rev: 1 }, true);
  await sleep(50);
  const drawn = nb2.cells()[0].out.firstElementChild;
  nb2.applyRemote({ ...plainDoc(null), rev: 2 }, true);
  await sleep(50);
  await sleep(300);
  const keptLive = { same: nb2.cells()[0].out.firstElementChild === drawn && !!drawn, pic: !!drawn?.querySelector?.("img"), mark: nb2.snapshot().cells[0].metadata?.sagebrush?.hostOutputs ?? null,
    tex: tex(), n: nb2.cells()[0].out.childElementCount, saved: J(nb2.snapshot().cells[0].outputs) === J(plainOuts) };
  // (outputText, the text API: a host's math output with no text/plain reads as its TeX, as a page-drawn one's did
  //  before math moved into its frame, #3601)
  const mathBox = document.createElement("div");
  const mathEl = document.createElement("sb-host-output");
  mathEl.className = "host-out";
  mathEl.sbBundle = { "text/latex": "$\\frac{1}{2}$", "application/vnd.sagebrush.typeset": "1" };
  mathEl.sbOutputs = [{ id: "o1", kind: "math", body: "\\frac{1}{2}" }];
  mathBox.append(mathEl);
  const mathText = nb2.outputText(mathBox);
  // (a remote kernel's HTML outputs: their text forms in one limit, as those drawn in this page; its Markdown, no limit)
  const hostTextOf = async (...bundles) => {
    nb2.load({ name: "host", mode: "python", cells: [{ id: "h0", type: "code", code: "t", metadata: { sagebrush: { hostOutputs: true } }, outputs: bundles.map((data) => ({ output_type: "display_data", data, metadata: {} })) }] });
    await sleep(50);
    const box = nb2.cells()[0].out;
    return { hosts: box.querySelectorAll("sb-host-output").length, text: nb2.outputText(box), full: nb2.outputText(box, Infinity), saved: J(nb2.snapshot().cells[0].outputs.map((o) => o.data)) === J(bundles) };
  };
  // (as a remote kernel's event brings it, its text a list of lines)
  const liveText = (data) => { const box = root2.appendChild(document.createElement("div")); nb2.output.display(box, data, {}, false, true); const t = [box.querySelectorAll("sb-host-output").length, nb2.outputText(box)]; box.remove(); return t; };
  const hostLong = {
    list: liveText({ "text/html": "<b>t</b>", "text/plain": ["x".repeat(6000), "y".repeat(6000)] }), listMarkdown: liveText({ "text/markdown": "m", "text/plain": ["a\n", "b"] }),
    plain: await hostTextOf({ "text/html": "<b>t</b>", "text/plain": rows.join("\n") }),
    many: await hostTextOf(...Array.from({ length: 30 }, (_, i) => ({ "text/html": "<b>t</b>", "text/plain": `${i}:`.padEnd(1000, "x") }))),
    short: await hostTextOf({ "text/html": "<b>t</b>", "text/plain": "one\ntwo" }, { "text/html": "<b>t</b>" }),
    // (HTML that shows nothing: its Markdown is drawn instead, and takes nothing of the limit)
    fallback: await hostTextOf({ "text/html": "<div></div>", "text/markdown": "**m**", "text/plain": "m".repeat(12000) }, { "text/html": "<b>t</b>", "text/plain": "END" }),
    markdown: await hostTextOf({ "text/markdown": "**m**", "text/plain": "m".repeat(12000) }),
  };
  nb2.destroy?.();
  root2.remove();
  k.close();
  root.remove();
  w.close();
  hdb.close();
  const outs = (doc) => doc.cells.map((c) => c.outputs ?? []);
  return { html: HTML, shown, texts, htmlText, longText, hidden, snapshot: outs(snap), saved: outs(rec), exported: outs(exported), reloaded: outs(loaded), plainFalse, marked, notTrue, tagOnly, remoteOuts, localRun, tagAfterRun, tagAfterRunReopened, rerunHere, rerunHereReopened, receivedTagged, receivedBare, keptLive, markedHere, big3dMarked, lag, lagReopened, mathText, hostLong };
};
window.ready = true;
