#!/usr/bin/env node
// TeX Live's results for a set, measured again (needs latex, with TikZ, and dvisvgm on PATH; see README.md).
//
//   node bench/latex/sweeps/record.mjs SET            measure SET's cases and say where they differ from sets/SET.json
//   node bench/latex/sweeps/record.mjs SET --write    and write them into sets/SET.json
//
// A grid's result is its line count: each case is a page of one document, made into SVG by dvisvgm, its lines the
// "M" commands of its paths. A value's is \pgfmathresult, written to the log. The work is done in work/ (not tracked).
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSets } from "./sweep.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const [name, ...rest] = process.argv.slice(2);
if (!name) { console.error("usage: record.mjs SET [--write]"); process.exit(2); }
const [set] = loadSets([name]);
const work = join(HERE, "work", name);
mkdirSync(work, { recursive: true });
for (const f of readdirSync(work)) if (/^p-\d+\.svg$/.test(f)) unlinkSync(join(work, f));

const head = "\\documentclass{article}\\usepackage{tikz}\\pagestyle{empty}\\begin{document}\n";
const body = set.kind === "grid"
  ? set.cases.map((c) => `\\begin{tikzpicture}${c}\\end{tikzpicture}\\newpage\n`).join("")
  : set.cases.map((c) => `\\pgfmathparse{${c}}\\message{^^JRES \\pgfmathresult}\n`).join("");
writeFileSync(join(work, "s.tex"), head + body + "\\end{document}\n");
try { execFileSync("latex", ["-interaction=nonstopmode", "s.tex"], { cwd: work, stdio: "ignore" }); } catch {}
const log = readFileSync(join(work, "s.log"), "latin1");
const errors = (log.match(/^! /gm) || []).length;
if (errors) { console.error(`${name}: TeX reported ${errors} error(s); see ${join(work, "s.log")}`); process.exit(1); }

let got;
if (set.kind === "grid") {
  execFileSync("dvisvgm", ["-n", "-p1-", "-o", "p-%p.svg", "s.dvi"], { cwd: work, stdio: "ignore" });
  // (dvisvgm pads the page number to the width of the page count: p-001.svg)
  const page = new Map(readdirSync(work).flatMap((f) => { const m = /^p-(\d+)\.svg$/.exec(f); return m ? [[Number(m[1]), f]] : []; }));
  got = set.cases.map((_, i) => {
    const f = page.get(i + 1);
    if (!f) return null;
    return [...readFileSync(join(work, f), "utf8").matchAll(/ d='([^']*)'/g)].reduce((n, m) => n + (m[1].match(/M/g) || []).length, 0);
  });
} else got = [...log.matchAll(/^RES (\S+)/gm)].map((m) => m[1]);
if (got.length !== set.cases.length || got.includes(null)) { console.error(`${name}: ${got.length} results for ${set.cases.length} cases`); process.exit(1); }

const diff = set.cases.flatMap((c, i) => (String(got[i]) === String(set.tex[i]) ? [] : [[c, set.tex[i], got[i]]]));
console.log(`${name}: ${set.cases.length} cases, ${diff.length} differ from the recorded results`);
for (const [c, was, now] of diff.slice(0, 10)) console.log(`    ${c}    recorded ${was}, measured ${now}`);
if (rest.includes("--write")) {
  const file = join(HERE, "sets", name + ".json");
  const doc = JSON.parse(readFileSync(file, "utf8"));
  doc.tex = got;
  writeFileSync(file, JSON.stringify(doc, null, 0) + "\n");
  console.log(`wrote ${file}`);
}
