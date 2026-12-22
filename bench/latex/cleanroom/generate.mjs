#!/usr/bin/env node
// The clean-room corpus's expected outputs, made by running TeX Live on cases.mjs's inputs (never written by hand,
// never read from TeX Live's sources): latex + dvisvgm for the TikZ plots' paths, latex for \foreach's values, bibtex
// with the plain style for the .bbl files. Writes expected/ and the versions used.
//   node bench/latex/cleanroom/generate.mjs        (needs latex, dvisvgm and bibtex on PATH)
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BIB, DIMENS, DIMEN_TEXT, FOREACH, PLOTS } from "./cases.mjs";

const here = fileURLToPath(new URL(".", import.meta.url)), out = join(here, "expected");
const parent = process.env.TMPDIR || "/tmp";
const tmp = mkdtempSync(join(parent, "sb-cleanroom-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
if (!tmp.startsWith(parent + "/sb-cleanroom-")) throw new Error("unexpected temp dir " + tmp);
// (each run bounded: a case TeX Live never finishes fails the run, not the machine)
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 180000, killSignal: "SIGKILL" });
mkdirSync(join(out, "bibtex"), { recursive: true });
const BP_TO_PT = 72.27 / 72, r4 = (v) => Math.round(v * 1e4) / 1e4;

