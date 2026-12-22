#!/usr/bin/env node
// Append redistributable arXiv papers to the scoreboard and their attributions to LICENSES.md.
//   node bench/latex/corpus-build.mjs --windows 2024-03-04:2024-03-08,2025-06-02:2025-06-05 [--per FIELD=N,...]
//   node bench/latex/corpus-build.mjs --restore   # fetch the existing pins without changing the selection
//   node bench/latex/corpus-build.mjs --self-test    # the main-file choice on small synthetic archives
//   node bench/latex/corpus-build.mjs --provenance   # record each pinned paper's OAI datestamp, its license checked again
//   ... --snapshot DIR   # read the licenses from arXiv's metadata snapshot (snapshot-filter.py's snapshot.jsonl and
//                        # snapshot.json) instead of OAI-PMH; each paper's license is confirmed on its abs page first

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, renameSync, rmSync, mkdtempSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { gunzipSync } from "node:zlib";

const here = import.meta.dirname;
export const arg = (name, dflt) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : dflt; };
const CACHE = arg("cache", join(here, "corpus-cache", "arxiv"));
export const UA = "sagebrush-latex-bench/1.0 (LaTeX preview fidelity benchmark)";
const manifest = join(here, "corpus-large.json"), licenses = join(here, "LICENSES.md");
export const corpus = JSON.parse(readFileSync(manifest, "utf8"));

// The total in each primary category, including papers already pinned.
const FIELDS = {
  math: 110, cs: 90, "hep-th": 30, "cond-mat": 30, "astro-ph": 30, "quant-ph": 30,
  stat: 30, "q-bio": 20, eess: 20, econ: 15, "q-fin": 10, "gr-qc": 15,
};
const OK_LICENSES = new Map([
  ["http://creativecommons.org/licenses/by/4.0/", "CC BY 4.0"], ["http://creativecommons.org/licenses/by-sa/4.0/", "CC BY-SA 4.0"],
  ["http://creativecommons.org/publicdomain/zero/1.0/", "CC0 1.0"], ["http://creativecommons.org/licenses/by/3.0/", "CC BY 3.0"],
]);

// Apply the same spacing to retries, redirects and fresh requests.
let next = 0;
async function polite(url) {
  const origin = new URL(url).origin;
  for (let k = 0; k < 8; k++) {
    while (next > Date.now()) await sleep(next - Date.now());
    next = Date.now() + 3000;
    let r;
    try { r = await fetch(url, { headers: { "User-Agent": UA }, redirect: "manual", signal: AbortSignal.timeout(600000) }); }
    catch (e) { if (k === 7) throw e; next = Date.now() + Math.min(120000, 10000 * 2 ** k); continue; }
    const retry = r.headers.get("retry-after");
    if (retry) next = Math.max(next, /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry) || 0);
    if (r.status === 503 || r.status === 429) {
      // (the OAI service answers a busy harvest with 503s; back off up to about ten minutes in all)
      if (!retry) next = Date.now() + Math.min(120000, 10000 * 2 ** k);
      continue;
    }
    if ([301, 302, 307, 308].includes(r.status)) {
      url = new URL(r.headers.get("location"), url);
      if (url.origin !== origin) throw new Error("Unexpected redirect");
      continue;
    }
    if (r.status >= 500 && k < 7) { next = Date.now() + Math.min(120000, 10000 * 2 ** k); continue; }
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return Buffer.from(await r.arrayBuffer());
  }
  throw new Error(`Request failed after retries: ${url}`);
}

const tag = (x, t) => [...x.matchAll(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, "g"))].map((m) => m[1].trim());
const unxml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const order = (id) => sha256("sagebrush-latex-scoreboard:" + id);
export const publishable = (value) => !/universit[y]|cu[p]|\/scr[a]tch\/|\/home\/use[r]|(?:astr[a]|daybrea[k]|gp[u]|grade[r]|macap[p])\d+|code[x]|claud[e]|chatgp[t]/i.test(JSON.stringify(value));

