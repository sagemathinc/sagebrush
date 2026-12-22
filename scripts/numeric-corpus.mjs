// Check NumPy or SciPy against its live oracle, or record a reviewed baseline.
// Usage: node scripts/numeric-corpus.mjs numpy|scipy|scipy-long [--part K/N | --write-expected [--allow-drop]]
// (--write-expected refuses, writing nothing, when a pinned program now fails or is missing, unless --allow-drop)
// (--part K/N: only the programs of part K of N, by partOf, each checked against its own expected-pass entries;
// test/conformance-numpy-{1,2}.test.ts run NumPy's in numpyParts parts so that each stays well inside a node test's timeout)
// (NUMERIC_CORPUS_GAINS=report: a program that passes but is not on the expected-pass list is reported, not failed, and
// added to the gains file, NUMERIC_CORPUS_GAINS_DIR (default build/numeric-gains) /<corpus>.json: a sorted JSON list of
// program names, each run's and each part's added to what is there. Regressions and missing programs fail as ever.
// Unset or empty, gains fail. For merged trees, where a gain is another change's doing: train runs, not PR CI)
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const versions = { numpy: "2.5.1", scipy: "1.18.1" };
export const numpyParts = 2;

// A program's part, 1..n: a stable hash of its file name (the Rill corpus's rule), so that adding a program moves no other
export const partOf = (name, n) => (parseInt(createHash("sha256").update(name).digest("hex").slice(0, 8), 16) % n) + 1;

function readExpected(file) {
  const expected = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(expected) || expected.some((name, i) =>
    typeof name !== "string" || !/^test_.*\.py$/.test(name) || (i > 0 && expected[i - 1] >= name))) {
    throw new Error("Expected-pass list must contain sorted, unique test program names");
  }
  return expected;
}

// The gains file for a corpus under report mode, or null when gains fail (the variable unset or empty)
export function gainsFile(name, env = process.env) {
  const mode = env.NUMERIC_CORPUS_GAINS ?? "";
  if (mode === "") return null;
  if (mode !== "report") throw new Error(`NUMERIC_CORPUS_GAINS must be "report" or unset, not ${JSON.stringify(mode)}`);
  return join(env.NUMERIC_CORPUS_GAINS_DIR || join(root, "build", "numeric-gains"), `${name}.json`);
}

// (adds names to a gains file: the union, sorted and unique. Parts may run at once on one machine, so the read and write
// hold a lock directory; one left by a process that died is broken after a minute)
export function addGains(file, names) {
  mkdirSync(dirname(file), { recursive: true });
  const lock = `${file}.lock`, start = Date.now();
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try {
        if (Date.now() - statSync(lock).mtimeMs > 60_000) rmdirSync(lock);
      } catch {}
      if (Date.now() - start > 120_000) throw new Error(`Could not lock ${file}`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    const have = existsSync(file) ? readExpected(file) : [];
    const all = [...new Set([...have, ...names])].sort();
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n");
    renameSync(tmp, file);
    return all;
  } finally {
    rmdirSync(lock);
  }
}

// (inScope: which programs this run checks, all of them by default; a part checks only its own programs: their
// expected-pass entries, and their rows (a row of another part's program is neither counted nor a gain). write: record the passing programs, gains included; a pinned program that now fails (a timeout is a failure) or is
// missing is never dropped silently: the write is refused, nothing written, unless allowDrop. gains: the gains file in
// report mode, gainsFile: gains are added there and reported, not failed; regressions and missing programs still fail)
export function expectedPass(file, rows, update, write, inScope = () => true, allowDrop = false, gains = null) {
  const entries = Object.entries(rows).filter(([name]) => inScope(name));
  if (!entries.length || entries.some(([name, passed]) => !/^test_.*\.py$/.test(name) || typeof passed !== "boolean")) {
    throw new Error("Missing or invalid corpus results");
  }
  const passing = entries.filter(([, passed]) => passed).map(([name]) => name).sort();
  const summary = `${passing.length}/${entries.length} programs pass`;
  if (write) {
    const dropped = (existsSync(file) ? readExpected(file) : []).filter(name => rows[name] !== true);
    const failing = dropped.filter(name => rows[name] === false), missing = dropped.filter(name => !Object.hasOwn(rows, name));
    if (dropped.length && !allowDrop) {
      throw new Error([summary,
        ...(failing.length ? [`Pass -> fail (pin kept): ${failing.join(", ")}`] : []),
        ...(missing.length ? [`Missing expected-pass programs (pin kept): ${missing.join(", ")}`] : []),
        "Nothing was written. After reviewing them, rerun with --allow-drop to drop these pins"].join("\n"));
    }
    writeFileSync(file, JSON.stringify(passing, null, 2) + "\n");
    return dropped.length ? `${summary}; dropped: ${dropped.join(", ")}` : summary;
  }
  const expected = readExpected(file);
  const scoped = expected.filter(name => inScope(name));
  const missing = scoped.filter(name => !Object.hasOwn(rows, name));
  const regressions = scoped.filter(name => rows[name] === false);
  const gained = passing.filter(name => !scoped.includes(name));
  const problems = [];
  if (missing.length) problems.push(`Missing expected-pass programs: ${missing.join(", ")}`);
  if (regressions.length) problems.push(`Pass -> fail: ${regressions.join(", ")}`);
  let reported = "";
  if (gained.length && gains) {
    addGains(gains, gained);
    reported = `Unlisted pass (not failing): ${gained.join(", ")}`;
  } else if (gained.length) {
    problems.push(`Fail -> pass: ${gained.join(", ")}\nAfter reviewing the gains, update the expected-pass list with ${update}`);
  }
  if (problems.length) throw new Error([summary, ...problems, ...(reported ? [reported] : [])].join("\n"));
  return reported ? `${summary}\n${reported}` : summary;
}

