// ci: web-browser/board-unit.2 order=137 runner=bun
// Long documents: no limit of ours on how much text a document has (only a macro that never ends is stopped), and an
// edit costs what it changes: expansion goes on from a place just before it, inside an environment too, and the page is
// the one a run from the start gives, problems and places included.
//   bun web/latex/test-latex-long.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { render, setKatex, installLists, installRefNames, installTables, installInternals } from "./engine/render.mjs";
import { incremental, coldRun, sameAsCold } from "./engine/incremental-demo.mjs";

installInternals(await import("./engine/internals.mjs")); installLists(await import("./engine/lists.mjs"));
installRefNames(await import("./engine/refnames.mjs")); installTables(await import("./engine/tables.mjs"));
setKatex(katex.renderToString, katex.__renderToHTMLTree);
let n = 0, bad = 0;
const ok = (what, cond, more = "") => { n++; if (!cond) { bad++; console.log("FAIL " + what + (more ? "\n  " + String(more).slice(0, 400) : "")); } };
const doc = (body, pre = "") => "\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n";
const text = (r) => r.chunks.join("\n").replace(/<annotation[^]*?<\/annotation>/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
const whole = (r) => JSON.stringify([r.chunks, r.chunkPos, r.problems, r.stats.outcome]);

// 1. more than three million characters of output (the bound a macro that never ends meets), whole
{
  const r = new Engine().update(doc("\\long\\def\\p{" + "abcdefghi ".repeat(1000) + "\\par}\n" + "\\p\n\n".repeat(320) + "The last line."), {});
  ok("a long document is not stopped", r.stats.outcome === "ok" && text(r).trimEnd().endsWith("The last line."), r.stats.outcome);
}
// (and as much from one macro, its lists read on)
{
  const r = new Engine().update(doc("\\def\\p{" + "word ".repeat(2000) + "\\par}\\def\\ten{" + "\\p".repeat(61) + "}\\def\\batch{" + "\\ten".repeat(10) + "}\\batch End."), {});
  ok("a long output from one macro is not stopped", r.stats.outcome === "ok" && r.stats.events > 6e6 && text(r).trimEnd().endsWith("End."), [r.stats.outcome, r.stats.events]);
}
// 2. a macro that never ends: stopped, with what came before it
for (const [what, body, code] of [["output", "\\def\\r{x\\r}Before. \\r After.", "E-BOUND"], ["nothing", "\\def\\r{\\relax\\r}Before. \\r After.", "E-BOUND"], ["words from others, inside another", "\\def\\p{" + "word ".repeat(900) + "}\\def\\r{\\p\\p\\p\\r}\\def\\s{x\\r y}Before. \\s After.", "E-BOUND"]]) {
  const r = new Engine().update(doc(body), {});
  ok("a macro that never ends is stopped (" + what + ")", String(r.stats.outcome).startsWith(code) && text(r).includes("Before.") && !text(r).includes("After."), r.stats.outcome);
}

// 3. edits in a document whose chapters stand in environments and groups: the same as from the start, in state and page
const par = (k) => "Paragraph " + k + " with $x_{" + k + "}$, \\ref{e" + (k * 7) % 60 + "} and some more words to read. ".repeat(18) + "\n\n";
const body = [];
for (let k = 0; k < 60; k++) {
  if (k === 5) body.push("\\begin{quote}\\def\\w{in}\n\n"); if (k === 25) body.push("\\end{quote}\n\n");
  if (k === 30) body.push("\\begingroup\\bfseries\\def\\w{gr}\n\n"); if (k === 45) body.push("\\endgroup\n\n");
  if (k % 10 === 0) body.push("\\section{S" + k + "}\n");
  body.push(par(k)); if (k % 4 === 1) body.push("The word is \\w.\n\n");
  if (k % 3 === 0) body.push("\\begin{equation}\\label{e" + k + "}y=" + k + "\\end{equation}\n\n");
}
const LONG = doc(body.join(""), "\\def\\w{out}\\newcounter{c}");
{
  const at = (s, from = 0) => { const p = LONG.indexOf(s, from); if (p < 0) throw new Error(s); return p; };
  const files = (t) => new Map([["main.tex", t]]), o = { Tmin: 300 };
  const first = coldRun(files(LONG), "main.tex", o); let most = 0;
  ok("places to go on from inside environments", first.checkpoints.some((c) => c.groups.some((g) => g.env === "quote")) && first.checkpoints.some((c) => c.groups.some((g) => g.kind === "semi")));
  const e = new Engine(); e.update(LONG, {});
  const EDITS = [
    ["a letter in quote", at("Paragraph 12"), 0, "Q"], ["a letter in the group", at("Paragraph 38"), 0, "Q"], ["a definition in quote", at("Paragraph 9"), 0, "\\def\\w{new}"],
    ["a counter in quote", at("Paragraph 9"), 0, "\\stepcounter{equation}"], ["quote's first line", at("\\begin{quote}"), 13, "\\begin{center}"], ["a paragraph out", at("Paragraph 20"), par(20).length, ""],
    ["an equation out", at("\\begin{equation}\\label{e33}"), 47, ""], ["the last paragraph", at("Paragraph 59"), 9, "P"], ["the preamble", at("\\newcounter{c}"), 0, "\\def\\w{all}"],
  ];
  for (const [what, p, len, ins] of EDITS) {
    const t = LONG.slice(0, p) + ins + LONG.slice(p + len);
    const inc = incremental(first, { start: p, end: p + len, text: ins }), same = sameAsCold(inc.res, coldRun(files(t), "main.tex", o));
    ok("state after an edit: " + what, same.ok, same.why); if (/^a letter/.test(what)) most = Math.max(most, inc.stats.reexpandedUnits);
    ok("page after an edit: " + what, whole(e.update(t, {})) === whole(new Engine().update(t, {})));
    ok("page after its undoing: " + what, whole(e.update(LONG, {})) === whole(new Engine().update(LONG, {})));
  }
  ok("a letter is expanded alone, not its chapter", most <= 2, most);
}

// 4. a \ref in a formula ahead of its label: the last run's label is used only while it is still right
{
  const D = (a, z) => doc(a + "$a_{\\ref{z}}+b_{\\ref{y}}$\n\n\\section{One}\n\n\\begin{equation}\\label{z}1\\end{equation}\n\n" + z + "\\begin{equation}\\label{y}2\\end{equation}"), e = new Engine();
  for (const [a, z] of [["", ""], ["More. ", ""], ["", "\\begin{equation}3\\end{equation}\n\n"], ["\\setcounter{equation}{4}", ""], ["", "\\section{Two}\n\n"], ["", ""]]) ok("a reference ahead: " + JSON.stringify([a, z]), whole(e.update(D(a, z), {})) === whole(new Engine().update(D(a, z), {})));
  const no = D("", "").replace("\\label{y}", ""); ok("its label taken out", whole(e.update(no, {})) === whole(new Engine().update(no, {})));
}

// 5. an environment ended by another's \end, its \begin far above: the line said for the \begin moves with the text
{
  const B = (a, b, c) => doc(a + "\n\n\\begin{quote}" + b + "\n\n" + par(1).repeat(8) + c + "\n\n" + par(2).repeat(8) + "\\end{center}\n\nEnd."), e = new Engine();
  for (const x of [["A", "", "C"], ["A longer first line", "", "C"], ["A longer first line", "b", "C"], ["A longer first line", "b", "C and more"], ["", "", "C and more"], ["A", "", "C"]]) {
    const got = e.update(B(...x), {}), want = new Engine().update(B(...x), {});
    ok("the \\begin's place after " + JSON.stringify(x), want.problems.some((p) => p.kind === "envend" && p.bl > 0) && whole(got) === whole(want), JSON.stringify([got.problems, want.problems]));
  }
}
// 6. the renderer by itself, its options left out
{ const r = coldRun(new Map([["main.tex", doc("Hello")]]), "main.tex", {}); ok("render without options", render(r.units.flatMap((u) => u.ev), r.intern).chunks.join("") === '<div class="p">Hello</div>'); }
console.log(bad ? bad + " of " + n + " failed" : "ok: " + n + " checks"); process.exit(bad ? 1 : 0);