// ---- TikZ: one picture a page, a 1pt square at the origin first; each later path as segments, in pt, y up
{
  const dir = join(tmp, "tikz"); mkdirSync(dir);
  const pages = PLOTS.map((p) => `\\begin{tikzpicture}\n\\fill (0,0) rectangle (1pt,1pt);\n${p.body}\n\\end{tikzpicture}`);
  writeFileSync(join(dir, "plots.tex"), "\\documentclass{article}\n\\usepackage{tikz}\n\\pagestyle{empty}\n\\begin{document}\n" + pages.join("\n\\newpage\n") + "\n\\end{document}\n");
  run("latex", ["-interaction=nonstopmode", "-halt-on-error", "plots.tex"], dir);
  run("dvisvgm", ["--page=1-", "--no-fonts", "--precision=8", "--optimize=none", "-o", "p-%3p.svg", "plots.dvi"], dir);
  const res = {};
  PLOTS.forEach((p, i) => {
    const svg = readFileSync(join(dir, `p-${String(i + 1).padStart(3, "0")}.svg`), "utf8");
    const ds = [...svg.matchAll(/<path d='([^']*)'/g)].map((m) => m[1]);
    for (const d of ds) if (/[^MLCHVSZ\d\s.,eE+-]/.test(d)) throw new Error(`plot ${p.id}: a path command this reader doesn't know: ${d}`);
    const ref = /^M([-\d.]+) ([-\d.]+)/.exec(ds[0]);
    const x0 = +ref[1], y0 = +ref[2];
    const pt = (x, y) => [r4((x - x0) * BP_TO_PT), r4((y0 - y) * BP_TO_PT)];
    res[p.id] = { source: p.body, paths: ds.slice(1).map((d) => {
      const segs = []; let cx = 0, cy = 0;
      // (dvisvgm writes S for a curve whose first control point reflects the last one's second: written out as C)
      let lastC2 = null;
      for (const m of d.matchAll(/([MLCHVSZ])([^MLCHVSZ]*)/g)) {
        // (numbers as dvisvgm writes them: a minus sign may follow a number with no space)
        const n = (m[2].match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
        if (m[1] === "M" || m[1] === "L") { [cx, cy] = n; segs.push([m[1], ...pt(cx, cy)]); }
        else if (m[1] === "H") { cx = n[0]; segs.push(["L", ...pt(cx, cy)]); }
        else if (m[1] === "V") { cy = n[0]; segs.push(["L", ...pt(cx, cy)]); }
        else if (m[1] === "C") { segs.push(["C", ...pt(n[0], n[1]), ...pt(n[2], n[3]), ...pt(n[4], n[5])]); lastC2 = [n[2], n[3]]; [cx, cy] = [n[4], n[5]]; }
        else if (m[1] === "S") {
          const c1 = lastC2 ? [2 * cx - lastC2[0], 2 * cy - lastC2[1]] : [cx, cy];
          segs.push(["C", ...pt(c1[0], c1[1]), ...pt(n[0], n[1]), ...pt(n[2], n[3])]); lastC2 = [n[0], n[1]]; [cx, cy] = [n[2], n[3]];
        }
        else segs.push(["Z"]);
        if (m[1] !== "C" && m[1] !== "S") lastC2 = null;
      }
      return segs;
    }) };
  });
  writeFileSync(join(out, "tikz-plots.json"), JSON.stringify({ units: "pt, y up, from the picture's origin", cases: res }, null, 1) + "\n");
}

// ---- \foreach: each case's values, written one a line as \foreach gives them
{
  const dir = join(tmp, "foreach"); mkdirSync(dir);
  const body = FOREACH.map(([id, list]) => `\\immediate\\write\\fe{BEGIN ${id}}\\foreach \\x in {${list}} {\\immediate\\write\\fe{V \\x}}\\immediate\\write\\fe{END ${id}}`).join("\n");
  writeFileSync(join(dir, "fe.tex"), "\\documentclass{article}\n\\usepackage{tikz}\n\\newwrite\\fe\\immediate\\openout\\fe=fe.out\n\\begin{document}\n" + body + "\n\\immediate\\closeout\\fe\nx\n\\end{document}\n");
  run("latex", ["-interaction=nonstopmode", "-halt-on-error", "fe.tex"], dir);
  const res = {}; let cur = null;
  for (const line of readFileSync(join(dir, "fe.out"), "utf8").split("\n")) {
    if (line.startsWith("BEGIN ")) { cur = line.slice(6); res[cur] = { list: FOREACH.find(([id]) => id === cur)[1], values: [] }; }
    else if (line.startsWith("END ")) cur = null;
    else if (cur && line.startsWith("V ")) res[cur].values.push(line.slice(2));
  }
  writeFileSync(join(out, "foreach.json"), JSON.stringify(res, null, 1) + "\n");
}

// ---- \the of dimensions: each value given in sp, and each given as a decimal in pt, as \the writes it
{
  const dir = join(tmp, "dimen"); mkdirSync(dir);
  const lines = [...DIMENS.map((n) => `\\dimen0=${n}sp\\immediate\\write\\fe{SP ${n} \\the\\dimen0}`), ...DIMEN_TEXT.map((t) => `\\dimen0=${t}\\immediate\\write\\fe{TX ${t} \\the\\dimen0}`)];
  writeFileSync(join(dir, "d.tex"), "\\documentclass{article}\n\\newwrite\\fe\\immediate\\openout\\fe=d.out\n\\begin{document}\n" + lines.join("\n") + "\n\\immediate\\closeout\\fe\nx\n\\end{document}\n");
  run("latex", ["-interaction=nonstopmode", "-halt-on-error", "d.tex"], dir);
  const sp = {}, text = {};
  for (const line of readFileSync(join(dir, "d.out"), "utf8").split("\n")) {
    const m = /^(SP|TX) (\S+) (\S+)pt$/.exec(line);
    if (m) (m[1] === "SP" ? sp : text)[m[2]] = m[3];
  }
  writeFileSync(join(out, "the-dimen.json"), JSON.stringify({ about: "\\the of a dimension, without its pt: by the value in sp, and by the decimal a document writes", sp, text }, null, 1) + "\n");
}

// ---- BibTeX, plain: each group's .bbl
{
  const index = {};
  for (const g of BIB) {
    const dir = join(tmp, "bib-" + g.id); mkdirSync(dir);
    writeFileSync(join(dir, "refs.bib"), g.bib);
    writeFileSync(join(dir, "doc.aux"), "\\relax\n" + g.cite.map((k) => `\\citation{${k}}`).join("\n") + "\n\\bibstyle{plain}\n\\bibdata{refs}\n");
    let log = "";
    try { log = run("bibtex", ["doc"], dir); } catch (e) { log = String(e.stdout ?? "") + String(e.stderr ?? ""); }
    writeFileSync(join(out, "bibtex", g.id + ".bbl"), readFileSync(join(dir, "doc.bbl"), "utf8"));
    writeFileSync(join(out, "bibtex", g.id + ".bib"), g.bib);
    index[g.id] = { cite: g.cite, warnings: log.split("\n").filter((l) => /^Warning--/.test(l)) };
  }
  writeFileSync(join(out, "bibtex.json"), JSON.stringify(index, null, 1) + "\n");
}

const versions = { latex: run("latex", ["--version"]).split("\n")[0], dvisvgm: run("dvisvgm", ["--version"]).split("\n")[0], bibtex: run("bibtex", ["--version"]).split("\n")[0] };
writeFileSync(join(out, "versions.json"), JSON.stringify(versions, null, 1) + "\n");
rmSync(tmp, { recursive: true, force: true });
console.log(`expected/: ${PLOTS.length} plots, ${FOREACH.length} \\foreach lists, ${BIB.length} BibTeX groups (${versions.latex})`);
