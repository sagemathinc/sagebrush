// The page for test-loaded-outputs.mjs: notebooks with saved outputs opened in the real notebook component over the real
// journal store; one cell run through the real WorkerKernel (a stand-in worker streaming a progress line in parts).
import * as ALL from "./all.js";
const { W, N, H, createNotebook, WorkerKernel } = ALL;

// (streams as [name, text] messages, and the blocks JupyterLab 4.6.7 shows for them; each also loaded and run live)
const STREAMS = [
  { in: [["stdout", "abc"], ["stdout", "def"], ["stdout", "\rXY\n"]], want: ["XYcdef\n"] },
  { in: [["stderr", "abc"], ["stderr", "def"], ["stderr", "\rXY\n"]], want: ["XYcdef\n"] },
  { in: [["stdout", "A"], ["stdout", "B"], ["stdout", "\b\bC\n"]], want: ["C\n"] },
  { in: [["stdout", "abcdef\rxy\bZ\n"]], want: ["xZef\n"] },
  { in: [["stdout", "abcdef\rxyz"], ["stdout", "\b"], ["stdout", "Z\n"]], want: ["xyZf\n"] },
  { in: [["stdout", "one\ntw"], ["stdout", "o"], ["stdout", "\rT\n"], ["stdout", "end"]], want: ["one\nTwo\nend"] },
  { in: [["stdout", "a\r"], ["stdout", "\nb\n"]], want: ["a\nb\n"] },
  { in: [["stdout", "abc"], ["stderr", "err"], ["stdout", "\rXY\n"]], want: ["abc", "err", "XY\n"] },
];
// (text/latex alone: the equations typeset, as [TeX, displayed], and the text shown around them)
const LATEX = [
  { tex: "\\(\\frac{1}{2}\\)", want: [["\\frac{1}{2}", false]], text: "" },
  { tex: "\\[\\frac{1}{2}\\]", want: [["\\frac{1}{2}", true]], text: "" },
  { tex: "$\\alpha$ and $\\beta$", want: [["\\alpha", false], ["\\beta", false]], text: " and " },
  { tex: "\\begin{align}a&=b\\end{align}", want: [["\\begin{align}a&=b\\end{align}", true]], text: "" },
  { tex: "x^2", want: [], text: "x^2" },
  { tex: "$x^2$", extra: { "application/x-example": "extra" }, want: [["x^2", false]], text: "" },
];
// (every character written into the page's text, and every array element a splice or shift moves, counted)
function counting() {
  const work = { n: 0 }, undo = [];
  const wrap = (o, name, size) => {
    const d = Object.getOwnPropertyDescriptor(o, name), key = d.set ? "set" : "value", f = d[key];
    Object.defineProperty(o, name, { ...d, [key]: function (...a) { work.n += size.call(this, a); return f.apply(this, a); } });
    undo.push(() => Object.defineProperty(o, name, d));
  };
  const len = ([s]) => String(s ?? "").length;
  wrap(Node.prototype, "textContent", len);
  wrap(CharacterData.prototype, "data", len);
  wrap(CharacterData.prototype, "appendData", len);
  wrap(CharacterData.prototype, "replaceData", (a) => String(a[2]).length);
  wrap(Array.prototype, "splice", function ([at]) { return Math.max(0, this.length - at); });
  wrap(Array.prototype, "shift", function () { return this.length; });
  wrap(Array.prototype, "unshift", function () { return this.length; });
  return { work, stop: () => undo.forEach((f) => f()) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

window.run = async () => {
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "loaded-out", mainName: "loaded-out-main" });
  await w.activateJournal();
  const hdb = await W.openHistoryDb();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  const mixedIn = [{ output_type: "stream", name: "stdout", text: "x\n" }, { output_type: "display_data", data: { "text/plain": "42" }, metadata: {} }];
  const latexIn = [{ output_type: "display_data", data: { "text/latex": "$x^2$", "text/plain": "x^2" }, metadata: {} }];
  const latexRichIn = [{ output_type: "display_data", data: { "text/latex": "$y$", "text/html": "<b>RICH</b>", "text/plain": "y" }, metadata: {} }];
  const ctlIn = [{ output_type: "stream", name: "stdout", text: "10%\r20%\n" }];
  const bsIn = [{ output_type: "stream", name: "stdout", text: "AB\bC\n" }];
  const crlfIn = [{ output_type: "stream", name: "stdout", text: "a\r\nb\n" }];
  const errIn = [{ output_type: "stream", name: "stderr", text: "working\rdone\n" }];
  const cells = [mixedIn, latexIn, latexRichIn, ctlIn, bsIn, crlfIn, errIn].map((outputs, i) => ({ id: `c${i}`, code: `cell${i}`, outputs }));
  cells.push({ id: "live", code: "live" });
  cells.push({ id: "bar", code: "bar" });
  // (the progress bar: 20,000 writes of "\r" and a percentage, never a newline until the end)
  const BAR = Array.from({ length: 20000 }, (_, i) => "\r" + Math.floor((i * 100) / 20000) + "%");
  // (a line of 80,000 characters, then 80,000 written over it and each taken back)
  const BACK = "x".repeat(80000) + "\r" + "y\b".repeat(80000);
  const base = cells.length;
  for (const [i, c] of STREAMS.entries()) cells.push({ id: `s${i}`, code: `s${i}`, outputs: c.in.map(([name, text]) => ({ output_type: "stream", name, text })) });
  for (const [i, c] of LATEX.entries()) cells.push({ id: `l${i}`, code: `l${i}`, outputs: [{ output_type: "display_data", data: { "text/latex": c.tex, ...c.extra }, metadata: {} }] });
  const hostAt = cells.length;
  cells.push({ id: "host", code: "host", metadata: { sagebrush: { hostOutputs: true } }, outputs: [{ output_type: "display_data", data: { "text/latex": "$\\alpha$ and $\\beta$" }, metadata: {} }] });
  cells.push({ id: "late", code: "late", outputs: ctlIn }, { id: "late2", code: "late2", outputs: bsIn });
  cells.push({ id: "tex", code: "tex" }, { id: "back", code: "back", outputs: [{ output_type: "stream", name: "stdout", text: BACK }] });
  const w0 = { terminate() {}, postMessage(m) {
    if (m.code === undefined) return;
    const said = m.code === "tex" ? [{ display: { "text/latex": "$x^2$" } }] : /^s\d$/.test(m.code) ? STREAMS[+m.code[1]].in.map(([stream, text]) => ({ stream, text })) : null;
    if (said) return queueMicrotask(() => {
      for (const d of [{ start: true }, ...said, { done: true, ms: 1 }]) w0.onmessage({ data: { id: m.id, ...d } });
    });
    if (m.code === "bar") return queueMicrotask(() => {
      w0.onmessage({ data: { id: m.id, start: true } });
      for (const text of BAR) w0.onmessage({ data: { id: m.id, stream: "stdout", text } });
      w0.onmessage({ data: { id: m.id, stream: "stdout", text: "\n" } });
      w0.onmessage({ data: { id: m.id, done: true, ms: 1 } });
    });
    queueMicrotask(async () => {
      w0.onmessage({ data: { id: m.id, start: true } });
      for (const text of ["step 1/3", "\rstep 2/3", "\rstep 3/3", "\nok\n"]) { w0.onmessage({ data: { id: m.id, stream: "stdout", text } }); await sleep(5); }
      w0.onmessage({ data: { id: m.id, done: true, ms: 1 } });
    });
  } };
  const k = new WorkerKernel({ createWorker: () => w0 });
  k.start();
  const id = crypto.randomUUID();
  const st = new Kit.JournalStore(w.main, hdb, id, { name: "loaded", mode: "python", cells }, H);
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { kernel: k, reactive: false });
  const loading = counting();
  await nb.attach(st);
  loading.stop();
  await sleep(300);
  const c = nb.cells();
  const out = (i) => c[i].out;
  const blocks = [...out(0).children].map((e) => e.textContent);
  const latexEl = out(1).querySelector(".latex-out .math");
  for (let i = 0; i < 100 && !out(1).querySelector(".katex"); i++) await sleep(50);
  const r = {
    blocks, mixedIn, latexIn, ctlIn,
    latexTyped: !!out(1).querySelector(".katex"), latexHtml: out(1).innerHTML.slice(0, 300),
    latexRichHtml: !!out(2).querySelector("b") && !out(2).querySelector(".latex-out"), latexRich: out(2).innerHTML.slice(0, 300),
    progress: out(3).textContent, backspace: out(4).textContent, crlf: out(5).textContent, err: out(6).textContent,
  };
  void latexEl;
  // (a change elsewhere so the outputs are written from the page, not passed through as loaded)
  await nb.run(c[7]);
  await sleep(200);
  r.live = out(7).textContent;
  const bar = counting();
  await nb.run(c[8]);
  for (let i = 0; i < 200 && !out(8).textContent.endsWith("\n"); i++) await sleep(50);
  r.bar = { text: out(8).textContent, work: bar.work.n, chars: BAR.join("").length + 1 };
  bar.stop();
  const last = nb.cells().length - 1;
  r.back = { text: out(last).textContent, work: loading.work.n, chars: BACK.length };
  const blocksOf = (i) => [...out(i).children].map((e) => e.textContent);
  const joined = (outs) => outs.reduce((a, o) => (a.at(-1)?.name === o.name ? a.at(-1).text += o.text : a.push({ ...o }), a), []);
  r.streams = [];
  for (const [i, s] of STREAMS.entries()) {
    const at = base + i, was = nb.snapshot().cells[at].outputs, loaded = blocksOf(at);
    await nb.run(c[at]);
    await sleep(20);
    const now = nb.snapshot().cells[at].outputs;
    r.streams.push({ want: s.want, loaded, live: blocksOf(at), kept: JSON.stringify(was) === JSON.stringify(cells[at].outputs), saved: now, wantSaved: joined(cells[at].outputs) });
  }
  const latexAt = base + STREAMS.length;
  r.latex = LATEX.map((l, i) => {
    const el = out(latexAt + i).querySelector(".latex-out"), math = [...(el?.querySelectorAll(".math[data-tex]") ?? [])];
    return { tex: l.tex, want: [l.want, l.text], got: el && [math.map((m) => [m.dataset.tex, m.classList.contains("display")]), [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join("")],
      typeset: math.every((m) => m.querySelector(".katex") && !m.querySelector(".katex-error")), saved: nb.snapshot().cells[latexAt + i].outputs, savedWant: cells[latexAt + i].outputs };
  });
  // (written to after it was loaded, with nothing shown of it yet: a return, then a newline to come)
  nb.output.text(out(hostAt + 1), "30%", false);
  nb.output.text(out(hostAt + 1), "\r", false);
  r.late = { text: out(hostAt + 1).textContent, saved: nb.snapshot().cells[hostAt + 1].outputs };
  nb.output.text(out(hostAt + 2), "\r", false);
  r.lateReturn = nb.snapshot().cells[hostAt + 2].outputs;
  const hostEl = out(hostAt).querySelector("sb-host-output");
  r.host = { sent: hostEl?.sbOutputs ?? null, here: !!out(hostAt).querySelector(".katex, [data-tex]"), text: hostEl?.textContent ?? "" };
  await nb.run(c[last - 1]);
  await sleep(50);
  r.liveLatex = { typed: !!out(last - 1).querySelector(".katex"), saved: nb.snapshot().cells[last - 1].outputs };
  const snap = nb.snapshot();
  r.savedMixed = snap.cells[0].outputs;
  r.latexSaved = snap.cells[1].outputs;
  r.savedCtl = snap.cells[3].outputs;
  r.liveSaved = snap.cells[7].outputs;
  // (the page's own save of a loaded box: drop its loaded record so saveOutputs writes it from the elements)
  for (const i of [0, 1, 3]) out(i).sbLoaded = null;
  const snap2 = nb.snapshot();
  r.savedMixed = snap2.cells[0].outputs;
  r.latexSaved = snap2.cells[1].outputs;
  r.savedCtl = snap2.cells[3].outputs;
  nb.destroy();
  await st.release();
  // (a remote kernel's that a frame's message can't take: over 4 MiB, 64 of the largest equations, more than 64; and a
  //  text no page should read for equations. In a notebook each: together they are more than one draws at once)
  const big = "x".repeat(65536);
  r.hostText = [];
  for (const [i, tex] of ["$x$ " + "prose ".repeat(750000), `$${big}$`.repeat(64), "$x$".repeat(65), "$x$" + "\\begin{a}".repeat(80000), "no equation"].entries()) {
    const outputs = [{ output_type: "display_data", data: { "text/latex": tex, "text/plain": "<IPython.core.display.Latex object>" }, metadata: {} }];
    const st2 = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: `host${i}`, mode: "python", cells: [{ id: "h", code: "h", metadata: { sagebrush: { hostOutputs: true } }, outputs }] }, H);
    const root2 = document.body.appendChild(document.createElement("div")), nb2 = createNotebook(root2, { kernel: k, reactive: false });
    await nb2.attach(st2);
    const box = nb2.cells()[0].out;
    for (let n = 0; n < 100 && !box.textContent; n++) await sleep(50);
    r.hostText.push({ frame: !!box.querySelector("sb-host-output"), same: box.textContent === tex, shown: box.textContent.slice(0, 80), length: box.textContent.length, saved: nb2.snapshot().cells[0].outputs?.[0]?.data?.["text/latex"] === tex });
    nb2.destroy();
    await st2.release();
    root2.remove();
  }
  k.close();
  root.remove();
  w.close();
  hdb.close();
  return r;
};
window.ready = true;
