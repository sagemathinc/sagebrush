#!/usr/bin/env node
// The scoreboard's corpus: real arXiv sources whose license allows redistribution (CC BY, CC BY-SA, CC0), chosen
// from arXiv's OAI-PMH metadata (arXivRaw: each paper's license and versions), downloaded from the export mirror at a
// polite rate (one request every 3 seconds, as arXiv's bulk-access guidance asks), tagged by what they use, and
// picked by field and feature. Writes corpus-large.json (each paper pinned: its version, its e-print's sha256) and
// the license rows of LICENSES.md's "Scoreboard corpus" section. Nothing it downloads goes into the repository.
//
//   node bench/latex/corpus-build.mjs --from 2026-10-01 --until 2026-10-10 [--cache DIR] [--per FIELD=N,...]
//
// The sources are kept in --cache (default bench/latex/corpus-cache/arxiv), one folder per paper.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { gunzipSync } from "node:zlib";

const here = new URL(".", import.meta.url).pathname;
const arg = (name, dflt) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : dflt; };
const FROM = arg("from", "2026-10-01"), UNTIL = arg("until", "2026-10-07");
const CACHE = arg("cache", join(here, "corpus-cache", "arxiv"));
const UA = "sagebrush-latex-bench/1.0 (LaTeX preview fidelity benchmark)";
mkdirSync(CACHE, { recursive: true });