function windows(spec) {
  return spec.split(",").map((pair) => {
    const [from, until, extra] = pair.split(":");
    const valid = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
    if (extra !== undefined || !valid(from) || !valid(until) || from > until) throw new Error(`Invalid window: ${pair}`);
    return { from, until };
  });
}

// One harvest per field's OAI set and window (an unfiltered week is too heavy: the service answers it only with 503s);
// a record is kept under its primary category, once, whichever set listed it.
const SETS = (field) => ["math", "cs", "stat", "q-bio", "eess", "econ", "q-fin"].includes(field) ? field : "physics:" + field;
// (with --snapshot: the snapshot's papers updated in the window, as OAI's datestamp selects them; read once)
let snap = null;
function snapshot(dir) {
  if (!snap) {
    const meta = JSON.parse(readFileSync(join(dir, "snapshot.json"), "utf8"));
    if (!/^https:\/\/huggingface\.co\/datasets\//.test(meta.source) || !/^[0-9a-f]{40}$/.test(meta.revision) || meta.license !== "CC0 1.0") throw new Error("Unexpected snapshot provenance");
    // (the list must be the one its provenance names: snapshot-filter.py records the list's sha256 and line count)
    const raw = readFileSync(join(dir, "snapshot.jsonl"));
    const lines = raw.toString("utf8").split("\n").filter(Boolean);
    if (!meta.list || sha256(raw) !== meta.list.sha256 || lines.length !== meta.list.lines) throw new Error("snapshot.jsonl is not the list snapshot.json describes: run snapshot-filter.py again");
    const rows = lines.map((l) => JSON.parse(l));
    snap = { meta, rows };
  }
  return snap;
}
async function records({ from, until }) {
  const dir = arg("snapshot");
  if (dir) {
    return snapshot(dir).rows.filter((r) => r.updated >= from && r.updated <= until && /^\d{4}\.\d{4,5}$/.test(r.id) && /^v\d+$/.test(r.version)
      && Object.hasOwn(FIELDS, r.field) && OK_LICENSES.has(r.license) && r.title && r.authors && publishable([r.title, r.authors]))
      .map((r) => ({ id: r.id, version: r.version, field: r.field, license: OK_LICENSES.get(r.license), title: r.title, authors: r.authors, snapshot: true }));
  }
  const out = [], ids = new Set();
  for (const field of Object.keys(FIELDS)) {
    for (const r of await recordsOf(SETS(field), from, until)) if (!ids.has(r.id)) { ids.add(r.id); out.push(r); }
  }
  return out;
}
async function recordsOf(set, from, until) {
  const out = [];
  let url = `https://oaipmh.arxiv.org/oai?verb=ListRecords&metadataPrefix=arXivRaw&set=${encodeURIComponent(set)}&from=${from}&until=${until}`;
  while (url) {
    const x = (await polite(url)).toString("utf8");
    if (/<error code="noRecordsMatch"/.test(x)) break;
    if (!/<ListRecords[\s>]/.test(x)) throw new Error(`Invalid ListRecords response for ${from} to ${until}`);
    for (const rec of tag(x, "record")) {
      const id = tag(rec, "id")[0], license = OK_LICENSES.get(tag(rec, "license")[0]?.replace(/^https:/, "http:"));
      const v = [...rec.matchAll(/<version version="(v\d+)">([\s\S]*?)<\/version>/g)].at(-1);
      const field = tag(rec, "categories")[0]?.split(/[.\s]/)[0];
      if (!/^\d{4}\.\d{4,5}$/.test(id) || !license || !v || !Object.hasOwn(FIELDS, field)) continue;
      if (tag(v[2], "size")[0] === "0kb" || /I/.test(tag(v[2], "source_type")[0] ?? "")) continue;
      const title = unxml(tag(rec, "title")[0] ?? ""), authors = unxml(tag(rec, "authors")[0] ?? "");
      const datestamp = tag(rec, "datestamp")[0];
      if (title && authors && publishable([title, authors])) out.push({ id, version: v[1], field, license, title, authors, datestamp });
    }
    const tok = tag(x, "resumptionToken")[0];
    url = tok ? `https://oaipmh.arxiv.org/oai?verb=ListRecords&resumptionToken=${encodeURIComponent(unxml(tok))}` : null;
  }
  return out;
}

// Populate the same directory layout that scoreboard.mjs consumes. Only inspect regular .tex files.
// An archive unpacked into `into` (made empty): a gzipped tar (a talk's: its top folder stripped), or one gzipped .tex as
// main.tex; false when it is neither (or a PDF).
function unpack(file, buf, talk, into) {
  const t = spawnSync("tar", ["-xzf", file, "-C", into, "--no-same-owner", "--no-same-permissions", ...(talk ? ["--strip-components=1"] : [])]);
  if (t.error) throw t.error;
  const empty = !readdirSync(into).length;
  if (t.status === 0 && !empty) return true;
  if (talk || !empty) return false;
  let raw;
  try { raw = gunzipSync(buf); } catch { return false; }
  if (raw.subarray(0, 5).toString() === "%PDF-" || raw.includes(0)) return false;
  writeFileSync(join(into, "main.tex"), raw);
  return true;
}

// Populate the same directory layout that scoreboard.mjs consumes. Only inspect regular .tex files. With `fresh`
// (--restore), the archive is unpacked into a new temporary folder (removed by done()), so a pin is verified against
// the archive itself, never against an extracted copy left in the cache.
export async function source(key, url, download, expected, talk = false, fresh = false) {
  mkdirSync(CACHE, { recursive: true });
  const dir = join(CACHE, key), file = dir + (talk ? ".tar.gz" : ".eprint");
  const cached = existsSync(file), buf = cached ? readFileSync(file) : await download(url);
  const hash = sha256(buf);
  if (expected && hash !== expected) throw new Error(`Checksum mismatch for ${key}`);
  if (!cached) writeFileSync(file, buf);
  if (fresh) {
    const tmp = mkdtempSync(dir + "-verify-");
    const done = () => rmSync(tmp, { recursive: true, force: true });
    try { if (!unpack(file, buf, talk, tmp)) { done(); return null; } } catch (e) { done(); throw e; }
    return { dir: tmp, sha256: hash, done };
  }
  if (!existsSync(dir)) {
    const tmp = mkdtempSync(dir + "-");
    try {
      if (!unpack(file, buf, talk, tmp)) return null;
      renameSync(tmp, dir);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  return { dir, sha256: hash, done: () => {} };
}

function files(dir, rel = "") {
  return readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((entry) => {
    const path = join(rel, entry.name);
    return entry.isDirectory() ? files(dir, path) : entry.isFile() ? [path] : [];
  });
}
const SUPPLEMENT_WORDS = new Set(["sm", "si", "supp", "suppl", "supplement", "supplementary", "supplemental", "appendix", "appendices"]);
export const isSupplement = (f) => basename(f).replace(/\.tex$/i, "").toLowerCase().split(/[^a-z0-9]+/).some((w) => SUPPLEMENT_WORDS.has(w.replace(/\d+$/, "").replace(/^\d+/, "")));
const classOf = (t) => /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/.exec(t)?.[1].trim();
export function classify(dir, talk = false, pinned) {
  const paths = files(dir);
  const tex = paths.filter((f) => /\.tex$/i.test(f)).map((f) => ({
    f, t: readFileSync(join(dir, f), "latin1").replace(/(^|[^\\])%.*$/gm, "$1"),
  }));
  let mains = tex.filter(({ f, t }) => (!pinned || pinned === f) && classOf(t) && /\\begin\{document\}/.test(t));
  if (talk) {
    mains = mains.filter(({ t }) => classOf(t) === "beamer");
    if (mains.length > 1) mains = mains.filter(({ f }) => /demo|example|sample|slides|presentation|talk|^main\.tex$/i.test(basename(f)));
  }
  const inputs = (t) => t.match(/\\(input|include)\b/g)?.length ?? 0;
  // (a paper's supplementary material is never its main, whatever its length: a file whose name has the word sm, si, supp,
  //  supplement(ary|al) or appendix/appendices in it, numbered or not; supply-chain.tex or support.tex is no supplement)
  const supp = ({ f }) => (isSupplement(f) ? 1 : 0);
  mains.sort((a, b) => supp(a) - supp(b) || inputs(b.t) - inputs(a.t) || b.t.length - a.t.length || a.f.localeCompare(b.f));
  if (!mains.length) return null;
  const main = mains[0].f, cls = classOf(mains[0].t);
  const all = tex.map(({ t }) => t).join("\n");
  const packages = [...new Set([...all.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)]
    .flatMap((m) => m[1].split(",").map((s) => s.trim()).filter((s) => /^[\w.-]+$/.test(s))))].sort();
  const tags = [];
  if (cls === "beamer") tags.push("beamer");
  if (/\\begin\{tikzpicture\}/.test(all)) tags.push("tikz");
  if (/\\begin\{axis\}/.test(all) || packages.includes("pgfplots")) tags.push("pgfplots");
  // (XeLaTeX when the document or its own styles need it: fontspec, unicode-math, CJK through xeCJK or ctex, a ctex class)
  const styles = paths.filter((f) => /\.(sty|cls)$/i.test(f)).map((f) => readFileSync(join(dir, f), "latin1").replace(/(^|[^\\])%.*$/gm, "$1")).join("\n");
  const XE = /^(?:fontspec|unicode-math|xeCJK|ctex|xltxtra|polyglossia)$/;
  const needsXe = packages.some((p) => XE.test(p)) || /^ctex/.test(cls) || [...styles.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)].some((m) => m[1].split(",").some((p) => XE.test(p.trim())));
  if (needsXe) tags.push("xelatex");
  for (const ext of ["bib", "bbl"]) if (paths.some((f) => f.toLowerCase().endsWith("." + ext))) tags.push(ext);
  return { main, cls, tags, packages, engine: tags.includes("xelatex") ? "xelatex" : "pdf" };
}

// Preserve existing entries and rows. New paper titles and author names live only in LICENSES.md.
export function append(prefix, additions, harvested = []) {
  let n = Math.max(0, ...corpus.docs.filter((d) => d.id.startsWith(prefix)).map((d) => Number(d.id.slice(1))));
  const previous = corpus.docs.at(-1).id, rows = [];
  for (const { doc, description, link, origin } of additions) {
    const id = prefix + String(++n).padStart(3, "0");
    corpus.docs.push({ id, ...doc });
    rows.push(`| ${id} | ${description} | ${link} | ${doc.license} (${origin}) |`);
  }
  for (const w of harvested) {
    if (!corpus.windows.some(({ from, until }) => from === w.from && until === w.until)) corpus.windows.push(w);
  }
  // (where the licenses came from, when the snapshot was read: its source, revision, date, files' sha256 and license)
  if (snap && rows.length) {
    const m = snap.meta, entry = { source: m.source, revision: m.revision, date: m.date, license: m.license, files: m.files.map(({ name, sha256 }) => ({ name, sha256 })) };
    corpus.metadata ??= [];
    if (!corpus.metadata.some((x) => x.revision === entry.revision)) corpus.metadata.push(entry);
  }
  const md = readFileSync(licenses, "utf8");
  const table = md.indexOf("## The scoreboard corpus");
  const last = md.indexOf(`\n| ${previous} | `, table);
  const end = md.indexOf("\n", last + 1);
  if (table < 0 || last < 0 || end < 0) throw new Error("Scoreboard license table missing");
  if (rows.length) writeFileSync(licenses, md.slice(0, end) + "\n" + rows.join("\n") + md.slice(end));
  writeFileSync(manifest, JSON.stringify(corpus, null, 1) + "\n");
  console.log(`${corpus.docs.length} documents (+${rows.length})`);
  for (const [tag, goal] of [["tikz", 60], ["pgfplots", 15]]) {
    const count = corpus.docs.filter((d) => d.tags.includes(tag)).length;
    console.log(`${tag}: ${count} (target >= ${goal})`);
  }
}

// (a snapshot paper's license, as arXiv's abs page for that version shows it now: the snapshot can be stale)
async function absLicense(key) {
  const html = (await polite(`https://arxiv.org/abs/${key}`)).toString("utf8");
  const href = /<div class="abs-license">\s*<a href="([^"]+)"/.exec(html)?.[1];
  return href ? OK_LICENSES.get(href.replace(/^https:/, "http:")) : undefined;
}
async function paper(r) {
  const key = r.id + r.version, url = `https://export.arxiv.org/e-print/${key}`;
  if (r.snapshot) {
    const now = await absLicense(key);
    if (now !== r.license) { console.error("  skip", key, "license on the abs page:", now ?? "not an allowed one"); return null; }
  }
  const src = await source(key, url, polite);
  const f = src && classify(src.dir);
  if (!f) return null;
  const doc = {
    name: r.id, field: r.field, main: f.main, archive: { url, sha256: src.sha256 },
    engine: f.engine, cls: f.cls, tags: f.tags, packages: f.packages,
    license: r.license, abs: `https://arxiv.org/abs/${key}`,
    // (where the license came from: OAI's record for the paper, and that record's datestamp, its last metadata update)
    ...(r.datestamp ? { oai: { datestamp: r.datestamp } } : {}),
  };
  if (!publishable(doc)) return null;
  const authors = r.authors.split(",").length > 3 ? r.authors.split(",")[0].trim() + " et al." : r.authors;
  return {
    doc, description: `${r.title} (${authors})`.replace(/\|/g, "\\|"),
    link: `[arXiv:${r.id}](${doc.abs})`, origin: r.snapshot ? "arXiv's license, from its metadata snapshot, confirmed on the abs page" : "arXiv's license field",
  };
}

