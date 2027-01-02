#!/usr/bin/env node
// The generated records: files derived from the source, built here and never committed (William, Dec 1 2026: a
// committed record is rewritten by most engine pull requests, so they collide, regenerate and go back for review).
// Each record is made by its own tree's generator, so a diff between two trees shows a change of the source or of the
// generator's policy alike.
//
//   node scripts/records.mjs build [--root DIR] [--out DIR] [--only NAME,...]   the records, into DIR (build/records)
//   node scripts/records.mjs sync-base [--master REF]   a master sync's base tree (syncBase), or nothing
//   node scripts/records.mjs diff --base REV [--accepted FILE] [--report-only]
//        the records of REV (its own generators, from git archive) and of this tree, compared: a summary of every
//        change, and the changes that need a reviewer's sign-off.  Exit 1 if a sign-off class is not accepted:
//        FILE is the JSON scripts/accepted.mjs prints for the pull request's head.  --report-only never fails
//        (a push to master).  The report also goes to $GITHUB_STEP_SUMMARY when that is set.
//
// The records:
//   matrix-alloc-sites.json   test/matrix_alloc_sites.py: the iteration and allocation sites of the matrix and
//                             vector code.  Sign-off: a new site, or a site whose count rose.
//   interrupt-matrix.json     web/interrupt-census.mjs --names, then web/interrupt-matrix-gen.py: an entry for every
//                             engine entry point and non-polling wasm module.  Sign-off: a name newly without a case
//                             (planned or a cheap candidate), a case lost, the compiler's back-edge check invalid or
//                             fewer of its sites, fewer poll sites in a runtime file.
//   arraybuffer-sites.json    scripts/arraybuffer-sites-check.mjs record(): the js-arraybuffer census's records by kind
//                             and the derived per-declaration entries (the reviewed classes stay committed, in
//                             test/arraybuffer-sites.json).  Sign-off: a record whose kind changed, a declaration
//                             newly allocating.  (Its census needs the TypeScript API devDependency: node_modules.)
// And for every record: a change to its generator, or to this gate's own files (records:generator-changed).
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MAX_ITEMS = 40;

// ---- the generators, run from the tree they describe

function matrixAlloc(root) {
  return JSON.parse(execFileSync("python3", [join(root, "test", "matrix_alloc_sites.py")], { encoding: "utf8", maxBuffer: 1 << 26 }));
}

