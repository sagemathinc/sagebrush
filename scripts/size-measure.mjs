#!/usr/bin/env node
// Stateless per-change size comparison. Measurements normalize only checkout
// paths and known VERSION/BUILD_ID assignments. Base and merge are measured
// with the same pinned toolchain and this file, whose hash binds both records.
// See design/size-gate.md. No stored budgets, markers, ledgers or epochs.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as ownLatexRecipe from "./latex-group.mjs";
import { gz } from "./latex-group.mjs";

const SELF = fileURLToPath(import.meta.url);
const root = join(dirname(SELF), "..");
export const REPO = "sagemathinc/sagebrush";
export const RECORD_FORMAT = "sagebrush-size-record";

// ---------------------------------------------------------------------------
// Strict JSON: duplicate keys refused, and numbers only as integer literals
// (no "1.0", "1e3", "1.5"); measurements contain integer byte counts.

export const MAX_DEPTH = 16;
// Bound input bytes, nesting, strings and collections before using records.
export const LIMITS = {
  record_bytes: 256 * 1024,
  string_chars: 1024,
  entries: 1024,
};
// why `bytes` of `what` can't be admitted under `cap`, or null
export const overCap = (what, bytes, cap) => (Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= cap ? null : `${what}: ${bytes} bytes, over the cap of ${cap} (size-measure.mjs LIMITS): refused before parsing`);
const longString = (s) => typeof s === "string" && s.length > LIMITS.string_chars;
export function strictParse(text) {
  let i = 0, depth = 0;
  const fail = (what) => {
    throw new Error(`${what} at offset ${i}`);
  };
  const ws = () => {
    while (i < text.length && " \t\n\r".includes(text[i])) i++;
  };
  const value = () => {
    ws();
    const c = text[i];
    if (c === "{" || c === "[") if (++depth > MAX_DEPTH) fail(`nesting deeper than ${MAX_DEPTH}`);
    if (c === "{") {
      i++;
      const out = Object.create(null);
      ws();
      if (text[i] === "}") return depth--, i++, out;
      for (;;) {
        ws();
        if (text[i] !== '"') fail("expected a string key");
        const k = string();
        if (Object.hasOwn(out, k)) fail(`duplicate key ${JSON.stringify(k)}`);
        ws();
        if (text[i++] !== ":") fail("expected ':'");
        // (an own data property, whatever the name: "__proto__" is kept, never the prototype)
        Object.defineProperty(out, k, { value: value(), enumerable: true, writable: true, configurable: true });
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "}") return depth--, i++, out;
        else fail("expected ',' or '}'");
      }
    }
    if (c === "[") {
      i++;
      const out = [];
      ws();
      if (text[i] === "]") return depth--, i++, out;
      for (;;) {
        out.push(value());
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "]") return depth--, i++, out;
        else fail("expected ',' or ']'");
      }
    }
    if (c === '"') return string();
    for (const [lit, v] of [["true", true], ["false", false], ["null", null]]) if (text.startsWith(lit, i)) return (i += lit.length), v;
    const m = /^-?[0-9][0-9eE.+-]*/.exec(text.slice(i));
    if (!m) fail("unexpected character");
    if (!/^-?(0|[1-9][0-9]*)$/.test(m[0])) fail(`${m[0]} is not an integer literal`);
    i += m[0].length;
    return Number(m[0]);
  };
  const string = () => {
    const m = /^"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/.exec(text.slice(i));
    if (!m) fail("bad string");
    i += m[0].length;
    return JSON.parse(m[0]);
  };
  const v = value();
  ws();
  if (i !== text.length) fail("trailing text");
  return v;
}

// RFC 8785 (JCS) for the values these files hold: objects with keys sorted by
// UTF-16 code units, arrays, strings, safe integers, booleans and null.
export function jcs(v) {
  if (v === null || typeof v === "boolean" || typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v)) throw new Error(`jcs: ${v} is not a safe integer`);
    return String(v);
  }
  if (Array.isArray(v)) return "[" + v.map(jcs).join(",") + "]";
  const keys = Object.keys(v).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + jcs(v[k])).join(",") + "}";
}
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

const isNat = (n) => Number.isSafeInteger(n) && n >= 0;
// ---------------------------------------------------------------------------
// Measurement

