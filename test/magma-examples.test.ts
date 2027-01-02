import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { prSample, sampleSkip, slowSkip } from "./slow-tests";

// The examples of the Magma index (lib/_magma_docsearch.py EXAMPLES): each
// runs in a fresh Magma session of Sagebrush and must print exactly what the
// example shows, so an example can't go stale.  Magma 2.18's output for the
// same input (test/magma-examples.json, made by
// scripts/magma-examples-table.py, Magma run as a black box) must be the same
// too, except for the names listed in MAGMA_DIFFERS. Independent checks
// live separately and make no claim about Magma's output.
const cli = join(__dirname, "..", "src", "cli.js");
const root = join(__dirname, "..", "..");
const examples: Record<string, string> = JSON.parse(spawnSync(process.execPath, [cli, "-m", "_magma_docsearch", "--examples"], { encoding: "utf8" }).stdout);
const magma: Record<string, string> = JSON.parse(readFileSync(join(root, "test", "magma-examples.json"), "utf8")).magma;
// (and the recorded prints of the examples of lib/_magma.py's _PIECES, a file for each module that has some)
const prints = join(root, "test", "magma", "prints");
for (const f of readdirSync(prints)) Object.assign(magma, JSON.parse(readFileSync(join(prints, f), "utf8")));

// where Magma 2.18 prints something else, and why (none now: the index
// has only Magma's own intrinsics, with Magma's meaning)
const MAGMA_DIFFERS: Record<string, string> = {};

const inputs = (example: string) => example.split("\n").filter((l) => l.startsWith("> ")).map((l) => l.slice(2));

// as scripts/magma-examples-table.py program() and transcript()
const program = (lines: string[]) => lines.map((l, k) => `print "@@${k}";\n${l}\n`).join("") + 'print "@@end";\n';
function transcript(lines: string[], out: string): string | null {
  const parts = out.split(/^@@(?:\d+|end)\n/m).slice(1);
  if (parts.length !== lines.length + 1) return null;
  const text: string[] = [];
  lines.forEach((l, k) => {
    text.push("> " + l);
    if (parts[k].trim()) text.push(...parts[k].replace(/\n+$/, "").split("\n"));
  });
  return text.join("\n");
}

// One fresh session: its transcript, or null with how the session ended.
// (Under a loaded npm test a session once printed nothing: its exit code,
// signal, stderr and any error writing its input say why.)
// A session gets SESSION_MS: every example ends in a few seconds, and a
// session that hung once held the whole set until the test's 900 s timeout,
// with nothing to say which example it was.  Past SESSION_MS it is killed,
// and it ends like a death: run once more, then reported with its name.
const SESSION_MS = 120_000;
type Run = { transcript: string | null; how: string };
function session(lines: string[]): Promise<Run> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [cli, "--magma"], { stdio: ["pipe", "pipe", "pipe"] });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      p.kill("SIGKILL");
    }, SESSION_MS);
    let out = "";
    let err = "";
    let stdinError = "";
    p.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    // (drained, so that a session writing much to stderr can't block)
    p.stderr.setEncoding("utf8").on("data", (d) => (err = (err + d).slice(-2000)));
    // (a session that dies before reading its input: EPIPE here, not an
    // uncaught error in the test)
    p.stdin.on("error", (e) => (stdinError = String(e)));
    p.on("error", (e) => {
      clearTimeout(timer);
      resolve({ transcript: null, how: `could not start: ${e}` });
    });
    p.on("close", (code, signal) => {
      clearTimeout(timer);
      const t = timedOut ? null : transcript(lines, out);
      const how = `${timedOut ? `killed after ${SESSION_MS / 1000} s, ` : ""}exit code ${code}, signal ${signal}${stdinError ? `, writing its input: ${stdinError}` : ""}; ${out.length} characters of output; stderr: ${err.trim() || "(none)"}`;
      resolve({ transcript: t, how });
    });
    p.stdin.end(program(lines));
  });
}

// An example's transcript.  A session that died (a signal or a nonzero exit
// with no transcript) is run once more, as that is the machine, not the
// example; a second death, or any wrong transcript, is reported with how
// the session ended.
async function sagebrush(lines: string[]): Promise<string> {
  let r = await session(lines);
  if (r.transcript === null && !/^exit code 0, signal null[;,]/.test(r.how)) {
    const first = r.how;
    r = await session(lines);
    if (r.transcript === null) return `(no transcript) first session: ${first}; second session: ${r.how}`;
  }
  return r.transcript ?? `(no transcript) ${r.how}`;
}

