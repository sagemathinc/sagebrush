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
  { tex: "\\begin {align}a&=b\\end {align}", want: [["\\begin {align}a&=b\\end {align}", true]], text: "" },
  { tex: "\\begin{multline}\\label{m}a+b+c\\\\=d+e\\end{multline}", want: [["\\begin{gather*}\\label{m}a+b+c\\\\=d+e\\end{gather*}", true]], text: "" },
  { tex: "\\begin{eqnarray}a&=&b\\end{eqnarray}", want: [["\\begin{darray}{rcl}a&=&b\\end{darray}", true]], text: "" },
  // (what an equation defines, the later ones of the same display know)
  { tex: "$\\renewcommand{\\Re}{\\mathbb{R}}$ then $\\Re$", want: [["\\renewcommand{\\Re}{\\mathbb{R}}", false], ["\\Re", false]], text: " then ", shows: "R" },
  { tex: "$\\newcommand{\\foo}{q}\\foo$ $\\newcommand{\\foo}{r}\\foo$", want: [["\\newcommand{\\foo}{q}\\foo", false], ["\\newcommand{\\foo}{r}\\foo", false]], text: " ", shows: "r" },
  // (a label isn't shown, unless it is the source's own or only quoted; a name from a macro; a comment before the brace)
  { tex: "\\begin{equation}\\label{eq:a_{1}}x\\end{equation}", want: [["\\begin{equation}\\label{eq:a_{1}}x\\end{equation}", true]], text: "", shows: "x" },
  { tex: "$\\verb|\\label{a}|$", want: [["\\verb|\\label{a}|", false]], text: "", shows: "\\label{a}" },
  { tex: "$\\def\\label#1{L#1}\\label{q}$", want: [["\\def\\label#1{L#1}\\label{q}", false]], text: "", shows: "Lq" },
  { tex: "$$\\newcommand{\\env}[1]{\\begin{#1}}\\env{align}a&=b\\end{align}$$", want: [["\\newcommand{\\env}[1]{\\begin{#1}}\\env{align}a&=b\\end{align}", true]], text: "" },
  { tex: "$$\\begin%\n{align}a\\end{align}$$", want: [["\\begin%\n{align}a\\end{align}", true]], text: "" },
  { tex: "$\\color{red}x\\left($ $\\left(y\\right)$", want: [["\\color{red}x\\left(", false], ["\\left(y\\right)", false]], text: " ", error: 1, plain: true },
  // (and the next display doesn't)
  { tex: "$\\Re$", want: [["\\Re", false]], text: "", shows: "ℜ" },
  { tex: "x^2", want: [], text: "x^2" },
  { tex: "$x^2$", extra: { "application/x-example": "extra" }, want: [["x^2", false]], text: "" },
];
// (every character written into the page's text, and every array element a splice or shift moves, counted)
function counting() {
  const work = { n: 0, copied: 0 }, undo = [];
  const wrap = (o, name, size) => {
    const d = Object.getOwnPropertyDescriptor(o, name), key = d.set ? "set" : "value", f = d[key];
    Object.defineProperty(o, name, { ...d, [key]: function (...a) { work.n += size.call(this, a); return f.apply(this, a); } });
    undo.push(() => Object.defineProperty(o, name, d));
  };
  const len = ([s]) => String(s ?? "").length;
  wrap(Node.prototype, "textContent", len);
  wrap(CharacterData.prototype, "data", len);
  // (the browser copies the whole node)
  for (const f of ["replaceData", "deleteData", "appendData"]) wrap(CharacterData.prototype, f, function () { work.copied += this.length; return 0; });
  wrap(Array.prototype, "splice", function ([at]) { return Math.max(0, this.length - at); });
  wrap(Array.prototype, "shift", function () { return this.length; });
  wrap(Array.prototype, "unshift", function () { return this.length; });
  return { work, stop: () => undo.forEach((f) => f()) };
}