function interruptMatrix(root, tmp) {
  const census = join(tmp, "interrupt-census.json");
  const env = { ...process.env, INTERRUPT_CENSUS_ROOT: root };
  writeFileSync(census, execFileSync(process.execPath, [join(root, "web", "interrupt-census.mjs"), "--names"], { encoding: "utf8", env, maxBuffer: 1 << 26 }));
  const out = join(tmp, "interrupt-matrix.json");
  // (a generator from before Dec 1 2026 takes no output path and writes web/interrupt-matrix.json under its cwd)
  execFileSync("python3", [join(root, "web", "interrupt-matrix-gen.py"), census, out], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  return JSON.parse(readFileSync(existsSync(out) ? out : join(root, "web", "interrupt-matrix.json"), "utf8"));
}

async function arraybuffer(root) {
  const check = await import(pathToFileURL(join(root, "scripts", "arraybuffer-sites-check.mjs")).href);
  if (check.record) return check.record(root);
  // (a tree from before Dec 1 2026: its gate computes the same, beside its committed copy)
  const g = check.gate(root, { table: check.readTable(root) });
  return (await import("./arraybuffer-sites-check.mjs")).recordOf(g.cur, g.derived);
}

// (generators: the files that decide a record, besides its sources; a change to one is a sign-off class of its own,
// records:generator-changed, since a generator that skips a pattern or calls a name a case shows only as mechanical
// removals or status changes)
export const RECORDS = {
  "matrix-alloc-sites.json": { make: (root) => matrixAlloc(root), paths: ["lib", "test/matrix_alloc_sites.py"], generators: ["test/matrix_alloc_sites.py"] },
  "interrupt-matrix.json": {
    make: (root, tmp) => interruptMatrix(root, tmp),
    generators: ["web/interrupt-census.mjs", "web/interrupt-matrix-gen.py"],
    // (whole source directories, not the files the census reads today: a census that starts reading a new file,
    // e.g. engine/web/src/series_ops.rs, must find it in the base tree too)
    paths: ["lib", "src", "engine/web/src", "engine/sym/src", "engine/mpoly/src", "web/interrupt-census.mjs", "web/interrupt-matrix-gen.py"],
  },
  // (the census's tsconfig and scanned directories, its scripts and a reviewed generator's input closure, its table)
  "arraybuffer-sites.json": {
    make: (root) => arraybuffer(root),
    paths: ["tsconfig.json", "pyparse", "src", "web", "scripts", "test/arraybuffer-sites.json"],
    generators: ["scripts/arraybuffer-sites.mjs", "scripts/arraybuffer-sites-check.mjs"],
  },
};

export async function buildAll(root, out, only = null) {
  mkdirSync(out, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), "records-"));
  try {
    const got = {};
    for (const [name, r] of Object.entries(RECORDS)) {
      if (only && !only.includes(name)) continue;
      got[name] = await r.make(root, tmp);
      writeFileSync(join(out, name), JSON.stringify(got[name], null, 1) + "\n");
    }
    return got;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ---- the comparison: every change, and the ones that need a sign-off

export function compareMatrixAlloc(base, head) {
  const signoff = [], mechanical = [];
  for (const [k, n] of Object.entries(head)) {
    if (!(k in base)) signoff.push(`new site: ${k}`);
    else if (n > base[k]) signoff.push(`count ${base[k]} -> ${n}: ${k}`);
    else if (n < base[k]) mechanical.push(`count ${base[k]} -> ${n}: ${k}`);
  }
  for (const k of Object.keys(base)) if (!(k in head)) mechanical.push(`removed: ${k}`);
  return { "matrix-alloc:new-site": signoff, mechanical };
}

const UNCOVERED = new Set(["planned", "cheap-candidate"]);

export function compareInterrupt(base, head) {
  const out = { "interrupt:uncovered": [], "interrupt:case-lost": [], "interrupt:backedges": [], "interrupt:poll-sites": [], mechanical: [] };
  const b = new Map(base.entries.map((e) => [e.transport, e])), h = new Map(head.entries.map((e) => [e.transport, e]));
  for (const [t, e] of h) {
    const was = b.get(t);
    if (UNCOVERED.has(e.status) && (!was || !UNCOVERED.has(was.status))) out["interrupt:uncovered"].push(`${t}: ${e.status} (${e.family ?? "no family"})`);
    else if (was && was.status === "case" && e.status !== "case") out["interrupt:case-lost"].push(`${t}: case -> ${e.status}`);
    else if (!was) out.mechanical.push(`new: ${t} (${e.status})`);
    else if (was.status !== e.status) out.mechanical.push(`${t}: ${was.status} -> ${e.status}`);
  }
  for (const t of b.keys()) if (!h.has(t)) out.mechanical.push(`removed: ${t}`);
  const bb = base.fingerprints.backedges, hb = head.fingerprints.backedges;
  if (!hb.valid) out["interrupt:backedges"].push("the compiler's back-edge check (src/emit.ts INTR_CHECK) is no longer valid");
  if (hb.sites < bb.sites) out["interrupt:backedges"].push(`back-edge check sites ${bb.sites} -> ${hb.sites}`);
  // (the same count of sites, still valid, can still poll less: the emitted check's text or the sites that emit it
  // changed, which the fingerprint's sha covers)
  else if (hb.valid && (hb.check !== bb.check || hb.sha !== bb.sha)) out["interrupt:backedges"].push(`back-edge check or its emitting sites changed (sha ${bb.sha} -> ${hb.sha})`);
  const bp = base.fingerprints.pollSites, hp = head.fingerprints.pollSites;
  for (const [f, n] of Object.entries(bp)) if ((hp[f] ?? 0) < n) out["interrupt:poll-sites"].push(`${f}: ${n} -> ${hp[f] ?? 0}`);
  for (const [f, n] of Object.entries(hp)) if (n > (bp[f] ?? 0)) out.mechanical.push(`poll sites ${f}: ${bp[f] ?? 0} -> ${n}`);
  for (const k of ["registries", "libModules"]) {
    if (JSON.stringify(base.fingerprints[k]) !== JSON.stringify(head.fingerprints[k])) out.mechanical.push(`fingerprint ${k} changed`);
  }
  return out;
}

// the gate's own files: a change to the comparison or the acceptance is a generator change too
// (and ci.yml's records job, by its text alone: "FILE#job" names a workflow's job; an edit elsewhere in ci.yml is not one)
export const GATE_FILES = ["scripts/records.mjs", "scripts/accepted.mjs", ".github/workflows/ci.yml#records"];

// a workflow job's lines, from "  NAME:" to the next job (or null when there is none)
export function jobText(text, name) {
  const lines = text.split("\n");
  const i = lines.indexOf(`  ${name}:`);
  if (i < 0) return null;
  let j = i + 1;
  while (j < lines.length && !/^  [A-Za-z0-9_-]+:\s*$/.test(lines[j]) && !/^[^\s#]/.test(lines[j])) j++;
  return lines.slice(i, j).join("\n").replace(/\s+$/, "");
}

export function generatorChanges(baseRoot, headRoot) {
  const files = [...new Set([...GATE_FILES, ...Object.values(RECORDS).flatMap((r) => r.generators)])];
  const read = (root, f) => {
    const [path, job] = f.split("#");
    const text = existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null;
    return job && text !== null ? jobText(text, job) : text;
  };
  return files.filter((f) => read(baseRoot, f) !== read(headRoot, f)).map((f) => (read(baseRoot, f) === null ? `new: ${f}` : read(headRoot, f) === null ? `removed: ${f}` : `changed: ${f}`));
}

const COMPARE = {
  "matrix-alloc-sites.json": compareMatrixAlloc,
  "interrupt-matrix.json": compareInterrupt,
  "arraybuffer-sites.json": async (base, head) => (await import("./arraybuffer-sites-check.mjs")).compareRecords(base, head),
};

// The classes needing a sign-off, each with its items; and the mechanical changes, per record.
export async function compareAll(base, head) {
  const signoff = {}, mechanical = {};
  for (const name of Object.keys(RECORDS)) {
    if (!(name in head)) continue;
    const { mechanical: m, ...classes } = await COMPARE[name](base[name], head[name]);
    mechanical[name] = m;
    for (const [c, items] of Object.entries(classes)) if (items.length) signoff[c] = items;
  }
  return { signoff, mechanical };
}

const list = (items) => items.slice(0, MAX_ITEMS).map((s) => `  - ${s}`).concat(items.length > MAX_ITEMS ? [`  - ... and ${items.length - MAX_ITEMS} more`] : []);

// The verdict: which sign-off classes the acceptance (scripts/accepted.mjs's JSON, or null) leaves unaccepted.
export function verdict({ signoff }, accepted) {
  const ok = accepted?.classes ?? {};
  return Object.keys(signoff).filter((c) => !(c in ok));
}

export function report({ signoff, mechanical }, missing, accepted) {
  const lines = ["## Generated records (scripts/records.mjs)", ""];
  if (!Object.keys(signoff).length) lines.push("No change needs a sign-off.");
  else {
    lines.push("Changes that need a sign-off:");
    for (const [c, items] of Object.entries(signoff)) {
      const why = accepted?.classes?.[c];
      lines.push(`- **${c}** (${items.length}): ${why !== undefined ? `accepted: ${why}` : "NOT accepted"}`, ...list(items));
    }
  }
  for (const [name, items] of Object.entries(mechanical)) lines.push("", `${name}: ${items.length} mechanical change(s)`, ...list(items));
  if (missing.length) {
    lines.push(
      "",
      `FAILED: not accepted: ${missing.join(", ")}.  After the lane names what it accepts, the allowed account accepts it in one`,
      "whole comment: a first line `records-accepted <the head's 40-hex sha>`, then one line `<class>: <reason>` per class.",
    );
  }
  return lines.join("\n") + "\n";
}

// ---- a master sync's base (rlead's #6198, Dec 8 2026): a pull request into a track that merges new master history
// carries master's records, which the first parent (the track as it was) doesn't have, so every one of master's own
// changes would need a sign-off.  For such a sync the base is the first parent merged with the master commit it brings
// in: what the track would be with master and without the pull request's own changes, so only those show; or, when HEAD's
// tree is exactly that master commit's, master's own tree.  Null when it isn't a sync (no new master history, HEAD
// already on master, no master ref) or that merge conflicts (and HEAD isn't master's tree): the gate then
// diffs against the first parent, as before (fail closed: more to sign off, never less).
export function syncBase(git, masterRef = "origin/master") {
  const mb = (r) => {
    try {
      return git(["merge-base", r, masterRef]);
    } catch {
      return null;
    }
  };
  const head = mb("HEAD"), base = mb("HEAD^1");
  if (!head || !base || head === base) return null;
  try {
    if (git(["rev-parse", "HEAD"]) === head) return null;
    git(["merge-base", "--is-ancestor", base, head]);
  } catch {
    return null;
  }
  // (HEAD's tree is exactly the master commit it brings in, a track landed on master: master's records, so master's tree
  //  is the base.  #6198's track and master conflict, so the merge below can't make its base)
  try {
    if (git(["rev-parse", "HEAD^{tree}"]) === git(["rev-parse", `${head}^{tree}`])) return git(["rev-parse", `${head}^{tree}`]);
  } catch {
    return null;
  }
  try {
    const tree = git(["merge-tree", "--write-tree", "HEAD^1", head]).split("\n")[0];
    return /^[0-9a-f]{40,64}$/.test(tree) ? tree : null;
  } catch {
    // (a conflict: the pull request's own resolution could hide its changes, so no sync base; HEAD^1, fail closed)
    return null;
  }
}

// ---- the base tree: the record generators' inputs, from git archive

function extract(rev, dir) {
  const paths = [...new Set([...GATE_FILES, ...Object.values(RECORDS).flatMap((r) => [...r.paths, ...r.generators])].map((p) => p.split("#")[0]))];
  const present = paths.filter((p) => execFileSync("git", ["-C", ROOT, "ls-tree", "--name-only", rev, "--", p], { encoding: "utf8" }).trim());
  const tar = execFileSync("git", ["-C", ROOT, "archive", "--format=tar", rev, "--", ...present], { maxBuffer: 1 << 30 });
  execFileSync("tar", ["-x", "-C", dir], { input: tar });
  // (the census's TypeScript API: this tree's devDependencies)
  if (existsSync(join(ROOT, "node_modules"))) symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  const opt = (k, d) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : d);
  if (cmd === "build") {
    const root = resolve(opt("--root", ROOT)), out = resolve(opt("--out", join(ROOT, "build", "records")));
    const got = await buildAll(root, out, opt("--only")?.split(","));
    console.log(`records: ${Object.keys(got).join(", ")} in ${out}`);
    return 0;
  }
  if (cmd === "sync-base") {
    // (prints the base tree for a master sync, or nothing: ci.yml's records step uses it for pull requests into a track)
    const git = (args) => execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    const t = syncBase(git, opt("--master") ?? "origin/master");
    if (t) console.log(t);
    return 0;
  }
  if (cmd === "diff") {
    const rev = opt("--base");
    if (!rev) throw new Error("diff needs --base REV");
    const acceptedFile = opt("--accepted");
    const accepted = acceptedFile ? JSON.parse(readFileSync(acceptedFile, "utf8")) : null;
    const work = mkdtempSync(join(tmpdir(), "records-base-"));
    try {
      const baseRoot = join(work, "tree");
      mkdirSync(baseRoot);
      extract(rev, baseRoot);
      const base = await buildAll(baseRoot, join(work, "out"));
      const head = await buildAll(ROOT, join(ROOT, "build", "records"));
      const cmp = await compareAll(base, head);
      const gen = generatorChanges(baseRoot, ROOT);
      if (gen.length) cmp.signoff["records:generator-changed"] = gen;
      const missing = rest.includes("--report-only") ? [] : verdict(cmp, accepted);
      const text = report(cmp, missing, accepted);
      process.stdout.write(text);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
      return missing.length ? 1 : 0;
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  console.error("usage: node scripts/records.mjs build [--root DIR] [--out DIR] [--only NAME,...] | diff --base REV [--accepted FILE] [--report-only] | sync-base [--master REF]");
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
