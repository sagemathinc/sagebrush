#!/usr/bin/env node
// The LaTeX preview's fidelity scoreboard: each document of a corpus (corpus-large.json by default) typeset by TeX
// Live (latexmk) and previewed by Sagebrush's CLI (`sagebrush latex render` and `check --json`), once each, and scored:
//
//   renders  the preview rendered: the CLI exited 0 with an HTML file, within its time limit
//   text     the PDF's words against the preview's (fidelity.mjs: tokens, compare), Dice similarity
//   struct   counts that should agree, from the source and the preview: headings, numbered displays, figures and
//            tables (their captions), list items, and for beamer the frames; each a ratio min/max, then their mean
//   visual   the pictures: TikZ pictures (the source's tikzpicture against the preview's SVGs) and included graphics
//            (the PDF's images, pdfimages -list, against the preview's <img>); a ratio min/max, then their mean
//
// A document passes when it renders, text >= 0.85, struct >= 0.9 and visual >= 0.8 (a part with nothing to count
// scores 1). The failures are grouped into clusters (clusters.md): check's problems by kind and name (a missing
// package, an unknown command, math KaTeX can't typeset, a TikZ feature), render failures by their message, and the
// scores below their bar by what is short.
//
//   node bench/latex/scoreboard.mjs [--corpus corpus-large.json] [--cache DIR] [--out DIR] [--jobs N] [--docs A001,...]
//
// Writes OUT/scoreboard.json (every document's numbers), OUT/scoreboard.md and OUT/clusters.md. Heavy: run it on a
// spot VM (README.md), not on a shared machine.

import { spawnSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir, cpus } from "node:os";
import { gunzipSync, gzipSync } from "node:zlib";
import { basename, dirname, join, resolve } from "node:path";
import { tokens, compare, htmlText } from "./fidelity.mjs";

const here = new URL(".", import.meta.url).pathname, root = join(here, "..", "..");
const arg = (name, dflt) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : dflt; };
const CORPUS = JSON.parse(readFileSync(join(here, arg("corpus", "corpus-large.json")), "utf8")).docs;
const want = arg("docs", null)?.split(",");
const DOCS = want ? CORPUS.filter((d) => want.includes(d.id)) : CORPUS;
const CACHE = arg("cache", join(here, "corpus-cache", "arxiv"));
const OUT = arg("out", join(here, "results", new Date().toISOString().slice(0, 10) + "-scoreboard"));
const JOBS = Number(arg("jobs", String(Math.max(1, Math.floor(cpus().length * 0.75)))));
// (the scorer's changes of 2026-12-22, each its own switch so a table can show what each one moved: --old-headings counts
//  only <h1>-<h4> and \chapter-\subsubsection, as before; --no-talk-dedupe scores a talk's repeated lines once per page)
const OLD_HEADINGS = process.argv.includes("--old-headings"), TALK_DEDUPE = !process.argv.includes("--no-talk-dedupe");
// (--rescore DIR: score DIR's saved run again (its docs' PDF text and preview HTML, the archives from the cache), no TeX
//  and no CLI run; TeX's and the CLI's own results, and check's problems, are DIR's)
const RESCORE = arg("rescore", null);
const CLI = process.env.CLI ?? join(root, "build", "cli", "pyjs.cjs");
const TEX_S = Number(process.env.SCOREBOARD_TEX_S ?? 300), CLI_S = Number(process.env.SCOREBOARD_CLI_S ?? 120);
const BAR = { text: 0.85, struct: 0.9, visual: 0.8 };