// Random writes to a stream's line, long ones too: the text shown is the reference's (overstrike.js's take on a string),
// in nodes of a bounded length, a character of two units never in two.
function pieces() {
  const { newLine, take, rewrite, PIECE } = ALL.O;
  let s = 20261222, bad = null, longest = 0, most = 0;
  const rnd = (n) => { let t = (s = (s + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; };
  const units = ["a", "b", "\u{1F600}", "\ud83d", "\ude00", "é"], text = (n) => Array.from({ length: n }, () => units[rnd(units.length)]).join("");
  for (let run = 0; run < 400 && !bad; run++) {
    const el = document.createElement("span"), line = newLine();
    let shown = "", length = 0;
    for (let i = 0; i < 40 && !bad; i++) {
      const kind = rnd(8), m = kind === 0 ? "\r" : kind === 1 ? "\b".repeat(1 + rnd(rnd(2) ? 5 : 3000)) : kind === 2 ? "\r" + text(rnd(3000)) : kind === 3 ? text(rnd(9000)) : kind === 4 && !rnd(6) ? "\n" : text(rnd(6));
      const { keep, tail, mid, done } = take(line, m);
      shown = shown.slice(0, keep) + mid + shown.slice(shown.length - tail);
      length = rewrite(el, length, keep, tail, mid);
      const nodes = [...el.childNodes], ends = nodes.map((n) => n.data);
      longest = Math.max(longest, ...nodes.map((n) => n.length));
      most = Math.max(most, nodes.length);
      if (el.textContent !== shown || length !== shown.length || shown !== line.before.join("") + line.after.toReversed().join("") || ends.some((t, k) => (!t && nodes.length > 1) || (k && /[\ud800-\udbff]$/.test(ends[k - 1]) && /^[\udc00-\udfff]/.test(t)))) bad = { run, i, m: m.slice(0, 20), done: done.length };
    }
  }
  return { bad, longest, most, max: 2 * PIECE + 1 };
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
  // (a line of 20,000, then 20,000 returns, a digit after each)
  const OVER = ["x".repeat(20000), ...Array.from({ length: 20000 }, (_, i) => "\r" + (i % 10))];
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
  // (a stream's many saved outputs, opened in a notebook of its own, so the work counted is theirs)
  const st3 = new Kit.JournalStore(w.main, hdb, crypto.randomUUID(), { name: "over", mode: "python", cells: [{ id: "o", code: "o", outputs: OVER.map((text) => ({ output_type: "stream", name: "stdout", text })) }] }, H);
  const root3 = document.body.appendChild(document.createElement("div")), nb3 = createNotebook(root3, { kernel: k, reactive: false }), opening = counting();
  await nb3.attach(st3);
  opening.stop();
  const over = { text: nb3.cells()[0].out.textContent, copied: opening.work.copied / OVER.length };
  nb3.destroy();
  await st3.release();
  root3.remove();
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
  r.bar = { text: out(8).textContent, work: bar.work.n, copied: bar.work.copied / BAR.length, chars: BAR.join("").length + 1 };
  bar.stop();
  const last = nb.cells().length - 1;
  r.back = { text: out(last).textContent, work: loading.work.n, chars: BACK.length };
  r.over = { ok: over.text === "9" + "x".repeat(19999), copied: over.copied };
  r.pieces = pieces();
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
      shows: !l.shows || (math.at(-1)?.querySelector(".katex-html")?.textContent ?? "").replace(/\u200b/g, "") === l.shows,
      plain: !l.plain || !/color/.test(math.at(-1).innerHTML), numbered: !!el?.querySelector(".eqn-num, .mml-eqn-num"),
      typeset: math.every((m) => m.querySelector(".katex, .katex-error")) && math.filter((m) => m.querySelector(".katex-error")).length === (l.error ?? 0), saved: nb.snapshot().cells[latexAt + i].outputs, savedWant: cells[latexAt + i].outputs };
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