// The two generated values neutralized, and nothing else: each found only as
// its assignment, with the known value.  Each occurrence counts as
// NEUTRAL_WIDTH bytes, whatever the value's width.
export const NEUTRAL_WIDTH = 16;
export const ASSIGNMENTS = ["VERSION", "BUILD_ID"];
// How many of each assignment each bundle has: reviewed constants, never read
// from the build being measured (--census prints a build's, for review).  A bundle not listed has none.  A count that
// differs fails the measurement, so a new occurrence can't hide.  (Changing
// one changes this file's measurement hash.)
export const EXPECTED_COUNTS = {
  // build-cli.mjs writes both into lib.gen.js; the CLI bundle imports it
  "cli/lib.gen.js": { VERSION: 1, BUILD_ID: 1 },
  "cli/pyjs.cjs": { VERSION: 1, BUILD_ID: 1 },
  // web/worker.ts imports lib-meta.gen.js, which has both
  "engine/sagebrush-worker.js": { VERSION: 1, BUILD_ID: 1 },
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// the assignments of `name` with the value `value` in `text`: source form
// (globalThis.__SAGEBRUSH_VERSION__ = "0.6.0";) or minified, any quote
export function countAssignments(text, name, value) {
  const re = new RegExp(`globalThis\\.__SAGEBRUSH_${name}__\\s*=\\s*(["'\`])${escapeRe(value)}\\1`, "g");
  return [...text.matchAll(re)].length;
}

function pathFree(bytes, rootDir) {
  const needle = Buffer.from(rootDir);
  let n = 0;
  for (let i = bytes.indexOf(needle); i >= 0; i = bytes.indexOf(needle, i + needle.length)) n++;
  return bytes.length - n * needle.length;
}

// The values a build was stamped with: its version, and its own build-id.mjs's id
export async function stampedValues(rootDir) {
  const version = JSON.parse(readFileSync(join(rootDir, "packages", "sagebrush", "package.json"), "utf8")).version;
  const { buildId, libFiles } = await import(pathToFileURL(join(rootDir, "scripts", "build-id.mjs")).href);
  return { VERSION: version, BUILD_ID: buildId(rootDir, libFiles(rootDir)) };
}

// {bundles, sizes, neutral, counts, problems} for the built tree at rootDir.
// `files` maps a bundle to the files it sums; a file's size is without the
// checkout path, and with each neutralized assignment at NEUTRAL_WIDTH.
export function measureFiles(files, rootDir, values, extra = {}, expected = EXPECTED_COUNTS) {
  const sizes = {}, neutral = {}, counts = {}, problems = [];
  for (const [key, list] of Object.entries(files)) {
    let size = 0, adj = 0;
    const c = Object.fromEntries(ASSIGNMENTS.map((a) => [a, 0]));
    for (const f of list) {
      if (typeof f === "number") {
        size += f;
        continue;
      }
      const bytes = readFileSync(f);
      size += pathFree(bytes, rootDir);
      const text = bytes.toString("latin1");
      for (const a of ASSIGNMENTS) {
        const n = countAssignments(text, a, values[a]);
        c[a] += n;
        adj += n * (NEUTRAL_WIDTH - Buffer.byteLength(values[a]));
      }
    }
    sizes[key] = size + adj;
    neutral[key] = adj;
    counts[key] = c;
    for (const a of ASSIGNMENTS) {
      const want = expected[key]?.[a] ?? 0;
      if (c[a] !== want) problems.push(`${key}: ${c[a]} ${a} assignment(s), ${want} expected (size-measure.mjs EXPECTED_COUNTS)`);
    }
  }
  for (const k of Object.keys(expected)) if (!Object.hasOwn(files, k)) problems.push(`${k}: expected in the build, but it isn't there`);
  Object.assign(sizes, extra);
  for (const k of Object.keys(extra)) neutral[k] = 0;
  const bundles = Object.keys(sizes).sort();
  return { bundles, sizes: Object.fromEntries(bundles.map((k) => [k, sizes[k]])), neutral: Object.fromEntries(bundles.map((k) => [k, neutral[k]])), counts, problems };
}

// The bundles of a build, as size-budget.mjs's measure() names them: the
// engine's files by group (the hash in the name dropped; the zone data as one),
// the CLI bundle and its generated library and packages. All rows are bytes.
// The examples gallery's bundles (plan-examples-gallery §5, the hardening review's ruling): the corpus (every file under
// examples/), what the site serves of it (every file web/build.ts writes under web/site/public/examples: the pages, the
// LaTeX previews, files.json, the ZIPs, the catalog) and the catalog on its own. Read after the build, never built
// here. An absent tree has no bundle; added bundles use a zero base.
// The first-visit notebooks are the exception (examples/welcome): web/build.ts inlines the notebooks web/examples/
// welcome.ts names into every bundle, the app's and so the CLI's included, so they are in the initial download, not
// fetched on demand, and keep the code backstop.  The rest of the corpus is examples/corpus.
export function welcomeDirs(rootDir) {
  const f = join(rootDir, "web", "examples", "welcome.ts");
  if (!existsSync(f)) return [];
  const m = /^const WELCOME: Record<string, string> = \{([^}]*)\};$/m.exec(readFileSync(f, "utf8"));
  // (every entry, whole, is exactly `Name: "slug"`: a literal string, never an expression such as "a" + "b", so the
  // slug read is the slug the bundle uses; fail closed: a map that isn't exactly that grammar never lets its notebooks
  // fall under the content limit)
  const entries = m ? m[1].split(",").map((s) => s.trim()).filter((s, i, a) => s || i !== a.length - 1) : [];
  const slugs = entries.map((e) => /^[A-Za-z_$][\w$]*\s*:\s*"([a-z0-9][a-z0-9-]*)"$/.exec(e)?.[1] ?? null);
  if (!m || !slugs.length || slugs.includes(null)) throw new Error("web/examples/welcome.ts: its WELCOME map can't be read");
  return slugs.map((s) => join(rootDir, "examples", "notebook", s));
}

export function examplesFiles(rootDir) {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  const files = {};
  const site = join(rootDir, "web", "site", "public", "examples");
  if (existsSync(join(rootDir, "examples"))) {
    const welcome = welcomeDirs(rootDir);
    const inWelcome = (f) => welcome.some((d) => f === d || f.startsWith(d + sep));
    const all = walk(join(rootDir, "examples"));
    files["examples/corpus"] = all.filter((f) => !inWelcome(f));
    if (welcome.length) files["examples/welcome"] = all.filter(inWelcome);
  }
  if (existsSync(join(site, "index.json"))) {
    files["site/examples"] = walk(site);
    files["examples/index.json"] = [join(site, "index.json")];
  }
  return files;
}

// (the packs' files, lib/algos/<sha256>.*, web/algos-chunk.mts: a row for each area's module and each Python file, by the
// name their index gives them)
export function packNames(engine, names) {
  const at = names.find((n) => /^lib\/algos\/index-[0-9a-f]{64}\.json$/.test(n));
  if (at === undefined) return {};
  const { areas, python } = JSON.parse(readFileSync(join(engine, at), "utf8")), out = { [at]: "engine/lib/algos/index" };
  for (const [area, sha] of Object.entries(areas)) out[`lib/algos/${sha}.wasm`] = `engine/lib/algos/${area}.wasm`;
  for (const [path, sha] of Object.entries(python)) out[`lib/algos/${sha}.json`] = `engine/lib/algos/${path}`;
  return out;
}

