import test from "node:test";
import assert from "node:assert/strict";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { prSample, sampleSkip, slowSkip } from "./slow-tests";

// Every binary operation and every sequence or set intrinsic that takes two
// values, for every pair of values of the kinds Magma mode supports, against
// the outcomes Magma 2.18 gives (run as a black box; test/magma-compare.json,
// made by scripts/magma-compare-table.py, which builds the same program).
const table = JSON.parse(readFileSync(join(__dirname, "..", "..", "test", "magma-compare.json"), "utf8"));

function statements(): [string, string][] {
  // the same list as scripts/magma-compare-table.py statements()
  const names: string[] = table.values.map((v: [string, string]) => v[0]);
  const out: [string, string][] = [];
  const fill = (t: string, vars: Record<string, string>) => t.replace(/\{\{|\}\}|\{(\w)\}/g, (m, v) => (m === "{{" ? "{" : m === "}}" ? "}" : vars[v]));
  for (const [op, t] of table.pair_ops) for (const p of names) for (const q of names) out.push([`${op} ${p} ${q}`, fill(t, { p: `v_${p}`, q: `v_${q}` })]);
  for (const [op, t] of table.universe_ops) for (const u of table.universes) for (const p of names) out.push([`${op} ${p} ${u}`, fill(t, { p: `v_${p}`, u: `v_${u}` })]);
  return out;
}

/** Sagebrush's outcome for the statements numbered `ks`, in one session. */
function run(stmts: [string, string][], ks: number[]): string[] {
  const prog = [
    ...table.prelude,
    ...table.values.map(([n, e]: [string, string]) => `v_${n} := ${e};`),
    ...ks.flatMap((k) => [`print "@@${k}";`, stmts[k][1]]),
  ].join("\n") + "\n";
  // standard input from a file: the session goes on after each error
  const dir = mkdtempSync(join(tmpdir(), "magma-compare-"));
  const f = join(dir, "pairs.m");
  writeFileSync(f, prog);
  const fd = openSync(f, "r");
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--magma"], { encoding: "utf8", stdio: [fd, "pipe", "pipe"], maxBuffer: 1 << 27 });
  closeSync(fd);
  rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, `${r.error} ${r.stderr}`.slice(0, 2000));
  const cells = new Map<number, string[]>();
  let cur = -1;
  for (const line of r.stdout.split("\n")) {
    const m = /^@@(\d+)$/.exec(line.trim());
    if (m) cells.set((cur = Number(m[1])), []);
    else if (cur >= 0) cells.get(cur)!.push(line);
  }
  return ks.map((k) => {
    const lines = cells.get(k);
    if (!lines) return "missing";
    const err = lines.find((l) => /error/i.test(l));
    if (err) return err.trim();
    const v = lines.filter((l) => l.trim()).join("\n");
    return v === "true" ? "T" : v === "false" ? "F" : "V";
  });
}

/** The statements numbered `ks` that differ from Magma, 6000 to a session. */
function differences(ks: number[]): string[] {
  const stmts = statements();
  const codes: string[] = table.codes.split(",");
  assert.equal(codes.length, stmts.length);
  const bad: string[] = [];
  for (let lo = 0; lo < ks.length; lo += 6000) {
    const part = ks.slice(lo, lo + 6000);
    const got = run(stmts, part);
    part.forEach((k, j) => {
      if (codes[k] === "X") return; // Magma itself crashes there
      const key = stmts[k][0];
      const want = /^\d+$/.test(codes[k]) ? table.errors[Number(codes[k])] : codes[k];
      const g = got[j];
      if (key in table.fail_closed) {
        // Sagebrush refuses on purpose (the reason is in the table): an error
        if (!/error/i.test(g)) bad.push(`${key}: Magma ${want}, Sagebrush ${g} (should refuse)`);
      } else if (g !== want) bad.push(`${key}: Magma ${want}, Sagebrush ${g}`);
    });
  }
  return bad;
}

// (all 53,320 pairs: about 140 s on CI, so in the long tier, test/slow-tests.ts. Elsewhere, wherever this file runs,
// its companion checks every pair Magma accepts, where a narrowed operation shows (about 5,000), and a fixed sample
// of the pairs it refuses: spread over them all, two of each operation's refusals with each error, and every pair of
// a kind with itself)
const REFUSED_SAMPLE = 2000;

test("every binary operation and two-value mutator agrees with Magma for every pair of kinds", { skip: slowSkip }, () => {
  const bad = differences(statements().map((_, k) => k));
  if (process.env.MAGMA_COMPARE_DUMP) writeFileSync(process.env.MAGMA_COMPARE_DUMP, bad.join("\n") + "\n");
  assert.deepEqual(bad.slice(0, 40), [], `${bad.length} differ`);
});

test(`every pair Magma accepts, and a fixed sample of ${REFUSED_SAMPLE} or more it refuses (each operation's every error), agree with Magma`, { skip: sampleSkip }, () => {
  const stmts = statements();
  const codes: string[] = table.codes.split(",");
  const all = stmts.map((_, k) => k);
  const accepted = all.filter((k) => /^[TFV]$/.test(codes[k]));
  const refusals = all.filter((k) => /^\d+$/.test(codes[k]));
  // (a spread sample of them all, and two of each operation's refusals of each kind, its error: a class the spread
  // misses, as membership in a sequence of records, is still checked)
  const byClass = new Map<string, number[]>();
  for (const k of refusals) {
    const key = `${stmts[k][0].split(" ")[0]} ${codes[k]}`;
    byClass.set(key, [...(byClass.get(key) ?? []), k]);
  }
  const refused = [...new Set([...prSample(refusals, REFUSED_SAMPLE), ...[...byClass.values()].flatMap((ks) => prSample(ks, 2))])];
  // (and every pair of a kind with itself, refused or not: an identity shortcut, as r in [r] answered without the
  // equality its refusal needs, shows there)
  const taken = new Set([...accepted, ...refused]);
  const diagonal = all.filter((k) => {
    const [, p, q] = stmts[k][0].split(" ");
    return p === q && !taken.has(k) && codes[k] !== "X";
  });
  // (every operation on both sides: an empty or one-operation set would check little)
  const ops = (ks: number[]) => new Set(ks.map((k) => stmts[k][0].split(" ")[0])).size;
  assert.ok(accepted.length >= 5000, `${accepted.length} accepted`);
  assert.ok(refused.length >= REFUSED_SAMPLE && [...byClass.values()].every((ks) => ks.some((k) => refused.includes(k))), "every refusal class sampled");
  assert.equal(ops(accepted), table.pair_ops.length + table.universe_ops.length);
  assert.equal(ops(refused), table.pair_ops.length + table.universe_ops.length);
  assert.ok(diagonal.length > 0 && stmts.some(([key]) => key === "in rec rec"));
  const bad = differences([...accepted, ...refused, ...diagonal].sort((a, b) => a - b));
  assert.deepEqual(bad.slice(0, 40), [], `${bad.length} differ`);
});
