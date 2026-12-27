// The Rill corpus replay (design/rill.md §7), shared by test/rill-corpus-{1..4}.test.ts: each partition runs the case
// files of rill-tests/SCOPE.json whose name hashes to it, one CLI process per file, each case in a fresh Rill session
// (lib/_rill run_cases), and compares stdout, the exit status and stderr with the recorded R output byte for byte (§7.2:
// the only normalization is dropping Rscript's final "Execution halted" line).  A case listed in rill-tests/KNOWN.json
// must still give our recorded output (its sha256) and must still differ from R's (§7.3, both ways); a scoped case
// that is neither exact nor listed fails.  A fixed 5% of the cases (by id hash) also runs one process per case through
// `--rill -c`, and must give the same result (§7.5's fresh-session equivalence).  the test review's SCOPE conditions (Nov 7):
// whole files only, no held-out file, no file twice, every listed file present; KNOWN's not-implemented entries name
// the PR that implements them.
//   RILL_KNOWN_UPDATE=1 node --test dist/test/rill-corpus-<n>.test.js   rewrites the sha256 of KNOWN entries in that
//   partition to our current output (T6: an explicit update, stated in the PR); it never adds or removes an entry.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const ROOT = join(__dirname, "..", "..");
export const TESTS = join(ROOT, "rill-tests");
export const PARTITIONS = 4;
const CLI = join(__dirname, "..", "src", "cli.js");

export type Outcome = { stdout: string; stderr: string; status: number };
export type Known = { class: string; reason: string; sha256: string };
export const REASON_CLASSES = ["not-implemented", "layout-undocumented", "rng-stream", "lapack-rounding", "help-system", "loop-order", "r-inexact", "libm-rounding",
  "own-words", "own-arithmetic", "refused"];

/** The own-arithmetic cases where R's numbers left the doubles' range and ours didn't: R prints NaN, NA or 0 there. */
export const OUT_OF_RANGE = ["rill-tests/stats/test_3.R#cor-underflow", "rill-tests/stats/test_3.R#cor-matrix-nan-kept"];

/** The own-arithmetic cases that hold a number of another size than R's: [what R printed, what ours is], in the order they
 *  are printed.  R's sum had rounded, or left the doubles' range; or an unknown number (NA) makes the result unknown. */
export const OTHER_VALUE: Record<string, [string, string][]> = {
  "rill-tests/stats/test_2.R#fivenum-names-overflow":
    [["Inf", "1.000e+308"], ["Inf", "1.250e+308"], ["Inf", "1.600e+308"], ["Inf", "1.745e+308"], ["Inf", "1.790e+308"]],
  "rill-tests/vec/test_3.R#mean-complex-correction-joint": [["0+0.33365885416666669i", "0+0.33333333333333331i"]],
  "rill-tests/vec/test_3.R#mean-complex-na": [["3000000000000001+3000000000000001i", "3000000000000000.5+3000000000000000.5i"]],
  "rill-tests/vec/test_3.R#mean-integer-one-pass": [["0", "0.33333333333333331"]],
  "rill-tests/vec/test_3.R#mean-two-pass": [["0", "0.3333333"]],
  "rill-tests/mat/test_3.R#mat3-21": [["-1", "NA"], ["1", "NA"]],
};

/** The own-arithmetic cases whose numbers aren't R's to 7 digits because a rule of ours wants others, each with its
 *  reason (rill-tests/basis/rounding/DIFFERENCES.md has the rules).  The list is closed: whoever adds a case needs the yes
 *  of a second reader, who has looked at both results; checkClasses pins its length. */