export function buildFiles(rootDir, latexRecipe = ownLatexRecipe) {
  const files = {};
  const dist = join(rootDir, "web", "dist");
  const latest = JSON.parse(readFileSync(join(dist, "engine", "latest.json"), "utf8"));
  const engine = join(dist, "engine", latest.id);
  const manifest = JSON.parse(readFileSync(join(engine, "manifest.json"), "utf8"));
  const packs = packNames(engine, Object.keys(manifest.files));
  for (const [name, f] of Object.entries(manifest.files)) {
    const m = /^lib\/(.+)\.(src|pre)\.[0-9a-f]{16}\.json$/.exec(name);
    const key = m ? `engine/lib/${m[1]}.${m[2]}` : name.startsWith("lib/tzdata/") ? "engine/lib/tzdata" : packs[name] ?? `engine/${name}`;
    const file = join(engine, name);
    (files[key] ??= []).push(existsSync(file) ? file : f.size);
  }
  for (const f of ["pyjs.cjs", "lib.gen.js", "packages.gen.js"]) files[`cli/${f}`] = [join(rootDir, "build", "cli", f)];
  // (the CLI's LaTeX command module, and the notebook page's sidecar (#18145: the LaTeX editor's modules and the examples
  //  gallery's files, scripts/cli-sidecar.mjs), both beside the bundle in the npm package; each its own row)
  if (existsSync(join(rootDir, "build", "cli", "sagebrush-latex.cjs"))) files["cli/sagebrush-latex.cjs"] = [join(rootDir, "build", "cli", "sagebrush-latex.cjs")];
  const side = join(rootDir, "build", "cli", "page-sidecar.bin");
  if (existsSync(side)) files["cli/page-sidecar.bin"] = [side];
  // (the packs' modules, beside it too: scripts/algos-archive.mjs)
  const packsFile = join(rootDir, "build", "cli", "sagebrush-algos.bin");
  if (existsSync(packsFile)) files["cli/sagebrush-algos.bin"] = [packsFile];
  Object.assign(files, examplesFiles(rootDir));
  const latex = latexFiles(rootDir, latexRecipe);
  Object.assign(files, latex.files);
  const page = pageFiles(rootDir);
  Object.assign(files, page.files);
  return { files, extra: { ...latex.extra, ...page.extra } };
}

// The Agents page (web/agents, built into web/dist/agents): what its start downloads as one row (page/start: the page's
// HTML, with the styles and small scripts the build puts into it, and every script and style sheet the HTML names) and
// the sum of each one's gzip as another (page/start.gzip), then a row for each other script, style sheet or WebAssembly
// file of its folder, which the page fetches later (page/lazy/<name>, so that no file's name is the start's row; the hash
// a name ends in dropped, so a row keeps its name from build to build).
// The page is the HTML with the agents script's own <script> tag, at the site's root or, before it moved there, at
// /agents/: the same rows wherever it is. A page that only preloads that script, such as a redirect, isn't it.
// Fails closed when a file it names isn't in the build, when the script is there and no page loads it, or when two files
// would be one row.
export const PAGE_BUNDLES = ["page/start", "page/start.gzip"];
// the paths of the site's own files that `html`, served at the path `at`, asks for by its tags (a script put into the
// page is no tag of the page's), each once however it is written, and which of them a <script> tag runs
export function pageAsks(html, at = "/") {
  const tags = html.replace(/<!--[\s\S]*?-->/g, "").replace(/(<(script|style)\b[^>]*>)[\s\S]*?<\/\2\s*>/gi, "$1"), all = new Set(), run = new Set();
  const site = "https://site.invalid";
  for (const [tag, kind] of tags.matchAll(/<(script|link)\b[^>]*>/gi)) {
    const attr = (n) => new RegExp("\\s" + n + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i").exec(tag)?.slice(1).find((v) => v !== undefined);
    const script = kind.toLowerCase() === "script";
    if (!script && !(attr("rel") ?? "").toLowerCase().split(/\s+/).some((r) => ["modulepreload", "preload", "stylesheet"].includes(r))) continue;
    const named = attr(script ? "src" : "href");
    if (!named) continue;
    const url = new URL(named, site + at);
    if (url.origin !== site) continue;
    const path = decodeURIComponent(url.pathname);
    all.add(path);
    if (script) run.add(path);
  }
  return { all: [...all], run: [...run] };
}
export function pageFiles(rootDir) {
  const dist = join(rootDir, "web", "dist"), dir = join(dist, "agents"), later = [];
  if (existsSync(dir)) (function walk(d) {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)))
      if (e.isDirectory()) walk(join(d, e.name)); else if (e.isFile() && /\.(m?js|css|wasm)$/.test(e.name)) later.push(join(d, e.name));
  })(dir);
  const isMain = (path) => /\/agents(-[0-9a-f]{16})?\.js$/.test(path);
  const page = [["/", join(dist, "index.html")], ["/agents/", join(dir, "index.html")]].filter(([, file]) => existsSync(file))
    .map(([at, file]) => ({ file, html: readFileSync(file, "utf8"), at })).find((p) => pageAsks(p.html, p.at).run.some(isMain));
  if (!page) {
    if (later.some((f) => isMain("/" + relative(dir, f)))) throw new Error("web/dist: the agents script is built, but neither index.html nor agents/index.html loads it: the page's start can't be measured");
    return { files: {}, extra: {} };
  }
  const start = [page.file, ...pageAsks(page.html, page.at).all.map((path) => {
    const f = join(dist, path);
    if (!existsSync(f) || !statSync(f).isFile()) throw new Error(relative(dist, page.file) + " names " + path + ", which isn't in web/dist: the page's start can't be measured");
    return f;
  })];
  const files = { "page/start": start }, bytes = start.map((f) => readFileSync(f));
  for (const f of later) {
    // (a copy of a script of the start, agents.js beside agents-<hash>.js, or of one put into the HTML isn't a download more)
    const b = readFileSync(f);
    if (bytes.some((s) => s.equals(b)) || page.html.includes("<script>\n" + b.toString("utf8") + "</script>")) continue;
    const row = "page/lazy/" + relative(dir, f).split(sep).join("/").replace(/-[0-9a-f]{16}(\.[a-z]+)$/, "$1").replace(/\.js$/, "");
    if (Object.hasOwn(files, row)) throw new Error("web/dist: " + [files[row][0], f].map((x) => relative(dist, x)).join(" and ") + " would both be the row " + row);
    files[row] = [f];
  }
  return { files, extra: { "page/start.gzip": bytes.reduce((n, b) => n + gz(b), 0) } };
}