// fields: the OAI set, a category prefix the paper's primary category must have, and how many to keep
const FIELDS = [
  ["math", "math", "math.", 24], ["cs", "cs", "cs.", 20], ["hep-th", "physics:hep-th", "hep-th", 8],
  ["cond-mat", "physics:cond-mat", "cond-mat", 8], ["astro-ph", "physics:astro-ph", "astro-ph", 8],
  ["quant-ph", "physics:quant-ph", "quant-ph", 8], ["stat", "stat", "stat.", 8], ["q-bio", "q-bio", "q-bio", 6],
  ["eess", "eess", "eess.", 6], ["econ", "econ", "econ.", 4],
];
for (const kv of (arg("per", "") || "").split(",").filter(Boolean)) { const [f, n] = kv.split("="); const F = FIELDS.find((x) => x[0] === f); if (F) F[3] = +n; }
const OK_LICENSES = new Map([
  ["http://creativecommons.org/licenses/by/4.0/", "CC BY 4.0"], ["http://creativecommons.org/licenses/by-sa/4.0/", "CC BY-SA 4.0"],
  ["http://creativecommons.org/publicdomain/zero/1.0/", "CC0 1.0"], ["http://creativecommons.org/licenses/by/3.0/", "CC BY 3.0"],
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
// (every request, a retry too, at least `gap` ms after the one before: 3 s for arXiv)
async function polite(url, gap = 3000) {
  for (let k = 0; k < 4; k++) {
    const wait = last + gap - Date.now(); if (wait > 0) await sleep(wait);
    last = Date.now();
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (r.status === 503) { await sleep(Number(r.headers.get("retry-after") ?? 10) * 1000); continue; }
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return Buffer.from(await r.arrayBuffer());
  }
  throw new Error(`503 ${url}`);
}
const tag = (x, t) => [...x.matchAll(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, "g"))].map((m) => m[1].trim());
const unxml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
// a fixed order that isn't arXiv's own, so a field's pick isn't the first few submissions of a day
const order = (id) => sha256("sagebrush-latex-scoreboard:" + id);

async function records(set) {
  const out = [];
  let url = `https://oaipmh.arxiv.org/oai?verb=ListRecords&metadataPrefix=arXivRaw&set=${encodeURIComponent(set)}&from=${FROM}&until=${UNTIL}`;
  for (let page = 0; page < 6 && url; page++) {
    const x = (await polite(url)).toString("utf8");
    for (const rec of x.split("<record>").slice(1)) {
      const id = tag(rec, "id")[0], lic = tag(rec, "license")[0], vs = [...rec.matchAll(/<version version="(v\d+)">([\s\S]*?)<\/version>/g)];
      if (!id || !vs.length) continue;
      const v = vs[vs.length - 1], src = /<source_type>([^<]*)</.exec(v[2])?.[1] ?? "";
      out.push({ id, version: v[1], license: lic ?? "", title: unxml(tag(rec, "title")[0] ?? ""), authors: unxml(tag(rec, "authors")[0] ?? ""), cats: (tag(rec, "categories")[0] ?? "").split(/\s+/), withdrawn: /^0kb$/.test(/<size>([^<]*)</.exec(v[2])?.[1] ?? "") || /I/.test(src) });
    }
    const tok = /<resumptionToken[^>]*>([^<]+)</.exec(x)?.[1];
    url = tok ? `https://oaipmh.arxiv.org/oai?verb=ListRecords&resumptionToken=${encodeURIComponent(tok)}` : null;
  }
  return out;
}

// the e-print: a gzipped tar of the source, or one gzipped .tex; unpacked into its folder
function unpack(buf, dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "..", dir.split("/").pop() + ".eprint"), buf);
  const t = spawnSync("tar", ["-xzf", join(dir, "..", dir.split("/").pop() + ".eprint"), "-C", dir], { encoding: "utf8" });
  if (t.status === 0 && readdirSync(dir).length) return "tar";
  let raw; try { raw = gunzipSync(buf); } catch { return null; }
  if (raw.subarray(0, 5).toString() === "%PDF-") return "pdf";
  writeFileSync(join(dir, "main.tex"), raw);
  return "tex";
}
const files = (dir, rel = "") => readdirSync(join(dir, rel)).flatMap((n) => statSync(join(dir, rel, n)).isDirectory() ? files(dir, join(rel, n)) : [join(rel, n)]);
// the main file: a .tex with \documentclass and \begin{document}, the one with the most \input/\include, then the largest
function mainOf(dir) {
  const cands = files(dir).filter((f) => /\.tex$/i.test(f)).map((f) => ({ f, t: readFileSync(join(dir, f), "latin1") }))
    .filter(({ t }) => /^[^%\n]*\\documentclass/m.test(t) && /\\begin\{document\}/.test(t));
  cands.sort((a, b) => (b.t.match(/\\(input|include)\b/g)?.length ?? 0) - (a.t.match(/\\(input|include)\b/g)?.length ?? 0) || b.t.length - a.t.length);
  return cands[0] ?? null;
}
function features(dir, main) {
  const all = files(dir).filter((f) => /\.(tex|sty|cls)$/i.test(f)).map((f) => readFileSync(join(dir, f), "latin1")).join("\n").replace(/(^|[^\\])%.*$/gm, "$1");
  const cls = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/.exec(main.t)?.[1].trim() ?? "?";
  const pkgs = [...new Set([...all.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)].flatMap((m) => m[1].split(",").map((s) => s.trim()).filter(Boolean)))].sort();
  const t = [];
  if (cls === "beamer") t.push("beamer");
  if (/\\begin\{tikzpicture\}/.test(all)) t.push("tikz");
  if (/\\begin\{axis\}/.test(all) || pkgs.includes("pgfplots")) t.push("pgfplots");
  if (pkgs.includes("fontspec") || pkgs.includes("unicode-math")) t.push("xelatex");
  if (files(dir).some((f) => /\.bib$/i.test(f))) t.push("bib");
  if (files(dir).some((f) => /\.bbl$/i.test(f))) t.push("bbl");
  return { cls, pkgs, tags: t, bytes: all.length };
}

