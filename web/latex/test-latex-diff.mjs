// ci: web-browser/board-unit.2 order=138 runner=bun
// A long document's replies as changes of the last one (diff.ts, preview-result.ts), without a browser: the changes make the
// new list from the old one whatever changed; a hundred edits leave the page with what a render from the start gives; and an
// edit sends what it changed, not the document.
//   bun web/latex/test-latex-diff.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installLists, installRefNames, installTables, installInternals } from "./engine/render.mjs";
import { changes, applyChanges, asWords } from "./diff.ts";
import { packed, previewResult } from "./preview-result.ts";
import { namedFiles, namesIn } from "./named.ts";
import { imageCandidates, graphicsPathOf, notFoundWhy, sniffImage, admitImageBytes, IMAGE_BOUNDS } from "./images.ts";
import { engineInputs, admitInput } from "./inputs.ts";

let n = 0, bad = 0;
const ok = (what, cond, more) => { n++; if (!cond) { bad++; console.log("FAIL " + what + " " + (JSON.stringify(more) ?? "").slice(0, 500)); } };
// (a seeded generator: the same cases every run; SEED=n for others)
let seed = Number(process.env.SEED ?? 20261227) >>> 0;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }, int = (k) => Math.floor(rnd() * k);

// ---- the changes: applied to the old list they give the new one, in order, never overlapping
const patched = (a, b, cs = changes(a, b)) => applyChanges(a, cs.map((c) => ({ from: c.from, drop: c.drop, add: b.slice(c.at, c.at + c.n) })), (x) => x);
let wrong = null;
for (let i = 0; i < 4000 && !wrong; i++) {
  // (few different chunks, many of them the same; or all different, some moved)
  const kinds = i % 2 ? 4 : 1000, a = Array.from({ length: int(14) }, () => "c" + int(kinds)), b = a.slice();
  for (let k = int(5); k > 0; k--) b.splice(int(b.length + 1), int(3), ...Array.from({ length: int(3) }, () => (rnd() < 0.3 && a.length ? a[int(a.length)] : "c" + int(kinds))));
  const cs = changes(a, b);
  if (JSON.stringify(patched(a, b, cs)) !== JSON.stringify(b) || cs.some((c, k) => k && c.from < cs[k - 1].from + cs[k - 1].drop)) wrong = { a, b, cs };
}
ok("4,000 random lists: the changes make the new one from the old", !wrong, wrong);
const L = Array.from({ length: 200 }, (_, i) => "chunk " + i), sum = (cs) => cs.reduce((s, c) => s + c.n, 0);
ok("nothing changed: no change", changes(L, L.slice()).length === 0);
ok("a number changed in twenty places: twenty chunks", sum(changes(L, L.map((x, i) => (i % 10 ? x : x + "!")))) === 20, changes(L, L.map((x, i) => (i % 10 ? x : x + "!"))));
ok("one put in at the start: one", sum(changes(L, ["new", ...L])) === 1);
ok("one taken out: none sent", sum(changes(L, L.toSpliced(50, 1))) === 0);

// ---- a chunk's words
ok("a chunk's words: its text once, a formula's from its HTML alone", asWords('<div class="p">One <b>two</b> &amp; &#x3b1;<span><math><mi>x</mi></math><span aria-hidden="true">x</span></span></div><div>Three</div>').t === "One two & \u03b1x Three", asWords('<div class="p">One <b>two</b> &amp; &#x3b1;<span><math><mi>x</mi></math><span aria-hidden="true">x</span></span></div><div>Three</div>'));

// ---- the files a text names, looked for before a long document's first render
const names = namesIn("\\documentclass[12pt]{own}\n\\usepackage[a,\nb]{one, two}\n% \\input{no}\n\\% \\input{ch/a}\\input b.tex \\include{c}\n\\includegraphics[width=3cm]{p.png}\\input{\\x}\\inputs{d}\n\\bibliography{refs,more.bib}", "paper");
ok("the files and pictures a text names, none in a comment", JSON.stringify(names) === JSON.stringify({ files: ["own.cls", "one.sty", "two.sty", "ch/a", "b.tex", "c", "paper.bbl", "refs.bib", "more.bib"], images: ["p.png"] }), names);

// Change the search folder while the long document's first picture is on its way.
{
  const stop = new AbortController();
  globalThis.window = new EventTarget();
  try {
    const doc = (dir) => "\\graphicspath{{" + dir + "/}}\n\\begin{document}\n\\includegraphics{p.png}\n" + "x".repeat(2 ** 18) + "\n\\end{document}";
    let text = doc("A");
    const images = {}, reads = [], started = Promise.withResolvers(), release = Promise.withResolvers();
    const ws = {
      watch: () => () => {},
      stat: async (path) => /^\/[AB]\/p\.png$/.test(path) ? { kind: "file", path, fid: path, updated: 1, size: 24 } : undefined,
      readUpTo: async (path) => {
        reads.push(path);
        if (path === "/A/p.png") { started.resolve(); await release.promise; }
        // PNG headers of widths one and two.
        const content = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, path === "/A/p.png" ? 1 : 2, 0, 0, 0, 1]);
        return { entry: await ws.stat(path), content };
      },
    };
    const files = namedFiles({ ws, path: () => "/main.tex", text: () => text, long: true, images,
      inputs: { known: new Map(), version: 0 }, request() {}, sameDoc: (t) => t.doc === 1, signal: stop.signal,
      deps: [null, imageCandidates, graphicsPathOf, notFoundWhy, sniffImage, admitImageBytes, IMAGE_BOUNDS, engineInputs, admitInput] });
    const first = files.ahead({ doc: 1, rev: 0 });
    await Promise.race([started.promise, first]);
    text = doc("B");
    const next = files.images(["p.png"], { doc: 1, rev: 1 });
    release.resolve();
    await Promise.all([first, next]);
    const url = images["p.png"], width = typeof url === "string" && (await (await fetch(url)).bytes())[19];
    ok("a picture read before the first drawing follows the new graphics path", reads.join() === "/A/p.png,/B/p.png" && width === 2, { reads, width });
    text += "\n";
    const same = files.currentImages()["p.png"];
    text = doc("A");
    ok("the next drawing reuses a picture only along the same graphics path", same === url && !Object.hasOwn(files.currentImages(), "p.png"));
  } finally { stop.abort(); delete globalThis.window; }
}