// The LaTeX editor's group and its lazy chunks (#14607), as scripts/latex-group.mjs reads them from web/dist: the
// group's JS as one row (latex/group, raw bytes) and its gzip as another (latex/group.gzip, the sum of each file's own
// zlib level 9), and each lazy chunk present as two rows of its own, raw and gzip the same way
// (latex/sagebrush-latex-<name> and ….gzip). Measured on the base and
// the merge by the same job, so the gate compares like with like; a build without the LaTeX editor has none of them.
// Each build is measured with its own tree's group definition (loadLatexRecipe: that tree's scripts/latex-group.mjs),
// because which chunks are lazy is the build's own: a chunk a change removes or renames would otherwise count in the
// base's eager group and hide the change's real growth.
// A tree whose commit tracks scripts/latex-group.mjs but whose checkout lacks it fails closed rather than falling back to
// this script's own list (#15685); only a tree with no such file in its commit (before #14607, or not a checkout) does.
// The commit's tree entry decides, not the blob: a blobless or sparse checkout can lack the file's content while its
// commit still tracks it. A failed lookup in a checkout fails closed.
export function tracksLatexRecipe(rootDir) {
  const top = spawnSync("git", ["-C", rootDir, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (top.status !== 0 || realpathSync(top.stdout.trim()) !== realpathSync(rootDir)) return false;
  const entry = spawnSync("git", ["-C", rootDir, "ls-tree", "HEAD", "--", "scripts/latex-group.mjs"], { encoding: "utf8" });
  if (entry.status !== 0) throw new Error(rootDir + ": can't read its commit's tree to tell whether it tracks scripts/latex-group.mjs: " + (entry.stderr || "").trim());
  return entry.stdout.trim() !== "";
}
export async function loadLatexRecipe(rootDir) {
  const f = join(rootDir, "scripts", "latex-group.mjs");
  if (!existsSync(f)) {
    if (tracksLatexRecipe(rootDir)) throw new Error(f + " is in this tree's commit but not in its checkout: no LaTeX group definition to measure this build with");
    return ownLatexRecipe;
  }
  const r = await import(pathToFileURL(f).href);
  if (typeof r.latexGroup !== "function" || !r.LATEX_LAZY || typeof r.LATEX_LAZY !== "object") throw new Error(f + ": no latexGroup and LATEX_LAZY to measure this build's LaTeX group with");
  return r;
}
export function latexFiles(rootDir, { latexGroup, LATEX_LAZY } = ownLatexRecipe) {
  const web = join(rootDir, "web"), dist = join(web, "dist");
  if (!existsSync(dist)) return { files: {}, extra: {} };
  const all = new Map();
  (function walk(d) {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p); else if (e.isFile()) all.set(relative(web, p).split(sep).join("/"), p);
    }
  })(dist);
  const g = latexGroup(all);
  if (!g.js.length) return { files: {}, extra: {} };
  const files = { "latex/group": g.js.map((n) => all.get(n)) }, extra = { "latex/group.gzip": g.gzip };
  for (const n of Object.values(LATEX_LAZY)) if (all.has(n)) {
    const row = "latex/" + n.slice("dist/".length).replace(/\.js$/, "");
    files[row] = [all.get(n)];
    extra[row + ".gzip"] = gz(readFileSync(all.get(n)));
  }
  return { files, extra };
}

export async function measure(rootDir) {
  const { files, extra } = buildFiles(rootDir, await loadLatexRecipe(rootDir));
  return measureFiles(files, rootDir, await stampedValues(rootDir), extra);
}

// ---------------------------------------------------------------------------
// Records