export const OWN_RULES: Record<string, string> = {
  "rill-tests/access/test_1.R#power-complex-big-exponents": "complex powers rounded once: R's parts of about 1e-11 beside 1 are rounding, the exact ones round to 0",
  "rill-tests/arith/test_2.R#intdiv-extended-precision": "1e-300 %% -1 is -1, the exact remainder rounded once, where R gives 0; the other values are the same",
  "rill-tests/arith/test_2.R#mod-divisor-past-2-63": "a remainder of zero is +0, so 1/x is Inf where R has -Inf",
  "rill-tests/arith/test_2.R#mod-divisor-past-2-63-dividend-larger": "%% is the exact remainder, rounded once; the recorded lines test R's own rounding of large quotients",
  "rill-tests/arith/test_2.R#mod-extended-ties-to-even": "%% is the exact remainder, rounded once; R's last digits differ, at a large quotient and at quotients of 7,505 and 18,105",
  "rill-tests/arith/test_2.R#mod-loss-of-accuracy": "%% is the exact remainder: 8.963187e-301 where R gives 0 with the same warning",
  "rill-tests/arith/test_4.R#cx-div-inf": "exact division: the real part stays in the doubles' range (-0.06293706), R's leaves it on the way and is NaN",
  "rill-tests/arith/test_4.R#cx-div-overflow": "exact division: 8.988466e+307 is in the doubles' range, R leaves it on the way and prints Inf",
  "rill-tests/arith/test_4.R#cx-pow-inf": "exact power: a zero part stays 0 beside one beyond the doubles' range, where R prints NaN",
  "rill-tests/arith/test_4.R#cx-pow-integer": "exact power: a zero part stays 0 beside one beyond the doubles' range, where R prints NaN",
  "rill-tests/arith/test_4.R#cx-pow-whole-from-one": "exact power: the small part is given beside one beyond the doubles' range, where R prints NaN; a zero part keeps the side of z's zero: Im((-1+0i)^2) is -0, in R 0",
  "rill-tests/math/test_1.R#math-digits-beyond-integer-range": "signif() with 17 and more digits leaves x as it is; from 2147483648 digits on R rounds to 1 digit",
  "rill-tests/math/test_1.R#math-infinite-digits": "round() of a negative x to 0 keeps the sign, so 1/x is -Inf where R has Inf",
  "rill-tests/math/test_1.R#math-round-large-digits": "round() takes the nearer multiple, at an exact tie the even one: round(5e307, -308) is 1e308, R gives 0; it reaches ordinary numbers too: round(250000, -5) is 2e+05, R gives 3e+05",
  "rill-tests/math/test_1.R#math-round-scaling-underflow": "round() of a negative x to 0 keeps the sign, so 1/x is -Inf where R has Inf",
  "rill-tests/print/test_2.R#number-hex-fraction-large-exponent": "hexadecimal numbers are exact below the normal range too: 1.112537e-308 where R reads 0",
  "rill-tests/print/test_2.R#number-hex-range": "hexadecimal numbers are exact below the normal range too: 5.562685e-309 where R reads 0",
};

/** The own-words cases where R warns and ours has nothing to warn of: the same output, no warning. */
export const NOT_WARNED = ["rill-tests/mat/test_4.R#inf-power-warning", "rill-tests/mat/test_4.R#outer-inf-power-warning"];

const REFUSAL = /^Error: Sagebrush's R doesn't support /m;

/** A printed number, also one %a wrote; NaN for anything else. */
function printedNumber(token: string): number {
  const hex = /^(-?)0x1(?:\.([0-9a-f]+))?p([+-]\d+)$/.exec(token);
  if (!hex) return /^-?\d/.test(token) ? Number(token) : NaN;
  const m = 1 + (hex[2] ? parseInt(hex[2], 16) / 16 ** hex[2].length : 0);
  return (hex[1] ? -m : m) * 2 ** Number(hex[3]);
}

/** The parts of a printed complex number as they are written ("-1.5", "NaN"), a number of its own as the one part. */
function printedParts(token: string): string[] {
  const m = /^(-?(?:\d[\d.]*(?:e[+-]\d+)?|Inf|NaN))\+?(-?(?:\d[\d.]*(?:e[+-]\d+)?|Inf|NaN))i$/.exec(token);
  return m ? [m[1], m[2]] : [token];
}