const run = (cmd, args, cwd, secs, env) => new Promise((res) => {
  const t = Date.now(), p = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"], detached: true, ...(env ? { env: { ...process.env, ...env } } : {}) });
  let out = "";
  p.stdout.on("data", (b) => { if (out.length < 4 << 20) out += b; }); p.stderr.on("data", (b) => { if (out.length < 4 << 20) out += b; });
  const k = setTimeout(() => { try { process.kill(-p.pid, "SIGKILL"); } catch {} }, secs * 1000);
  p.on("close", (rc, sig) => { clearTimeout(k); res({ rc, timeout: sig === "SIGKILL", ms: Date.now() - t, out }); });
});
const files = (dir, rel = "") => readdirSync(join(dir, rel)).flatMap((n) => statSync(join(dir, rel, n)).isDirectory() ? files(dir, join(rel, n)) : [join(rel, n)]);
const ratio = (a, b) => (a === 0 && b === 0 ? null : Math.min(a, b) / Math.max(a, b));
const mean = (xs) => { const v = xs.filter((x) => x !== null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 1; };
const count = (s, re) => (s.match(re) ?? []).length;

// the source's own counts: the main file and what it \input's or \include's (recursively, as TeX reads them, relative to
// the main file's folder; braced, bare or quoted; each time it's read; a file a filecontents environment writes is read
// from that body when it isn't there already), with \verb, verbatim and filecontents environments (written out, not
// typeset) and comments dropped in one left-to-right pass, so whichever starts first wins: a % inside \verb isn't a
// comment, and a commented \begin{verbatim} doesn't open one
// One left-to-right pass over a file: an escaped backslash or percent stays, \verb and verbatim-like environments go,
// a filecontents environment goes too but its name, options and raw body are kept (TeX writes them out), and a comment
// goes; whichever starts first wins, so a % in \verb isn't a comment, a commented \begin{verbatim} opens nothing, and a
// filecontents inside a verbatim example is only text
const LITERAL = /\\\\|\\%|\\verb\*?([^A-Za-z\s*])[^\n]*?\1|\\begin\{(verbatim|lstlisting|minted|Verbatim)(\*?)\}[\s\S]*?\\end\{\2\3\}|\\begin\{filecontents(\*?)\}\s*(?:\[([^\]]*)\])?\s*\{([^}]+)\}[^\n]*\n?([\s\S]*?)\\end\{filecontents\4\}|%[^\n]*/g;
function scan(t) {
  const written = [];
  const text = t.replace(LITERAL, (m, _v, _e, _s, _f, opt, name, body) => {
    if (m === "\\\\" || m === "\\%") return m;
    if (name !== undefined) written.push({ name: norm(name), body, overwrite: /\b(overwrite|force)\b/.test(opt ?? "") });
    return " ";
  });
  return { text, written };
}
const clean = (t) => scan(t).text;
// a file name as \input gives it: ./ and surrounding space dropped
const norm = (n) => n.trim().replace(/^(\.\/)+/, "");
function sourceText(dir, main) {
  const base = join(dir, dirname(main)), written = new Map();
  const read = (rel, depth) => {
    if (depth > 12) return "";
    rel = norm(rel);
    // (a filecontents body is what TeX reads when the file isn't on disk, or always with [overwrite]/[force])
    const gen = [rel, rel + ".tex"].map((x) => written.get(x)).find(Boolean);
    const f = [rel, rel + ".tex"].map((x) => join(base, x)).find((x) => existsSync(x) && statSync(x).isFile());
    const raw = gen?.overwrite ? gen.body : f ? readFileSync(f, "utf8") : gen?.body;
    if (raw == null) return "";
    const { text, written: w } = scan(raw);
    for (const g of w) if (!written.has(g.name)) written.set(g.name, g);
    return text.replace(/\\(?:input|include|subfile)(?![A-Za-z])\s*(?:\{\s*"([^"]+)"\s*\}|\{([^}]+)\}|"([^"\n]+)"|([^\s{}\\%"]+))/g, (m, a, b, c, d) => "\n" + read(a ?? b ?? c ?? d, depth + 1) + "\n");
  };
  return read(basename(main), 0);
}
function sourceCounts(dir, main) {
  const t = sourceText(dir, main);
  return {
    // (every sectioning level, \paragraph and \subparagraph too: the preview draws those run in, as the AMS classes do
    //  every level below \section, and counts them below (since 2026-12-22; before, \chapter to \subsubsection only)
    headings: count(t, OLD_HEADINGS ? /\\(chapter|section|subsection|subsubsection)\*?\s*(\[[^\]]*\])?\s*\{/g : /\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\s*\*?\s*(\[[^\]]*\])?\s*\{/g),
    displays: count(t, /\\begin\{(equation|align|gather|multline|eqnarray|displaymath|flalign|alignat)\*?\}/g) + count(t, /(^|[^\\])\\\[/g) + Math.floor(count(t, /\$\$/g) / 2),
    captions: count(t, /\\caption\s*(\[[^\]]*\])?\s*\{/g),
    items: count(t, /\\item\b/g),
    frames: count(t, /\\begin\{frame\}/g) + count(t, /\\frame(?![A-Za-z])\s*(<[^>]*>)?\s*(\[[^\]]*\]\s*)*\{/g),
    tikz: count(t, /\\begin\{tikzpicture\}/g) + count(t, /\\tikz\b(?!set|style|library)/g),
    graphics: count(t, /\\includegraphics\b/g),
  };
}
// the preview's text as scored: KaTeX's MathML copy (its <math>, with the TeX source as an annotation) is left out, so
// a formula's text counts once, as drawn; and a formula KaTeX couldn't draw (katex-error, its source shown in red) adds
// nothing, so it counts as missing rather than matching the PDF's tokens by its source
// (and a command KaTeX doesn't know, which it draws in red inside the formula: <span ... style="color:#cc0000;">\name)
//  in any of its forms: mord, mord text, mtight in a sub/superscript, mathbf and the like)
const RED_CMD = /<span class="mord[^"]*" style="color:#cc0000;">[^<]*<\/span>/g, RED_OPEN = /<span class="mord[^"]*" style="color:#cc0000;">/;
// (and inside a drawn formula, its parts run together as the PDF's text has them: pdftotext gives x_j as "xj", u_\varepsilon
//  as "uε", \mathrm{SL}_2 as "sl2"; KaTeX's HTML puts the base and the script in spans of their own, which htmlText
//  would part with spaces and tokens() would then drop as one-letter words, so every subscripted variable counted as
//  missing. Within each katex-html, tags go without a space, except where KaTeX draws one (mspace) and around a
//  fraction's line, whose halves the PDF has on lines of their own)
function katexWords(html) {
  let out = "", i = 0;
  for (let k; (k = html.indexOf('<span class="katex-html"', i)) >= 0; ) {
    out += html.slice(i, k);
    // (the formula's spans as a tree, then read as pdftotext reads the page)
    const root = { cls: "", style: "", kids: [] }, stack = [root]; let j = k;
    for (const re = /<span\b([^>]*)>|<\/span>|[^<]+|<[^>]*>/g; ; ) {
      re.lastIndex = j; const m = re.exec(html); if (!m) { j = html.length; break; }
      j = re.lastIndex;
      if (m[0].startsWith("<span")) {
        const n = { cls: /class="([^"]*)"/.exec(m[1])?.[1] ?? "", style: /style="([^"]*)"/.exec(m[1])?.[1] ?? "", kids: [] };
        stack.at(-1).kids.push(n); stack.push(n);
      } else if (m[0] === "</span>") { stack.pop(); if (stack.length === 1) break; }
      else if (!m[0].startsWith("<")) stack.at(-1).kids.push(m[0]);
    }
    out += " " + mathRead(root, "split") + " "; i = j;
  }
  return out + html.slice(i);
}
// (rows: a vlist's rows, each a span with a top: in its style; read top to bottom, as pdftotext does)
const topOf = (n) => parseFloat(/top:\s*(-?[\d.]+)em/.exec(n.style)?.[1] ?? "0");
function mathRows(n, out = []) {
  for (const c of n.kids) if (typeof c !== "string") { if (/\btop:/.test(c.style)) out.push(c); else mathRows(c, out); }
  return out;
}
// mode: "split" (rows part words: a fraction's halves, a matrix's cells, a large operator's limits, a \substack),
// "join" (a base's own decoration: \overline, an accent: one word with it)
function mathRead(n, mode) {
  if (typeof n === "string") return n;
  const c = n.cls;
  // (KaTeX's spaces part words; a negative one (\!) doesn't)
  if (/\bmspace\b/.test(c)) return /margin-right:\s*-/.test(n.style) ? "" : " ";
  if (/\b(frac-line|arraycolsep)\b/.test(c)) return " ";
  // (a base's scripts: one word with the base, superscript before subscript as the page reads them, then a word
  //  break after; on a large operator (\int_0^1, \sum_{i=1}^n), the limits are words of their own)
  if (/\bmsupsub\b/.test(c)) {
    const rows = mathRows(n).sort((a, b) => topOf(a) - topOf(b));
    return rows.map((r) => mathRead(r, "join")).join(n.big ? " " : "") + " ";
  }
  if (/\bvlist\b/.test(c) && !/\bvlist-[a-z]/.test(c)) {
    const rows = mathRows(n).sort((a, b) => topOf(a) - topOf(b));
    return rows.map((r) => mathRead(r, mode)).join(mode === "join" ? "" : " ");
  }
  const m = /\b(overline|underline|accent)\b/.test(c) ? "join" : /\b(mtable|op-limits)\b/.test(c) ? "split" : mode;
  let s = "", prev = null;
  for (const k of n.kids) {
    if (typeof k !== "string" && /\bmsupsub\b/.test(k.cls)) k.big = typeof prev === "object" && prev !== null && /\b(op-symbol|large-op)\b/.test(prev.cls);
    s += mathRead(k, m); prev = k;
  }
  return s;
}
const scoreText = (html) => htmlText(katexWords(html.replace(/<math\b[\s\S]*?<\/math>/g, " ").replace(/<span class="katex-error"[^>]*>[^<]*<\/span>/g, " ").replace(RED_CMD, " ")));
// the formulas drawn, of the formulas in the preview: a formula KaTeX couldn't parse (katex-error) or drew with a
// command in red is not drawn; null with none
const mathScore = (html) => {
  const parts = html.split('<span class="katex">').slice(1), red = parts.filter((p) => RED_OPEN.test(p.split('<span class="katex-error"')[0])).length;
  const bad = count(html, /class="katex-error"/g) + red, ok = parts.length - red;
  return ok + bad ? { score: ok / (ok + bad), drawn: ok, errors: bad } : { score: null, drawn: 0, errors: 0 };
};
function previewCounts(html) {
  return {
    // (the contents' own heading isn't a section: the toc block is left out)
    //  (a heading is an <h1>-<h6> or a run-in heading's span, render.mjs's sec- ids: amsart's \subsection and every
    //  \paragraph are run in)
    headings: OLD_HEADINGS ? count(html.replace(/<div class="toc"><h2>Contents<\/h2>/g, ""), /<h[1-4]\b(?![^>]*class="(bibhead|titleblock)")/g) : count(html.replace(/<div class="toc"><h2>Contents<\/h2>/g, ""), /<h[1-6]\b(?![^>]*class="(bibhead|titleblock)")/g) + count(html, /<span class="runin" id="sec-\d+"/g),
    displays: count(html, /class="dmath\b/g),
    // (an algorithm float's is its rule's block, engine/algorithms.mjs)
    captions: count(html, /class="caption\b|<div id="algorithm-\d+"/g),
    items: count(html, /<li\b(?![^>]*id="bib-)/g),
    frames: count(html, /<section [^>]*data-frame="/g),
    // (a picture is the tikz element itself; its nodes are tikz-n, not pictures)
    tikz: count(html, /class="tikz"/g),
    // (an image the CLI doesn't load is a placeholder, class imgph: counted as there, and apart, as "placeholders")
    graphics: count(html, /<img\b/g) + count(html, /class="imgph\b/g),
    placeholders: count(html, /class="imgph\b/g),
  };
}

// ---- a talk's repeated lines (the coordinator's ruling, 2026-12-22): a theme's headline and footline (title, author,
// date, section navigation, "3 / 20") are on every slide of the PDF. In a document with frames, a line on at least half
// its pages (the PDF's, a page without text counted too) or frames (the preview's) counts once, on each side, so a
// footline drawn on every frame isn't scored against us and one not drawn at all still costs once. Lines match with
// whitespace collapsed and the page's own number alike only where it is plainly that: a line that is the page's (frame's)
// number alone or after a separator ("Ann · 3"), or one that ends in it and the count of pages (frames), "3 / 20", and that is
// on no other page as it stands: a score "2/2" or a title "Case Study -- 2" on two slides is their text. Every other number
// is the line's own ("1.5 seconds", "Release v1.0", "Experiment 1 Results"), so values and titles never merge.
// Papers' running heads are scored as they are.
const oneLine = (l) => l.replace(/\s+/g, " ").trim();
const lineKey = (l, i, n, on) => {
  const t = oneLine(l), m = on.get(t) > 1 ? null : /^(|.*?[^\w.,-])(\d+)(?: ?(?:\/|of) ?(\d+))?$/.exec(t);
  return m && +m[2] === i + 1 && (m[3] ? +m[3] === n : /^$|[·•|–—] ?$/.test(m[1])) ? m[1] + "#" + (m[3] ? " / #" : "") : t;
};
export function dedupeRepeated(parts) {
  const n = parts.length, on = new Map(), c = new Map();
  if (n < 2) return parts.flat().join("\n");
  for (const p of parts) for (const t of new Set(p.map(oneLine))) on.set(t, (on.get(t) ?? 0) + 1);   // (how many pages have each line)
  parts.forEach((p, i) => { for (const k of new Set(p.map((l) => lineKey(l, i, n, on)).filter(Boolean))) c.set(k, (c.get(k) ?? 0) + 1); });
  // (on two pages at least, and on half of them: a line on one page of a two-page talk is that page's own)
  const rep = new Set([...c].filter(([, v]) => v >= 2 && v * 2 >= n).map(([k]) => k)), first = new Map(), out = [];
  // (every occurrence on the first page that has it is kept, two table rows alike there included; on later pages none)
  parts.forEach((p, i) => { for (const l of p) { const k = lineKey(l, i, n, on); if (rep.has(k)) { if (!first.has(k)) first.set(k, i); else if (first.get(k) !== i) continue; } out.push(l); } });
  return out.join("\n");
}
// (the PDF's pages, pdftotext's form feeds, each kept, a page without text too (the last form feed ends the last page);
//  the preview's frames, each <section data-frame> to its own </section>, its blocks as lines; what is between and
//  around them is scored too, outside the count)
const pdfPages = (t) => { const ps = t.split("\f"); if (ps.length > 1 && !ps[ps.length - 1].trim()) ps.pop(); return ps.map((p) => p.split("\n")); };
const BLOCK = /<(\/?)(div|p|li|h[1-6]|br|tr|section|header|footer|table|ul|ol|figure|figcaption)\b/gi;
export function frameSplit(html) {
  const frames = [], rest = [], re = /<(\/?)section\b[^>]*>/gi;
  let depth = 0, start = -1, last = 0, m;
  while ((m = re.exec(html))) {
    if (!m[1]) { if (depth === 0 && /data-frame="/.test(m[0])) { rest.push(html.slice(last, m.index)); start = m.index; } if (start >= 0) depth++; }
    else if (start >= 0 && --depth === 0) { frames.push(html.slice(start, re.lastIndex)); last = re.lastIndex; start = -1; }
  }
  rest.push(html.slice(start >= 0 ? start : last));
  return { frames, rest: rest.join("") };
}
const lines = (h) => scoreText(h.replace(BLOCK, "\n<$1$2")).split("\n");
const textOf = (d, html, pdfText) => {
  const talk = TALK_DEDUPE && (d.cls === "beamer" || /<section [^>]*data-frame="/.test(html));
  if (!talk) return [pdfText, scoreText(html)];
  const { frames, rest } = frameSplit(html);
  // (what the preview draws outside its frames is scored too: a frame's footnotes are set there, and text it shouldn't
  //  show counts against it. Not a heading there: a \section between frames is beamer's navigation, no slide's text, so
  //  it never stands in for a missing frame title. A preview without frames is scored whole, as a paper's)
  return [dedupeRepeated(pdfPages(pdfText)), frames.length ? dedupeRepeated(frames.map(lines)) + "\n" + scoreText(rest.replace(/<h([1-6])\b[^>]*>[\s\S]*?<\/h\1>/gi, " ")) : scoreText(html)];
};

// (a document scored: typeset, and no error before its scores: a rescore missing its saved text is out of the rates)
export const scored = (r) => !!r.tex?.pdf && !r.error;

// ---- a document's scores, from TeX's PDF text and image count, the preview's HTML and the source (r.renders and r.tex set)
function scoreDoc(r, d, fresh, html, pdfText, pdfImages) {
  if (!(r.renders && r.tex?.pdf)) { r.pass = false; return r; }
  const [refText, ourText] = textOf(d, html, pdfText);
  const c = compare(tokens(refText), tokens(ourText));
  r.math = mathScore(html);
  r.text = { dice: c.dice, recall: c.recall, precision: c.precision, missing: c.missing.slice(0, 8) };
  const s = sourceCounts(fresh, d.main), p = previewCounts(html);
  r.counts = { source: s, preview: p, pdf_images: pdfImages };
  const structParts = { headings: ratio(s.headings, p.headings), displays: ratio(s.displays, p.displays), captions: ratio(s.captions, p.captions), items: ratio(s.items, p.items) };
  if (d.cls === "beamer") structParts.frames = ratio(s.frames, p.frames);
  const visualParts = { tikz: ratio(s.tikz, p.tikz), graphics: ratio(Math.max(pdfImages ? Math.min(pdfImages, s.graphics || pdfImages) : 0, s.graphics), p.graphics) };
  r.struct = { score: mean(Object.values(structParts)), parts: structParts };
  r.visual = { score: mean(Object.values(visualParts)), parts: visualParts };
  r.pass = r.text.dice >= BAR.text && r.struct.score >= BAR.struct && r.visual.score >= BAR.visual;
  return r;
}

async function one(d) {
  const src = join(CACHE, d.dir ?? d.name.replace("/", "_") + /v\d+$/.exec(d.archive.url)[0]);
  const r = { id: d.id, name: d.name, field: d.field, cls: d.cls, tags: d.tags };
  // (the cached archive must be the pinned one: its sha256 against corpus-large.json's)
  const arch = [src + ".eprint", src + ".tar.gz", src + ".tgz"].find((f) => existsSync(f));
  // (only the archive is needed: it is unpacked fresh below, so an extracted folder in the cache isn't)
  if (!arch) return { ...r, error: "not in the cache (run corpus-build.mjs --restore)", pass: false };
  const got = createHash("sha256").update(readFileSync(arch)).digest("hex");
  if (got !== d.archive.sha256) return { ...r, error: `the cached archive's sha256 ${got.slice(0, 12)} isn't the pinned ${d.archive.sha256.slice(0, 12)}`, pass: false };
  const tmp = mkdtempSync(join(tmpdir(), "sb-score-"));
  try {
    // ---- the source scored is a fresh unpacking of the verified archive, not the cache's extracted folder
    const fresh = join(tmp, "src"), why = unpackArchive(arch, fresh);
    if (why) return { ...r, error: why, pass: false };
    // ---- TeX Live
    const tdir = join(tmp, "tex"); cpSync(fresh, tdir, { recursive: true });
    const cwd = join(tdir, dirname(d.main)), file = basename(d.main), pdf = file.replace(/\.tex$/i, ".pdf");
    // (only the output PDF a previous run left beside the main file; an asset of the same name elsewhere is kept)
    rmSync(join(cwd, pdf), { force: true });
    // (the archive's own files, themes in a subfolder too, found as a TeX distribution finds them: TEXINPUTS searches its root
    //  recursively, then the defaults. -norc: a third-party archive's latexmkrc is Perl, never run here (one sets
    //  --shell-escape); -pvc- as well, so continuous preview, which never exits, can't start)
    const tex = await run("latexmk", ["-norc", d.engine === "xelatex" ? "-xelatex" : "-pdf", "-pvc-", "-f", "-interaction=nonstopmode", "-file-line-error", file], cwd, TEX_S, { TEXINPUTS: tdir + "//:" });
    // (usable: a PDF made by this run, which didn't time out; a nonzero exit with a PDF is kept and counted apart)
    r.tex = { ms: tex.ms, rc: tex.rc, timeout: tex.timeout, pdf: !tex.timeout && existsSync(join(cwd, pdf)) };
    let pdfText = "", pdfImages = 0;
    if (r.tex.pdf) {
      pdfText = spawnSync("pdftotext", ["-enc", "UTF-8", pdf, "-"], { cwd, encoding: "utf8", maxBuffer: 256 << 20 }).stdout ?? "";
      // (kept beside the preview's HTML, so a run can be scored again without TeX)
      writeFileSync(join(OUT, "docs", d.id + ".pdf.txt"), pdfText);
      r.tex.pages = Number(/Pages:\s+(\d+)/.exec(spawnSync("pdfinfo", [pdf], { cwd, encoding: "utf8" }).stdout ?? "")?.[1] ?? 0);
      pdfImages = Math.max(0, (spawnSync("pdfimages", ["-list", pdf], { cwd, encoding: "utf8", maxBuffer: 64 << 20 }).stdout ?? "").split("\n").filter((l) => /^\s*\d+\s+\d+\s+image\b/.test(l)).length);
    }
    // ---- the preview
    const pdir = join(tmp, "sb"); cpSync(fresh, pdir, { recursive: true });
    const pcwd = join(pdir, dirname(d.main));
    const ren = await run(process.execPath, [CLI, "latex", "render", file, "-o", "sb-score.html"], pcwd, CLI_S);
    const html = existsSync(join(pcwd, "sb-score.html")) ? readFileSync(join(pcwd, "sb-score.html"), "utf8") : "";
    r.preview = { ms: ren.ms, rc: ren.rc, timeout: ren.timeout, bytes: html.length, message: ren.rc === 0 ? undefined : ren.out.trim().split("\n").slice(-3).join(" ").slice(0, 300) };
    const chk = await run(process.execPath, [CLI, "latex", "check", "--json", file], pcwd, CLI_S);
    const { problems, failed } = checkProblems(chk);
    if (failed) r.checkFailed = failed;
    r.problems = problems.map((p) => ({ kind: p.kind, name: String(p.name ?? "").slice(0, 80) }));
    writeFileSync(join(OUT, "docs", d.id + ".check.json"), chk.out);
    // ---- the scores
    r.renders = ren.rc === 0 && !ren.timeout && html.length > 0;
    scoreDoc(r, d, fresh, html, pdfText, pdfImages);
    writeFileSync(join(OUT, "docs", d.id + ".html"), html);
    return r;
  } catch (e) {
    return { ...r, error: String(e?.stack ?? e).slice(0, 400), pass: false };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

// check --json's problems; a run that failed, timed out, said ok:false or has no problems list is a failure, never "none"
function checkProblems(chk) {
  const fail = (why) => ({ problems: [], failed: `check --json: rc ${chk.rc}${chk.timeout ? ", timeout" : ""}, ${String(why).slice(0, 80)}` });
  // (check exits 1 with ok:false when it found an error, its problems listed: that's a result, not a failure)
  if (chk.timeout || (chk.rc !== 0 && chk.rc !== 1)) return fail("the run failed");
  let j;
  try { j = JSON.parse(chk.out.slice(chk.out.indexOf("{"))); } catch (e) { return fail(e.message); }
  const ps = Array.isArray(j?.problems) ? j.problems : Array.isArray(j?.check?.problems) ? j.check.problems : null;
  if (!ps) return fail("no problems list");
  // (the CLI's contract: exit 0 with ok true, or exit 1 with ok false and the problems that made it so; any other
  //  combination is an inconsistent answer, recorded as a failure)
  const ok = j?.ok ?? j?.check?.ok;
  if (chk.rc === 0 && ok === false) return fail("exit 0 with ok: false");
  if (chk.rc === 1 && (ok !== false || !ps.length)) return fail(ok !== false ? "exit 1 without ok: false" : "ok: false with no problems");
  return { problems: ps, failed: null };
}

// the pinned archive, unpacked as corpus-build.mjs does: an arXiv e-print is a gzipped tar or one gzipped .tex (main.tex);
// a talk's GitHub tarball has one top folder, stripped
function unpackArchive(arch, dir) {
  mkdirSync(dir, { recursive: true });
  const talk = !arch.endsWith(".eprint");
  const t = spawnSync("tar", ["-xzf", arch, "-C", dir, "--no-same-owner", "--no-same-permissions", ...(talk ? ["--strip-components=1"] : [])], { encoding: "utf8" });
  if (t.status === 0 && readdirSync(dir).length) return null;
  if (talk) return `the pinned archive didn't unpack: ${(t.stderr ?? "").trim().slice(0, 120)}`;
  let raw; try { raw = gunzipSync(readFileSync(arch)); } catch (e) { return `the pinned archive didn't unpack: ${e.message}`; }
  writeFileSync(join(dir, "main.tex"), raw);
  return null;
}

const med = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b), m = v.length >> 1; return v.length ? (v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2) : null; };

// ---- --self-test: the counting rules on small cases (the reviews on #17894)
if (process.argv.includes("--self-test")) {
  let n = 0; const fails = [], ok = (c, what, got) => { n++; if (!c) fails.push(what + " " + JSON.stringify(got)); };
  const d = mkdtempSync(join(tmpdir(), "sb-score-test-"));
  try {
    writeFileSync(join(d, "main.tex"), "\\documentclass{beamer}\\begin{document}\\frame{One}\\frame[t]{Two}\\begin{frame}Three\\end{frame}\n\\input{part}\n% \\section{Commented}\n\\verb|\\item| \\verb|\\includegraphics|\n\\end{document}\n");
    writeFileSync(join(d, "part.tex"), "\\section{Included}\n");
    writeFileSync(join(d, "other.tex"), "\\documentclass{article}\\begin{document}\\section{Unrelated}\\section{Two}\\end{document}\n");
    const sc = sourceCounts(d, "main.tex");
    ok(sc.frames === 3, "frames: command and environment forms", sc);
    ok(sc.headings === 1, "headings: the \\input file's, not a comment's or another document's", sc);
    ok(sc.items === 0 && sc.graphics === 0, "\\verb text isn't an item or a graphic", sc);
    // (Codex's round 2: an unbraced \input, a repeated one, a % inside \verb)
    writeFileSync(join(d, "f.tex"), "\\begin{filecontents*}{part.tex}\n\\section{Included}\n\\end{filecontents*}\n\\include{part}\n");
    ok(sourceCounts(d, "f.tex").headings === 1, "a filecontents body is written out, not typeset: counted once, where it's included", sourceCounts(d, "f.tex"));
    writeFileSync(join(d, "a.tex"), "\\documentclass{article}\\begin{document}Words.\n\\input part.tex\n\\input{part}\\input{part}\n\\verb|50%| \\section{Methods}\n\\end{document}\n");
    const sa = sourceCounts(d, "a.tex");
    ok(sa.headings === 4, "headings: unbraced and repeated inclusions, and a % inside \\verb isn't a comment", sa);
    // (the narrow on 5610fddb: a commented verbatim delimiter, a file written by filecontents and not there, a quoted name)
    writeFileSync(join(d, "c.tex"), "Words.\n% \\begin{verbatim}\n\\section{Results}\n% \\end{verbatim}\n\\input \"part.tex\"\n");
    ok(sourceCounts(d, "c.tex").headings === 2, "a commented \\begin{verbatim} opens nothing; a quoted \\input name is read", sourceCounts(d, "c.tex"));
    writeFileSync(join(d, "g.tex"), "\\begin{filecontents*}{gen.tex}\n\\section{Generated}\n\\end{filecontents*}\n\\input gen.tex\n% \\begin{filecontents}{gen2.tex}\n");
    ok(sourceCounts(d, "g.tex").headings === 1, "a file filecontents writes, not there before, is read from its body where it's included", sourceCounts(d, "g.tex"));
    // (the narrow on d40f389d: generated files named ./part or with a space before the brace, a % inside \verb in a
    //  generated body, a filecontents shown inside verbatim, [overwrite] over a file on disk, a braced quoted name)
    const hd = (name, src) => { writeFileSync(join(d, name), src); return sourceCounts(d, name).headings; };
    ok(hd("pt.tex", "\\part{Basics}\n\\paragraph{Details} text\n") === 2 && hd("ps.tex", "\\section{Intro}\n\\paragraph *{Details} text\n") === 2, "\\part counts, and a star after a space", 0);
    ok(hd("pp.tex", "\\section{A}\n\\paragraph{B} text\n\\subparagraph*{C} text\n\\paragraphmark{D}\n") === 3, "\\paragraph and \\subparagraph are headings too (the preview counts them run in); \\paragraphmark isn't", 0);
    ok(hd("g1.tex", "\\begin{filecontents*}{gen1.tex}\n\\section{A}\n\\end{filecontents*}\n\\input{./gen1}\n") === 1, "a generated file read as ./name", 0);
    ok(hd("g2.tex", "\\begin{filecontents*} {gen2.tex}\n\\section{A}\n\\end{filecontents*}\n\\input{gen2}\n") === 1, "filecontents with a space before its name", 0);
    ok(hd("g3.tex", "\\begin{filecontents*}{gen3.tex}\n\\verb|50%| \\section{Visible}\n\\end{filecontents*}\n\\input{gen3}\n") === 1, "a % inside \\verb in a generated body", 0);
    ok(hd("g4.tex", "\\begin{verbatim}\n\\begin{filecontents*}{gen4.tex}\nnothing\n\\end{filecontents*}\n\\end{verbatim}\n\\begin{filecontents*}{gen4.tex}\n\\section{Real}\n\\end{filecontents*}\n\\input{gen4}\n") === 1, "a filecontents example inside verbatim doesn't mask the real one", 0);
    writeFileSync(join(d, "gen5.tex"), "plain text\n");
    ok(hd("g5.tex", "\\begin{filecontents*}[overwrite]{gen5.tex}\n\\section{New}\n\\end{filecontents*}\n\\input{gen5}\n") === 1, "[overwrite] replaces the file on disk", 0);
    writeFileSync(join(d, "new part.tex"), "\\section{Included}\n");
    ok(hd("p1.tex", "Rates rose 50\\% \\section{After}\n") === 1, "an escaped \\% isn't a comment (the TESTS backlog)", 0);
    ok(hd("g6.tex", "\\input{\"new part.tex\"}\n") === 1, "a braced quoted name with a space", 0);
    // the pinned archive, unpacked fresh: a gzipped tar, one gzipped .tex, a talk's tarball with its top folder
    mkdirSync(join(d, "t", "top"), { recursive: true }); writeFileSync(join(d, "t", "top", "m.tex"), "x");
    spawnSync("tar", ["-czf", join(d, "x.eprint"), "-C", join(d, "t", "top"), "m.tex"]);
    spawnSync("tar", ["-czf", join(d, "x.tgz"), "-C", join(d, "t"), "top"]);
    writeFileSync(join(d, "y.eprint"), gzipSync("\\section{Pinned}"));
    ok(unpackArchive(join(d, "x.eprint"), join(d, "u1")) === null && existsSync(join(d, "u1", "m.tex")), "an e-print tar unpacks", readdirSync(join(d, "u1")));
    ok(unpackArchive(join(d, "x.tgz"), join(d, "u2")) === null && existsSync(join(d, "u2", "m.tex")), "a talk's tarball unpacks without its top folder", readdirSync(join(d, "u2")));
    ok(unpackArchive(join(d, "y.eprint"), join(d, "u3")) === null && readFileSync(join(d, "u3", "main.tex"), "utf8") === "\\section{Pinned}", "a gzipped .tex unpacks as main.tex", readdirSync(join(d, "u3")));
  } finally { rmSync(d, { recursive: true, force: true }); }
  // check --json: only a clean run with a problems list counts; anything else is a recorded failure
  const cp = (rc, out, timeout = false) => checkProblems({ rc, out, timeout });
  ok(!cp(0, '{"ok":true,"problems":[{"kind":"tikz","name":"x"}]}').failed && cp(0, '{"ok":true,"problems":[{"kind":"tikz","name":"x"}]}').problems.length === 1, "a problems list is read", cp(0, '{"problems":[1]}'));
  ok(!cp(0, '{"check":{"problems":[]}}').failed, "an empty nested problems list is clean", cp(0, '{"check":{"problems":[]}}'));
  ok(cp(1, '{"ok":false,"error":"check failed"}').failed, "ok:false with exit 1 and no problems list is a failure", cp(1, '{"ok":false}'));
  ok(cp(0, '{"ok":false,"problems":[]}').failed, "ok:false with no problems is a failure even with exit 0", 0);
  ok(cp(1, '{"ok":true,"problems":[{"kind":"mathcommand","name":"x"}]}').failed && cp(0, '{"ok":false,"problems":[{"kind":"nopkg","name":"x"}]}').failed, "an exit code that disagrees with ok is a failure (the narrow on d40f389d)", 0);
  ok(!cp(1, '{"ok":false,"problems":[{"kind":"nopkg","name":"x"}]}').failed && cp(1, '{"ok":false,"problems":[{"kind":"nopkg","name":"x"}]}').problems.length === 1, "exit 1 with ok:false and its problems is check's ordinary answer for an error: kept", 0);
  ok(cp(0, '{"ok":true,"diagnostics":[{"kind":"tikz"}]}').failed, "a renamed problems field is a failure", 0);
  ok(cp(0, "").failed && cp(0, '{"problems":[]}', true).failed && cp(2, '{"problems":[]}').failed, "no output, a timeout, a nonzero exit are failures", 0);
  ok(ratio(0, 0) === null && ratio(0, 2) === 0 && ratio(2, 1) === 0.5 && mean([null, 1, 0]) === 0.5, "a part with nothing to count on either side is left out of the mean", [ratio(0, 0), mean([null, 1, 0])]);
  const kx = '<p>Let <span class="katex"><span class="katex-mathml"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x</annotation></semantics></math></span><span class="katex-html">x</span></span> and <span class="katex-error" title="ParseError">\\foo{y}</span> hold.</p>';
  // (a formula's words as pdftotext reads the page, checked on KaTeX's own HTML: the narrow on #18179's first head)
  const katex = (await import("katex").catch(() => null))?.default;
  if (katex) {
    const bag = (t) => [...tokens(t).entries()].flatMap(([w, k]) => Array(k).fill(w)).sort().join(" ");
    for (const [tex, want, display] of [["u_\\varepsilon", "uε"], ["x_j+w_m", "xj wm"], ["\\mathrm{SL}_2", "sl2"], ["\\int_0^1 f(x)\\,dx", "1 dx 0", true], ["x_1^2", "x21"],
      ["\\sum_{\\substack{i=1\\\\j=2}} a", "1 2"], ["a^2b^2", "a2 b2"], ["\\overline{x}_j", "xj"], ["S\\!L_2", "sl2"], ["\\frac{dx}{dt}", "dx dt"], ["\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}", "1 0 0 1"]]) {
      const got = bag(scoreText(katex.renderToString(tex, { output: "htmlAndMathml", displayMode: !!display, throwOnError: false })));
      ok(got === bag(want), `formula words: ${tex} reads as "${want}"`, got);
    }
  } else console.error("(the formula-word rows need katex installed: skipped)");
  ok(scoreText(kx).split(/\s+/).filter(Boolean).join(" ") === "Let x and hold.", "scored text: a formula's MathML copy and a red formula's source left out", scoreText(kx));
  const kr = '<p>Price <span class="katex"><span class="katex-html"><span class="mord text" style="color:#cc0000;"><span class="mord" style="color:#cc0000;">\\mathdollar</span></span></span></span> today.</p>';
  for (const cls of ["mord mtight", "mord text mtight", "mord mathbf"]) { const k = '<span class="katex"><span class="katex-html"><span class="mfrac"><span class="' + cls + '" style="color:#cc0000;">\\mathdollar</span></span></span></span>'; ok(mathScore(k).score === 0 && !scoreText(k).includes("mathdollar"), "a red command inside a fraction, subscript or bold (" + cls + ") isn't drawn", mathScore(k)); }
  ok(mathScore(kr).score === 0 && mathScore(kr).errors === 1 && !scoreText(kr).includes("mathdollar"), "a formula with a command KaTeX drew in red isn't drawn, and its red text isn't scored", [mathScore(kr), scoreText(kr)]);
  ok(JSON.stringify(mathScore(kx)) === JSON.stringify({ score: 0.5, drawn: 1, errors: 1 }) && mathScore("<p>no math</p>").score === null, "math: formulas drawn of those in the preview", mathScore(kx));
  const pc = previewCounts('<div class="toc"><h2>Contents</h2></div><h2>Hello</h2><div class="tikz"><span class="tikz-n">A</span></div><span class="imgph">x</span>');
  ok(pc.headings === 1, "the contents heading isn't a section", pc);
  const rh = previewCounts('<h2 id="sec-1">One</h2><p><span class="runin" id="sec-2">1.1. Two.</span> text</p><p><span class="runin" id="sec-3">Three</span></p><h5 id="sec-4">Four</h5><span class="runin">x</span>');
  ok(rh.headings === 4, "run-in headings (amsart's \\subsection, \\paragraph) count, an <h5> too; a run-in span without a section id doesn't", rh);
  // (a talk's repeated lines: once on each side, page and frame numbers alike)
  const dd = dedupeRepeated([["Intro", "Ann Example · 1 / 3"], ["Middle", "Ann Example · 2 / 3", "Rare"], ["End", "Ann Example · 3 / 3"]]);
  ok(dd === "Intro\nAnn Example · 1 / 3\nMiddle\nRare\nEnd", "a line on at least half the pages counts once, its page number and the page count aside; a rarer line stays", dd);
  ok(dedupeRepeated([["x", "x"]]) === "x\nx" && dedupeRepeated([["a", "f"], ["b"], ["c"], ["d", "f"], ["e"]]) === "a\nf\nb\nc\nd\nf\ne", "one page, or a line on under half the pages: as it is", 0);
  const fh = '<section class="frame" data-frame="1"><h2>One</h2><div class="foot">Ann · 1</div></section><section class="frame" data-frame="2"><p>Two</p><div class="foot">Ann · 2</div></section>';
  const fp = frameSplit(fh).frames.map(lines).map((f) => f.map((l) => l.trim()).filter(Boolean));
  ok(JSON.stringify(fp) === JSON.stringify([["One", "Ann · 1"], ["Two", "Ann · 2"]]), "the preview's frames, each block a line", fp);
  ok(JSON.stringify(textOf({ cls: "beamer" }, fh, "One\nAnn · 1\n\fTwo\nAnn · 2\n").map((t) => t.split("\n").map((l) => l.trim()).filter(Boolean))) === JSON.stringify([["One", "Ann · 1", "Two"], ["One", "Ann · 1", "Two"]]), "a talk: the footline once on each side", textOf({ cls: "beamer" }, fh, "One\nAnn · 1\n\fTwo\nAnn · 2\n"));
  ok(textOf({ cls: "article" }, "<p>Head</p><p>x</p>", "Head\nx\n\fHead\ny\n")[0] === "Head\nx\n\fHead\ny\n", "a paper's running heads are scored as they are", 0);
  ok(JSON.stringify([...tokens("中文 abc")]) === JSON.stringify([["中", 1], ["文", 1], ["abc", 1]]), "CJK is a token per character (fidelity.mjs tokens())", [...tokens("中文 abc")]);
  // (Codex round 1 on #22057: each finding a row)
  // (a page without text still counts: "Learning goals" on 2 of 5 pages is under half, kept twice on both sides)
  const lg = textOf({ cls: "beamer" }, [1, 2, 3, 4, 5].map((k) => '<section data-frame="' + k + '"><p>' + (k === 1 || k === 4 ? "Learning goals" : k === 2 || k === 5 ? "" : "Body") + "</p></section>").join(""), "Learning goals\n\f\fBody\n\fLearning goals\n\f\f");
  ok(lg.every((t) => t.split("Learning goals").length === 3), "a talk's pages without text count: a line on 2 of 5 pages is kept on both sides", lg);
  // (a table's values on every page are the line's own, never merged as page numbers)
  const tv = dedupeRepeated([["Trial 21"], ["Trial 32"], ["Trial 48"], ["Trial 52"]]);
  ok(tv === "Trial 21\nTrial 32\nTrial 48\nTrial 52", "numbers other than the page's own and the page count keep their lines apart", tv);
  ok(dedupeRepeated([["x 3"], ["x 3"], ["x 3"]]) === "x 3", "a page count on every page is the footline's (three pages, '3')", 0);
  // (Codex on #23023: a number in a value, a version or a title is no page number, and two equal titles count once; the
  //  pass itself, for a preview with the line and without it)
  const talk = (f, drop) => { const [ref, our] = textOf({ cls: "beamer" }, f.map((ls, i) => '<section data-frame="' + (i + 1) + '">' + ls.filter((l) => l !== drop).map((l) => "<p>" + l + "</p>").join("") + "</section>").join(""), f.map((ls) => ls.join("\n") + "\n\f").join("")); return compare(tokens(ref), tokens(our)).dice; };
  for (const [f, drop] of [
    [[["Before", "Trial", "1.5 seconds"], ["After", "Trial", "2.5 seconds"]], "2.5 seconds"],
    [[["Release v1.0", "Start"], ["Release v2.0", "End"]], "Release v2.0"],
    [[["Experiment 1 Results", "Before"], ["Experiment 1 Results", "After treatment"]], "After treatment"],
    [[["Step 1", "Start"], ["Step 2", "End"]], "Step 2"],
  ]) ok(talk(f) === 1 && talk(f, drop) < BAR.text, "a talk without its line '" + drop + "' doesn't pass", [talk(f), talk(f, drop)]);
  // (a line alike on two pages is text, though on one of them it reads as that page's number: once, so what is lost beside it costs)
  ok(dedupeRepeated([["Pretest", "Score: 2/2"], ["Follow up", "Score: 2/2"]]) === "Pretest\nScore: 2/2\nFollow up", "a score on two slides, 2/2 on the second: once", 0);
  ok(dedupeRepeated([["Case Study – 2", "Baseline"], ["Case Study – 2", "Survival 95%"]]) === "Case Study – 2\nBaseline\nSurvival 95%", "a title on two slides ending in the second's number: once", 0);
  ok(dedupeRepeated([["Part 2 of 2", "Before"], ["Part 2 of 2", "Before", "After"]]) === "Part 2 of 2\nBefore\nAfter", "one frame's title on its two overlays: once", 0);
  ok(dedupeRepeated([["2", "a", "1"], ["b", "2"], ["c", "3"], ["d", "4"]]) === "2\na\n1\nb\nc\nd", "page numbers, one of them a line of another page's text", 0);
  ok(dedupeRepeated([["Experiment 1 Results", "a"], ["Experiment 1 Results", "b"]]) === "Experiment 1 Results\na\nb" && dedupeRepeated([["1"], ["2"], ["3"]]) === "1", "equal titles once; page numbers alone once", 0);
  // (between and around frames: scored, outside the count)
  const ib = frameSplit('<p>Before</p><section data-frame="1"><p>One</p></section><h2>Between</h2><section data-frame="2"><section><p>Two</p></section></section><p>After</p>');
  ok(ib.frames.length === 2 && /Before.*Between.*After/s.test(scoreText(ib.rest)) && /Two/.test(ib.frames[1]), "text between and around frames scored apart; a nested section stays in its frame", ib);
  ok(textOf({ cls: "beamer" }, "<p>Just text</p>", "Just text\n")[1].includes("Just text"), "a talk's preview without frames is scored whole", 0);
  const rs = previewCounts('<span class="runin" id="sec-note">x</span><span class="runin" id="sec-3">y</span>');
  ok(rs.headings === 1, "a run-in span counts only with a numbered section id", rs);
  // (#22137's witnesses: two rows of one table on one page of a two-page talk are that page's own, both kept; a heading
  //  between frames never stands in for a missing frame title; a document whose rescore lacks its text is out of the rates)
  ok(dedupeRepeated([["Trial 1 2", "Trial 2 1"], ["Conclusion and summary"]]) === "Trial 1 2\nTrial 2 1\nConclusion and summary", "a line on one page of two is the page's own, and a page's own rows are all kept", 0);
  const mt = (title) => textOf({ cls: "beamer" }, '<section data-frame="1"><p>Start</p></section><h2>Important intermediate results</h2><section data-frame="2">' + (title ? "<h2>Important intermediate results</h2>" : "") + "<p>Conclusion</p></section>", "Start\n\fImportant intermediate results\nConclusion\n\f")[1];
  ok(/Important/.test(mt(true)) && mt(true).split("Important").length === 2 && !/Important/.test(mt(false)), "a heading between a talk's frames counts neither twice nor in a missing title's place", [mt(true), mt(false)]);
  const fo = textOf({ cls: "beamer" }, '<section data-frame="1"><p>Start</p></section><h2>Part</h2><div class="footnotes"><div class="fn">Source note</div></div>', "Start\nSource note\n\f")[1];
  ok(/Source note/.test(fo) && !/Part/.test(fo), "a frame's footnotes, drawn after the frames, are scored; the heading there isn't", fo);
  ok(scored({ tex: { pdf: true } }) && !scored({ tex: { pdf: true }, error: "rescore: the run's saved HTML or PDF text is missing" }) && !scored({ tex: { pdf: false } }), "a document with an error is out of the rates' denominator", 0);
  ok(pc.tikz === 1, "a picture's node isn't a picture", pc);
  ok(pc.graphics === 1 && pc.placeholders === 1, "an image placeholder is a graphic, counted apart", pc);
  ok(med([0, 0, 1, 1]) === 0.5 && med([1, 2, 3]) === 2 && med([]) === null, "the median of an even group is its middle pair's mean", [med([0, 0, 1, 1]), med([1, 2, 3])]);
  console.log(fails.length ? "FAIL: " + fails.join("; ") : `ok: the scoreboard's counting rules, ${n} checks`);
  process.exit(fails.length ? 1 : 0);
}

// ---- the pool
mkdirSync(join(OUT, "docs"), { recursive: true });
const results = []; let next = 0;
// (a rescore keeps the run's own provenance (its preview commit, TeX, machine); the scorer that rescored it is said apart)
let savedHost = null;
const t0 = Date.now();
// (a run's results are never overwritten: an --out that already holds a scoreboard, or the rescored run's own folder, is
//  refused; --force replaces one deliberately)
if (existsSync(join(OUT, "scoreboard.json")) && !process.argv.includes("--force")) { console.error(`${OUT} already holds a scoreboard.json: choose another --out (or --force)`); process.exit(2); }
if (RESCORE && resolve(RESCORE) === resolve(OUT)) { console.error("--rescore: --out must be another folder than the run scored again"); process.exit(2); }
if (RESCORE) {
  // (each saved document scored again: TeX's PDF text and the preview's HTML as saved, the source from the cached
  //  archive, verified against its pin as in a run)
  const run = JSON.parse(readFileSync(join(RESCORE, "scoreboard.json"), "utf8")), saved = run.results;
  savedHost = run.host;
  for (const old of saved) {
    const d = DOCS.find((x) => x.id === old.id); if (!d) continue;
    const r = Object.fromEntries(Object.entries(old).filter(([k]) => ["id", "name", "field", "cls", "tags", "tex", "preview", "problems", "checkFailed", "renders", "error"].includes(k)));
    if (r.error || !r.renders || !r.tex?.pdf) { results.push({ ...r, pass: false }); continue; }
    const src = join(CACHE, d.dir ?? d.name.replace("/", "_") + /v\d+$/.exec(d.archive.url)[0]);
    const arch = [src + ".eprint", src + ".tar.gz", src + ".tgz"].find((f) => existsSync(f));
    if (!arch || createHash("sha256").update(readFileSync(arch)).digest("hex") !== d.archive.sha256) { results.push({ ...r, error: "rescore: the pinned archive isn't in the cache", pass: false }); continue; }
    const tmp = mkdtempSync(join(tmpdir(), "sb-rescore-"));
    try {
      const fresh = join(tmp, "src"), why = unpackArchive(arch, fresh);
      if (why) { results.push({ ...r, error: why, pass: false }); continue; }
      const hp = join(RESCORE, "docs", d.id + ".html"), tp = join(RESCORE, "docs", d.id + ".pdf.txt");
      if (!existsSync(hp) || !existsSync(tp)) { results.push({ ...r, error: "rescore: the run's saved HTML or PDF text is missing", pass: false }); continue; }
      const html = readFileSync(hp, "utf8"), pdfText = readFileSync(tp, "utf8");
      results.push(scoreDoc(r, d, fresh, html, pdfText, old.counts?.pdf_images ?? 0));
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
} else await Promise.all(Array.from({ length: Math.min(JOBS, DOCS.length) }, async () => {
  while (next < DOCS.length) {
    const d = DOCS[next++];
    const r = await one(d);
    results.push(r);
    console.error(`${String(results.length).padStart(3)}/${DOCS.length} ${d.id} ${d.name} ${r.pass ? "PASS" : "fail"}${r.renders === false ? " (no render)" : ""} text ${r.text?.dice?.toFixed(2) ?? "-"} struct ${r.struct?.score?.toFixed(2) ?? "-"} visual ${r.visual?.score?.toFixed(2) ?? "-"}`);
  }
}));
results.sort((a, b) => a.id.localeCompare(b.id));
const host = { cpus: cpus().length, cpu: cpus()[0]?.model, node: process.version, tex: spawnSync("pdflatex", ["--version"], { encoding: "utf8" }).stdout?.split("\n")[0], commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout?.trim() };
if (savedHost) Object.assign(host, savedHost, { rescoredBy: host.commit });
writeFileSync(join(OUT, "scoreboard.json"), JSON.stringify({ started: new Date(t0).toISOString(), minutes: (Date.now() - t0) / 60000, host, bar: BAR, results }, null, 1) + "\n");

// ---- the scoreboard
const typeset = results.filter(scored);
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "-");
const f2 = (x) => (x == null ? "-" : x.toFixed(2));
const line = (label, rs) => `| ${label} | ${rs.length} | ${pct(rs.filter((r) => r.pass).length, rs.length)} | ${pct(rs.filter((r) => r.renders).length, rs.length)} | ${f2(med(rs.map((r) => r.text?.dice)))} | ${f2(med(rs.map((r) => r.struct?.score)))} | ${f2(med(rs.map((r) => r.visual?.score)))} | ${f2(med(rs.map((r) => r.math?.score)))} | ${rs.reduce((n, r) => n + (r.math?.errors ?? 0), 0)} |`;
const groups = (k) => [...new Set(typeset.map(k))].sort().map((g) => line(g, typeset.filter((r) => k(r) === g)));
const md = [
  `# LaTeX preview scoreboard (${new Date(t0).toISOString().slice(0, 10)})`, "",
  `${DOCS.length} documents; TeX Live typeset ${typeset.length} (the others are left out of the rates: ${results.filter((r) => r.tex?.timeout).length} timed out, ${results.filter((r) => r.error).length} not run (${[...new Set(results.filter((r) => r.error).map((r) => r.error.split(":")[0]))].join("; ") || "none"})); ${typeset.filter((r) => r.tex.rc !== 0).length} of the typeset ones with a nonzero TeX exit. Commit ${host.commit?.slice(0, 10)}, ${host.tex}${host.rescoredBy ? `; scored again by scoreboard.mjs at ${host.rescoredBy.slice(0, 10)}` : ""}.`,
  `A document passes when the preview renders, text Dice >= ${BAR.text}, structure >= ${BAR.struct} and visual >= ${BAR.visual}. Medians below; math is the formulas drawn of those in the preview (a red KaTeX error is one not drawn; reported, not part of the pass), and red is their total count. Text leaves out KaTeX's MathML copy and a red formula's source.`, "",
  "| group | docs | pass | renders | text | struct | visual | math | red |", "|---|---|---|---|---|---|---|---|---|",
  line("**all**", typeset), ...groups((r) => r.field), ...["beamer", "tikz", "pgfplots", "xelatex"].map((t) => line("tag: " + t, typeset.filter((r) => r.tags?.includes(t)))), "",
  "## Every document", "", "| id | arXiv | field | class | pass | renders | text | struct | visual | math | problems |", "|---|---|---|---|---|---|---|---|---|---|---|",
  ...results.map((r) => `| ${r.id} | ${r.name} | ${r.field} | ${r.cls} | ${r.pass ? "yes" : "no"} | ${r.tex?.pdf ? (r.renders ? "yes" : "**no**") : "(TeX failed)"} | ${f2(r.text?.dice)} | ${f2(r.struct?.score)} | ${f2(r.visual?.score)} | ${f2(r.math?.score)} | ${r.problems?.length ?? "-"} |`),
];
writeFileSync(join(OUT, "scoreboard.md"), md.join("\n") + "\n");

// ---- the clusters: what the failing documents have in common
const fails = typeset.filter((r) => !r.pass);
const cl = new Map();
const add = (key, r, note) => { const c = cl.get(key) ?? { docs: new Set(), notes: [] }; c.docs.add(r.id); if (note && c.notes.length < 4) c.notes.push(`${r.id}: ${note}`); cl.set(key, c); };
for (const r of fails) {
  if (r.checkFailed) add("check failed", r, r.checkFailed);
  if (!r.renders) add("render failure: " + (r.preview?.timeout ? "timeout" : (r.preview?.message ?? r.error ?? "?").replace(/\d+/g, "N").slice(0, 80)), r);
  for (const p of r.problems ?? []) add(`${p.kind}: ${p.kind === "math" ? "(KaTeX)" : p.name}`, r, p.kind === "math" ? p.name.slice(0, 60) : null);
  if (r.text && r.text.dice < BAR.text) add("text below bar", r, `dice ${f2(r.text.dice)}, missing ${r.text.missing.slice(0, 5).map(([w]) => w).join(" ")}`);
  for (const [k, v] of Object.entries(r.struct?.parts ?? {})) if (v !== null && v < BAR.struct) add("struct: " + k, r, `${r.counts.source[k]} in the source, ${r.counts.preview[k]} in the preview`);
  for (const [k, v] of Object.entries(r.visual?.parts ?? {})) if (v !== null && v < BAR.visual) add("visual: " + k, r, `${k === "graphics" ? r.counts.source.graphics + " graphics (" + r.counts.pdf_images + " PDF images)" : r.counts.source.tikz + " pictures"}, ${r.counts.preview[k]} in the preview`);
}
const sorted = [...cl.entries()].sort((a, b) => b[1].docs.size - a[1].docs.size);
const cmd = [`# Failure clusters (${new Date(t0).toISOString().slice(0, 10)})`, "", `${fails.length} of ${typeset.length} typeset documents fail. Each cluster: how many failing documents have it, and a few examples. A document is in several.`, "",
  "| cluster | failing docs | examples |", "|---|---|---|",
  ...sorted.map(([k, c]) => `| ${k.replace(/\|/g, "\\|")} | ${c.docs.size} | ${(c.notes.length ? c.notes : [...c.docs].slice(0, 4)).join("; ").replace(/\|/g, "\\|")} |`)];
writeFileSync(join(OUT, "clusters.md"), cmd.join("\n") + "\n");
console.log(`${typeset.length} typeset, ${typeset.filter((r) => r.pass).length} pass (${pct(typeset.filter((r) => r.pass).length, typeset.length)}), ${typeset.filter((r) => r.renders).length} render; ${((Date.now() - t0) / 60000).toFixed(1)} min. ${OUT}`);
