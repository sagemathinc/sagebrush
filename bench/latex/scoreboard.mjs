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
import { basename, dirname, join } from "node:path";
import { tokens, compare, htmlText } from "./fidelity.mjs";

const here = new URL(".", import.meta.url).pathname, root = join(here, "..", "..");
const arg = (name, dflt) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : dflt; };
const CORPUS = JSON.parse(readFileSync(join(here, arg("corpus", "corpus-large.json")), "utf8")).docs;
const want = arg("docs", null)?.split(",");
const DOCS = want ? CORPUS.filter((d) => want.includes(d.id)) : CORPUS;
const CACHE = arg("cache", join(here, "corpus-cache", "arxiv"));
const OUT = arg("out", join(here, "results", new Date().toISOString().slice(0, 10) + "-scoreboard"));
const JOBS = Number(arg("jobs", String(Math.max(1, Math.floor(cpus().length * 0.75)))));
const CLI = process.env.CLI ?? join(root, "build", "cli", "pyjs.cjs");
const TEX_S = Number(process.env.SCOREBOARD_TEX_S ?? 300), CLI_S = Number(process.env.SCOREBOARD_CLI_S ?? 120);
const BAR = { text: 0.85, struct: 0.9, visual: 0.8 };

const run = (cmd, args, cwd, secs) => new Promise((res) => {
  const t = Date.now(), p = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"], detached: true });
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
// the main file's folder), with comments, \verb and verbatim environments dropped; a folder's other examples aren't read
const clean = (t) => t.replace(/(^|[^\\])((?:\\\\)*)%.*$/gm, "$1$2").replace(/\\begin\{(verbatim|lstlisting|minted|Verbatim)\*?\}[\s\S]*?\\end\{\1\*?\}/g, " ").replace(/\\verb\*?(.)[^\n]*?\1/g, " ");
function sourceText(dir, main) {
  const base = join(dir, dirname(main)), seen = new Set();
  const read = (rel, depth) => {
    const f = [rel, rel + ".tex"].map((x) => join(base, x)).find((x) => existsSync(x) && statSync(x).isFile());
    if (!f || seen.has(f) || depth > 12) return "";
    seen.add(f);
    return clean(readFileSync(f, "utf8")).replace(/\\(?:input|include|subfile)\s*\{([^}]+)\}/g, (m, x) => "\n" + read(x.trim(), depth + 1) + "\n");
  };
  return read(basename(main), 0);
}
function sourceCounts(dir, main) {
  const t = sourceText(dir, main);
  return {
    headings: count(t, /\\(chapter|section|subsection|subsubsection)\*?\s*(\[[^\]]*\])?\s*\{/g),
    displays: count(t, /\\begin\{(equation|align|gather|multline|eqnarray|displaymath|flalign|alignat)\*?\}/g) + count(t, /(^|[^\\])\\\[/g) + Math.floor(count(t, /\$\$/g) / 2),
    captions: count(t, /\\caption\s*(\[[^\]]*\])?\s*\{/g),
    items: count(t, /\\item\b/g),
    frames: count(t, /\\begin\{frame\}/g) + count(t, /\\frame(?![A-Za-z])\s*(<[^>]*>)?\s*(\[[^\]]*\]\s*)*\{/g),
    tikz: count(t, /\\begin\{tikzpicture\}/g) + count(t, /\\tikz\b(?!set|style|library)/g),
    graphics: count(t, /\\includegraphics\b/g),
  };
}
function previewCounts(html) {
  return {
    // (the contents' own heading isn't a section: the toc block is left out)
    headings: count(html.replace(/<div class="toc"><h2>Contents<\/h2>/g, ""), /<h[1-4]\b(?![^>]*class="(bibhead|titleblock)")/g),
    displays: count(html, /class="dmath\b/g),
    captions: count(html, /class="caption\b/g),
    items: count(html, /<li\b(?![^>]*id="bib-)/g),
    frames: count(html, /<section [^>]*data-frame="/g),
    // (a picture is the tikz element itself; its nodes are tikz-n, not pictures)
    tikz: count(html, /class="tikz"/g),
    // (an image the CLI doesn't load is a placeholder, class imgph: counted as there, and apart, as "placeholders")
    graphics: count(html, /<img\b/g) + count(html, /class="imgph\b/g),
    placeholders: count(html, /class="imgph\b/g),
  };
}

async function one(d) {
  const src = join(CACHE, d.dir ?? d.name.replace("/", "_") + /v\d+$/.exec(d.archive.url)[0]);
  const r = { id: d.id, name: d.name, field: d.field, cls: d.cls, tags: d.tags };
  if (!existsSync(src)) return { ...r, error: "not in the cache (run corpus-build.mjs)", pass: false };
  // (the cached archive must be the pinned one: its sha256 against corpus-large.json's)
  const arch = [src + ".eprint", src + ".tar.gz", src + ".tgz"].find((f) => existsSync(f));
  if (!arch) return { ...r, error: "the cached archive is missing, so its pin can't be checked", pass: false };
  const got = createHash("sha256").update(readFileSync(arch)).digest("hex");
  if (got !== d.archive.sha256) return { ...r, error: `the cached archive's sha256 ${got.slice(0, 12)} isn't the pinned ${d.archive.sha256.slice(0, 12)}`, pass: false };
  const tmp = mkdtempSync(join(tmpdir(), "sb-score-"));
  try {
    // ---- TeX Live
    const tdir = join(tmp, "tex"); cpSync(src, tdir, { recursive: true });
    const cwd = join(tdir, dirname(d.main)), file = basename(d.main), pdf = file.replace(/\.tex$/i, ".pdf");
    for (const f of files(tdir)) if (/\.pdf$/i.test(f) && basename(f) === pdf) rmSync(join(tdir, f));
    const tex = await run("latexmk", [d.engine === "xelatex" ? "-xelatex" : "-pdf", "-f", "-interaction=nonstopmode", "-file-line-error", file], cwd, TEX_S);
    // (usable: a PDF made by this run, which didn't time out; a nonzero exit with a PDF is kept and counted apart)
    r.tex = { ms: tex.ms, rc: tex.rc, timeout: tex.timeout, pdf: !tex.timeout && existsSync(join(cwd, pdf)) };
    let pdfText = "", pdfImages = 0;
    if (r.tex.pdf) {
      pdfText = spawnSync("pdftotext", ["-enc", "UTF-8", pdf, "-"], { cwd, encoding: "utf8", maxBuffer: 256 << 20 }).stdout ?? "";
      r.tex.pages = Number(/Pages:\s+(\d+)/.exec(spawnSync("pdfinfo", [pdf], { cwd, encoding: "utf8" }).stdout ?? "")?.[1] ?? 0);
      pdfImages = Math.max(0, (spawnSync("pdfimages", ["-list", pdf], { cwd, encoding: "utf8", maxBuffer: 64 << 20 }).stdout ?? "").split("\n").filter((l) => /^\s*\d+\s+\d+\s+image\b/.test(l)).length);
    }
    // ---- the preview
    const pdir = join(tmp, "sb"); cpSync(src, pdir, { recursive: true });
    const pcwd = join(pdir, dirname(d.main));
    const ren = await run(process.execPath, [CLI, "latex", "render", file, "-o", "sb-score.html"], pcwd, CLI_S);
    const html = existsSync(join(pcwd, "sb-score.html")) ? readFileSync(join(pcwd, "sb-score.html"), "utf8") : "";
    r.preview = { ms: ren.ms, rc: ren.rc, timeout: ren.timeout, bytes: html.length, message: ren.rc === 0 ? undefined : ren.out.trim().split("\n").slice(-3).join(" ").slice(0, 300) };
    const chk = await run(process.execPath, [CLI, "latex", "check", "--json", file], pcwd, CLI_S);
    let problems = [];
    try { const j = JSON.parse(chk.out.slice(chk.out.indexOf("{"))); problems = j.problems ?? j.check?.problems ?? []; if (!Array.isArray(problems)) throw new Error("no problems list"); }
    catch (e) { r.checkFailed = `check --json: rc ${chk.rc}${chk.timeout ? ", timeout" : ""}, ${String(e.message).slice(0, 80)}`; problems = []; }
    r.problems = problems.map((p) => ({ kind: p.kind, name: String(p.name ?? "").slice(0, 80) }));
    writeFileSync(join(OUT, "docs", d.id + ".check.json"), chk.out);
    // ---- the scores
    r.renders = ren.rc === 0 && !ren.timeout && html.length > 0;
    if (r.renders && r.tex.pdf) {
      const c = compare(tokens(pdfText), tokens(htmlText(html)));
      r.text = { dice: c.dice, recall: c.recall, precision: c.precision, missing: c.missing.slice(0, 8) };
      const s = sourceCounts(src, d.main), p = previewCounts(html);
      r.counts = { source: s, preview: p, pdf_images: pdfImages };
      const structParts = { headings: ratio(s.headings, p.headings), displays: ratio(s.displays, p.displays), captions: ratio(s.captions, p.captions), items: ratio(s.items, p.items) };
      if (d.cls === "beamer") structParts.frames = ratio(s.frames, p.frames);
      const visualParts = { tikz: ratio(s.tikz, p.tikz), graphics: ratio(Math.max(pdfImages ? Math.min(pdfImages, s.graphics || pdfImages) : 0, s.graphics), p.graphics) };
      r.struct = { score: mean(Object.values(structParts)), parts: structParts };
      r.visual = { score: mean(Object.values(visualParts)), parts: visualParts };
      r.pass = r.text.dice >= BAR.text && r.struct.score >= BAR.struct && r.visual.score >= BAR.visual;
    } else r.pass = false;
    writeFileSync(join(OUT, "docs", d.id + ".html"), html);
    return r;
  } catch (e) {
    return { ...r, error: String(e?.stack ?? e).slice(0, 400), pass: false };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

const med = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b), m = v.length >> 1; return v.length ? (v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2) : null; };

// ---- --self-test: the counting rules on small cases (Codex's round 1 on #17894)
if (process.argv.includes("--self-test")) {
  const fails = [], ok = (c, what, got) => { if (!c) fails.push(what + " " + JSON.stringify(got)); };
  const d = mkdtempSync(join(tmpdir(), "sb-score-test-"));
  try {
    writeFileSync(join(d, "main.tex"), "\\documentclass{beamer}\\begin{document}\\frame{One}\\frame[t]{Two}\\begin{frame}Three\\end{frame}\n\\input{part}\n% \\section{Commented}\n\\verb|\\item| \\verb|\\includegraphics|\n\\end{document}\n");
    writeFileSync(join(d, "part.tex"), "\\section{Included}\n");
    writeFileSync(join(d, "other.tex"), "\\documentclass{article}\\begin{document}\\section{Unrelated}\\section{Two}\\end{document}\n");
    const sc = sourceCounts(d, "main.tex");
    ok(sc.frames === 3, "frames: command and environment forms", sc);
    ok(sc.headings === 1, "headings: the \\input file's, not a comment's or another document's", sc);
    ok(sc.items === 0 && sc.graphics === 0, "\\verb text isn't an item or a graphic", sc);
  } finally { rmSync(d, { recursive: true, force: true }); }
  const pc = previewCounts('<div class="toc"><h2>Contents</h2></div><h2>Hello</h2><div class="tikz"><span class="tikz-n">A</span></div><span class="imgph">x</span>');
  ok(pc.headings === 1, "the contents heading isn't a section", pc);
  ok(pc.tikz === 1, "a picture's node isn't a picture", pc);
  ok(pc.graphics === 1 && pc.placeholders === 1, "an image placeholder is a graphic, counted apart", pc);
  ok(med([0, 0, 1, 1]) === 0.5 && med([1, 2, 3]) === 2 && med([]) === null, "the median of an even group is its middle pair's mean", [med([0, 0, 1, 1]), med([1, 2, 3])]);
  console.log(fails.length ? "FAIL: " + fails.join("; ") : "ok: the scoreboard's counting rules, 8 checks");
  process.exit(fails.length ? 1 : 0);
}

// ---- the pool
mkdirSync(join(OUT, "docs"), { recursive: true });
const results = []; let next = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: Math.min(JOBS, DOCS.length) }, async () => {
  while (next < DOCS.length) {
    const d = DOCS[next++];
    const r = await one(d);
    results.push(r);
    console.error(`${String(results.length).padStart(3)}/${DOCS.length} ${d.id} ${d.name} ${r.pass ? "PASS" : "fail"}${r.renders === false ? " (no render)" : ""} text ${r.text?.dice?.toFixed(2) ?? "-"} struct ${r.struct?.score?.toFixed(2) ?? "-"} visual ${r.visual?.score?.toFixed(2) ?? "-"}`);
  }
}));
results.sort((a, b) => a.id.localeCompare(b.id));
const host = { cpus: cpus().length, cpu: cpus()[0]?.model, node: process.version, tex: spawnSync("pdflatex", ["--version"], { encoding: "utf8" }).stdout?.split("\n")[0], commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout?.trim() };
writeFileSync(join(OUT, "scoreboard.json"), JSON.stringify({ started: new Date(t0).toISOString(), minutes: (Date.now() - t0) / 60000, host, bar: BAR, results }, null, 1) + "\n");

// ---- the scoreboard
const typeset = results.filter((r) => r.tex?.pdf);
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "-");
const f2 = (x) => (x == null ? "-" : x.toFixed(2));
const line = (label, rs) => `| ${label} | ${rs.length} | ${pct(rs.filter((r) => r.pass).length, rs.length)} | ${pct(rs.filter((r) => r.renders).length, rs.length)} | ${f2(med(rs.map((r) => r.text?.dice)))} | ${f2(med(rs.map((r) => r.struct?.score)))} | ${f2(med(rs.map((r) => r.visual?.score)))} |`;
const groups = (k) => [...new Set(typeset.map(k))].sort().map((g) => line(g, typeset.filter((r) => k(r) === g)));
const md = [
  `# LaTeX preview scoreboard (${new Date(t0).toISOString().slice(0, 10)})`, "",
  `${DOCS.length} documents; TeX Live typeset ${typeset.length} (the others are left out of the rates: ${results.filter((r) => r.tex?.timeout).length} timed out, ${results.filter((r) => r.error).length} not run (${[...new Set(results.filter((r) => r.error).map((r) => r.error.split(":")[0]))].join("; ") || "none"})); ${typeset.filter((r) => r.tex.rc !== 0).length} of the typeset ones with a nonzero TeX exit. Commit ${host.commit?.slice(0, 10)}, ${host.tex}.`,
  `A document passes when the preview renders, text Dice >= ${BAR.text}, structure >= ${BAR.struct} and visual >= ${BAR.visual}. Medians below.`, "",
  "| group | docs | pass | renders | text | struct | visual |", "|---|---|---|---|---|---|---|",
  line("**all**", typeset), ...groups((r) => r.field), ...["beamer", "tikz", "pgfplots", "xelatex"].map((t) => line("tag: " + t, typeset.filter((r) => r.tags?.includes(t)))), "",
  "## Every document", "", "| id | arXiv | field | class | pass | renders | text | struct | visual | problems |", "|---|---|---|---|---|---|---|---|---|---|",
  ...results.map((r) => `| ${r.id} | ${r.name} | ${r.field} | ${r.cls} | ${r.pass ? "yes" : "no"} | ${r.tex?.pdf ? (r.renders ? "yes" : "**no**") : "(TeX failed)"} | ${f2(r.text?.dice)} | ${f2(r.struct?.score)} | ${f2(r.visual?.score)} | ${r.problems?.length ?? "-"} |`),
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