// Each example in a fresh session, 8 at once.  The whole set took 596 s on a green master run (42597347825, node-tests
// (7)), so it is a slow test (test/slow-tests.ts: CI's long tier, or SAGEBRUSH_SLOW_TESTS=1); every pull request runs a
// fixed sample of PR_SAMPLE spread over the sorted names.
// The whole set runs in PARTS tests, example k of the sorted names in part k % PARTS, each with its own 900 s.  As one
// test it took 430-510 s on green nightly runs, and on a runner about 3.5 times slower than those (every other test of
// its shard slower by as much) it ran out of its 900 s with every example right; the index also grows with each
// intrinsic Magma mode binds.  A part is about a sixth of the set, so such a runner still finishes each with room.
const PR_SAMPLE = 12;
const PARTS = 6;
async function checkExamples(names: string[]) {
  const bad: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < names.length) {
      const n = names[next++];
      const got = await sagebrush(inputs(examples[n]));
      if (got !== examples[n]) bad.push(`${n}:\n--- example\n${examples[n]}\n--- Sagebrush\n${got}`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  assert.deepEqual(bad, []);
}

test("the Magma index has its examples, at least 158", () => {
  const names = Object.keys(examples);
  assert.ok(names.length >= 158, `${names.length} examples`);
});

for (let part = 0; part < PARTS; part++) {
  test(`every Magma index example prints what it shows, in a fresh session (part ${part + 1} of ${PARTS})`, { timeout: 900_000, skip: slowSkip }, async () => {
    const names = Object.keys(examples).sort().filter((_, k) => k % PARTS === part);
    assert.ok(names.length > 0, `part ${part + 1}: no examples`);
    await checkExamples(names);
  });
}

test(`a fixed sample of ${PR_SAMPLE} Magma index examples prints what each shows, in a fresh session (every pull request)`, { skip: sampleSkip }, async () => {
  const names = Object.keys(examples).sort();
  assert.ok(names.length >= 158, `${names.length} examples`);
  // (the sample is PR_SAMPLE distinct examples: an empty or repeated sample would pass without checking them)
  const sample = prSample(names, PR_SAMPLE);
  assert.equal(new Set(sample).size, PR_SAMPLE, sample.join(" "));
  await checkExamples(sample);
});

type Checks = Record<string, { example: string; check: string }>;

function checkSources(index: Record<string, string>, transcripts: Record<string, string>, checked: Checks) {
  // Sorting without deduplication also rejects a key present in both sources.
  assert.deepEqual([...Object.keys(transcripts), ...Object.keys(checked)].sort(), Object.keys(index).sort());
  for (const [name, row] of Object.entries(checked)) {
    assert.ok(typeof row.check === "string" && row.check.trim(), name + " needs an independent check");
    assert.equal(row.example, index[name], name);
  }
}

test("Magma example checks reject duplicate, missing, unexplained or changed examples", () => {
  const index = { A: "one" };
  const row = { example: "one", check: "counted by hand" };
  assert.throws(() => checkSources(index, index, { A: row }));
  assert.throws(() => checkSources(index, {}, {}));
  assert.throws(() => checkSources(index, {}, { A: { ...row, check: " " } }));
  assert.throws(() => checkSources(index, {}, { A: { ...row, example: "two" } }));
});

test("every Magma example has a matching 2.18 transcript or an independent check", () => {
  const checked: Checks = JSON.parse(readFileSync(join(root, "test", "magma-examples-checked.json"), "utf8"));
  // (the examples of _PIECES stand beside their functions, each with the way its answer is known: "the output of Magma"
  // has its print in test/magma/prints, another is checked by the definition)
  const checks: Record<string, string> = JSON.parse(spawnSync(process.execPath, [cli, "-m", "_magma_docsearch", "--checks"], { encoding: "utf8" }).stdout);
  assert.deepEqual(Object.keys(checks).filter((n) => checks[n].startsWith("the output of Magma") !== n in magma), []);
  assert.deepEqual(Object.keys(checks).filter((n) => n in checked), []);
  for (const n of Object.keys(checks)) if (!(n in magma)) checked[n] = { example: examples[n], check: checks[n] };
  checkSources(examples, magma, checked);
  const bad: string[] = [];
  for (const n of Object.keys(magma)) {
    const ex = examples[n];
    const same = magma[n] === ex;
    if (n in MAGMA_DIFFERS ? same : !same) bad.push(`${n}: ${same ? "now the same in Magma (remove it from MAGMA_DIFFERS)" : `Magma prints\n${magma[n]}`}`);
  }
  assert.deepEqual(bad, []);
});

test("the index carries each example, and the search box's Insert takes its input", () => {
  const index = JSON.parse(spawnSync(process.execPath, [cli, "-m", "_magma_docsearch", "--index"], { encoding: "utf8" }).stdout);
  // docExamples from web/docsearch.ts, which the notebook page and the
  // board's code editor share, as they run it (its types taken off)
  const ts = readFileSync(join(root, "web", "docsearch.ts"), "utf8");
  const src = /^export function docExamples\(doc: string, lang: string\): string \{[\s\S]*?^\}/m.exec(ts)![0]
    .replace(/^export function docExamples\(doc: string, lang: string\): string/, "function docExamples(doc, lang)").replace(/: string\[\]/g, "");
  const docExamples = new Function(`${src}; return docExamples;`)() as (doc: string, lang: string) => string;
  for (const e of index) {
    const lines = inputs(examples[e.key ?? e.name]);
    assert.equal(e.examples, lines.length, e.name);
    assert.ok(e.doc.startsWith(e.summary + "\n\nExample:\n\n"), e.name);
    assert.equal(docExamples(e.doc, "magma"), lines.join("\n"), e.name);
  }
});

test("a Hecke operator, whose matrix isn't computed, refuses to print (it printed a Python object)", () => {
  const src = "S := CuspidalSubspace(ModularSymbols(11, 2, 1));\nT := HeckeOperator(S, 3);\nT;\nCoefficients(CharacteristicPolynomial(T));\n";
  const r = spawnSync(process.execPath, [cli, "--magma"], { input: src, encoding: "utf8" });
  assert.match(r.stdout, /Runtime error: the matrix of a Hecke operator is not supported yet/);
  assert.doesNotMatch(r.stdout, /object at 0x/);
  assert.match(r.stdout, /\[ 1, 1 \]\n$/);
});