/** Whether a difference is of the kind its class names (functions written from public documentation, rill-tests/basis/):
 *  own-words: both are errors, or the same value with a warning in other words (or a condition message printed as text),
 *  or without the warning for the two cases of NOT_WARNED;
 *  own-arithmetic: the numbers agree to 7 digits, of a complex number each part, or the case is one of OUT_OF_RANGE and
 *  R printed NaN, NA or 0, or it is one of OWN_RULES (then KNOWN.json's sha256 alone says which numbers ours are),
 *  or OTHER_VALUE names both numbers;
 *  refused: ours is Rill's refusal.  Returns what is wrong, or null; another class isn't looked at. */
export function outsideClass(cls: string, key: string, src: string, got: Outcome, want: Outcome): string | null {
  const refusal = got.status === 1 && REFUSAL.test(got.stderr);
  if (cls === "refused") return refusal ? null : "ours is no refusal";
  if (cls !== "own-words" && cls !== "own-arithmetic") return null;
  if (refusal) return "ours is a refusal";
  if (got.status !== want.status) return "only one of the two is an error";
  if (cls === "own-words") {
    if (got.status !== 0) return got.stdout === want.stdout && /^Error/m.test(got.stderr) && /^Error/m.test(want.stderr) ? null : "not two errors after the same output";
    if (NOT_WARNED.includes(key)) return got.stdout === want.stdout && got.stderr === "" && /^Warning/m.test(want.stderr) ? null : "not the same value without the warning";
    if (got.stdout === want.stdout) return /^Warning/m.test(got.stderr) && /^Warning/m.test(want.stderr) ? null : "not two warnings";
    const a = got.stdout.split("\n"), b = want.stdout.split("\n");
    const text = (line: string) => line !== "" && !/\d/.test(line.replace(/^\[1\] /, ""));
    return src.includes("conditionMessage(") && got.stderr === want.stderr && a.length === b.length && a.every((l, i) => l === b[i] || (text(l) && text(b[i])))
      ? null : "the values differ";
  }
  const outside = OUT_OF_RANGE.includes(key);
  if (got.stderr !== want.stderr && !outside) return "the warnings differ";
  if (Object.hasOwn(OWN_RULES, key)) return null;
  const a = got.stdout.replaceAll('"', "").split(/\s+/), b = want.stdout.replaceAll('"', "").split(/\s+/);
  if (a.length !== b.length) return "the shapes differ";
  const other = Object.hasOwn(OTHER_VALUE, key) ? [...OTHER_VALUE[key]] : [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (other.length && other[0][0] === b[i] && other[0][1] === a[i]) {
      other.shift();
      continue;
    }
    if (outside && Number.isFinite(printedNumber(a[i])) && ["NaN", "NA", "0"].includes(b[i])) continue;
    const ours = printedParts(a[i]), theirs = printedParts(b[i]);
    const near = (x: number, y: number) => Math.abs(x - y) <= 5e-8 * Math.abs(y);
    if (ours.length !== theirs.length || !ours.every((x, j) => x === theirs[j] || near(printedNumber(x), printedNumber(theirs[j])))) return `${a[i]} isn't ${b[i]} to 7 digits`;
  }
  if (other.length) return `${other[0][1]} for R's ${other[0][0]} isn't there`;
  return null;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const outcomeHash = (o: Outcome) => sha(JSON.stringify({ stdout: o.stdout, stderr: o.stderr, status: o.status }));
export const partitionOf = (file: string) => (parseInt(sha(file).slice(0, 8), 16) % PARTITIONS) + 1;
export const freshProcess = (id: string) => parseInt(sha(id).slice(0, 8), 16) % 20 === 0;

export function scope(): string[] {
  return JSON.parse(readFileSync(join(TESTS, "SCOPE.json"), "utf8")).files;
}

export function known(): Record<string, Known> {
  return JSON.parse(readFileSync(join(TESTS, "KNOWN.json"), "utf8")).cases;
}

/** A case file's cases: [id, source], split at its `#-- <id>` lines (rill-tests/run.py's rule). */
export function cases(file: string): [string, string][] {
  const out: [string, string][] = [];
  let cur: string | null = null, buf: string[] = [];
  for (const line of readFileSync(join(ROOT, file), "utf8").split("\n")) {
    const m = /^#-- (\S+)/.exec(line);
    if (m) {
      if (cur !== null) out.push([cur, buf.join("\n")]);
      cur = m[1];
      buf = [];
    } else buf.push(line);
  }
  if (cur !== null) out.push([cur, buf.join("\n")]);
  return out.map(([id, src]) => [id, src.replace(/\n+$/, "") + "\n"]);
}

/** R's recorded outcome of each case of `file`, normalized as §7.2 says. */
export function recorded(file: string): Record<string, Outcome> {
  const rec = JSON.parse(readFileSync(join(ROOT, file.replace(/\.R$/, ".out.json")), "utf8"));
  const out: Record<string, Outcome> = {};
  for (const r of rec.cases) out[r.id] = { stdout: r.stdout ?? "", stderr: (r.stderr ?? "").replace(/Execution halted\n$/, ""), status: r.status };
  return out;
}

/** Every case of `file`, each in a fresh session, in one CLI process. */
export function runFile(file: string): Record<string, Outcome> {
  const dir = mkdtempSync(join(tmpdir(), "rill-corpus-"));
  try {
    const input = join(dir, "cases.json");
    writeFileSync(input, JSON.stringify(cases(file)));
    const py = `import json, _rill\nprint(json.dumps(_rill.run_cases(json.load(open(${JSON.stringify(input)})))))\n`;
    const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 600000 });
    assert.equal(r.status, 0, `${file}: the corpus process failed: ${(r.stderr || "").slice(0, 2000)}`);
    const out: Record<string, Outcome> = {};
    for (const x of JSON.parse(r.stdout)) out[x.id] = { stdout: x.stdout, stderr: x.stderr, status: x.status };
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** One case through `--rill -c`, in a process of its own (the host's path, not run_cases). */
export function runAlone(src: string): Outcome {
  const r = spawnSync(process.execPath, [CLI, "--rill", "-c", src], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 600000 });
  return { stdout: r.stdout, stderr: r.stderr, status: r.status ?? -1 };
}

/** The checks on SCOPE.json and KNOWN.json themselves (the test review's conditions). */
export function checkScopeAndKnown() {
  const files = scope();
  assert.equal(new Set(files).size, files.length, "SCOPE.json lists a file twice");
  for (const f of files) {
    assert.match(f, /^rill-tests\/[a-z0-9-]+\/test_\d+\.R$/, `SCOPE.json: ${f} is not a case file`);
    assert.ok(!f.startsWith("rill-tests/heldout/"), `SCOPE.json: ${f} is held out (scored at the phase's end, never in scope)`);
    assert.ok(existsSync(join(ROOT, f)), `SCOPE.json: ${f} doesn't exist`);
  }
  const ids = new Set(files.flatMap((f) => cases(f).map(([id]) => `${f}#${id}`)));
  for (const key of Object.keys(OWN_RULES)) assert.ok(ids.has(key), `OWN_RULES: ${key} is not a case of a scoped file`);
  for (const [key, k] of Object.entries(known())) {
    assert.ok(ids.has(key), `KNOWN.json: ${key} is not a case of a scoped file`);
    assert.ok(REASON_CLASSES.includes(k.class), `KNOWN.json: ${key}: unknown class ${k.class}`);
    assert.ok(k.reason && k.reason.length <= 200, `KNOWN.json: ${key}: a reason of one line`);
    assert.match(k.sha256, /^[0-9a-f]{64}$/, `KNOWN.json: ${key}: sha256`);
    if (k.class === "own-arithmetic" && OUT_OF_RANGE.includes(key)) assert.match(k.reason, /range/, `KNOWN.json: ${key}: names the numbers that left the doubles' range`);
    if (k.class === "not-implemented") assert.match(k.reason, /\bA\d\.\d[a-z]?\b|\bA[2-5]\b|\b[BCD]\b/, `KNOWN.json: ${key}: a not-implemented entry names the PR that implements it`);
  }
}

/** outsideClass on made-up outcomes: a wrong value never passes as one of the classes. */
export function checkClasses() {
  const o = (stdout: string, stderr = "", status = 0): Outcome => ({ stdout, stderr, status });
  const no = "Error: Sagebrush's R doesn't support this yet\n", range = OUT_OF_RANGE[0];
  const ok = (cls: string, got: Outcome, want: Outcome, key = "k", src = "f(x)") => assert.equal(outsideClass(cls, key, src, got, want), null);
  const bad = (cls: string, got: Outcome, want: Outcome, key = "k", src = "f(x)") => assert.notEqual(outsideClass(cls, key, src, got, want), null);
  ok("own-words", o("", "Error in f(x) : ours\n", 1), o("", "Error in g(x) : theirs\n", 1));
  ok("own-words", o("[1] NA\n", "Warning message:\nours\n"), o("[1] NA\n", "Warning message:\ntheirs\n"));
  ok("own-words", o("[1] 9\nours \n"), o("[1] 9\ntheirs \n"), "k", "conditionMessage(e)");
  bad("own-words", o("[1] 9\nours \n"), o("[1] 9\ntheirs \n"));
  bad("own-words", o("[1] 8\nours \n"), o("[1] 9\ntheirs \n"), "k", "conditionMessage(e)");
  bad("own-words", o("[1] 1\n", "Warning message:\nours\n"), o("[1] 2\n", "Warning message:\ntheirs\n"));
  bad("own-words", o("[1] 1\n"), o("", "Error in g(x) : theirs\n", 1));
  bad("own-words", o("", no, 1), o("", "Error in g(x) : theirs\n", 1));
  ok("own-arithmetic", o('[1] "0.45999999999999996"\n'), o('[1] "0.46000000000000002"\n'));
  ok("own-arithmetic", o("-0x1.ddd5d400849e7p-1\n"), o("-0x1.ddd5d400849e8p-1\n"));
  bad("own-arithmetic", o("[1] 3.59375\n"), o("[1] 4.0625\n"));
  bad("own-arithmetic", o("[1] 1\n"), o("[1] NaN\n"));
  bad("own-arithmetic", o("[1] 1 2\n"), o("[1] 1\n"));
  ok("own-arithmetic", o("[1] 1\n"), o("[1] NaN\n"), range);
  bad("own-arithmetic", o("[1] 1\n"), o("[1] 0.5\n"), range);
  bad("own-arithmetic", o("[1] NaN\n"), o("[1] 0.5\n"), range);
  const two = "rill-tests/mat/test_3.R#mat3-21";
  ok("own-arithmetic", o("[1] 5 NA NA\n"), o("[1] 5 -1 1\n"), two);
  bad("own-arithmetic", o("[1] 5 NA NA\n"), o("[1] 5 1 -1\n"), two);
  bad("own-arithmetic", o("[1] 5 NA 1\n"), o("[1] 5 -1 1\n"), two);
  bad("own-arithmetic", o("[1] NA NA NA\n"), o("[1] 5 -1 1\n"), two);
  bad("own-arithmetic", o("[1] 5 NA NA\n"), o("[1] 5 -1 1\n"));
  // (complex numbers: each part for itself)
  ok("own-arithmetic", o("[1] 0.49362615223680201+0.063738477631979998i\n"), o("[1] 0.49362615223680201+0.063738477631979984i\n"));
  ok("own-arithmetic", o("[1] -8.289977408590437e+288-Infi NaN+1i\n"), o("[1] -8.2899774085904359e+288-Infi NaN+1i\n"));
  bad("own-arithmetic", o("[1] 1+2i\n"), o("[1] 1-2i\n"));
  bad("own-arithmetic", o("[1] 1+1e-12i\n"), o("[1] 1+0i\n"));
  bad("own-arithmetic", o("[1] 1+2.1i\n"), o("[1] 1+2i\n"));
  bad("own-arithmetic", o("[1] Inf+0i\n"), o("[1] Inf+NaNi\n"));
  bad("own-arithmetic", o("[1] 1\n"), o("[1] 1+0i\n"));
  bad("own-arithmetic", o("[1] 1+0i\n"), o("[1] NaN+0i\n"), range);
  // (the closed list of our own rules: a case beside those on it is refused, however much it looks like one)
  const listed = "rill-tests/arith/test_2.R#intdiv-extended-precision", planted = "rill-tests/arith/test_2.R#planted";
  assert.equal(Object.keys(OWN_RULES).length, 17, "OWN_RULES is closed: a new entry needs a second reader's yes");
  assert.ok(Object.values(OWN_RULES).every((reason) => reason.length > 20 && reason.length <= 200), "OWN_RULES: each with its reason");
  ok("own-arithmetic", o("[1] -1\n"), o("[1] 0\n"), listed);
  for (const key of [planted, `${listed}-2`, "toString"]) assert.equal(outsideClass("own-arithmetic", key, "f(x)", o("[1] -1\n"), o("[1] 0\n")), "-1 isn't 0 to 7 digits");
  bad("own-arithmetic", o("", no, 1), o("[1] 0\n"), listed);
  bad("own-arithmetic", o("", "Error in f(x) : ours\n", 1), o("[1] 0\n"), listed);
  bad("own-arithmetic", o("[1] -1\n", "Warning message:\nours\n"), o("[1] 0\n"), listed);
  // (two cases where R warns and ours has nothing to warn of, by name)
  const w = "Warning message:\ntheirs\n";
  assert.equal(NOT_WARNED.length, 2, "NOT_WARNED is closed: a new entry needs a second reader's yes");
  ok("own-words", o("[1] Inf\n"), o("[1] Inf\n", w), NOT_WARNED[0]);
  bad("own-words", o("[1] Inf\n"), o("[1] Inf\n", w));
  bad("own-words", o("[1] -Inf\n"), o("[1] Inf\n", w), NOT_WARNED[0]);
  bad("own-words", o("[1] Inf\n", "Warning message:\nours\n"), o("[1] Inf\n", w), NOT_WARNED[0]);
  ok("refused", o("", no, 1), o("[1] 1\n"));
  bad("refused", o("[1] 2\n"), o("[1] 1\n"));
}

/** Partition n: every scoped file of it, exact or KNOWN both ways; returns the wall time in ms. */
export function checkPartition(n: number): number {
  const t0 = Date.now();
  const k = known();
  const update = process.env.RILL_KNOWN_UPDATE === "1";
  let changed = false;
  const problems: string[] = [];
  const files = scope().filter((f) => partitionOf(f) === n);
  for (const file of files) {
    const want = recorded(file);
    const got = runFile(file);
    for (const [id, src] of cases(file)) {
      const key = `${file}#${id}`;
      const g = got[id], w = want[id];
      if (!g) {
        problems.push(`${key}: no result`);
        continue;
      }
      const exact = g.stdout === w.stdout && g.stderr === w.stderr && g.status === w.status;
      const entry = k[key];
      if (entry) {
        const outside = exact ? null : outsideClass(entry.class, key, src, g, w);
        if (exact) problems.push(`${key}: now exact; remove it from KNOWN.json`);
        else if (outside) problems.push(`${key}: not ${entry.class}: ${outside}`);
        else if (outcomeHash(g) !== entry.sha256) {
          if (update) {
            entry.sha256 = outcomeHash(g);
            changed = true;
          } else problems.push(`${key}: our output changed inside a known difference (RILL_KNOWN_UPDATE=1 to accept): ${JSON.stringify(g).slice(0, 300)}`);
        }
      } else if (!exact) {
        problems.push(`${key}: differs from R\n    got  ${JSON.stringify(g).slice(0, 400)}\n    want ${JSON.stringify(w).slice(0, 400)}`);
      }
      if (freshProcess(key)) {
        const alone = runAlone(src);
        if (alone.stdout !== g.stdout || alone.stderr !== g.stderr || alone.status !== g.status)
          problems.push(`${key}: a process of its own differs from a fresh session\n    alone   ${JSON.stringify(alone).slice(0, 300)}\n    session ${JSON.stringify(g).slice(0, 300)}`);
      }
    }
  }
  if (changed) writeFileSync(join(TESTS, "KNOWN.json"), JSON.stringify({ format: 1, cases: Object.fromEntries(Object.entries(k).sort()) }, null, 1) + "\n");
  assert.deepEqual(problems, [], `${problems.length} problems`);
  return Date.now() - t0;
}