function runCorpus(name, write, part, allowDrop) {
  // (the mode first: a bad value fails before the corpus runs)
  const gains = write ? null : gainsFile(name);
  const long = name === "scipy-long";
  const dir = long ? join(root, "scipy-tests", "long") : join(root, `${name}-tests`);
  const runner = long ? join(root, "scipy-tests", "run.py") : join(dir, "run.py");
  let programs = [], inScope;
  if (part) {
    inScope = file => partOf(file, part.n) === part.k;
    programs = readdirSync(dir).filter(file => /^test_.*\.py$/.test(file) && inScope(file)).sort();
    if (!programs.length) throw new Error(`${name} part ${part.k}/${part.n} has no programs`);
  }
  const python = process.env.PYTHON_ORACLE ?? "python3";
  const env = {
    ...process.env,
    OPENBLAS_NUM_THREADS: "1",
    NPY_DISABLE_CPU_FEATURES: "X86_V4 AVX512_ICL AVX512_SPR",
    // (OpenBLAS chooses kernels by CPU as well; on AVX-512 runners its gemm/gemv sum in another order. Haswell's kernels
    // give every x86-64 host the same last digits. A caller's own setting wins.)
    OPENBLAS_CORETYPE: process.env.OPENBLAS_CORETYPE ?? "Haswell",
    // Node's CI shards already parallelize across test files.
    SAGEBRUSH_CPUS: process.env.SAGEBRUSH_CORPUS_CPUS ?? "1",
  };
  const pins = name === "scipy" || long ? versions : { numpy: versions.numpy };
  const oracle = spawnSync(python, ["-c", `import importlib.metadata as md, sys
versions = ${JSON.stringify(pins)}
actual = {name: md.version(name) for name in versions}
if sys.implementation.name != 'cpython' or sys.version_info[:3] != (3, 14, 10) or actual != versions:
    sys.exit(f'Expected CPython 3.14.10 and {versions}, got {sys.implementation.name} {sys.version.split()[0]} and {actual}')`],
  { cwd: root, env, stdio: "inherit" });
  if (oracle.error) throw oracle.error;
  if (oracle.status !== 0) throw new Error(`${name} oracle check failed`);

  const tmp = mkdtempSync(join(tmpdir(), "numeric-corpus-"));
  try {
    const results = join(tmp, "results.json");
    const run = spawnSync(python, [runner, ...(long ? ["--dir", dir] : []), "--results", results, "-v", ...programs], {
      cwd: root, env, stdio: "inherit",
    });
    if (run.error) throw run.error;
    if (run.status !== 0 && run.status !== 1) throw new Error(`${name} corpus exited with ${run.signal ?? run.status}`);
    const rows = JSON.parse(readFileSync(results, "utf8"));
    const update = `node scripts/numeric-corpus.mjs ${name} --write-expected`;
    const label = part ? `${name} part ${part.k}/${part.n}` : name;
    console.log(`${label}: ${expectedPass(join(dir, "expected-pass.json"), rows, update, write, inScope, allowDrop, gains)}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // (options in any order; --write-expected records the whole corpus, so it takes no --part)
  const [name, ...args] = process.argv.slice(2);
  let write = false, allowDrop = false, part = null, bad = !(Object.hasOwn(versions, name) || name === "scipy-long");
  for (let i = 0; i < args.length && !bad; i++) {
    if (args[i] === "--write-expected" && !write) write = true;
    else if (args[i] === "--allow-drop" && !allowDrop) allowDrop = true;
    else if (args[i] === "--part" && !part) {
      const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(args[++i] ?? "");
      part = m && Number(m[1]) <= Number(m[2]) ? { k: Number(m[1]), n: Number(m[2]) } : null;
      bad = !part;
    } else bad = true;
  }
  if (bad || (write && part) || (allowDrop && !write)) {
    console.error("usage: node scripts/numeric-corpus.mjs numpy|scipy|scipy-long [--part K/N | --write-expected [--allow-drop]]");
    process.exitCode = 2;
  } else {
    try {
      runCorpus(name, write, part, allowDrop);
    } catch (e) {
      console.error(e.message);
      process.exitCode = 1;
    }
  }
}