function observed(cmd) {
  const r = spawnSync(cmd, ["--version"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim().replace(/^v/, "") : null;
}
// The measurement recipe: this script and the LaTeX group definition beside it, which it imports (#15685). A change to
// either is a different recipe, so a record made under the old one is refused.
export const recipeSha256 = (self, latex) => sha256(Buffer.concat([Buffer.from(self), Buffer.from("\0scripts/latex-group.mjs\0"), Buffer.from(latex)]));
const ownRecipeSha256 = () => recipeSha256(readFileSync(SELF), readFileSync(join(dirname(SELF), "latex-group.mjs")));
export function currentKey() {
  return { bun: observed("bun"), node: process.version.replace(/^v/, ""), measure_sha256: ownRecipeSha256() };
}
const sameKey = (a, b) => !!a && !!b && a.bun === b.bun && a.node === b.node && a.measure_sha256 === b.measure_sha256;
export { sameKey };

export function makeRecord({ commit, tree, event, run, key, m }) {
  return { format: RECORD_FORMAT, v: 1, repo: REPO, commit, tree, event, run, key, bundles: m.bundles, sizes: m.sizes, neutral: m.neutral };
}

// Why a record can't be used for `commit`, or [] (an error, never a zero baseline)
export function recordProblems(rec, commit) {
  const p = [];
  if (!rec || typeof rec !== "object") return ["not a record"];
  if (rec.format !== RECORD_FORMAT || rec.v !== 1) p.push(`format ${rec.format} v${rec.v}, not ${RECORD_FORMAT} v1`);
  if (rec.repo !== REPO) p.push(`repo ${rec.repo}, not ${REPO}`);
  if (commit !== undefined && rec.commit !== commit) p.push(`commit ${rec.commit}, not ${commit}`);
  if (!rec.key || typeof rec.key.measure_sha256 !== "string" || typeof rec.key.bun !== "string" || typeof rec.key.node !== "string") p.push("no comparability key");
  if (!Array.isArray(rec.bundles) || !rec.sizes || typeof rec.sizes !== "object" || Array.isArray(rec.sizes)) return [...p, "no bundles or sizes"];
  if (rec.bundles.length > LIMITS.entries || rec.bundles.some((s) => typeof s !== "string" || !s || longString(s))) return [...p, `more than ${LIMITS.entries} bundles, or a name over ${LIMITS.string_chars} characters`];
  if (rec.bundles.some((s) => !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(s))) return [...p, "bundle names must be printable path-like names"];
  const listed = [...rec.bundles].sort(), keys = Object.keys(rec.sizes).sort();
  if (new Set(listed).size !== listed.length) p.push("a bundle is listed twice");
  if (jcs(listed) !== jcs(keys)) p.push("sizes don't have exactly the listed bundles");
  for (const [k, v] of Object.entries(rec.sizes)) if (!isNat(v)) p.push(`${k}: ${v} is not a non-negative safe integer`);
  if (rec.neutral !== undefined) for (const [k, v] of Object.entries(rec.neutral)) if (!Number.isSafeInteger(v)) p.push(`${k}: neutral ${v} is not a safe integer`);
  return p;
}

// ---------------------------------------------------------------------------
// Stateless per-change backstop. The larger allowance avoids percentage noise
// on small files and scales with large bundles; exact boundaries pass.
export const TOOLCHAIN = { bun: "1.4.4", node: "24.22.3" };
export const ABSOLUTE_ALLOWANCE = 50_000; // decimal KB, not KiB
export const growthLimit = (base) => Math.max(Math.floor(base / 50), ABSOLUTE_ALLOWANCE);
// The examples gallery's content, fetched only when someone opens the gallery (web/examples/open.ts; never in the
// service worker's lists or the CLI): its own per-change limit, still failing closed above it.  The first-visit
// notebooks (examples/welcome) are in the initial download and keep the code backstop above.  The desktop app builds
// the gallery into its installer (app/build-examples.ts), which this gate doesn't measure.
export const CONTENT_BUNDLES = ["examples/corpus", "site/examples", "examples/index.json"];
export const CONTENT_ALLOWANCE = 256_000; // decimal KB, not KiB
// The LaTeX editor's group (#14607): loaded whenever a LaTeX document is opened, so its own per-change limit, 1% of the
// base with no 50,000 B floor (about 3.5 KB raw and 1.2 KB gzip at 348 KB / 120 KB). scripts/latex-group.mjs's LATEX_CAPS
// stays as a long-term ceiling.
// Each of its lazy chunks, raw and gzip: 2% of the base, at least 1,024 B raw and 400 B gzip (most chunks are a few KB, so
// the general 50,000 B would never stop one). Their long-term ceilings are LATEX_LAZY_CAPS, beside the group's.
export const LATEX_BUNDLES = ["latex/group", "latex/group.gzip"];
export const latexLimit = (base) => Math.floor(base / 100);
// (every latex/ row that isn't the group's, whatever the file is called: a pattern for the names would leave a chunk it
// doesn't match, such as sagebrush-latex-a.meta.js or …-tikz_plot.js, on the general 50,000 B. A chunk whose own name ends
// in .gzip can't be told from another's gzip row; the pair rule below fails it.)
export const isLatexChunk = (bundle) => bundle.startsWith("latex/") && !LATEX_BUNDLES.includes(bundle);
export const LATEX_CHUNK_FLOOR = { raw: 1024, gzip: 400 };
export const latexChunkLimit = (bundle, base) => Math.max(Math.floor(base / 50), bundle.endsWith(".gzip") ? LATEX_CHUNK_FLOOR.gzip : LATEX_CHUNK_FLOOR.raw);
// The algorithm packs' WebAssembly (engine/algos-<area>): an area's module is fetched at the first call into it, so what
// counts is its whole size, at most 1,000,000 B, and one change may take it there. The command-line program's file of all
// the modules grows with each group of packs: by at most 1,500,000 B in a change, and to 16,000,000 B in all. A new row of
// either is held to its limit too, from a base of zero (evaluate). A pack's Python files keep the backstop above.
export const isPackModule = (bundle) => /^engine\/lib\/algos\/[^/]+\.wasm$/.test(bundle);
export const PACKS_FILE = "cli/sagebrush-algos.bin";
export const PACK_MODULE_CAP = 1_000_000, PACKS_FILE_GROWTH = 1_500_000, PACKS_FILE_CAP = 16_000_000; // decimal, not MiB
const isPacks = (bundle) => bundle === PACKS_FILE || isPackModule(bundle);
export const packsLimit = (bundle, base) => Math.max(0, bundle === PACKS_FILE ? Math.min(PACKS_FILE_GROWTH, PACKS_FILE_CAP - base) : PACK_MODULE_CAP - base);
export const limitOf = (bundle, base) => (isPacks(bundle) ? packsLimit(bundle, base) : CONTENT_BUNDLES.includes(bundle) ? CONTENT_ALLOWANCE : LATEX_BUNDLES.includes(bundle) ? latexLimit(base) : isLatexChunk(bundle) ? latexChunkLimit(bundle, base) : growthLimit(base));
const fmt = (n) => n > 0 ? "+" + n : String(n);

// side: a change into a track that merges master in (testedTransition's side) is also compared with that master
// commit, measured too.  A bundle's growth fails only when it is over the limit against both: a byte that is in
// either parent already passed this gate where it landed (master's own pull requests, or the track's).
export function evaluate({ mode = "transition", merge, base, side }) {
  const problems = recordProblems(merge?.record);
  const notes = [], rows = [];
  const M = merge?.record, N = base?.record, S = side?.record;
  if (mode !== "absolute") problems.push(...recordProblems(N, base?.commit).map((p) => "base: " + p));
  if (side) problems.push(...recordProblems(S, side.commit).map((p) => "master side: " + p));
  // The LaTeX group's two rows come as a pair in every record the gate reads, whatever the mode (#15685).
  for (const [who, R] of [["merge", M], ["base", mode !== "absolute" ? N : null], ["master side", S]]) {
    if (!R) continue;
    const has = LATEX_BUNDLES.filter((b) => Object.hasOwn(R.sizes, b));
    if (has.length && has.length !== LATEX_BUNDLES.length) problems.push(who + ": the LaTeX group is measured incompletely (" + has.join(", ") + " without " + LATEX_BUNDLES.filter((b) => !has.includes(b)).join(", ") + ")");
    // (and each lazy chunk's two)
    for (const b of Object.keys(R.sizes).filter(isLatexChunk)) {
      const other = b.endsWith(".gzip") ? b.slice(0, -".gzip".length) : b + ".gzip";
      if (!Object.hasOwn(R.sizes, other)) problems.push(who + ": a lazy LaTeX chunk is measured incompletely (" + b + " without " + other + ")");
    }
    // (and the Agents page's start, its bytes and their gzip)
    const start = PAGE_BUNDLES.filter((b) => Object.hasOwn(R.sizes, b));
    if (start.length === 1) problems.push(who + ": the Agents page's start is measured incompletely (only " + start[0] + ")");
  }
  if (problems.length) return { ok: false, problems, notes, rows };
  if (M.key.bun !== TOOLCHAIN.bun || M.key.node !== TOOLCHAIN.node)
    problems.push("measurement must use pinned bun " + TOOLCHAIN.bun + " and node " + TOOLCHAIN.node);
  if (mode !== "absolute" && !sameKey(M.key, N.key)) problems.push("base and merge measurement keys differ: rebuild both with this run's recipe and pins");
  if (side && !sameKey(M.key, S.key)) problems.push("master side and merge measurement keys differ: rebuild both with this run's recipe and pins");
  if (problems.length) return { ok: false, problems, notes, rows };
  if (side) notes.push("A master merge into a track: each bundle is also compared with master " + side.commit + "; growth fails only when it is over the limit against both.");
  if (mode === "absolute") {
    for (const bundle of M.bundles.filter((s) => s !== "registry/packages")) rows.push({ bundle, merge: M.sizes[bundle] });
    notes.push("No base for this event: sizes reported without a growth comparison.");
  } else {
    // A merge that stops measuring a group its base measured fails closed (#15685): a vanished row most likely means the
    // build or its measurement broke, not that the editor went.
    for (const b of LATEX_BUNDLES) if (Object.hasOwn(N.sizes, b) && !Object.hasOwn(M.sizes, b))
      problems.push(b + ": measured on the base but not on the merge (the LaTeX group is no longer measured: fix the build or the measurement; removing the editor also removes the row from LATEX_BUNDLES)");
    // (the same for the Agents page's start; a lazy file's row may go, reported as removed)
    for (const b of PAGE_BUNDLES) if (Object.hasOwn(N.sizes, b) && !Object.hasOwn(M.sizes, b))
      problems.push(b + ": measured on the base but not on the merge (the Agents page's start is no longer measured: fix the build or pageFiles)");
    // Old records can contain a package count; it is not a byte measurement.
    const names = [...new Set([...N.bundles, ...M.bundles])].filter((s) => s !== "registry/packages").sort();
    for (const bundle of names) {
      const before = Object.hasOwn(N.sizes, bundle) ? N.sizes[bundle] : 0;
      const after = Object.hasOwn(M.sizes, bundle) ? M.sizes[bundle] : 0;
      const delta = after - before, limit = limitOf(bundle, before);
      const note = !Object.hasOwn(N.sizes, bundle) ? "new" : !Object.hasOwn(M.sizes, bundle) ? "removed" : "";
      rows.push({ bundle, base: before, merge: after, delta, limit, note });
      const gated = Object.hasOwn(N.sizes, bundle) || isPacks(bundle);
      if (gated && delta > limit && side && Object.hasOwn(S.sizes, bundle)) {
        const sideDelta = after - S.sizes[bundle];
        if (sideDelta <= limitOf(bundle, S.sizes[bundle])) {
          notes.push(bundle + ": " + fmt(delta) + " over the track's base, but " + fmt(sideDelta) + " against master " + side.commit.slice(0, 12) + ": master's own growth, which passed this gate on master");
          continue;
        }
      }
      if (gated && delta > limit) problems.push(bundle + ": growth " + fmt(delta) + " exceeds " + limit + " bytes " + (bundle === PACKS_FILE ? "(the packs' file: 1,500,000 B in a change, 16,000,000 B in all)" : isPackModule(bundle) ? "(a pack area's module: at most 1,000,000 B in all)" : CONTENT_BUNDLES.includes(bundle) ? "(the examples content limit, 256,000 B)" : LATEX_BUNDLES.includes(bundle) ? "(the LaTeX group's limit, 1% of its base: a smaller change, or a size review's size-accepted)" : isLatexChunk(bundle) ? "(a lazy LaTeX chunk's limit, 2% of its base and at least 1,024 B raw or 400 B gzip: a smaller change, or a size review's size-accepted)" : "(both 2% and 50,000 B)"));
    }
  }
  return { ok: problems.length === 0, problems, notes, rows };
}

export const GATE_INPUTS = [
  /^scripts\/size-measure\.mjs$/, /^scripts\/latex-group\.mjs$/, /^scripts\/size-budget\.mjs$/, /^size-budget\.json$/,
  /^\.github\/workflows\//, /^package\.json$/, /^pnpm-lock\.yaml$/, /^\.nvmrc$/,
  /^heap-budget\.json$/, /^scripts\/heap-budget\.mjs$/, /^core-api-surface\.json$/,
  /^scripts\/core-api-surface\.mjs$/, /^scripts\/ci-paths\.mjs$/,
];
export const gateInputs = (files) => files.filter((f) => GATE_INPUTS.some((re) => re.test(f)));

const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const event = () => process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")) : {};

// The branch an event lands on: a pull request's or queue's base branch, a push's branch.
export function targetBranch(name, ev, ref = process.env.GITHUB_REF) {
  const strip = (r) => (typeof r === "string" ? r.replace(/^refs\/heads\//, "") : null);
  if (name === "pull_request") return strip(ev.pull_request?.base?.ref);
  if (name === "merge_group") return strip(ev.merge_group?.base_ref);
  if (name === "push") return strip(ev.ref ?? ref);
  return null;
}

// Bind to the tested event, never today's master tip. Dispatch compares with
// the merge-base and does not require updating a branch just for size.
// A change into a track (track/*) that brings master commits in (master's merge-base with the tested commit isn't
// in the track's base) is also measured against that master commit, its "side": evaluate's both-parents rule.
export function testedTransition(opts = {}) {
  const t = transitionOf(opts);
  const { cwd = root, name = process.env.GITHUB_EVENT_NAME ?? "local", ev = event(), ref = process.env.GITHUB_REF } = opts;
  if (t.mode !== "transition" || !t.base || name === "workflow_dispatch" || !(targetBranch(name, ev, ref) ?? "").startsWith("track/")) return t;
  const g = (...a) => execFileSync("git", a, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
  let tip = opts.master ?? process.env.SIZE_DISPATCH_MASTER;
  if (!tip) {
    const r = spawnSync("git", ["rev-parse", "--verify", "--quiet", "refs/remotes/origin/master"], { cwd, encoding: "utf8" });
    if (r.status !== 0) throw new Error("a change into a track needs refs/remotes/origin/master (checkout fetch-depth: 0) to find the master it merges");
    tip = r.stdout.trim();
  }
  // (the side is the newest commit on master's first-parent line that the tested commit contains: the master commit
  // the change merges.  A mere common ancestor could be track work that master merged in turn, whose growth master's
  // own merge may have resolved away; it is never a side)
  // (only master's first-parent commits the change doesn't have are listed: the side is the first parent of the oldest,
  // or the tip itself when there are none; a root commit has no first parent, so no side)
  const newer = g("rev-list", "--first-parent", tip, "^" + t.merge).split("\n").filter(Boolean);
  const side = !newer.length ? tip : spawnSync("git", ["rev-parse", "--verify", "--quiet", newer.at(-1) + "^1"], { cwd, encoding: "utf8" }).stdout.trim();
  // (master as resolved, kept for every change into a track, so the gate job reaches the same answer as size-base)
  if (!side) return { ...t, master: tip };
  const inBase = spawnSync("git", ["merge-base", "--is-ancestor", side, t.base], { cwd }).status === 0;
  return inBase ? { ...t, master: tip } : { ...t, side, master: tip };
}

function transitionOf({ cwd = root, name = process.env.GITHUB_EVENT_NAME ?? "local", ev = event(), master = process.env.SIZE_DISPATCH_MASTER } = {}) {
  const g = (...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
  const merge = g("rev-parse", "HEAD");
  const parents = g("rev-list", "--parents", "-n", "1", merge).split(" ").slice(1);
  if (name === "pull_request") {
    if (parents.length !== 2 || parents[1] !== ev.pull_request?.head?.sha) throw new Error("tested commit is not the pull request's two-parent merge");
    return { mode: "transition", merge, base: parents[0], head: parents[1] };
  }
  if (name === "merge_group") {
    // A cumulative queue head can contain earlier entries, so its base need not be HEAD^1:
    // measure the whole group, from the queue's base to the tested commit, as one transition.
    const { base_sha: base, head_sha: groupHead } = ev.merge_group ?? {};
    if (!/^[0-9a-f]{40}$/.test(base ?? "") || groupHead !== merge) throw new Error("merge_group needs base_sha and a head_sha equal to the tested commit");
    if (base === merge) throw new Error("merge_group base_sha is the tested commit");
    g("merge-base", "--is-ancestor", base, merge);
    return { mode: "transition", merge, base, head: merge };
  }
  if (name === "push" && ev.before && !/^0{40}$/.test(ev.before)) {
    g("merge-base", "--is-ancestor", ev.before, merge);
    return { mode: "transition", merge, base: ev.before };
  }
  if (name === "workflow_dispatch") {
    const tip = master || g("rev-parse", "refs/remotes/origin/master");
    // Exactly one base; criss-cross ambiguity is not a zero baseline.
    const bases = g("merge-base", "--all", merge, tip).split("\n");
    if (bases.length !== 1) throw new Error("dispatch needs exactly one merge-base");
    return bases[0] === merge ? { mode: "absolute", merge, master: tip } :
      { mode: "transition", merge, base: bases[0], master: tip };
  }
  return { mode: "absolute", merge };
}

function readRecord(dir, name) {
  const file = join(dir, name);
  const over = overCap(name, statSync(file).size, LIMITS.record_bytes);
  if (over) throw new Error(over);
  return strictParse(readFileSync(file, "utf8"));
}

// (a record made by this run, in this attempt or an earlier one: "re-run failed jobs" runs the gate again and keeps the
// jobs that passed, whose records name the attempt they ran in.  Such a record is of the same commit and tree, by the
// same job and recipe, all checked, so only a later attempt's, or one that isn't a plain number, is refused)
const ATTEMPT = /^[1-9][0-9]{0,8}$/;
const attemptOk = (got, now) => ATTEMPT.test(String(got)) && ATTEMPT.test(String(now)) && Number(got) <= Number(now);
export function producerProblems(rec, commit, tree, job, env = process.env) {
  const p = recordProblems(rec, commit);
  if (rec?.tree !== tree) p.push("record tree does not match " + commit);
  if (env.GITHUB_RUN_ID && (String(rec?.run?.id) !== env.GITHUB_RUN_ID ||
      !attemptOk(rec?.run?.attempt, env.GITHUB_RUN_ATTEMPT) || rec?.run?.job !== job))
    p.push("record producer does not match this run, this or an earlier attempt, and " + job + " job");
  if (env.GITHUB_EVENT_NAME && rec?.event !== env.GITHUB_EVENT_NAME) p.push("record event does not match this run");
  return p;
}

async function gate() {
  const t = testedTransition(), lines = ["## Per-change size comparison", "",
    "Backstop: existing-bundle growth must exceed both 2% of the base and 50,000 bytes to fail; the examples gallery's content (" + CONTENT_BUNDLES.join(", ") + "), fetched only when the gallery is opened, fails above 256,000 bytes; the LaTeX editor's group (" + LATEX_BUNDLES.join(", ") + ") fails above 1% of its base, and fails when the merge no longer measures it; each of its lazy chunks fails above 2% of its base, at least 1,024 bytes raw or 400 gzip. Equality passes. New bundles are reported, not gated.", ""];
  let result;
  try {
    if (process.argv.includes("--docs-only")) {
      if (!t.base) throw new Error("docs-only needs a base");
      const files = git("diff", "--name-only", t.base, t.merge).split("\n").filter(Boolean);
      if (gateInputs(files).length || process.env.SIZE_GATE_NODE === "true" || process.env.SIZE_GATE_WEB === "true")
        throw new Error("measurement or gate inputs changed but the measurement did not run");
      result = { ok: true, problems: [], notes: ["No measured or gate inputs changed."], rows: [] };
    } else {
      const dir = arg("--records"), M = readRecord(dir, "merge-record.json");
      const N = t.base ? readRecord(dir, "base-record.json") : null;
      const S = t.side ? readRecord(dir, "side-record.json") : null;
      const p = producerProblems(M, t.merge, git("rev-parse", t.merge + "^{tree}"), "size-totals");
      if (N) p.push(...producerProblems(N, t.base, git("rev-parse", t.base + "^{tree}"), "size-base"));
      if (S) p.push(...producerProblems(S, t.side, git("rev-parse", t.side + "^{tree}"), "size-base"));
      if (M.key?.measure_sha256 !== ownRecipeSha256()) p.push("record measurement recipe is not this run's script and LaTeX group definition");
      if (p.length) throw new Error(p.join("; "));
      result = evaluate({ mode: t.mode, merge: { record: M }, base: N && { commit: t.base, record: N }, side: S && { commit: t.side, record: S } });
    }
  } catch (e) { result = { ok: false, problems: [e.message], notes: [], rows: [] }; }
  result.tested = t;
  lines.push(result.ok ? "**PASS**" : "**FAIL**", "",
    "tested merge " + t.merge + ", base " + (t.base ?? "-") + ", head " + (t.head ?? "-") + (t.side ? ", master side " + t.side : ""), "",
    "| bundle | base | merge | delta | limit (B) | notes |", "|---|---:|---:|---:|---:|---|");
  const cell = (s) => String(s ?? "").replaceAll("|", "\\|").replace(/[\r\n]/g, " ");
  for (const r of result.rows) lines.push("| " + [r.bundle, r.base, r.merge, r.delta === undefined ? "" : fmt(r.delta), r.limit, r.note].map(cell).join(" | ") + " |");
  for (const n of result.notes) lines.push("- " + cell(n));
  for (const p of result.problems) lines.push("- **" + cell(p) + "**");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  console.log(lines.join("\n"));
  if (arg("--out")) writeFileSync(arg("--out"), JSON.stringify(result, null, 1) + "\n");
  process.exitCode = result.ok ? 0 : 1;
}

async function cli() {
  const mode = process.argv[2], dir = arg("--root") ?? root;
  if (mode === "--record" || mode === "--census") {
    const { buildProblems } = await import("./size-budget.mjs");
    const p = buildProblems(dir, TOOLCHAIN.bun);
    if (process.version !== "v" + TOOLCHAIN.node) p.push("recording requires node " + TOOLCHAIN.node);
    if (p.length) throw new Error(p.join("; "));
    const m = await measure(dir);
    if (m.problems.length) throw new Error(m.problems.join("; "));
    if (mode === "--census") return console.log(m.counts);
    const g = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" }).trim();
    const rec = makeRecord({ commit: g("rev-parse", "HEAD"), tree: g("rev-parse", "HEAD^{tree}"),
      event: process.env.GITHUB_EVENT_NAME ?? "local",
      run: { id: process.env.GITHUB_RUN_ID ?? null, attempt: process.env.GITHUB_RUN_ATTEMPT ?? null, job: process.env.GITHUB_JOB ?? null },
      key: currentKey(), m });
    writeFileSync(arg("--out"), JSON.stringify(rec, null, 1) + "\n");
    console.log("size record for " + rec.commit + ": " + rec.bundles.length + " bundles");
  } else if (mode === "--resolve-base") {
    const t = testedTransition(), dir = arg("--out-dir");
    mkdirSync(dir, { recursive: true });
    const out = (k, v) => process.env.GITHUB_OUTPUT ? appendFileSync(process.env.GITHUB_OUTPUT, k + "=" + v + "\n") : console.log(k + "=" + v);
    out("mode", t.mode);
    if (t.master) out("master", t.master);
    if (t.base) out("base", t.base);
    // (a master merge into a track: the master commit merged in is measured too)
    out("side", t.side ?? "");
    // Rebuild once with this run's measurement recipe; no stored budgets,
    // cached baselines, old-key builds or epoch migration.
    out("need_new", String(!!t.base));
  } else if (mode === "--gate") await gate();
  else throw new Error("usage: size-measure.mjs --record|--census|--resolve-base|--gate");
}
if (process.argv[1] === SELF) await cli();