// ---- the replies: a hundred edits, the page's list each time what a render from the start gives
installInternals(await import("./engine/internals.mjs")); installLists(await import("./engine/lists.mjs"));
installRefNames(await import("./engine/refnames.mjs")); installTables(await import("./engine/tables.mjs"));
setKatex(katex.renderToString, katex.__renderToHTMLTree);
const WORDS = ["alpha", "beta", "$x^2$", "\\textbf{bold}", "\\ref{s3}", "\\cite{k}", "\\emph{very}", "gamma"];
const para = (k) => Array.from({ length: 12 }, (_, j) => WORDS[(k * 7 + j * 3) % WORDS.length]).join(" ") + " " + k + ".";
const parts = Array.from({ length: 60 }, (_, k) => (k % 6 ? "" : `\\section{Part ${k}}\\label{s${k}}\n`) + para(k) + (k % 9 === 4 ? "\n\\begin{equation}\\label{e" + k + "}y=" + k + "\\end{equation}" : ""));
const doc = () => "\\documentclass{article}\n\\begin{document}\n\\tableofcontents\n\n" + parts.join("\n\n") + "\n\n\\begin{thebibliography}{9}\\bibitem{k} Someone.\\end{thebibliography}\n\\end{document}\n";
const eng = new Engine(), flat = (r) => JSON.stringify(r.items.map((x) => x.h));
let page = [], sent = null, last = null, off = null, most = 0;
const reply = (text, rev) => {
  const r = previewResult(eng.update(text, {}), text, sent, rev);
  if (r.base !== last) off ??= { rev, base: r.base, last };
  page = applyChanges(page, r.diff, (f) => f.ps);
  sent = r.sent; last = rev;
  return r;
};
const first = reply(doc(), 1);
ok("the first reply is all of it", first.base === null && first.diff.length === 1 && first.diff[0].drop === 0 && first.diff[0].add.length === first.groups);
for (let i = 0; i < 100 && !off; i++) {
  const at = int(parts.length), what = int(6);
  if (what === 0) parts.splice(at, 1);
  else if (what === 1) parts.splice(at, 0, `\\section{New ${i}}\\label{n${i}}\n` + para(i));
  else if (what === 2) parts.push(parts.splice(at, 1)[0]);
  else if (what === 3) parts[at] = parts[at] + " \\begin{itemize}\\item one\\item two\\end{itemize}";
  else parts[at] = parts[at].replace(/\w+\.?$/, "edit " + i + ".");
  const text = doc(), r = reply(text, i + 2);
  if (what > 3) most = Math.max(most, r.diff.reduce((s, d) => s + d.add.length, 0));
  const cold = previewResult(new Engine().update(text, {}), text);
  if (JSON.stringify(page.flat()) !== flat(cold)) off = { i, what, at };
}
ok("a hundred edits: the page has what a render from the start gives, after each", !off, off);
ok("a word changed sends a few chunks, not the document", most > 0 && most <= 6, most);
// (a worker that was replaced: a new one has sent nothing, so its first reply is all of it, whatever the page had)
const again = previewResult(new Engine().update(doc(), {}), doc(), null, 500);
ok("a new worker's first reply: whole, on nothing", again.base === null && again.diff[0].from === 0 && JSON.stringify(applyChanges([], again.diff, (f) => f.ps).flat()) === JSON.stringify(page.flat()));
// (the pieces go to the page as bytes, each handed over once, and read there they are the same)
const plain = JSON.stringify(again.diff[0].add.map((f) => f.ps)), over = packed(again.diff), read = new TextDecoder(), sentBytes = again.diff[0].add.map((f) => f.ps);
ok("pieces as bytes: the same text, every one handed over", JSON.stringify(sentBytes.map((ps) => ps.map((p) => read.decode(p)))) === plain && sentBytes.flat().every((p) => p instanceof Uint8Array) && new Set(over).size === sentBytes.flat().length);
// (what was said of a chunk not changed is still said, though its pieces aren't kept)
const big = { chunks: ["<p>a</p>", '<div data-x="' + "y".repeat(3 << 20) + '">z</div>'], chunkPos: [0, 5], stats: { outcome: "ok" } }, one = previewResult(big, "", null, 1), two = previewResult({ ...big, chunks: ["<p>b</p>", big.chunks[1]] }, "", one.sent, 2);
ok("a chunk too large is still told of after an edit elsewhere", one.check.problems.length === 1 && JSON.stringify(two.check.problems) === JSON.stringify(one.check.problems) && two.diff.length === 1 && !("ps" in one.sent.splits[0]), [one.check.problems, two.check.problems]);

console.log(`${n - bad} of ${n} checks pass`);
process.exit(bad ? 1 : 0);