const pool = [];
for (const [field, set, prefix, n] of FIELDS) {
  const recs = (await records(set)).filter((r) => OK_LICENSES.has(r.license) && !r.withdrawn && r.cats[0].startsWith(prefix));
  recs.sort((a, b) => order(a.id).localeCompare(order(b.id)));
  console.error(`${field}: ${recs.length} redistributable`);
  // a few more than kept, so a PDF-only or main-less source is passed over
  let kept = 0;
  for (const r of recs) {
    if (kept >= Math.ceil(n * 1.6)) break;
    const dir = join(CACHE, r.id.replace("/", "_") + r.version);
    let buf;
    const ep = join(CACHE, r.id.replace("/", "_") + r.version + ".eprint");
    if (existsSync(ep)) buf = readFileSync(ep); else { try { buf = await polite(`https://export.arxiv.org/e-print/${r.id}${r.version}`); } catch (e) { console.error("  skip", r.id, e.message); continue; } }
    const kind = existsSync(dir) && readdirSync(dir).length ? "cached" : unpack(buf, dir);
    if (!kind || kind === "pdf") continue;
    const main = mainOf(dir); if (!main) continue;
    const f = features(dir, main);
    pool.push({ field, n, ...r, sha256: sha256(buf), main: main.f, ...f });
    kept++;
  }
}
// the pick: each field's quota, beamer, TikZ and pgfplots sources first, so each feature has documents
const picked = [];
for (const [field, , , n] of FIELDS) {
  const mine = pool.filter((p) => p.field === field);
  const pri = (p) => (p.tags.includes("beamer") ? 0 : p.tags.includes("pgfplots") ? 1 : p.tags.includes("tikz") ? 2 : 3);
  mine.sort((a, b) => pri(a) - pri(b) || order(a.id).localeCompare(order(b.id)));
  picked.push(...mine.slice(0, n));
}
// (the talks and any other non-arXiv entries of the existing manifest are kept as they are, their archives fetched into the
//  cache if missing and checked against their pins: GitHub's codeload, one request a second)
const prev = existsSync(join(here, "corpus-large.json")) ? JSON.parse(readFileSync(join(here, "corpus-large.json"), "utf8")).docs.filter((d) => !d.id.startsWith("A")) : [];
for (const d of prev) {
  const dir = join(CACHE, d.dir), tgz = dir + ".tgz";
  if (!existsSync(tgz)) writeFileSync(tgz, await polite(d.archive.url, 1000));
  if (sha256(readFileSync(tgz)) !== d.archive.sha256) throw new Error(`${d.id}: ${d.archive.url} isn't its pinned sha256`);
  if (!existsSync(dir)) { mkdirSync(dir, { recursive: true }); spawnSync("tar", ["-xzf", tgz, "-C", dir, "--strip-components=1"]); }
}
const docs = picked.map((p, k) => ({
  id: "A" + String(k + 1).padStart(3, "0"), name: p.id, field: p.field, main: p.main,
  archive: { url: `https://export.arxiv.org/e-print/${p.id}${p.version}`, sha256: p.sha256 },
  engine: p.tags.includes("xelatex") ? "xelatex" : "pdf", cls: p.cls, tags: p.tags, packages: p.pkgs,
  license: OK_LICENSES.get(p.license), abs: `https://arxiv.org/abs/${p.id}${p.version}`, title: p.title, authors: p.authors,
}));
writeFileSync(join(here, "corpus-large.json"), JSON.stringify({ _: "The scoreboard's corpus (corpus-build.mjs): arXiv sources whose license allows redistribution, pinned by version and sha256, fetched from export.arxiv.org into corpus-cache/, and talks pinned by commit (kept from the manifest before). LICENSES.md has each one's license.", from: FROM, until: UNTIL, docs: docs.concat(prev) }, null, 1) + "\n");
const rows = docs.map((d) => `| ${d.id} | ${d.title.replace(/\|/g, "\\|")} (${d.authors.split(",").length > 3 ? d.authors.split(",")[0].trim() + " et al." : d.authors}) | [arXiv:${d.name}](${d.abs}) | ${d.license} (arXiv's license field) |`);
writeFileSync(join(here, "corpus-large.licenses.md"), rows.join("\n") + "\n");
const by = (k) => Object.entries(docs.reduce((m, d) => ((m[k(d)] = (m[k(d)] ?? 0) + 1), m), {})).map(([a, b]) => a + " " + b).join(", ");
console.log(`${docs.length} documents from a pool of ${pool.length}; fields: ${by((d) => d.field)}; classes: ${by((d) => d.cls)}`);
console.log(`tags: beamer ${docs.filter((d) => d.tags.includes("beamer")).length}, tikz ${docs.filter((d) => d.tags.includes("tikz")).length}, pgfplots ${docs.filter((d) => d.tags.includes("pgfplots")).length}, xelatex ${docs.filter((d) => d.tags.includes("xelatex")).length}`);