// Interleave the windows before sampling so even the smaller fields draw from several dates.
function candidates(groups, field) {
  const queues = groups.map((group) => group.filter((r) => r.field === field).sort((a, b) => order(a.id).localeCompare(order(b.id))));
  const out = [];
  for (let i = 0; queues.some((q) => q.length > i); i++) {
    for (const q of queues) if (q[i]) out.push(q[i]);
  }
  return out;
}

async function build() {
  const papers = corpus.docs.filter((d) => d.id.startsWith("A"));
  // (--provenance: each pinned paper without its OAI datestamp gets it from OAI's GetRecord, one polite request each; the
  //  license OAI gives must be the one pinned, or the paper is reported and left unchanged)
  // (--self-test: the main-file choice on small synthetic archives)
  if (process.argv.includes("--self-test")) {
    const doc = (cls, body, extra = "") => `\\documentclass{${cls}}${extra}\n\\begin{document}\n${body}\n\\end{document}\n`;
    const cases = [
      ["a supplement named sm is not the main", { "main.tex": doc("revtex4-2", "Paper"), "sm.tex": doc("revtex4-2", "Supplement ".repeat(50)) }, "main.tex"],
      ["a numbered supplement is not the main", { "main.tex": doc("biom", "Paper"), "supp1.tex": doc("article", "Supplement ".repeat(50)) }, "main.tex"],
      ["appendix1 is a supplement", { "paper.tex": doc("article", "Paper"), "appendix1.tex": doc("article", "A ".repeat(200)) }, "paper.tex"],
      ["appendices_2 is a supplement", { "paper.tex": doc("article", "Paper"), "appendices_2.tex": doc("article", "A ".repeat(200)) }, "paper.tex"],
      ["Supplementary-Material-v2 is a supplement", { "main.tex": doc("article", "Paper"), "Supplementary-Material-v2.tex": doc("article", "S ".repeat(200)) }, "main.tex"],
      ["supply-chain is a paper, online-appendix a supplement", { "supply-chain.tex": doc("amsart", "Supply chain models ".repeat(20)), "online-appendix.tex": doc("article", "Appendix") }, "supply-chain.tex"],
      ["support.tex is no supplement", { "support.tex": doc("article", "Support vector machines ".repeat(20)), "notes.tex": doc("article", "n") }, "support.tex"],
    ];
    let bad = 0;
    for (const [name, files, want] of cases) {
      const dir = mkdtempSync(join(tmpdir(), "corpus-selftest-"));
      try {
        for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
        const got = classify(dir)?.main;
        if (got !== want) { bad++; console.error("FAIL", name, "got", got); }
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
    console.log(bad ? `${bad} of ${cases.length} failed` : `ok: the main-file choice, ${cases.length} checks`);
    process.exitCode = bad ? 1 : 0;
    return;
  }
  if (process.argv.includes("--provenance")) {
    let added = 0;
    const bad = [];
    for (const d of papers) {
      if (d.oai?.datestamp) continue;
      const x = (await polite(`https://oaipmh.arxiv.org/oai?verb=GetRecord&metadataPrefix=arXivRaw&identifier=oai:arXiv.org:${d.name}`)).toString("utf8");
      const datestamp = tag(x, "datestamp")[0], license = OK_LICENSES.get(tag(x, "license")[0]?.replace(/^https:/, "http:"));
      if (!datestamp || license !== d.license) { bad.push(`${d.id} ${d.name}: OAI says ${license ?? "no allowed license"}, pinned ${d.license}`); continue; }
      d.oai = { datestamp };
      added++;
    }
    writeFileSync(manifest, JSON.stringify(corpus, null, 1) + "\n");
    console.log(`${added} datestamps recorded`);
    for (const b of bad) console.error("  license mismatch:", b);
    if (bad.length) process.exitCode = 1;
    return;
  }
  if (process.argv.includes("--restore")) {
    for (const d of papers) {
      const src = await source(basename(d.archive.url), d.archive.url, polite, d.archive.sha256, false, true);
      const ok = src && classify(src.dir, false, d.main);
      src?.done();
      if (!ok) throw new Error(`Missing main for ${d.id}`);
    }
    console.log(`Verified ${papers.length} paper archives and mains`);
    return;
  }
  for (const kv of arg("per", "").split(",").filter(Boolean)) {
    const [field, count, extra] = kv.split("=");
    if (!Object.hasOwn(FIELDS, field) || !/^\d+$/.test(count) || !Number.isSafeInteger(Number(count)) || extra !== undefined) throw new Error(`Invalid quota: ${kv}`);
    FIELDS[field] = Number(count);
  }
  const requested = windows(arg("windows", process.argv.includes("--from") || process.argv.includes("--until")
    ? `${arg("from")}:${arg("until")}`
    : "2024-03-04:2024-03-08,2025-06-02:2025-06-05,2026-03-02:2026-03-06"));
  const seen = new Set(papers.map((d) => d.name)), groups = [], additions = [];
  const priority = ({ doc: { tags } }) => tags.includes("beamer") ? 0 : tags.includes("pgfplots") ? 1 : tags.includes("tikz") ? 2 : 3;
  for (const [field, total] of Object.entries(FIELDS)) {
    const have = papers.filter((d) => d.field === field).length, need = total - have;
    if (need <= 0) continue;
    if (!groups.length) {
      for (const window of requested) {
        const group = await records(window);
        console.log(`${window.from} to ${window.until}: ${group.length} eligible records`);
        groups.push(group);
      }
    }
    const pool = [];
    for (const r of candidates(groups, field)) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      try {
        const p = await paper(r);
        if (p) pool.push(p);
      } catch (e) { console.error("  skip", r.id, e.message); }
      if (pool.length >= Math.ceil(need * 1.6)) break;
    }
    pool.sort((a, b) => priority(a) - priority(b));
    additions.push(...pool.slice(0, need));
    console.log(`${field}: ${have + Math.min(pool.length, need)}/${total} from ${pool.length} new candidates`);
  }
  append("A", additions, groups.length ? requested : []);
}

if (import.meta.main) await build();
